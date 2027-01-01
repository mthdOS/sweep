import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { detect } from "../detect.ts";
import { CHECKS, type CheckName } from "../finding.ts";
import { VERSION } from "../version.ts";
import {
  type AdapterName,
  type CheckConfig,
  type ChecksConfig,
  type Level,
  type SweepConfig,
  validate,
} from "./schema.ts";

export const CONFIG_FILE = "sweep.config.json";

/** A problem with how sweep was called or configured. It ends the run with status 2. */
export class ConfigError extends Error {}

export interface CheckSettings {
  level: Level;
  args: string[];
  paths: string[];
  include?: string[];
  timeoutMs?: number;
  run?: string;
  fix?: string;
  /** Whether this package's own settings name the check. */
  isOwn: boolean;
  /** Whether any settings name the check, so finding nothing to do is a problem. */
  isAsked: boolean;
}

export interface Package {
  /** Relative to the root, with "." for the root itself. */
  path: string;
  dir: string;
  adapters: AdapterName[];
  checks: Record<CheckName, CheckSettings>;
}

export interface Project {
  root: string;
  /** Missing when the packages were detected. */
  configPath?: string;
  setup: string[];
  packages: Package[];
}

const toObject = (value: Level | CheckConfig | undefined): CheckConfig =>
  typeof value === "string" ? { level: value } : (value ?? {});

const toMs = (timeout: string | undefined) =>
  timeout === undefined ? undefined : Number.parseInt(timeout, 10) * (timeout.endsWith("m") ? 60_000 : 1000);

const resolveCheck = (name: CheckName, shared: ChecksConfig = {}, own: ChecksConfig = {}): CheckSettings => {
  const merged = { ...toObject(shared[name]), ...toObject(own[name]) };
  return {
    level: merged.level ?? "error",
    args: merged.args ?? [],
    paths: merged.paths ?? [],
    include: merged.include,
    timeoutMs: toMs(merged.timeout),
    run: merged.run,
    fix: merged.fix,
    isOwn: own[name] !== undefined,
    isAsked: own[name] !== undefined || shared[name] !== undefined,
  };
};

const resolvePackage = (root: string, path: string, config: SweepConfig): Package => {
  const own = config.packages[path];
  return {
    path,
    dir: resolve(root, path),
    adapters: own?.extends ?? [],
    checks: Object.fromEntries(
      CHECKS.map((name) => [name, resolveCheck(name, config.checks, own?.checks)]),
    ) as Package["checks"],
  };
};

const readConfig = (path: string): SweepConfig => {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new ConfigError(`${path} can't be read: ${(error as Error).message}`);
  }
  const problems = validate(value);
  if (problems.length > 0) throw new ConfigError(`${path} is not valid:\n  ${problems.join("\n  ")}`);
  return value as SweepConfig;
};

const checkPackages = (root: string, config: SweepConfig) => {
  for (const path of Object.keys(config.packages)) {
    const dir = resolve(root, path);
    const fromRoot = relative(root, dir);
    if (isAbsolute(path) || fromRoot === ".." || fromRoot.startsWith("../")) {
      throw new ConfigError(`packages.${path} is outside ${root}`);
    }
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new ConfigError(`packages.${path} is not a folder`);
  }
};

/** The closest config at or above `from`. */
const findConfig = (from: string): string | undefined => {
  for (let dir = from; ; dir = dirname(dir)) {
    const path = join(dir, CONFIG_FILE);
    if (existsSync(path)) return path;
    if (dir === dirname(dir)) return undefined;
  }
};

/** Loads the config at `explicitPath`, else the closest one, else detects the packages under `cwd`. */
export const loadProject = (cwd: string, explicitPath?: string): Project => {
  const configPath = explicitPath === undefined ? findConfig(cwd) : resolve(cwd, explicitPath);
  const root = configPath === undefined ? cwd : dirname(configPath);
  const config = configPath === undefined ? { packages: detect(cwd) } : readConfig(configPath);
  if (config.version !== undefined && config.version !== VERSION) {
    throw new ConfigError(`this repo needs sweep ${config.version}, and this is ${VERSION}`);
  }
  checkPackages(root, config);
  const packages = Object.keys(config.packages).map((path) => resolvePackage(root, path, config));
  if (packages.length === 0) throw new ConfigError(`found no packages to check in ${root}`);
  return { root, configPath, setup: config.setup ?? [], packages };
};
