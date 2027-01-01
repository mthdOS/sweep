import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { failed, passed, skipped, tail } from "../../finding.ts";
import type { Check } from "../adapter.ts";

const LOCKFILES = [
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
  ["pnpm-lock.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
  ["package-lock.json", "npm"],
] as const;

/** The package manager whose lockfile is closest, or npm. */
export const packageManager = (from: string): string => {
  for (let dir = from; ; dir = dirname(dir)) {
    const lockfile = LOCKFILES.find(([file]) => existsSync(join(dir, file)));
    if (lockfile) return lockfile[1];
    if (dir === dirname(dir)) return "npm";
  }
};

/** What `npm init` writes, which is not a test. */
const PLACEHOLDER = "no test specified";

const hasTestScript = (dir: string) => {
  const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { scripts?: Record<string, string> };
  const script = manifest.scripts?.test;
  return script !== undefined && !script.includes(PLACEHOLDER);
};

export const test: Check = {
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
