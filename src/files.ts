import { execFileSync } from "node:child_process";
import { accessSync, constants, existsSync, readdirSync } from "node:fs";
import { delimiter, dirname, join, relative } from "node:path";
import picomatch from "picomatch";

const IGNORED = ["node_modules", "target", "dist", ".git", ".blood", ".venv"];

const walk = (dir: string, prefix = ""): string[] =>
  readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) => {
    if (IGNORED.includes(entry.name)) return [];
    const path = join(prefix, entry.name);
    if (entry.isDirectory()) return walk(dir, path);
    return entry.isFile() ? [path] : [];
  });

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
    return walk(dir).sort();
  }
};

export const matchFiles = (dir: string, patterns: readonly string[]): string[] => {
  const isMatch = picomatch([...patterns], { dot: true });
  return listFiles(dir).filter((file) => isMatch(file));
};

/** What `find` returns for the closest folder at or above `from` where it returns something. */
export const findUp = <T>(from: string, find: (dir: string) => T | undefined): T | undefined => {
  for (let dir = from; ; dir = dirname(dir)) {
    const found = find(dir);
    if (found !== undefined || dir === dirname(dir)) return found;
  }
};

/** The program that the shell would run for `name`. */
export const which = (name: string): string | undefined =>
  (process.env.PATH ?? "")
    .split(delimiter)
    .filter((dir) => dir !== "")
    .map((dir) => join(dir, name))
    .find((path) => {
      try {
        accessSync(path, constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });

/** Whether `path` is `parent` or something in it. */
export const isInside = (path: string, parent: string): boolean => {
  const fromParent = relative(parent, path);
  return fromParent !== ".." && !fromParent.startsWith("../");
};
