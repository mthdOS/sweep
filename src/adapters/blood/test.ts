import { broken, type Finding, failed, type Outcome, passed, tail } from "../../finding.ts";
import type { ExecResult } from "../../exec.ts";
import type { Check } from "../adapter.ts";
import { bloodTool, parseDiagnostic } from "./check.ts";

interface TestReport {
  choices: { name: string; refusal: string; observation: { stop: string; detail: string; rerun: string } | null }[];
  refusals: { name: string; why: string }[];
  picked: number;
  ok: boolean;
}

export const parseTests = (stdout: string): { picked: number; isOk: boolean; findings: Finding[] } => {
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

export const toTestOutcome = (result: ExecResult): Outcome => {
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

export const test: Check = {
  tool: bloodTool,
  run: async ({ run, settings }) => toTestOutcome(await run(["--json", "test", ...settings.args])),
};
