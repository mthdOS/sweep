import { broken, type Finding, failed, passed, tail } from "../../finding.ts";
import type { Check } from "../adapter.ts";
import { cargo, locked } from "./cargo.ts";

interface CargoMessage {
  reason: string;
  message?: {
    level: string;
    message: string;
    code: { code: string } | null;
    spans: { file_name: string; line_start: number; column_start: number; is_primary: boolean }[];
    children: { level: string; message: string }[];
  };
}

/** Reads Cargo's JSON lines. The library and its tests compile separately, so most problems come twice. */
export const parseClippy = (stdout: string): Finding[] => {
  const findings = new Map<string, Finding>();
  for (const line of stdout.split("\n")) {
    if (!line.startsWith("{")) continue;
    const { reason, message } = JSON.parse(line) as CargoMessage;
    if (reason !== "compiler-message" || !message) continue;
    const isSummary = message.spans.length === 0 && /^aborting due to|^\d+ warnings? emitted/.test(message.message);
    if (isSummary || (message.level !== "error" && message.level !== "warning")) continue;
    const span = message.spans.find(({ is_primary }) => is_primary);
    const finding: Finding = {
      message: message.message,
      severity: message.level,
      file: span?.file_name,
      line: span?.line_start,
      column: span?.column_start,
      rule: message.code?.code,
      detail: message.children.find(({ level }) => level === "help")?.message,
    };
    findings.set(JSON.stringify([finding.file, finding.line, finding.column, finding.rule, finding.message]), finding);
  }
  return [...findings.values()];
};

const args = (dir: string, extra: readonly string[]) => ["--workspace", "--all-targets", ...locked(dir), ...extra];

export const lint: Check = {
  tool: cargo,
  run: async ({ dir, run, settings }) => {
    const result = await run(["clippy", "--message-format=json", ...args(dir, settings.args), "--", "-D", "warnings"]);
    const findings = parseClippy(result.stdout);
    if (result.code === 0) return passed(undefined, findings);
    return findings.length > 0 ? failed(findings) : broken(tail(result));
  },
  fix: ({ dir, run, settings }) =>
    run(["clippy", "--fix", "--allow-dirty", "--allow-staged", ...args(dir, settings.args)]),
};
