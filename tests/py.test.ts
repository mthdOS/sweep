import { expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixTask, plan } from "../src/runner.ts";
import { loadProject } from "../src/config/load.ts";
import { hasTool, runCheck, runChecks, sandbox } from "./sandbox.ts";

setDefaultTimeout(60_000);

const hasPython = ["ruff", "mypy", "pytest"].every(hasTool);
const PROJECT = '[project]\nname = "fixture"\nversion = "0.0.0"\n\n[tool.pytest.ini_options]\npythonpath = ["."]\n';
const GOOD = "def double(n: int) -> int:\n    return n * 2\n";
const TEST =
  "from mod import double\n\n\nclass TestDouble:\n    def test_two(self) -> None:\n        assert double(2) == 4\n";

const project = (mod: string, tests = TEST) => {
  const dir = sandbox();
  for (const [name, text] of [
    ["pyproject.toml", PROJECT],
    ["mod.py", mod],
    ["test_mod.py", tests],
  ] as const)
    writeFileSync(join(dir, name), text);
  return dir;
};

test.skipIf(!hasPython)("passes a clean project", async () => {
  const results = await runChecks(project(GOOD), { extends: ["py"] }, ["format", "lint", "types", "test"]);
  expect(results.map(({ status }) => status)).toEqual(["passed", "passed", "passed", "passed"]);
  expect(results[3]?.note).toBe("1 tests");
});

test.skipIf(!hasPython)("reports each problem with its place", async () => {
  const dir = project('import os\ndef double(n: int) -> int:\n    return "x"\n');
  const [format, lint, types, tests] = await runChecks(dir, { extends: ["py"] }, ["format", "lint", "types", "test"]);
  expect(format).toMatchObject({ status: "failed", findings: [{ file: "mod.py", message: "is not formatted" }] });
  expect(lint?.status).toBe("failed");
  expect(lint?.findings).toContainEqual(expect.objectContaining({ file: "mod.py", line: 1, column: 8, rule: "F401" }));
  expect(types).toMatchObject({
    status: "failed",
    findings: [{ file: "mod.py", line: 3, column: 12, rule: "return-value" }],
  });
  expect(tests).toMatchObject({
    status: "failed",
    findings: [{ file: "test_mod.py", message: "test_mod.py::TestDouble::test_two failed" }],
  });
  expect(tests?.findings[0]?.detail).toContain("assert 'x' == 4");
});

test.skipIf(!hasPython)("tells a file that can't load from a project without tests", async () => {
  const broken = await runCheck(project(GOOD, "import missing_module\n"), { extends: ["py"] }, "test");
  expect(broken).toMatchObject({ status: "failed", findings: [{ message: "test_mod.py couldn't be loaded" }] });
  expect(broken.findings[0]?.detail).toContain("missing_module");
  expect((await runCheck(project(GOOD, ""), { extends: ["py"] }, "test")).status).toBe("skipped");
});

test.skipIf(!hasPython)("fixes formatting", async () => {
  const dir = project("def double(n: int) -> int: return n * 2\n");
  await runCheck(dir, { extends: ["py"] }, "format");
  for (const task of plan(loadProject(dir), ["format"])) expect((await fixTask(task)).status).toBe("passed");
  expect(readFileSync(join(dir, "mod.py"), "utf8")).toBe(GOOD);
});
