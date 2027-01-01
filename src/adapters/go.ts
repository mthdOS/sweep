import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { findUp, matchFiles } from "../files.ts";
import { broken, type Finding, failed, judge, passed, tail, unformatted } from "../finding.ts";
import { type Adapter, type Check, pathBin } from "./adapter.ts";

const goTool = pathBin("go", "install Go from https://go.dev/dl", ["version"]);

/** The module's own files. Like `go fmt`, this leaves out vendored code, test data and the modules inside it. */
const sources = (dir: string) =>
  matchFiles(dir, ["**/*.go"]).filter(
    (file) =>
      !/(^|\/)(vendor|testdata)\//.test(file) &&
      findUp(dirname(join(dir, file)), (folder) => (existsSync(join(folder, "go.mod")) ? folder : undefined)) === dir,
  );

const format: Check = {
  tool: goTool,
  hasWork: (dir) => sources(dir).length > 0,
  run: async ({ dir, runOther, settings }) => {
    const files = sources(dir);
    // Without a file, gofmt reads its input.
    if (files.length === 0) return passed("no Go files");
    const result = await runOther("gofmt", ["-l", ...settings.args, ...files]);
    if (result.code !== 0) return broken(tail(result));
    const found = result.stdout.split("\n").filter((line) => line !== "");
    return found.length > 0 ? failed(unformatted(found)) : passed();
  },
  fix: ({ dir, runOther, settings }) => runOther("gofmt", ["-w", ...settings.args, ...sources(dir)]),
};

/** Reads `file:line:column: message`, and reports a problem once when a package and its tests both have it. */
const parseGo = (text: string): Finding[] => {
  const findings = new Map<string, Finding>();
  for (const line of text.split("\n")) {
    const match = /^(?:vet: )?(?:\.\/)?(.+?\.go):(\d+)(?::(\d+))?: (.*)$/.exec(line.trimEnd());
    if (!match) continue;
    const [, file, row, column, message = ""] = match;
    const place = { file, line: Number(row), column: column === undefined ? undefined : Number(column) };
    findings.set(match[0].replace(/^vet: /, ""), { ...place, message, severity: "error" });
  }
  return [...findings.values()];
};

const lint: Check = {
  tool: goTool,
  run: async ({ run, settings }) => {
    const result = await run(["vet", ...settings.args, "./..."]);
    return judge(result, () => parseGo(result.stderr));
  },
};

interface TestEvent {
  Action: string;
  Package?: string;
  Test?: string;
  Output?: string;
}

const parseGoTest = (stdout: string): { ran: number; findings: Finding[]; output: string } => {
  const events = stdout
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as TestEvent);
  const outputOf = (isWanted: (event: TestEvent) => boolean) =>
    events.flatMap((event) => (isWanted(event) ? (event.Output ?? []) : [])).join("");
  const failures = events.filter(({ Action, Test }) => Action === "fail" && Test !== undefined);
  const tests = failures
    // A test fails with its subtests, and only they say why.
    .filter(({ Package, Test }) => !failures.some((f) => f.Package === Package && f.Test?.startsWith(`${Test}/`)))
    .map(({ Package, Test }): Finding => {
      const output = outputOf((event) => event.Package === Package && event.Test === Test);
      const detail = output.replace(/^(=== |\s*--- ).*\n/gm, "").trimEnd();
      return { message: `${Package} ${Test} failed`, severity: "error", detail };
    });
  return {
    ran: events.filter(({ Action, Test }) => Action === "run" && Test !== undefined && !Test.includes("/")).length,
    findings: [...parseGo(outputOf(({ Action }) => Action === "build-output")), ...tests],
    output: outputOf(() => true),
  };
};

const test: Check = {
  tool: goTool,
  run: async ({ run, settings }) => {
    const result = await run(["test", "-json", ...settings.args, "./..."]);
    const { ran, findings, output } = parseGoTest(result.stdout);
    if (result.code === 0) return passed(`${ran} tests`);
    if (findings.length > 0) return failed(findings, `${ran} tests`);
    const detail = tail({ ...result, stdout: output }, 40);
    return failed([{ message: "the tests didn't compile or run", severity: "error", detail }]);
  },
};

/** `go vet` type checks the code and its tests too, so there is no separate check for types. */
export const go: Adapter = { format, lint, test };
