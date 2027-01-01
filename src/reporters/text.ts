import type { Finding, Verdict } from "../finding.ts";
import type { Result } from "../runner.ts";

const MAX_FINDINGS = 20;

const SYMBOLS: Record<Result["status"], string> = { passed: "✓", failed: "✗", broken: "!", skipped: "-" };

const VERDICTS: Record<Verdict, string> = {
  proved: "proved: every state of the model was checked",
  bounded: "bounded: no violation found, but not every input or state was checked",
  violated: "violated",
  nothing: "nothing verified",
};

const indent = (text: string, by: number) => text.replace(/^(?=.)/gm, " ".repeat(by));

const formatFinding = ({ file, line, column, message, rule, severity, detail }: Finding) => {
  const place = [file, line, column].filter((part) => part !== undefined).join(":");
  const head = [place, severity === "warning" ? "warning:" : "", message, rule ? `(${rule})` : ""];
  const text = head.filter((part) => part !== "").join(" ");
  return indent(detail ? `${text}\n${indent(detail, 2)}` : text, 6);
};

const formatResult = (result: Result): string => {
  const { status, check, tool, durationMs, findings, note, verdict, level } = result;
  const symbol = status !== "passed" && status !== "skipped" && level === "warn" ? "~" : SYMBOLS[status];
  const notes = [`${(durationMs / 1000).toFixed(1)}s`, verdict && VERDICTS[verdict], status !== "broken" && note];
  const head = `  ${symbol} ${check.padEnd(7)} ${tool}  ${notes.filter(Boolean).join(" · ")}`;
  const lines = findings.slice(0, MAX_FINDINGS).map(formatFinding);
  if (findings.length > MAX_FINDINGS) lines.push(`      and ${findings.length - MAX_FINDINGS} more`);
  if (status === "broken") lines.push(indent(`didn't run: ${note || "it printed nothing"}`, 6));
  return [head, ...lines].join("\n");
};

export const formatText = (results: readonly Result[]): string => {
  const packages = [...new Set(results.map((result) => result.package))];
  const sections = packages.map((path) =>
    [path, ...results.filter((result) => result.package === path).map(formatResult)].join("\n"),
  );
  const count = (status: Result["status"]) => results.filter((result) => result.status === status).length;
  const summary = [
    `${count("passed")} passed`,
    `${count("failed")} failed`,
    count("broken") > 0 ? `${count("broken")} didn't run` : "",
    count("skipped") > 0 ? `${count("skipped")} skipped` : "",
  ];
  return `${[...sections, summary.filter((part) => part !== "").join(", ")].join("\n\n")}\n`;
};
