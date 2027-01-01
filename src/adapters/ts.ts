import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { findUp } from "../files.ts";
import { broken, type Finding, failed, judge, passed, skipped, tail, unformatted } from "../finding.ts";
import { type Adapter, type Check, localBin } from "./adapter.ts";
import { verifyModels } from "./tla.ts";

const format: Check = {
  tool: localBin("oxfmt"),
  run: async ({ run, settings }) => {
    const result = await run(["--list-different", ...settings.args, ...settings.paths]);
    // Status 1 is for unformatted files, and the ones above it are for a run that failed.
    if (result.code !== 0 && result.code !== 1) return broken(tail(result));
    return judge(result, (stdout) => unformatted(stdout.split("\n").filter((line) => line !== "")));
  },
  fix: ({ run, settings }) => run(["--write", ...settings.args, ...settings.paths]),
};

interface Diagnostic {
  message: string;
  code?: string;
  severity: string;
  help?: string;
  filename?: string;
  labels?: { span: { line?: number; column?: number } }[];
}

const parseOxlint = (stdout: string): Finding[] => {
  const { diagnostics } = JSON.parse(stdout.slice(stdout.indexOf("{"))) as { diagnostics: Diagnostic[] };
  return diagnostics.map(({ message, code, severity, help, filename, labels }) => ({
    message,
    severity: severity === "error" ? "error" : "warning",
    file: filename,
    line: labels?.[0]?.span.line,
    column: labels?.[0]?.span.column,
    rule: code,
    detail: help,
  }));
};

/** Oxlint skips only what Git ignores, and a repo may not ignore its dependencies. */
const IGNORE = ["--ignore-pattern", "node_modules"];

const lint: Check = {
  tool: localBin("oxlint"),
  run: async ({ run, settings }) =>
    judge(await run(["--format", "json", ...IGNORE, ...settings.args, ...settings.paths]), parseOxlint),
  fix: ({ run, settings }) => run(["--fix", ...IGNORE, ...settings.args, ...settings.paths]),
};

/** Reads `file(line,column): error TS1: message`, where a problem with the whole project has no file. */
const parseTsc = (stdout: string): Finding[] => {
  const findings: Finding[] = [];
  for (const line of stdout.split("\n")) {
    const match = /^(?:(.+)\((\d+),(\d+)\): )?error (TS\d+): (.*)$/.exec(line.trimEnd());
    const last = findings.at(-1);
    if (match) {
      const [, file, row, column, rule, message = ""] = match;
      const place = file === undefined ? {} : { file, line: Number(row), column: Number(column) };
      findings.push({ ...place, rule, message, severity: "error" });
    } else if (last && line.startsWith("  ")) {
      last.detail = last.detail === undefined ? line : `${last.detail}\n${line}`;
    }
  }
  return findings;
};

const types: Check = {
  tool: localBin("tsc", ["--version"], "typescript"),
  run: async ({ run, settings }) => judge(await run(["--noEmit", "--pretty", "false", ...settings.args]), parseTsc),
};

const LOCKFILES = [
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
  ["pnpm-lock.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
  ["package-lock.json", "npm"],
] as const;

/** The package manager whose lockfile is closest, or npm. */
const packageManager = (from: string): string =>
  findUp(from, (dir) => LOCKFILES.find(([file]) => existsSync(join(dir, file)))?.[1]) ?? "npm";

/** What `npm init` writes, which is not a test. */
const PLACEHOLDER = "no test specified";

const hasTestScript = (dir: string) => {
  const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { scripts?: Record<string, string> };
  const script = manifest.scripts?.test;
  return script !== undefined && !script.includes(PLACEHOLDER);
};

const test: Check = {
  tool: {
    name: "test script",
    versionArgs: ["--version"],
    install: "install the package manager that this repo's lockfile belongs to",
    find: (dir) => Bun.which(packageManager(dir)) ?? undefined,
  },
  run: async ({ dir, run, settings }) => {
    if (!hasTestScript(dir)) return skipped("package.json has no test script");
    // npm keeps arguments for itself unless they follow "--".
    const separator = packageManager(dir) === "npm" && settings.args.length > 0 ? ["--"] : [];
    const result = await run(["run", "test", ...separator, ...settings.args]);
    if (result.code === 0) return passed();
    return failed([{ message: "the test script failed", severity: "error", detail: tail(result, 40) }]);
  },
};

export const ts: Adapter = { format, lint, types, test, verify: verifyModels(["**/*.tla.ts", "**/*.tla"]) };
