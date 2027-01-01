import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { findUp } from "../files.ts";
import { broken, type Finding, failed, judge, passed, skipped, tail, unformatted } from "../finding.ts";
import { type Adapter, type Check, pathBin } from "./adapter.ts";

/** A program from the closest `.venv`, so that the repo decides its version, or else from the PATH. */
const venvBin = (name: string) => {
  const installed = pathBin(name, `add ${name} to the development dependencies`);
  const find = (from: string) =>
    findUp(from, (dir) => {
      const path = join(dir, ".venv/bin", name);
      return existsSync(path) ? path : undefined;
    }) ?? installed.find(from);
  return { ...installed, find };
};

const ruff = venvBin("ruff");

/** Reads `Would reformat: file`, and the report with a diff that newer versions write instead. */
const parseUnformatted = (stdout: string) =>
  [...stdout.matchAll(/^(?:Would reformat: (.+)|unformatted: .*\n *--> (.+?):\d+:\d+)$/gm)].map(
    ([, short, long]) => short ?? long ?? "",
  );

const format: Check = {
  tool: ruff,
  run: async ({ run, settings }) => {
    const result = await run(["format", "--check", ...settings.args, ...settings.paths]);
    // Status 1 is for unformatted files, and the ones above it are for a run that failed.
    if (result.code !== 0 && result.code !== 1) return broken(tail(result));
    return judge(result, (stdout) => unformatted(parseUnformatted(stdout)));
  },
  fix: ({ run, settings }) => run(["format", ...settings.args, ...settings.paths]),
};

interface RuffProblem {
  code: string | null;
  filename: string;
  location: { row: number; column: number };
  message: string;
}

const parseRuff = (dir: string, stdout: string): Finding[] =>
  (JSON.parse(stdout) as RuffProblem[]).map(({ code, filename, location, message }) => ({
    message,
    severity: "error",
    file: relative(dir, filename),
    line: location.row,
    column: location.column,
    rule: code ?? undefined,
  }));

const lint: Check = {
  tool: ruff,
  run: async ({ dir, run, settings }) =>
    judge(await run(["check", "--output-format", "json", ...settings.args, ...settings.paths]), (stdout) =>
      parseRuff(dir, stdout),
    ),
  fix: ({ run, settings }) => run(["check", "--fix", ...settings.args, ...settings.paths]),
};

interface MypyProblem {
  file: string;
  line: number;
  column: number;
  message: string;
  hint: string | null;
  code: string | null;
  severity: string;
}

const parseMypy = (stdout: string): Finding[] =>
  stdout
    .split("\n")
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line) as MypyProblem)
    .filter(({ severity }) => severity === "error")
    .map(({ file, line, column, message, hint, code }) => ({
      message,
      severity: "error",
      file,
      // Mypy counts columns from 0, and uses -1 for a problem with the whole file.
      line: line > 0 ? line : undefined,
      column: column >= 0 ? column + 1 : undefined,
      rule: code ?? undefined,
      detail: hint ?? undefined,
    }));

const types: Check = {
  tool: venvBin("mypy"),
  run: async ({ run, settings }) => {
    const args = ["--output", "json", ...settings.args];
    const result = await run(args);
    // The repo's config can name the files to check. When it doesn't, mypy asks for them.
    const isUntargeted = result.stderr.includes("Missing target");
    return judge(isUntargeted ? await run([...args, "."]) : result, parseMypy);
  },
};

/** Reads the summary's `FAILED file::test - message`, and the part of the report about each. */
const parsePytest = (stdout: string): Finding[] => {
  const sections = stdout.split(/^_{3,} (?=.* _{3,}$)/m).slice(1);
  return [...stdout.matchAll(/^(?:FAILED|ERROR) ((.+?\.py)(?:::(.+?))?)(?: - (.*))?$/gm)].map(
    ([, id = "", file, name, message]) => {
      // The report names a test in a class with dots.
      const title = name?.replaceAll("::", ".") ?? file ?? "";
      const section = sections.find((text) => text.split("\n")[0]?.replace(/ _+$/, "").endsWith(title));
      const detail = section
        ?.split("\n")
        .slice(1)
        .join("\n")
        .split(/^={3,} /m)[0]
        ?.trimEnd();
      return {
        message: name ? `${id} failed` : `${id} couldn't be loaded`,
        severity: "error",
        file,
        detail: detail ?? message,
      };
    },
  );
};

const test: Check = {
  tool: venvBin("pytest"),
  run: async ({ run, settings }) => {
    const result = await run(["-rfE", "--tb=short", "--color=no", ...settings.args]);
    if (result.code === 5) return skipped("pytest found no tests");
    const count = /(\d+) passed/.exec(result.stdout.trimEnd().split("\n").at(-1) ?? "")?.[1];
    if (result.code === 0) return passed(`${count ?? 0} tests`);
    const findings = parsePytest(result.stdout);
    return findings.length > 0 ? failed(findings) : broken(tail(result));
  },
};

export const py: Adapter = { format, lint, types, test };
