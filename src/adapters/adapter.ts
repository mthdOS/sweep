import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { CheckSettings } from "../config/load.ts";
import type { ExecResult } from "../exec.ts";
import { findUp, which } from "../files.ts";
import type { CheckName, Outcome } from "../finding.ts";

interface Tool {
  name: string;
  /** The program to run for the package in `dir`, if it is installed. */
  find: (dir: string) => string | undefined;
  versionArgs: readonly string[];
  install: string;
}

export interface CheckContext {
  dir: string;
  /** The path that `tool.find` returned. */
  tool: string;
  settings: CheckSettings;
  /** Runs the check's tool in the package. */
  run: (args: readonly string[], timeoutMs?: number) => Promise<ExecResult>;
  /** Runs another program in the package. */
  runOther: (command: string, args: readonly string[]) => Promise<ExecResult>;
}

export interface Check {
  tool: Tool;
  run: (context: CheckContext) => Promise<Outcome>;
  fix?: (context: CheckContext) => Promise<ExecResult>;
  /** Whether there is anything to run when the config doesn't mention the check. Defaults to always. */
  hasWork?: (dir: string, settings: CheckSettings) => boolean;
}

/** One language. Supporting another means adding one of these. */
export type Adapter = Partial<Record<CheckName, Check>>;

/** A program that npm installed with sweep. Not every package manager links it in .bin, so its package says where it is. */
const findOwn = (name: string, npmName: string) =>
  findUp(import.meta.dirname, (dir) => {
    const home = join(dir, "node_modules", npmName);
    if (!existsSync(join(home, "package.json"))) return undefined;
    const { bin } = JSON.parse(readFileSync(join(home, "package.json"), "utf8")) as {
      bin: string | Record<string, string>;
    };
    const path = typeof bin === "string" ? bin : bin[name];
    return path === undefined ? undefined : join(home, path);
  });

/**
 * A program from the closest node_modules, so that the repo decides its version, or else the one that npm
 * installed with sweep. The compiled binary comes without any.
 */
export const localBin = (name: string, versionArgs: readonly string[] = ["--version"], npmName = name): Tool => ({
  name,
  versionArgs,
  install: `add ${npmName} to devDependencies`,
  find: (from) =>
    findUp(from, (dir) => {
      const path = join(dir, "node_modules/.bin", name);
      return existsSync(path) ? path : undefined;
    }) ?? findOwn(name, npmName),
});

export const pathBin = (name: string, install: string, versionArgs: readonly string[] = ["--version"]): Tool => ({
  name,
  versionArgs,
  install,
  find: () => which(name),
});
