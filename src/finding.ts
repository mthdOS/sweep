export const CHECKS = ["format", "lint", "types", "test", "verify"] as const;
export type CheckName = (typeof CHECKS)[number];

/** One problem, in the one shape that every tool's output is turned into. */
export interface Finding {
  message: string;
  severity: "error" | "warning";
  /** Relative to the package, until the runner makes it relative to the root. */
  file?: string;
  line?: number;
  column?: number;
  rule?: string;
  /** More lines to show, such as a counterexample. */
  detail?: string;
}

/**
 * What a verification run established.
 *
 * - `proved`: every state of the model was checked.
 * - `bounded`: no violation was found, but inputs or states were left out.
 * - `violated`: there is a counterexample.
 * - `nothing`: nothing was verified, whatever the tool's exit status was.
 */
export type Verdict = "proved" | "bounded" | "violated" | "nothing";

const WEAKEST_FIRST: readonly Verdict[] = ["violated", "nothing", "bounded", "proved"];

/** The verdict for several models together, which is the weakest of them. */
export const weakest = (verdicts: readonly Verdict[]): Verdict =>
  WEAKEST_FIRST.find((verdict) => verdicts.includes(verdict)) ?? "nothing";

/** What a check reports. `broken` means the tool didn't do its job, so nothing is known about the code. */
export interface Outcome {
  status: "passed" | "failed" | "broken" | "skipped";
  findings: Finding[];
  note?: string;
  verdict?: Verdict;
}

export const passed = (note?: string, findings: Finding[] = []): Outcome => ({ status: "passed", findings, note });
export const failed = (findings: Finding[], note?: string): Outcome => ({ status: "failed", findings, note });
export const broken = (note: string): Outcome => ({ status: "broken", findings: [], note });
export const skipped = (note: string): Outcome => ({ status: "skipped", findings: [], note });

/** The end of a command's output, which is where most tools say what went wrong. */
export const tail = (output: { stdout: string; stderr: string }, lines = 20): string =>
  `${output.stdout}\n${output.stderr}`
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line !== "")
    .slice(-lines)
    .join("\n");
