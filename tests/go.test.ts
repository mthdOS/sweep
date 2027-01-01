import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { hasTool, runCheck, runChecks, sandbox } from "./sandbox.ts";

setDefaultTimeout(60_000);

const GOOD = "package fixture\n\nfunc Double(n int) int { return n * 2 }\n";
const TEST = `package fixture

import "testing"

func TestDouble(t *testing.T) {
	t.Run("two", func(t *testing.T) {
		if Double(2) != 4 {
			t.Fatal("not 4")
		}
	})
}

func TestNothing(t *testing.T) {}
`;

const project = (files: Record<string, string>) => {
  const dir = sandbox();
  for (const [name, text] of Object.entries({ "go.mod": "module fixture\n\ngo 1.22\n", ...files })) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
};

test.skipIf(!hasTool("go"))("passes a clean module, and leaves out code that isn't its own", async () => {
  const dir = project({
    "double.go": GOOD,
    "double_test.go": TEST,
    "testdata/broken.go": "package (",
    "inner/go.mod": "module inner\n",
    "inner/bad.go": "package   inner\n",
  });
  const results = await runChecks(dir, { extends: ["go"] }, ["format", "lint", "test"]);
  expect(results.map(({ status }) => status)).toEqual(["passed", "passed", "passed"]);
  expect(results[2]?.note).toBe("2 tests");
});

test.skipIf(!hasTool("go"))("reports each problem with its place", async () => {
  const bad =
    'package fixture\n\nimport "fmt"\n\nfunc Double(n int) int {\n  fmt.Printf("%d\\n", "x")\n  return n\n}\n';
  const dir = project({ "double.go": bad, "double_test.go": TEST });
  const config = { extends: ["go" as const], checks: { test: { args: ["-vet=off"] } } };
  const [format, lint, tests] = await runChecks(dir, config, ["format", "lint", "test"]);
  expect(format).toMatchObject({ status: "failed", findings: [{ file: "double.go" }] });
  expect(lint).toMatchObject({ status: "failed", findings: [{ file: "double.go", line: 6 }] });
  expect(lint?.findings[0]?.message).toContain("wrong type string");
  expect(tests?.findings.map(({ message }) => message)).toEqual(["fixture TestDouble/two failed"]);
  expect(tests?.findings[0]?.detail).toContain("not 4");
});

test.skipIf(!hasTool("go"))("reports code that doesn't compile", async () => {
  const dir = project({
    "double.go": 'package fixture\n\nfunc Double(n int) int { return "x" }\n',
    "double_test.go": TEST,
  });
  for (const check of ["lint", "test"] as const) {
    const result = await runCheck(dir, { extends: ["go"] }, check);
    expect(result).toMatchObject({ status: "failed", findings: [{ file: "double.go", line: 3, column: 33 }] });
  }
});
