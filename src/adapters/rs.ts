import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { type Finding, failed, judge, passed, tail, unformatted } from "../finding.ts";
import { type Adapter, type Check, pathBin } from "./adapter.ts";

const cargo = pathBin("cargo", "install Rust from https://rustup.rs");

/** Keeps Cargo from changing a lockfile that is there. */
const locked = (dir: string) => (existsSync(join(dir, "Cargo.lock")) ? ["--locked"] : []);

const format: Check = {
  tool: cargo,
  run: async ({ dir, run, settings }) => {
    const result = await run(["fmt", "--all", "--check", "--", "-l", ...settings.args]);
    const toFiles = (stdout: string) => new Set(stdout.split("\n").filter((line) => line.startsWith("/")));
    return judge(result, (stdout) => unformatted([...toFiles(stdout)].map((file) => relative(dir, file))));
  },
  fix: ({ run, settings }) => run(["fmt", "--all", "--", ...settings.args]),
};

interface CargoMessage {
  reason: string;
  message?: {
    level: string;
    message: string;
    code: { code: string } | null;
    spans: { file_name: string; line_start: number; column_start: number; is_primary: boolean }[];
    children: { level: string; message: string }[];
  };
}

/** Reads Cargo's JSON lines. The library and its tests compile separately, so most problems come twice. */
export const parseClippy = (stdout: string): Finding[] => {
  const findings = new Map<string, Finding>();
  for (const line of stdout.split("\n")) {
    if (!line.startsWith("{")) continue;
    const { reason, message } = JSON.parse(line) as CargoMessage;
    if (reason !== "compiler-message" || !message) continue;
    const isSummary = message.spans.length === 0 && /^aborting due to|^\d+ warnings? emitted/.test(message.message);
    if (isSummary || (message.level !== "error" && message.level !== "warning")) continue;
    const span = message.spans.find(({ is_primary }) => is_primary);
    const finding: Finding = {
      message: message.message,
      severity: message.level,
      file: span?.file_name,
      line: span?.line_start,
      column: span?.column_start,
      rule: message.code?.code,
      detail: message.children.find(({ level }) => level === "help")?.message,
    };
    findings.set(JSON.stringify([finding.file, finding.line, finding.column, finding.rule, finding.message]), finding);
  }
  return [...findings.values()];
};

const buildArgs = (dir: string, extra: readonly string[]) => ["--workspace", "--all-targets", ...locked(dir), ...extra];

const lint: Check = {
  tool: cargo,
  run: async ({ dir, run, settings }) => {
    const result = await run([
      "clippy",
      "--message-format=json",
      ...buildArgs(dir, settings.args),
      "--",
      "-D",
      "warnings",
    ]);
    return judge(result, parseClippy);
  },
  fix: ({ dir, run, settings }) =>
    run(["clippy", "--fix", "--allow-dirty", "--allow-staged", ...buildArgs(dir, settings.args)]),
};

const parseCargoTest = (stdout: string): { ran: number; findings: Finding[] } => {
  const findings: Finding[] = [];
  let ran = 0;
  for (const line of stdout.split("\n")) {
    const match = /^test (.+) \.\.\. (ok|FAILED)$/.exec(line.trimEnd());
    if (!match) continue;
    ran++;
    if (match[2] === "ok") continue;
    const name = match[1] ?? "";
    const start = stdout.indexOf(`---- ${name} stdout ----\n`);
    const output = start < 0 ? undefined : stdout.slice(start).split(/\n\n(?:----|failures:)/)[0];
    const detail = output?.split("\n").slice(1).join("\n").trim();
    findings.push({ message: `test ${name} failed`, severity: "error", detail });
  }
  return { ran, findings };
};

const test: Check = {
  tool: cargo,
  run: async ({ dir, run, settings }) => {
    const result = await run(["test", "--workspace", "--no-fail-fast", ...locked(dir), ...settings.args]);
    const { ran, findings } = parseCargoTest(result.stdout);
    if (result.code === 0) return passed(`${ran} tests`);
    if (findings.length > 0) return failed(findings, `${ran} tests`);
    return failed([{ message: "the tests didn't compile or run", severity: "error", detail: tail(result, 40) }]);
  },
};

/** Clippy type checks the code too, so there is no separate check for types. */
export const rs: Adapter = { format, lint, test };
