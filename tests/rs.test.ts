import { expect, test } from "bun:test";
import { parseClippy } from "../src/adapters/rs/clippy.ts";
import { hasTool, runChecks, sandbox } from "./sandbox.ts";

test.skipIf(!hasTool("cargo"))(
  "reports rustfmt, clippy and test failures",
  async () => {
    const [format, lint, tests] = await runChecks(sandbox("rs"), { extends: ["rs"] }, ["format", "lint", "test"]);
    expect(format).toMatchObject({ status: "failed", findings: [{ file: "src/lib.rs" }] });
    expect(lint).toMatchObject({
      status: "failed",
      findings: [{ file: "src/lib.rs", line: 1, rule: "clippy::needless_return" }],
    });
    expect(tests).toMatchObject({
      status: "failed",
      note: "2 tests",
      findings: [{ message: "test tests::breaks failed" }],
    });
    expect(tests?.findings[0]?.detail).toContain("two is not one");
  },
  60_000,
);

test("reports a problem once when the library and its tests both have it", () => {
  const span = { file_name: "src/lib.rs", line_start: 2, column_start: 21, is_primary: true };
  const message = { level: "error", message: "mismatched types", code: { code: "E0308" }, spans: [span], children: [] };
  const line = JSON.stringify({ reason: "compiler-message", message });
  expect(parseClippy(`${line}\n${line}\n{"reason":"build-finished","success":false}`)).toHaveLength(1);
});
