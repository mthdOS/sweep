import { availableParallelism } from "node:os";
import { join } from "node:path";
import type { Check } from "./adapters/adapter.ts";
import { adapters } from "./adapters/registry.ts";
import { type CheckSettings, ConfigError, type Package, type Project } from "./config/load.ts";
import { type Exec, exec } from "./exec.ts";
import { broken, CHECKS, type CheckName, failed, type Outcome, passed, skipped, tail } from "./finding.ts";

const TIMEOUT_MS = 10 * 60_000;

/** One check of one package with one tool. */
export interface Task {
  package: Package;
  check: CheckName;
  settings: CheckSettings;
  toolName: string;
  /** Missing when the config's own command replaces the built-in tool. */
  adapterCheck?: Check;
}

export interface Result extends Outcome {
  package: string;
  check: CheckName;
  tool: string;
  level: "warn" | "error";
  durationMs: number;
}

const planCheck = (pkg: Package, check: CheckName): Task[] => {
  const settings = pkg.checks[check];
  if (settings.level === "off") return [];
  if (settings.run !== undefined) return [{ package: pkg, check, settings, toolName: settings.run }];
  const supported = pkg.adapters.flatMap((name) => adapters[name][check] ?? []);
  if (supported.length === 0 && settings.isOwn) {
    const languages = pkg.adapters.join(", ") || "a package without `extends`";
    throw new ConfigError(
      `packages.${pkg.path}.checks.${check}: sweep has no ${check} check for ${languages}; set \`run\` to a command, or turn it off`,
    );
  }
  return supported
    .filter(({ hasWork }) => settings.isAsked || !hasWork || hasWork(pkg.dir, settings))
    .map((adapterCheck) => ({ package: pkg, check, settings, toolName: adapterCheck.tool.name, adapterCheck }));
};

export const plan = (project: Project, only: readonly CheckName[] = CHECKS): Task[] =>
  project.packages.flatMap((pkg) => CHECKS.filter((check) => only.includes(check)).flatMap((c) => planCheck(pkg, c)));

/** Runs the repo's own command, whose exit status is all that is known about it. */
const runCommand = async ({ package: { dir }, settings, check }: Task, run: Exec): Promise<Outcome> => {
  const timeoutMs = settings.timeoutMs ?? TIMEOUT_MS;
  const result = await run("sh", ["-c", settings.run ?? ""], { cwd: dir, timeoutMs });
  if (result.isTimedOut) return broken(`was still running after ${timeoutMs / 1000}s`);
  // The shell exits with 126 or 127 when it can't run the command.
  if (result.code === 126 || result.code === 127) return broken(tail(result));
  if (result.code === 0) return passed(check === "verify" ? "the command doesn't say what it verified" : undefined);
  return failed([{ message: "the command failed", severity: "error", detail: tail(result, 40) }]);
};

const contextFor = ({ package: { dir }, settings }: Task, tool: string, run: Exec) => {
  const timeoutMs = settings.timeoutMs ?? TIMEOUT_MS;
  let timedOutAfter: number | undefined;
  return {
    wasTimedOut: () => timedOutAfter,
    context: {
      dir,
      tool,
      settings,
      run: async (args: readonly string[], limit = timeoutMs) => {
        const result = await run(tool, args, { cwd: dir, timeoutMs: limit });
        if (result.isTimedOut) timedOutAfter = limit;
        return result;
      },
      runOther: (command: string, args: readonly string[]) => run(command, args, { cwd: dir, timeoutMs }),
    },
  };
};

const runAdapter = async (task: Task, check: Check, run: Exec): Promise<Outcome> => {
  const tool = check.tool.find(task.package.dir);
  if (tool === undefined) return broken(`${check.tool.name} is not installed: ${check.tool.install}`);
  const { context, wasTimedOut } = contextFor(task, tool, run);
  const outcome = await check.run(context);
  const limit = wasTimedOut();
  // A model that runs out of time has a finding of its own, and other tools leave partial output.
  if (limit !== undefined && outcome.verdict === undefined) return broken(`was still running after ${limit / 1000}s`);
  return outcome;
};

const fromRoot = (pkg: Package, outcome: Outcome): Outcome => ({
  ...outcome,
  findings: outcome.findings.map((finding) =>
    finding.file === undefined ? finding : { ...finding, file: join(pkg.path, finding.file) },
  ),
});

export const runTask = async (task: Task, run: Exec = exec): Promise<Result> => {
  const start = performance.now();
  let outcome: Outcome;
  try {
    outcome = task.adapterCheck ? await runAdapter(task, task.adapterCheck, run) : await runCommand(task, run);
  } catch (error) {
    outcome = broken(`${task.toolName} couldn't run: ${(error as Error).message}`);
  }
  return {
    ...fromRoot(task.package, outcome),
    package: task.package.path,
    check: task.check,
    tool: task.toolName,
    level: task.settings.level === "warn" ? "warn" : "error",
    durationMs: Math.round(performance.now() - start),
  };
};

const eachInParallel = async <T>(items: readonly T[], limit: number, visit: (item: T) => Promise<void>) => {
  const queue = items.values();
  const work = async () => {
    for (const item of queue) await visit(item);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, work));
};

/** Tests and models have time limits of their own, so they get the machine to themselves. */
const isHeavy = ({ check }: Task) => check === "test" || check === "verify";

/**
 * Runs every task and returns the results in the order of `tasks`. `jobs` packages run at once, each with one
 * check at a time: two `blood` commands in one package stop each other, and two `cargo` ones wait for a lock.
 */
export const runTasks = async (tasks: readonly Task[], jobs = availableParallelism()): Promise<Result[]> => {
  const results = new Map<Task, Result>();
  const runAll = async (batch: readonly Task[]) => {
    for (const task of batch) results.set(task, await runTask(task));
  };
  const quick = Map.groupBy(
    tasks.filter((task) => !isHeavy(task)),
    (task) => task.package,
  );
  await eachInParallel([...quick.values()], jobs, runAll);
  await runAll(tasks.filter(isHeavy));
  return tasks.flatMap((task) => results.get(task) ?? []);
};

/** Runs the config's setup commands in order, and throws at the first that fails. */
export const runSetup = async ({ root, setup }: Project) => {
  for (const command of setup) {
    const result = await exec("sh", ["-c", command], { cwd: root, timeoutMs: TIMEOUT_MS });
    if (result.code !== 0) throw new ConfigError(`setup failed: ${command}\n${tail(result, 40)}`);
  }
};

/** Fixes what the tools can fix. Runs one at a time, because two tools may edit the same file. */
export const fixTask = async (task: Task): Promise<Result> => {
  const { adapterCheck, package: pkg, settings } = task;
  const start = performance.now();
  const attempt = async (): Promise<Outcome> => {
    let result: Awaited<ReturnType<Exec>>;
    if (adapterCheck) {
      if (!adapterCheck.fix) return skipped("nothing to fix");
      const tool = adapterCheck.tool.find(pkg.dir);
      if (tool === undefined) return broken(`${adapterCheck.tool.name} is not installed: ${adapterCheck.tool.install}`);
      result = await adapterCheck.fix(contextFor(task, tool, exec).context);
    } else {
      if (settings.fix === undefined) return skipped("has no `fix` command");
      result = await exec("sh", ["-c", settings.fix], { cwd: pkg.dir, timeoutMs: settings.timeoutMs ?? TIMEOUT_MS });
    }
    if (result.code === 0) return passed();
    return failed([{ message: "some problems are left", severity: "error", detail: tail(result) }]);
  };
  const outcome = await attempt().catch((error: Error) => broken(`${task.toolName} couldn't run: ${error.message}`));
  return {
    ...outcome,
    package: pkg.path,
    check: task.check,
    tool: task.toolName,
    level: settings.level === "warn" ? "warn" : "error",
    durationMs: Math.round(performance.now() - start),
  };
};

/**
 * 0 when every check at level error passed, 1 when one found a problem, and 2 when one couldn't run.
 * 2 wins, because the run doesn't say whether the code is fine.
 */
export const exitCode = (results: readonly Result[]): 0 | 1 | 2 => {
  const statuses = results.filter(({ level }) => level === "error").map(({ status }) => status);
  if (statuses.includes("broken")) return 2;
  return statuses.includes("failed") ? 1 : 0;
};
