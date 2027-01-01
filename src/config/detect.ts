import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { AdapterName, PackageConfig } from "./schema.ts";
import { isInside, listFiles } from "../files.ts";

/** Drops the folders that a workspace above them already checks. */
const withoutMembers = (dirs: string[], isWorkspace: (dir: string) => boolean) => {
  const workspaces = dirs.filter(isWorkspace);
  return dirs.filter((dir) => !workspaces.some((workspace) => workspace !== dir && isInside(dir, workspace)));
};

/** Finds each package under `root` and its language from the files that define one. */
export const detect = (root: string): Record<string, PackageConfig> => {
  const files = listFiles(root);
  const having = (name: string) => files.filter((file) => file === name || file.endsWith(`/${name}`)).map(dirname);
  const typescript = new Set(having("tsconfig.json"));
  const bloodWorkspaces = having("workspace.blood");
  const textOf = (dir: string, name: string) => readFileSync(join(root, dir, name), "utf8");
  const found: [AdapterName, string[]][] = [
    ["ts", having("package.json").filter((dir) => typescript.has(dir))],
    ["rs", withoutMembers(having("Cargo.toml"), (dir) => /^\[workspace\b/m.test(textOf(dir, "Cargo.toml")))],
    [
      "py",
      withoutMembers(having("pyproject.toml"), (dir) =>
        /^\[tool\.uv\.workspace\]/m.test(textOf(dir, "pyproject.toml")),
      ),
    ],
    ["go", having("go.mod").filter((dir) => !dir.split("/").includes("testdata"))],
    [
      "blood",
      withoutMembers([...new Set([...bloodWorkspaces, ...having("package.blood")])], (dir) =>
        bloodWorkspaces.includes(dir),
      ),
    ],
  ];
  const packages: Record<string, AdapterName[]> = {};
  for (const [adapter, dirs] of found) for (const dir of dirs) (packages[dir] ??= []).push(adapter);
  return Object.fromEntries(
    Object.keys(packages)
      .sort()
      .map((path) => [path, { extends: packages[path] }]),
  );
};
