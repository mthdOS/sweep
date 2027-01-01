import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CheckSettings } from "../../config/load.ts";
import { matchFiles } from "../../files.ts";
import { failed, passed, type Verdict, weakest } from "../../finding.ts";
import type { Check } from "../adapter.ts";
import { bloodTool } from "./check.ts";
import { toTestOutcome } from "./test.ts";

const USES_VERIFY = /\bverify\.(spec|property|compare|check|check_compare|campaign|simulate|simulate_with|sweep)\b/;
/** These fail their test unless they covered every state. */
const EXHAUSTIVE = /\.(explore|liveness|liveness_of|conform|refine|refine_out)\(/;
/** These can pass on samples, or return a verdict that the test may ignore. */
const PARTIAL =
  /\.try_|\bassert_ok\b|\bverify\.(property|compare|check|check_compare|campaign|simulate|simulate_with|sweep)\b|\.(campaign|sweep|walk|linearizable)\(/;

/**
 * What a passing file of tests shows. Blood reports only that the tests passed, so this reads which
 * drivers they call, and says `bounded` for a file where any of them can pass without covering every state.
 */
export const classify = (source: string): Verdict => {
  const code = source.replace(/\/\/.*$/gm, "");
  return EXHAUSTIVE.test(code) && !PARTIAL.test(code) ? "proved" : "bounded";
};

const findModels = (dir: string, { include = ["**/*.blood"] }: CheckSettings) =>
  matchFiles(dir, include).filter((file) => USES_VERIFY.test(readFileSync(join(dir, file), "utf8")));

export const verify: Check = {
  tool: bloodTool,
  hasWork: (dir, settings) => findModels(dir, settings).length > 0,
  run: async ({ dir, run, settings }) => {
    const models = findModels(dir, settings);
    const nothing = (message: string) => ({ ...failed([{ message, severity: "error" }]), verdict: "nothing" as const });
    if (models.length === 0) return nothing("no Blood file uses the verify library");
    const result = await run(["--json", "test", ...models, ...settings.args]);
    const outcome = toTestOutcome(result);
    if (outcome.status === "failed") {
      const isViolated = outcome.findings.some(({ detail }) => detail?.includes("got violated"));
      return { ...outcome, verdict: isViolated ? "violated" : "nothing" };
    }
    if (outcome.status !== "passed") return outcome;
    if (outcome.note === "0 tests") return nothing("the files that use the verify library have no tests");
    const verdict = weakest(models.map((model) => classify(readFileSync(join(dir, model), "utf8"))));
    return { ...passed(outcome.note), verdict };
  },
};
