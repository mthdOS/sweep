import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixTask, plan } from "../src/runner.ts";
import { loadProject } from "../src/config/load.ts";
import { runCheck, runChecks, sandbox } from "./sandbox.ts";

// Each test starts Node a few times.
setDefaultTimeout(30_000);

const format = { paths: ["src"] };

const BAD = "debugger;\nexport const   name: string = 3;\n";

/** The fixture with a file that every check but the tests complains about. */
const withBadFile = () => {
  const dir = sandbox("ts");
  writeFileSync(join(dir, "src/bad.ts"), BAD);
  return dir;
};

test("passes a package without problems", async () => {
  const results = await runChecks(sandbox("ts"), { extends: ["ts"], checks: { format } }, [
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
  const dir = withBadFile();
  writeFileSync(join(dir, "package.json"), '{ "scripts": { "test": "echo it broke && exit 1" } }');
  const config = { extends: ["ts" as const], checks: { format, lint: { args: ["--deny-warnings"] } } };
  const [formatting, lint, types, tests] = await runChecks(dir, config, ["format", "lint", "types", "test"]);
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

test("the repo's own tool wins over the one that came with sweep", async () => {
  const dir = sandbox("ts");
  rmSync(join(dir, "../node_modules"));
  expect((await runCheck(dir, { extends: ["ts"] }, "lint")).status).toBe("passed");
  mkdirSync(join(dir, "node_modules/.bin"), { recursive: true });
  writeFileSync(join(dir, "node_modules/.bin/oxlint"), "#!/bin/sh\necho the repo decides; exit 3\n", { mode: 0o755 });
  const result = await runCheck(dir, { extends: ["ts"] }, "lint");
  expect(JSON.stringify(result)).toContain("the repo decides");
});

test("fix formats the code", async () => {
  const dir = withBadFile();
  for (const task of plan(loadProject(dir), ["format"])) await fixTask(task);
  expect(readFileSync(join(dir, "src/bad.ts"), "utf8")).toContain("export const name: string = 3;");
});
