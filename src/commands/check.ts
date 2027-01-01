import { loadProject } from "../config/load.ts";
import type { CheckName } from "../finding.ts";
import { formatGithub } from "../reporters/github.ts";
import { formatJson } from "../reporters/json.ts";
import { formatText } from "../reporters/text.ts";
import { exitCode, fixTask, plan, type Result, runSetup, runTasks } from "../runner.ts";
import { selectPackages } from "./select.ts";

export const REPORTERS = { text: formatText, json: formatJson, github: formatGithub };

export interface RunOptions {
  cwd: string;
  config?: string;
  paths: string[];
  only?: CheckName[];
  reporter: keyof typeof REPORTERS;
  jobs?: number;
  isSetupSkipped: boolean;
}

export const check = async (options: RunOptions): Promise<number> => {
  const project = selectPackages(loadProject(options.cwd, options.config), options.cwd, options.paths);
  const tasks = plan(project, options.only);
  if (!options.isSetupSkipped) await runSetup(project);
  const results = await runTasks(tasks, options.jobs);
  process.stdout.write(REPORTERS[options.reporter](results));
  return exitCode(results);
};

export const fix = async (options: RunOptions): Promise<number> => {
  const project = selectPackages(loadProject(options.cwd, options.config), options.cwd, options.paths);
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
