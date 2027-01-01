import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { CheckSettings } from "../../config/load.ts";
import { matchFiles } from "../../files.ts";
import { type Finding, failed, passed, weakest } from "../../finding.ts";
import { type Check, type CheckContext, localBin } from "../adapter.ts";
import { type ModelRun, readRun } from "./output.ts";

const TIMEOUT_MS = 60_000;
/** TLC options that look at only some of the states. */
const PARTIAL_ARGS = ["-simulate", "-dfid", "-depth"];

const toConfig = (spec: string) => spec.replace(/\.tla$/, ".cfg");

/** A spec without a .cfg is a module that others extend, and TLC writes the _TTrace_ ones itself. */
const findModels = (dir: string, include: readonly string[]) =>
  matchFiles(dir, include).filter(
    (file) => !file.endsWith(".tla") || (!file.includes("_TTrace_") && existsSync(join(dir, toConfig(file)))),
  );

const hasProperty = (config: string) =>
  /^\s*(INVARIANTS?|PROPERTY|PROPERTIES)\b/m.test(config.replace(/\\\*.*$/gm, ""));
const hasConstraint = (config: string) => /^\s*(ACTION_)?CONSTRAINTS?\b/m.test(config);

/** Prints the config that TLA-ts makes for a TypeScript file, which names the file's invariants. */
const PRINT_CONFIG = `
const [, library, file] = process.argv;
const { compile } = await import(library);
const { readFileSync } = await import("node:fs");
const { config } = await compile({ source: readFileSync(file, "utf8"), fileName: file });
process.stdout.write(config);
`;

const readConfig = async ({ dir, tool, runOther }: CheckContext, file: string) => {
  if (file.endsWith(".tla")) return readFileSync(join(dir, toConfig(file)), "utf8");
  const library = pathToFileURL(join(dirname(realpathSync(tool)), "index.js")).href;
  const script = ["--input-type=module", "--eval", PRINT_CONFIG, library, resolve(dir, file)];
  const result = await runOther("node", script);
  return result.code === 0 ? result.stdout : undefined;
};

/** Turns "no error was found" into what that shows. */
const judge = (file: string, run: ModelRun, config: string | undefined, args: readonly string[]): ModelRun => {
  if (run.verdict !== "proved" && run.verdict !== "bounded") return run;
  const nothing = (message: string): ModelRun => ({
    ...run,
    verdict: "nothing",
    finding: { file, message, severity: "error" },
  });
  if (config === undefined) return nothing("passed, but sweep couldn't read which invariants it has");
  if (!hasProperty(config)) return nothing("has no invariant or property, so nothing was checked");
  // TLA-ts tries a few values for each parameter: `n = x` passes `n < 100` although x can be 100.
  const isPartial = !file.endsWith(".tla") || hasConstraint(config) || args.some((arg) => PARTIAL_ARGS.includes(arg));
  return isPartial ? { ...run, verdict: "bounded" } : run;
};

const checkModel = async (context: CheckContext, file: string): Promise<ModelRun> => {
  const { args, timeoutMs = TIMEOUT_MS } = context.settings;
  const scratch = mkdtempSync(join(tmpdir(), "sweep-tla-"));
  try {
    const result = await context.run(
      ["-tool", "-noGenerateSpecTE", "-metadir", scratch, ...args, resolve(context.dir, file)],
      timeoutMs,
    );
    const run = readRun(file, result, timeoutMs);
    return run.finding ? run : judge(file, run, await readConfig(context, file), args);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
};

/** Checks TypeScript models and TLA+ specs with TLA-ts. */
export const verifyModels = (defaults: readonly string[]): Check => {
  const find = (dir: string, { include = [...defaults] }: CheckSettings) => findModels(dir, include);
  return {
    tool: localBin("tla", ["-h"], "tla-ts"),
    hasWork: (dir, settings) => find(dir, settings).length > 0,
    run: async (context) => {
      const models = find(context.dir, context.settings);
      if (models.length === 0) {
        const message = `no model matches ${(context.settings.include ?? defaults).join(", ")}`;
        return { ...failed([{ message, severity: "error" }]), verdict: "nothing" };
      }
      const runs: ModelRun[] = [];
      for (const model of models) runs.push(await checkModel(context, model));
      const findings = runs.flatMap(({ finding }): Finding[] => (finding ? [finding] : []));
      const states = runs.reduce((sum, run) => sum + run.states, 0);
      const note = `${models.length} ${models.length === 1 ? "model" : "models"}, ${states} states`;
      const verdict = weakest(runs.map((run) => run.verdict));
      return { ...(findings.length > 0 ? failed(findings, note) : passed(note)), verdict };
    },
  };
};
