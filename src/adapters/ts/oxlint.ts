import { broken, type Finding, failed, passed, tail } from "../../finding.ts";
import { type Check, localBin } from "../adapter.ts";

interface Diagnostic {
  message: string;
  code?: string;
  severity: string;
  help?: string;
  filename?: string;
  labels?: { span: { line?: number; column?: number } }[];
}

export const parseOxlint = (stdout: string): Finding[] => {
  const { diagnostics } = JSON.parse(stdout.slice(stdout.indexOf("{"))) as { diagnostics: Diagnostic[] };
  return diagnostics.map(({ message, code, severity, help, filename, labels }) => ({
    message,
    severity: severity === "error" ? "error" : "warning",
    file: filename,
    line: labels?.[0]?.span.line,
    column: labels?.[0]?.span.column,
    rule: code,
    detail: help,
  }));
};

/** Oxlint skips only what Git ignores, and a repo may not ignore its dependencies. */
const IGNORE = ["--ignore-pattern", "node_modules"];

export const lint: Check = {
  tool: localBin("oxlint"),
  run: async ({ run, settings }) => {
    const result = await run(["--format", "json", ...IGNORE, ...settings.args, ...settings.paths]);
    let findings: Finding[];
    try {
      findings = parseOxlint(result.stdout);
    } catch {
      return broken(tail(result));
    }
    if (result.code === 0) return passed(undefined, findings);
    return findings.length > 0 ? failed(findings) : broken(tail(result));
  },
  fix: ({ run, settings }) => run(["--fix", ...IGNORE, ...settings.args, ...settings.paths]),
};
