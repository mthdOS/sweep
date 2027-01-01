import { afterAll } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProject } from "../src/config/load.ts";
import type { PackageConfig } from "../src/config/schema.ts";
import type { CheckName } from "../src/finding.ts";
import { plan, type Result, runTasks } from "../src/runner.ts";

const made: string[] = [];

afterAll(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

export const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sweep-test-"));
  made.push(dir);
  return dir;
};

/**
 * Copies a fixture out of this repo, or makes an empty package. A link to this repo's node_modules goes in the folder above it, where the
 * fixture finds its tools, because Blood refuses a package that holds a link.
 */
export const sandbox = (fixture?: string): string => {
  const parent = tempDir();
  const dir = join(parent, "package");
  if (fixture === undefined) mkdirSync(dir);
  else cpSync(join(import.meta.dir, "fixtures", fixture), dir, { recursive: true });
  symlinkSync(join(import.meta.dir, "../node_modules"), join(parent, "node_modules"));
  return dir;
};

/** Runs the named checks of the package in `dir`. */
export const runChecks = (dir: string, config: PackageConfig, only: CheckName[]): Promise<Result[]> => {
  writeFileSync(join(dir, "sweep.config.json"), JSON.stringify({ packages: { ".": config } }));
  return runTasks(plan(loadProject(dir), only));
};

export const runCheck = async (dir: string, config: PackageConfig, check: CheckName): Promise<Result> => {
  const [result] = await runChecks(dir, config, [check]);
  if (!result) throw new Error(`${check} did not run`);
  return result;
};

/** Whether to run a test that needs `tool`. CI sets SWEEP_TEST_ALL, so a missing tool fails there. */
export const hasTool = (tool: string) => process.env.SWEEP_TEST_ALL !== undefined || Bun.which(tool) !== null;
