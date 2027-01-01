import { VERSION } from "./config/load.ts";
import type { Finding, Verdict } from "./finding.ts";
import { exitCode, type Result } from "./runner.ts";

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

const formatText = (results: readonly Result[]): string => {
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

const formatJson = (results: readonly Result[]): string =>
  `${JSON.stringify({ version: VERSION, exitCode: exitCode(results), results }, null, 2)}\n`;

const escapeData = (text: string) => text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
const escapeProperty = (text: string) => escapeData(text).replaceAll(":", "%3A").replaceAll(",", "%2C");

const annotate = (kind: "error" | "warning", properties: Record<string, string | number | undefined>, text: string) => {
  const list = Object.entries(properties)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${escapeProperty(String(value))}`);
  return `::${kind} ${list.join(",")}::${escapeData(text)}`;
};

/** The text report, then a workflow command for each problem, which GitHub shows on the line it is about. */
const formatGithub = (results: readonly Result[]): string => {
  const annotations = results.flatMap(({ findings, status, note, level, check, package: path }) => {
    const title = `${check} in ${path}`;
    const own = findings.map(({ file, line, column, message, detail, severity }) =>
      annotate(
        level === "warn" ? "warning" : severity,
        { file, line, col: column, title },
        detail ? `${message}\n${detail}` : message,
      ),
    );
    const isBroken = status === "broken";
    return isBroken
      ? [...own, annotate(level === "warn" ? "warning" : "error", { title }, `didn't run: ${note}`)]
      : own;
  });
  return [formatText(results), ...annotations.map((line) => `${line}\n`)].join("");
};

export const REPORTERS = { text: formatText, json: formatJson, github: formatGithub };
