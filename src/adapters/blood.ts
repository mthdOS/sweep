import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CheckSettings } from "../config/load.ts";
import type { ExecResult } from "../exec.ts";
import { matchFiles } from "../files.ts";
import {
  broken,
  type Finding,
  failed,
  judge,
  type Outcome,
  passed,
  tail,
  unverified,
  type Verdict,
  weakest,
} from "../finding.ts";
import { type Adapter, type Check, pathBin } from "./adapter.ts";

/** Blood itself refuses to run when package.blood pins another version, so that isn't checked here. */
const bloodTool = pathBin("blood", "install the version that package.blood pins from https://blood-lang.org");

/** Reads `[check] rejected rule: message at file:line:column`, which the source line and hints follow. */
const parseDiagnostic = (diagnostic: string): Finding => {
  const [first = "", ...rest] = diagnostic.split("\n");
  const match = /^\[\w+\] rejected (\w+): (.*) at (\S+?):(\d+):(\d+)(?: \(expr \d+\))?$/.exec(first);
  const detail =
    rest
      .filter((line) => !line.trimStart().startsWith("-->"))
      .join("\n")
      .trimEnd() || undefined;
  if (!match) return { message: first, severity: "error", detail };
  const [, rule, message = "", file, line, column] = match;
  return { message, rule, file, line: Number(line), column: Number(column), severity: "error", detail };
};

interface LintFinding {
  rule: string;
  severity: string;
  def_name: string;
  message: string;
  suggestion?: string | null;
  span?: { file: string; line: number; col?: number };
}

interface Report {
  diagnostics?: string[];
  findings?: LintFinding[];
}

/** Reads `blood check` or `blood lint`, which prints the report of `check` when the code doesn't compile. */
export const parseReport = (stdout: string): Finding[] => {
  const { diagnostics = [], findings = [] } = JSON.parse(stdout) as Report;
  const lints = findings.map(({ rule, severity, def_name, message, suggestion, span }): Finding => ({
    message: `${message} (${def_name})`,
    // Advice doesn't fail `blood lint`, and its warnings and errors do.
    severity: severity.toLowerCase() === "advice" ? "warning" : "error",
    rule,
    file: span?.file,
    line: span?.line,
    column: span?.col,
    detail: suggestion ?? undefined,
  }));
  return [...diagnostics.map(parseDiagnostic), ...lints];
};

const types: Check = {
  tool: bloodTool,
  run: async ({ run, settings }) => judge(await run(["--json", "check", ...settings.args]), parseReport),
};

const lint: Check = {
  tool: bloodTool,
  run: async ({ run, settings }) => judge(await run(["--json", "lint", ...settings.args]), parseReport),
  fix: ({ run, settings }) => run(["lint", "--fix", ...settings.args]),
};

interface TestReport {
  choices: { name: string; refusal: string; observation: { stop: string; detail: string; rerun: string } | null }[];
  refusals: { name: string; why: string }[];
  picked: number;
  ok: boolean;
}

const parseTests = (stdout: string): { picked: number; isOk: boolean; findings: Finding[] } => {
  const { choices, refusals, picked, ok } = JSON.parse(stdout) as TestReport;
  const failures = choices.flatMap(({ name, observation }): Finding[] => {
    if (!observation || observation.stop === "Complete") return [];
    const at = /\((\S+\.blood):(\d+)\)/.exec(observation.detail);
    return [
      {
        message: `test ${name} ${observation.stop === "Timeout" ? "timed out" : "failed"}`,
        severity: "error",
        file: at?.[1],
        line: at ? Number(at[2]) : undefined,
        detail: [observation.detail.trimEnd(), observation.rerun].filter((line) => line !== "").join("\n"),
      },
    ];
  });
  return { picked, isOk: ok, findings: [...refusals.map(({ why }) => parseDiagnostic(why)), ...failures] };
};

const toTestOutcome = (result: ExecResult): Outcome => {
  let report: ReturnType<typeof parseTests>;
  try {
    report = parseTests(result.stdout);
  } catch {
    return broken(tail(result));
  }
  const note = `${report.picked} tests`;
  if (result.code === 0 && report.isOk) return passed(note);
  return report.findings.length > 0 ? failed(report.findings, note) : broken(tail(result));
};

const test: Check = {
  tool: bloodTool,
  run: async ({ run, settings }) => toTestOutcome(await run(["--json", "test", ...settings.args])),
};

const USES_VERIFY = /\bverify\.(spec|property|compare|check|check_compare|campaign|simulate|simulate_with|sweep)\b/;
/** These fail their test unless they covered every state. */
const EXHAUSTIVE = /\.(explore|liveness|liveness_of|conform|refine|refine_out)\(/;
/** These can pass on samples, or return a verdict that the test may ignore. */
const PARTIAL =
  /\.try_|\bassert_ok\b|\bverify\.(property|compare|check|check_compare|campaign|simulate|simulate_with|sweep)\b|\.(campaign|sweep|walk|linearizable)\(/;

/**
 * What a passing file of tests shows. Blood reports only that the tests passed, so this reads which
 * drivers they call, and says `bounded` for a file where any of them can pass without covering every state.
 */
export const classify = (source: string): Verdict => {
  const code = source.replace(/\/\/.*$/gm, "");
  return EXHAUSTIVE.test(code) && !PARTIAL.test(code) ? "proved" : "bounded";
};

const findModels = (dir: string, { include = ["**/*.blood"] }: CheckSettings) =>
  matchFiles(dir, include).filter((file) => USES_VERIFY.test(readFileSync(join(dir, file), "utf8")));

const verify: Check = {
  tool: bloodTool,
  hasWork: (dir, settings) => findModels(dir, settings).length > 0,
  run: async ({ dir, run, settings }) => {
    const models = findModels(dir, settings);
    if (models.length === 0) return unverified("no Blood file uses the verify library");
    const result = await run(["--json", "test", ...models, ...settings.args]);
    const outcome = toTestOutcome(result);
    if (outcome.status === "failed") {
      const isViolated = outcome.findings.some(({ detail }) => detail?.includes("got violated"));
      return { ...outcome, verdict: isViolated ? "violated" : "nothing" };
    }
    if (outcome.status !== "passed") return outcome;
    if (outcome.note === "0 tests") return unverified("the files that use the verify library have no tests");
    const verdict = weakest(models.map((model) => classify(readFileSync(join(dir, model), "utf8"))));
    return { ...passed(outcome.note), verdict };
  },
};

/** Blood has no formatter yet, so there is no check for it. */
export const blood: Adapter = { lint, types, test, verify };
