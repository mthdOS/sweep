import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { CheckSettings } from "../config/load.ts";
import type { ExecResult } from "../exec.ts";
import { findUp, matchFiles } from "../files.ts";
import { type Finding, failed, passed, tail, unverified, type Verdict, weakest } from "../finding.ts";
import { type Adapter, type Check, type CheckContext, localBin } from "./adapter.ts";

interface Message {
  code: number;
  severity: number;
  text: string;
}

/** Reads the messages that TLC's -tool option puts between markers. */
const parseMessages = (stdout: string): Message[] =>
  [...stdout.matchAll(/@!@!@STARTMSG (\d+):(\d+) @!@!@\n([\s\S]*?)\n?@!@!@ENDMSG \1 @!@!@/g)].map(
    ([, code, severity, text = ""]) => ({ code: Number(code), severity: Number(severity), text: text.trim() }),
  );

const STATS = 2199;
const TRACE_STEP = 2217;
const TRACE_HEADER = 2121;

interface ModelRun {
  verdict: Verdict;
  states: number;
  finding?: Finding;
}

/** TLC exits with 10 to 14 for a violation, and with another status when it couldn't check the model. */
const isViolation = (code: number | null) => code !== null && code >= 10 && code <= 14;

/** What one run of the checker shows, before asking whether the model checks anything. */
const readRun = (file: string, result: ExecResult, timeoutMs: number): ModelRun => {
  const messages = parseMessages(result.stdout);
  const stats = messages.findLast(({ code }) => code === STATS)?.text ?? "";
  const states = Number(/([\d,]+) distinct states? found/.exec(stats)?.[1]?.replaceAll(",", "") ?? 0);
  const left = Number(/([\d,]+) states? left/.exec(stats)?.[1]?.replaceAll(",", "") ?? 0);
  const stop = (verdict: Verdict, message: string, detail?: string): ModelRun => ({
    verdict,
    states,
    finding: { file, message, severity: "error", detail },
  });
  if (result.isTimedOut) return stop("nothing", `was still running after ${timeoutMs / 1000}s`);
  if (result.code === 0) {
    if (states === 0) return stop("nothing", "has no states to check");
    return { verdict: left > 0 ? "bounded" : "proved", states };
  }
  const errors = messages.filter(({ code, severity }) => severity === 1 && code !== TRACE_HEADER);
  const steps = messages.filter(({ code }) => code === TRACE_STEP).map(({ text }) => text);
  if (isViolation(result.code)) return stop("violated", errors[0]?.text ?? "is violated", steps.join("\n\n"));
  const reason = [errors[0]?.text, messages.find(({ text }) => text.includes("tla-ts can't"))?.text];
  return stop("nothing", "can't be checked", reason.filter(Boolean).join("\n") || tail(result));
};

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
  // pnpm puts a script in .bin and not a link, so the tool's own path doesn't lead to its package.
  const library = findUp(dirname(tool), (parent) => {
    const path = join(parent, "node_modules/tla-ts/dist/index.js");
    return existsSync(path) ? path : undefined;
  });
  if (library === undefined) return undefined;
  const script = ["--input-type=module", "--eval", PRINT_CONFIG, pathToFileURL(library).href, resolve(dir, file)];
  const result = await runOther("node", script);
  return result.code === 0 ? result.stdout : undefined;
};

/** Turns "no error was found" into what that shows. */
const judgeModel = (file: string, run: ModelRun, config: string | undefined, args: readonly string[]): ModelRun => {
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
    return run.finding ? run : judgeModel(file, run, await readConfig(context, file), args);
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
        return unverified(`no model matches ${(context.settings.include ?? defaults).join(", ")}`);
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

/** TLA+ specs next to code in a language that has no checker of its own. */
export const tla: Adapter = { verify: verifyModels(["**/*.tla"]) };
