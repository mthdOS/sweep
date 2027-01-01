import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SweepConfig } from "../src/config/schema.ts";
import { tempDir } from "./sandbox.ts";

/** The compiled binary when SWEEP_BIN names one, else the source. */
const COMMAND = process.env.SWEEP_BIN ? [process.env.SWEEP_BIN] : ["bun", join(import.meta.dir, "../src/cli.ts")];

const sweep = (cwd: string, ...args: string[]) => {
  const { exitCode, stdout, stderr } = Bun.spawnSync([...COMMAND, ...args], { cwd });
  return { exitCode, stdout: stdout.toString(), stderr: stderr.toString() };
};

const repo = (checks: SweepConfig["checks"], setup?: string[]) => {
  const dir = tempDir();
  const config: SweepConfig = { setup, packages: { ".": { checks } } };
  writeFileSync(join(dir, "sweep.config.json"), JSON.stringify(config));
  return dir;
};

test.each([
  ["passed", { lint: { run: "true" } }, 0],
  ["found a problem", { lint: { run: "false" } }, 1],
  ["found a problem that only warns", { lint: { level: "warn" as const, run: "false" } }, 0],
  ["couldn't run", { lint: { run: "no-such-command" } }, 2],
  ["couldn't run, next to one that failed", { lint: { run: "no-such-command" }, test: { run: "false" } }, 2],
  ["ran out of time", { lint: { run: "sleep 30", timeout: "1s" } }, 2],
  ["is off", { lint: { level: "off" as const, run: "false" } }, 0],
])("exits for a check that %s", (_, checks, exitCode) => {
  expect(sweep(repo(checks), "check").exitCode).toBe(exitCode);
});

test("runs setup first, and stops when it fails", () => {
  const checks = { lint: { run: "test -f made" } };
  expect(sweep(repo(checks, ["touch made"]), "check").exitCode).toBe(0);
  expect(sweep(repo(checks, ["touch made"]), "check", "--no-setup").exitCode).toBe(1);
  const failed = sweep(repo(checks, ["echo no compiler; exit 3"]), "check");
  expect(failed.exitCode).toBe(2);
  expect(failed.stderr).toContain("no compiler");
});

test("bad usage exits with 2 and says why", () => {
  const dir = repo({});
  for (const [args, message] of [
    [["check", "--only", "speed"], "speed is not one of"],
    [["check", "--reporter", "toString"], "toString is not one of"],
    [["check", "--jobs", "0"], "--jobs must be"],
    [["check", "--wat"], "--wat"],
    [["dance"], "unknown command: dance"],
  ] as const) {
    const { exitCode, stderr } = sweep(dir, ...args);
    expect(exitCode).toBe(2);
    expect(stderr).toContain(message);
  }
});

test("prints JSON, and GitHub annotations with one line each", () => {
  const dir = repo({ lint: { run: "echo 100% bad; echo twice; false" } });
  const report = JSON.parse(sweep(dir, "check", "--reporter", "json").stdout);
  expect(report).toMatchObject({ exitCode: 1, results: [{ check: "lint", status: "failed" }] });
  const { stdout } = sweep(dir, "check", "--reporter", "github");
  expect(stdout).toContain("::error title=lint in .::the command failed%0A100%25 bad%0Atwice\n");
});

const MODEL = `let isOn = false;
export const toggle = () => { isOn = !isOn; };
export const isBoolean = () => isOn === true || isOn === false;
`;

test("brings the TypeScript tools from npm, and the binary says which are missing", () => {
  const dir = tempDir();
  writeFileSync(join(dir, "sweep.config.json"), JSON.stringify({ packages: { ".": { extends: ["ts"] } } }));
  writeFileSync(join(dir, "package.json"), '{ "name": "bare" }\n');
  writeFileSync(join(dir, "tsconfig.json"), '{ "compilerOptions": { "strict": true } }\n');
  writeFileSync(join(dir, "index.ts"), "export const one: number = 1;\n");
  writeFileSync(join(dir, "one.tla.ts"), MODEL);
  const { exitCode, stdout } = sweep(dir, "check", "--only", "lint,types,verify");
  if (process.env.SWEEP_BIN?.endsWith("/dist/sweep")) {
    expect(exitCode).toBe(2);
    expect(stdout).toContain("oxlint is not installed");
  } else {
    expect(stdout).toContain("3 passed, 0 failed");
    expect(stdout).toContain("1 model");
  }
}, 60_000);

test("fix runs the repo's own fix command", () => {
  const dir = repo({ lint: { run: "test -f fixed", fix: "touch fixed" } });
  expect(sweep(dir, "fix").exitCode).toBe(0);
  expect(sweep(dir, "check").exitCode).toBe(0);
});

test("init writes a config that check accepts, and keeps one that is there", () => {
  const dir = tempDir();
  expect(sweep(dir, "init").exitCode).toBe(2);
  mkdirSync(join(dir, "web"));
  writeFileSync(join(dir, "web/package.json"), "{}");
  writeFileSync(join(dir, "web/tsconfig.json"), "{}");
  expect(sweep(dir, "init").stdout).toContain("web  ts");
  expect(readFileSync(join(dir, "sweep.config.json"), "utf8")).toContain('"extends": ["ts"]');
  expect(sweep(dir, "check", "--only", "test").stdout).toContain("package.json has no test script");
  expect(sweep(dir, "init").stderr).toContain("already exists");
});
