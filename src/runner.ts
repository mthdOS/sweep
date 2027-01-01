import { availableParallelism } from "node:os";
import { join } from "node:path";
import type { Adapter, Check, CheckContext } from "./adapters/adapter.ts";
import { blood } from "./adapters/blood.ts";
import { go } from "./adapters/go.ts";
import { py } from "./adapters/py.ts";
import { rs } from "./adapters/rs.ts";
import { tla } from "./adapters/tla.ts";
import { ts } from "./adapters/ts.ts";
import { type CheckSettings, ConfigError, type Package, type Project } from "./config/load.ts";
import type { AdapterName } from "./config/schema.ts";
import { exec } from "./exec.ts";
import { broken, CHECKS, type CheckName, failed, type Outcome, passed, skipped, tail } from "./finding.ts";

const adapters: Record<AdapterName, Adapter> = { ts, rs, py, go, blood, tla };

const TIMEOUT_MS = 10 * 60_000;

/** One check of one package with one tool. */
interface Task {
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

const runShell = (command: string, cwd: string, timeoutMs = TIMEOUT_MS) =>
  exec("sh", ["-c", command], { cwd, timeoutMs });

const afterTimeout = (ms: number) => broken(`was still running after ${ms / 1000}s`);

/** Runs the repo's own command, whose exit status is all that is known about it. */
const runCommand = async (command: string, { package: { dir }, settings, check }: Task): Promise<Outcome> => {
  const result = await runShell(command, dir, settings.timeoutMs);
  if (result.isTimedOut) return afterTimeout(settings.timeoutMs ?? TIMEOUT_MS);
  // The shell exits with 126 or 127 when it can't run the command.
  if (result.code === 126 || result.code === 127) return broken(tail(result));
  if (result.code === 0) return passed(check === "verify" ? "the command doesn't say what it verified" : undefined);
  return failed([{ message: "the command failed", severity: "error", detail: tail(result, 40) }]);
};

/** Finds the check's tool and hands it to `use`, whose outcome doesn't count when the tool ran out of time. */
const withTool = async (
  { package: { dir }, settings }: Task,
  { tool: { name, install, find } }: Check,
  use: (context: CheckContext) => Promise<Outcome>,
): Promise<Outcome> => {
  const tool = find(dir);
  if (tool === undefined) return broken(`${name} is not installed: ${install}`);
  const timeoutMs = settings.timeoutMs ?? TIMEOUT_MS;
  let timedOutAfter: number | undefined;
  const outcome = await use({
    dir,
    tool,
    settings,
    run: async (args, limit = timeoutMs) => {
      const result = await exec(tool, args, { cwd: dir, timeoutMs: limit });
      if (result.isTimedOut) timedOutAfter = limit;
      return result;
    },
    runOther: (command, args) => exec(command, args, { cwd: dir, timeoutMs }),
  });
  // A model that runs out of time has a finding of its own, and other tools leave partial output.
  return timedOutAfter !== undefined && outcome.verdict === undefined ? afterTimeout(timedOutAfter) : outcome;
};

/** Does the work of a task, and adds what the task says about it. */
const perform = async (task: Task, work: () => Promise<Outcome>): Promise<Result> => {
  const start = performance.now();
  const outcome = await work().catch((error: Error) => broken(`${task.toolName} couldn't run: ${error.message}`));
  return {
    ...outcome,
    findings: outcome.findings.map((finding) =>
      finding.file === undefined ? finding : { ...finding, file: join(task.package.path, finding.file) },
    ),
    package: task.package.path,
    check: task.check,
    tool: task.toolName,
    level: task.settings.level === "warn" ? "warn" : "error",
    durationMs: Math.round(performance.now() - start),
  };
};

const runTask = (task: Task): Promise<Result> =>
  perform(task, async () => {
    const { adapterCheck: check, settings } = task;
    return check ? withTool(task, check, check.run) : runCommand(settings.run ?? "", task);
  });

/** Fixes what the tool can fix. Run one at a time, because two tools may edit the same file. */
export const fixTask = (task: Task): Promise<Result> =>
  perform(task, async () => {
    const { adapterCheck: check, settings } = task;
    if (!check) return settings.fix === undefined ? skipped("has no `fix` command") : runCommand(settings.fix, task);
    const { fix } = check;
    if (!fix) return skipped("nothing to fix");
    return withTool(task, check, async (context) => {
      const result = await fix(context);
      if (result.code === 0) return passed();
      return failed([{ message: "some problems are left", severity: "error", detail: tail(result) }]);
    });
  });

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
    const result = await runShell(command, root);
    if (result.code !== 0) throw new ConfigError(`setup failed: ${command}\n${tail(result, 40)}`);
  }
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
