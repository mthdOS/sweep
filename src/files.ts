import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const IGNORED = ["node_modules", "target", "dist", ".git", ".blood"];

/** Every file under `dir` that Git doesn't ignore, relative to `dir`. Outside Git, skips build output. */
export const listFiles = (dir: string): string[] => {
  try {
    const output = execFileSync("git", ["ls-files", "-coz", "--exclude-standard"], {
      cwd: dir,
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "ignore"],
    });
    // A deleted file stays in Git's index until the deletion is staged.
    return [...new Set(output.split("\0"))].filter((file) => file !== "" && existsSync(join(dir, file))).sort();
  } catch {
    return [...new Bun.Glob("**/*").scanSync({ cwd: dir, dot: true })]
      .filter((file) => !file.split("/").some((part) => IGNORED.includes(part)))
      .sort();
  }
};

export const matchFiles = (dir: string, patterns: readonly string[]): string[] => {
  const globs = patterns.map((pattern) => new Bun.Glob(pattern));
  return listFiles(dir).filter((file) => globs.some((glob) => glob.match(file)));
};

/** What `find` returns for the closest folder at or above `from` where it returns something. */
export const findUp = <T>(from: string, find: (dir: string) => T | undefined): T | undefined => {
  for (let dir = from; ; dir = dirname(dir)) {
    const found = find(dir);
    if (found !== undefined || dir === dirname(dir)) return found;
  }
};

/** Whether `path` is `parent` or something in it. */
export const isInside = (path: string, parent: string): boolean => {
  const fromParent = relative(parent, path);
  return fromParent !== ".." && !fromParent.startsWith("../");
};
