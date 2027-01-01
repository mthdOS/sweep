import { relative, resolve } from "node:path";
import { ConfigError, type Project } from "../config/load.ts";

/** Keeps the packages at or under `paths`, or the package that holds a path that is deeper. */
export const selectPackages = (project: Project, cwd: string, paths: readonly string[]): Project => {
  if (paths.length === 0) return project;
  const isInside = (child: string, parent: string) => {
    const path = relative(parent, child);
    return path !== ".." && !path.startsWith("../");
  };
  const selected = paths.flatMap((path) => {
    const target = resolve(cwd, path);
    const under = project.packages.filter(({ dir }) => isInside(dir, target));
    if (under.length > 0) return under;
    const holders = project.packages.filter(({ dir }) => isInside(target, dir));
    const closest = holders.sort((a, b) => b.dir.length - a.dir.length)[0];
    if (!closest) throw new ConfigError(`no package holds ${path}`);
    return [closest];
  });
  return { ...project, packages: project.packages.filter((pkg) => selected.includes(pkg)) };
};
