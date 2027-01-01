import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "./sandbox.ts";

const SCRIPT = join(import.meta.dir, "../install.sh");
const ARCHIVE = `sweep-${process.platform}-${process.arch}.tar.gz`;

/** Adds a release whose `sweep` is a shell script, in the folders that GitHub serves releases from. */
const publish = (releases: string, path: string, script: string, checksum?: string) => {
  const dir = join(releases, path);
  const source = tempDir();
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(source, "sweep"), `#!/bin/sh\n${script}\n`);
  chmodSync(join(source, "sweep"), 0o755);
  Bun.spawnSync(["tar", "-czf", join(dir, ARCHIVE), "-C", source, "sweep"]);
  const actual = new Bun.CryptoHasher("sha256").update(readFileSync(join(dir, ARCHIVE))).digest("hex");
  writeFileSync(join(dir, "SHA256SUMS"), `${checksum ?? actual}  ${ARCHIVE}\n`);
};

const install = (releases: string, home: string, ...args: string[]) => {
  const env = { ...process.env, HOME: home, SWEEP_RELEASES: `file://${releases}` };
  const { exitCode, stdout, stderr } = Bun.spawnSync(["sh", SCRIPT, "--bin", ...args], { env });
  return { exitCode, stdout: stdout.toString(), stderr: stderr.toString() };
};

test("installs the latest release, or the version asked for", () => {
  const [releases, home] = [tempDir(), tempDir()];
  publish(releases, "latest/download", "echo 2.0.0");
  publish(releases, "download/v1.0.0", "echo 1.0.0");
  expect(install(releases, home).stdout).toContain(`installed 2.0.0 -> ${home}/.local/bin/sweep`);
  const dir = join(home, "other");
  expect(install(releases, home, "--version", "1.0.0", "--dir", dir).exitCode).toBe(0);
  expect(Bun.spawnSync([join(dir, "sweep")]).stdout.toString()).toBe("1.0.0\n");
});

test.each([
  ["has the wrong checksum", "echo 2.0.0", "0".repeat(64), "doesn't match its checksum"],
  ["doesn't run here", "exit 1", undefined, "doesn't run on this machine"],
])("keeps the installed version when the new one %s", (_, script, checksum, message) => {
  const [releases, home] = [tempDir(), tempDir()];
  publish(releases, "download/v1.0.0", "echo 1.0.0");
  publish(releases, "latest/download", script, checksum);
  expect(install(releases, home, "--version", "1.0.0").exitCode).toBe(0);
  const result = install(releases, home);
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain(message);
  expect(Bun.spawnSync([join(home, ".local/bin/sweep")]).stdout.toString()).toBe("1.0.0\n");
});

test("says so when the version has no release", () => {
  const home = tempDir();
  const result = install(tempDir(), home, "--version", "9.9.9");
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain("couldn't download");
  expect(existsSync(join(home, ".local/bin/sweep"))).toBe(false);
});
