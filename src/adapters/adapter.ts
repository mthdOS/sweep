import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { CheckSettings } from "../config/load.ts";
import type { ExecResult } from "../exec.ts";
import type { CheckName, Outcome } from "../finding.ts";

export interface Tool {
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

/** A program from the closest node_modules, so that the repo decides its version. */
export const localBin = (name: string, versionArgs: readonly string[] = ["--version"], npmName = name): Tool => ({
  name,
  versionArgs,
  install: `add ${npmName} to devDependencies`,
  find: (from) => {
    for (let dir = from; ; dir = dirname(dir)) {
      const path = join(dir, "node_modules/.bin", name);
      if (existsSync(path)) return path;
      if (dir === dirname(dir)) return undefined;
    }
  },
});

export const pathBin = (name: string, install: string, versionArgs: readonly string[] = ["--version"]): Tool => ({
  name,
  versionArgs,
  install,
  find: () => Bun.which(name) ?? undefined,
});
