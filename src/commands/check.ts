import { resolve } from "node:path";
import { ConfigError, loadProject, type Project } from "../config/load.ts";
import { isInside } from "../files.ts";
import type { CheckName } from "../finding.ts";
import { REPORTERS } from "../report.ts";
import { exitCode, fixTask, plan, type Result, runSetup, runTasks } from "../runner.ts";

export interface RunOptions {
  cwd: string;
  config?: string;
  paths: string[];
  only?: CheckName[];
  reporter: keyof typeof REPORTERS;
  jobs?: number;
  isSetupSkipped: boolean;
}

/** Keeps the packages at or under `paths`, or the package that holds a path that is deeper. */
export const selectPackages = (project: Project, cwd: string, paths: readonly string[]): Project => {
  if (paths.length === 0) return project;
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

const load = ({ cwd, config, paths }: RunOptions) => selectPackages(loadProject(cwd, config), cwd, paths);

export const check = async (options: RunOptions): Promise<number> => {
  const project = load(options);
  const tasks = plan(project, options.only);
  if (!options.isSetupSkipped) await runSetup(project);
  const results = await runTasks(tasks, options.jobs);
  process.stdout.write(REPORTERS[options.reporter](results));
  return exitCode(results);
};

export const fix = async (options: RunOptions): Promise<number> => {
  const project = load(options);
  const canFix = (name: CheckName) => name === "lint" || name === "format";
  // Lint fixes come first, because they can leave code that needs formatting.
  const tasks = plan(project, (options.only ?? ["lint", "format"]).filter(canFix)).sort((a, b) =>
    b.check.localeCompare(a.check),
  );
  const results: Result[] = [];
  for (const task of tasks) results.push(await fixTask(task));
  process.stdout.write(REPORTERS[options.reporter](results));
  return exitCode(results);
};
