import { beforeAll, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseReport } from "../src/adapters/blood/check.ts";
import { classify } from "../src/adapters/blood/verify.ts";
import { exec } from "../src/exec.ts";
import { tail } from "../src/finding.ts";
import { hasTool, runCheck, runChecks, sandbox } from "./sandbox.ts";

const withBlood = test.skipIf(!hasTool("blood"));

/** Blood keeps downloaded packages in one cache, so fetching for one copy of the fixture serves them all. */
beforeAll(async () => {
  if (!hasTool("blood")) return;
  const result = await exec("blood", ["pkg", "fetch"], { cwd: sandbox("blood"), timeoutMs: 60_000 });
  if (result.code !== 0) throw new Error(`blood pkg fetch failed: ${tail(result)}`);
}, 60_000);

const edit = (path: string, from: string, to: string) =>
  writeFileSync(path, readFileSync(path, "utf8").replace(from, to));

withBlood(
  "proves a model, and shows how a broken one fails",
  async () => {
    const dir = sandbox("blood");
    const results = await runChecks(dir, { extends: ["blood"] }, ["lint", "types", "test", "verify"]);
    expect(results.map(({ status }) => status)).toEqual(["passed", "passed", "passed", "passed"]);
    expect(results[3]?.verdict).toBe("proved");

    edit(join(dir, "lock_tests.blood"), "limit: 1", "limit: 2");
    const broken = await runCheck(dir, { extends: ["blood"] }, "verify");
    expect(broken).toMatchObject({ status: "failed", verdict: "violated" });
    expect(broken.findings[0]?.detail).toContain("two_holders");
  },
  60_000,
);

withBlood(
  "reports code that doesn't compile",
  async () => {
    const dir = sandbox("blood");
    writeFileSync(join(dir, "bad.blood"), "namespace fixture.bad\n\npub fn bad(x: u64) -> str { x }\n");
    const result = await runCheck(dir, { extends: ["blood"] }, "types");
    expect(result).toMatchObject({
      status: "failed",
      findings: [{ file: "bad.blood", line: 3, column: 29, rule: "type_mismatch" }],
    });
  },
  60_000,
);

withBlood("asking to verify a package without models fails", async () => {
  const dir = sandbox("blood");
  const checks = { verify: { level: "error" as const, include: ["nothing/*.blood"] } };
  const result = await runCheck(dir, { extends: ["blood"], checks }, "verify");
  expect(result).toMatchObject({ status: "failed", verdict: "nothing" });
});

test("reads lint warnings and advice", () => {
  const finding = { def_name: "foo.a", span: { file: "foo.blood", line: 9, col: 1 }, message: "m", suggestion: null };
  const findings = [
    { ...finding, rule: "lex_stutter_error", severity: "warning" },
    { ...finding, rule: "banned_knob_name", severity: "advice" },
  ];
  expect(parseReport(JSON.stringify({ count: 2, findings })).map(({ severity }) => severity)).toEqual([
    "error",
    "warning",
  ]);
});

test("says proved only for a file whose every driver covers all states", () => {
  expect(classify("let _ = sp.explore(.{})")).toBe("proved");
  expect(classify("sp.explore(.{})\nsp.campaign(.{})")).toBe("bounded");
  expect(classify("let r = sp.try_explore(.{})")).toBe("bounded");
  expect(classify("verify.property(seed: 1)")).toBe("bounded");
  expect(classify("// sp.explore(.{})")).toBe("bounded");
});
