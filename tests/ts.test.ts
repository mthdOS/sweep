import { expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fixTask, plan } from "../src/runner.ts";
import { loadProject } from "../src/config/load.ts";
import { runCheck, runChecks, sandbox } from "./sandbox.ts";

// Each test starts Node a few times.
setDefaultTimeout(30_000);

const format = { paths: ["src"] };

test("passes a package without problems", async () => {
  const results = await runChecks(sandbox("ts-pass"), { extends: ["ts"], checks: { format } }, [
    "format",
    "lint",
    "types",
    "test",
    "verify",
  ]);
  expect(results.map(({ check, status }) => [check, status])).toEqual([
    ["format", "passed"],
    ["lint", "passed"],
    ["types", "passed"],
    ["test", "passed"],
    ["verify", "passed"],
  ]);
});

test("reports each problem with its place", async () => {
  const config = { extends: ["ts" as const], checks: { format, lint: { args: ["--deny-warnings"] } } };
  const [formatting, lint, types, tests] = await runChecks(sandbox("ts-fail"), config, [
    "format",
    "lint",
    "types",
    "test",
  ]);
  expect(formatting).toMatchObject({
    status: "failed",
    findings: [{ file: "src/bad.ts", message: "is not formatted" }],
  });
  expect(lint).toMatchObject({
    status: "failed",
    findings: [{ file: "src/bad.ts", line: 1, rule: "eslint(no-debugger)" }],
  });
  expect(types).toMatchObject({ status: "failed", findings: [{ file: "src/bad.ts", line: 2, rule: "TS2322" }] });
  expect(tests?.findings[0]?.detail).toContain("it broke");
});

test("a tool that isn't installed is broken, not passed", async () => {
  const dir = sandbox("ts-pass");
  rmSync(join(dir, "../node_modules"));
  const result = await runCheck(dir, { extends: ["ts"] }, "lint");
  expect(result.status).toBe("broken");
  expect(result.note).toContain("oxlint is not installed");
});

test("fix formats the code", async () => {
  const dir = sandbox("ts-fail");
  for (const task of plan(loadProject(dir), ["format"])) await fixTask(task);
  expect(readFileSync(join(dir, "src/bad.ts"), "utf8")).toContain("export const name: string = 3;");
});
