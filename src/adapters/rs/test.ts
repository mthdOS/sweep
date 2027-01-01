import { type Finding, failed, passed, tail } from "../../finding.ts";
import type { Check } from "../adapter.ts";
import { cargo, locked } from "./cargo.ts";

export const parseCargoTest = (stdout: string): { ran: number; findings: Finding[] } => {
  const findings: Finding[] = [];
  let ran = 0;
  for (const line of stdout.split("\n")) {
    const match = /^test (.+) \.\.\. (ok|FAILED)$/.exec(line.trimEnd());
    if (!match) continue;
    ran++;
    if (match[2] === "ok") continue;
    const name = match[1] ?? "";
    const start = stdout.indexOf(`---- ${name} stdout ----\n`);
    const output = start < 0 ? undefined : stdout.slice(start).split(/\n\n(?:----|failures:)/)[0];
    const detail = output?.split("\n").slice(1).join("\n").trim();
    findings.push({ message: `test ${name} failed`, severity: "error", detail });
  }
  return { ran, findings };
};

export const test: Check = {
  tool: cargo,
  run: async ({ dir, run, settings }) => {
    const result = await run(["test", "--workspace", "--no-fail-fast", ...locked(dir), ...settings.args]);
    const { ran, findings } = parseCargoTest(result.stdout);
    if (result.code === 0) return passed(`${ran} tests`);
    if (findings.length > 0) return failed(findings, `${ran} tests`);
    return failed([{ message: "the tests didn't compile or run", severity: "error", detail: tail(result, 40) }]);
  },
};
