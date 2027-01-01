import { broken, type Finding, failed, type Outcome, passed, tail } from "../../finding.ts";
import type { ExecResult } from "../../exec.ts";
import { type Check, pathBin } from "../adapter.ts";

/** Blood itself refuses to run when package.blood pins another version, so that isn't checked here. */
export const bloodTool = pathBin("blood", "install the version that package.blood pins from https://blood-lang.org");

/** Reads `[check] rejected rule: message at file:line:column`, which the source line and hints follow. */
export const parseDiagnostic = (diagnostic: string): Finding => {
  const [first = "", ...rest] = diagnostic.split("\n");
  const match = /^\[\w+\] rejected (\w+): (.*) at (\S+?):(\d+):(\d+)(?: \(expr \d+\))?$/.exec(first);
  const detail =
    rest
      .filter((line) => !/^\s*-->/.test(line))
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

const toOutcome = (result: ExecResult): Outcome => {
  let findings: Finding[];
  try {
    findings = parseReport(result.stdout);
  } catch {
    return broken(tail(result));
  }
  if (result.code === 0) return passed(undefined, findings);
  return findings.length > 0 ? failed(findings) : broken(tail(result));
};

export const types: Check = {
  tool: bloodTool,
  run: async ({ run, settings }) => toOutcome(await run(["--json", "check", ...settings.args])),
};

export const lint: Check = {
  tool: bloodTool,
  run: async ({ run, settings }) => toOutcome(await run(["--json", "lint", ...settings.args])),
  fix: ({ run, settings }) => run(["lint", "--fix", ...settings.args]),
};
