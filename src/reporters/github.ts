import type { Result } from "../runner.ts";
import { formatText } from "./text.ts";

const escapeData = (text: string) => text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
const escapeProperty = (text: string) => escapeData(text).replaceAll(":", "%3A").replaceAll(",", "%2C");

const annotate = (kind: "error" | "warning", properties: Record<string, string | number | undefined>, text: string) => {
  const list = Object.entries(properties)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${escapeProperty(String(value))}`);
  return `::${kind} ${list.join(",")}::${escapeData(text)}`;
};

/** The text report, then a workflow command for each problem, which GitHub shows on the line it is about. */
export const formatGithub = (results: readonly Result[]): string => {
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
