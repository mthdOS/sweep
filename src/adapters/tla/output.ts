import type { ExecResult } from "../../exec.ts";
import { type Finding, tail, type Verdict } from "../../finding.ts";

interface Message {
  code: number;
  severity: number;
  text: string;
}

/** Reads the messages that TLC's -tool option puts between markers. */
export const parseMessages = (stdout: string): Message[] =>
  [...stdout.matchAll(/@!@!@STARTMSG (\d+):(\d+) @!@!@\n([\s\S]*?)\n?@!@!@ENDMSG \1 @!@!@/g)].map(
    ([, code, severity, text = ""]) => ({ code: Number(code), severity: Number(severity), text: text.trim() }),
  );

const STATS = 2199;
const TRACE_STEP = 2217;
const TRACE_HEADER = 2121;

export interface ModelRun {
  verdict: Verdict;
  states: number;
  finding?: Finding;
}

/** TLC exits with 10 to 14 for a violation, and with another status when it couldn't check the model. */
const isViolation = (code: number | null) => code !== null && code >= 10 && code <= 14;

/** What one run of the checker shows, before asking whether the model checks anything. */
export const readRun = (file: string, result: ExecResult, timeoutMs: number): ModelRun => {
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
