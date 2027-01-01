import { expect, setDefaultTimeout, test } from "bun:test";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CheckConfig } from "../src/config/schema.ts";
import type { Verdict } from "../src/finding.ts";
import { runCheck, sandbox } from "./sandbox.ts";

// Each model starts Node twice.
setDefaultTimeout(30_000);

/** A spec that counts from 0 to 3 and starts again, with `limit` as the number it must stay below. */
const spec = (name: string, limit: number, next = "(n + 1) % 4") => `---- MODULE ${name} ----
EXTENDS Integers
VARIABLE n
Init == n = 0
Next == n' = ${next}
Small == n < ${limit}
====
`;
const BEHAVIOR = "INIT Init\nNEXT Next\n";
const CONFIG = `${BEHAVIOR}INVARIANT Small\n`;

const PROVED = { "Proved.tla": spec("Proved", 4), "Proved.cfg": CONFIG };
const CONSTRAINED = { "Constrained.tla": spec("Constrained", 4), "Constrained.cfg": `${CONFIG}CONSTRAINT Small\n` };
const UNCHECKED = { "Unchecked.tla": spec("Unchecked", 4), "Unchecked.cfg": `${BEHAVIOR}\\* INVARIANT Small\n` };

const COUNTER = `let count = 0;
export const increment = () => { count += 1; };
export const isSmall = () => count < 3;
`;
const PARAMETER = `let value = 0;
export const set = (next: number) => { value = next; };
export const isSmall = () => value < 100;
`;
const NO_INVARIANT = `let count = 0;
export const increment = () => { if (count < 3) count += 1; };
`;
const IO = `import { readFileSync } from "node:fs";
export const load = (path: string) => readFileSync(path, "utf8");
`;

const withModels = (files: Record<string, string>) => {
  const dir = sandbox();
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
};

const verify = (files: Record<string, string>, settings: CheckConfig = {}) =>
  runCheck(withModels(files), { extends: ["ts"], checks: { verify: { level: "error", ...settings } } }, "verify");

test.each<[string, Record<string, string>, Verdict, string | null]>([
  ["a spec that holds", PROVED, "proved", null],
  ["a spec with a constraint", CONSTRAINED, "bounded", null],
  ["a spec that breaks", { "M.tla": spec("M", 3), "M.cfg": CONFIG }, "violated", "Invariant Small is violated."],
  ["a spec without a property", UNCHECKED, "nothing", "has no invariant or property, so nothing was checked"],
  ["a spec without a config", { "M.tla": spec("M", 4) }, "nothing", "no model matches **/*.tla.ts, **/*.tla"],
  // set(100) breaks it, and TLA-ts doesn't try that value, which is why a pass is never "proved".
  ["a TypeScript model that holds", { "m.tla.ts": PARAMETER }, "bounded", null],
  ["a TypeScript model that breaks", { "m.tla.ts": COUNTER }, "violated", "Invariant isSmall is violated."],
  ["a file without state", { "m.tla.ts": "export const one = () => 1;" }, "nothing", "has no states to check"],
  [
    "a TypeScript model without an invariant",
    { "m.tla.ts": NO_INVARIANT },
    "nothing",
    "has no invariant or property, so nothing was checked",
  ],
  ["a file that does I/O", { "m.tla.ts": IO }, "nothing", "can't be checked"],
])("%s", async (_, files, verdict, message) => {
  const result = await verify(files);
  expect(result.verdict).toBe(verdict);
  expect(result.findings[0]?.message ?? null).toBe(message);
  expect(result.status).toBe(message === null ? "passed" : "failed");
});

test("shows the steps to a violation", async () => {
  const { findings } = await verify({ "m.tla.ts": COUNTER });
  expect(findings[0]?.detail).toContain("count = 3");
});

test("several models are only as good as the weakest", async () => {
  expect((await verify({ ...PROVED, ...CONSTRAINED })).verdict).toBe("bounded");
  expect((await verify({ ...PROVED, ...UNCHECKED })).verdict).toBe("nothing");
});

test("a simulation isn't a proof", async () => {
  expect((await verify(PROVED, { args: ["-simulate", "num=5"] })).verdict).not.toBe("proved");
});

test("a model that runs out of time verifies nothing", async () => {
  const endless = { "M.tla": spec("M", 4, "n + 1").replace("n < 4", "n >= 0"), "M.cfg": CONFIG };
  const result = await verify(endless, { timeout: "2s" });
  expect(result).toMatchObject({ status: "failed", verdict: "nothing" });
  expect(result.findings[0]?.message).toBe("was still running after 2s");
});

test("leaves no files behind", async () => {
  const dir = withModels(PROVED);
  await runCheck(dir, { extends: ["tla"] }, "verify");
  expect(readdirSync(dir).sort()).toEqual(["Proved.cfg", "Proved.tla", "sweep.config.json"]);
});
