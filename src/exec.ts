import { spawn } from "node:child_process";

export interface ExecResult {
  /** The exit status, or null when a signal ended the command. */
  code: number | null;
  stdout: string;
  stderr: string;
  isTimedOut: boolean;
}

export interface ExecOptions {
  cwd: string;
  timeoutMs: number;
  env?: Record<string, string>;
}

export type Exec = (command: string, args: readonly string[], options: ExecOptions) => Promise<ExecResult>;

const running = new Set<number>();

/** Kills the command and everything it started, which share a process group. */
const killGroup = (pid: number) => {
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // It has already exited.
  }
};

/** Stops every running command. Call it before exiting early, because they outlive this process otherwise. */
export const killAll = () => {
  for (const pid of running) killGroup(pid);
};

/** Runs a command to its end. Rejects only when it can't be started. */
export const exec: Exec = (command, args, { cwd, timeoutMs, env }) =>
  new Promise((resolve, reject) => {
    const { FORCE_COLOR: _, ...inherited } = process.env;
    const child = spawn(command, args, {
      cwd,
      env: { ...inherited, NO_COLOR: "1", CARGO_TERM_COLOR: "never", ...env },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let isTimedOut = false;
    if (child.pid !== undefined) running.add(child.pid);
    const timer = setTimeout(() => {
      isTimedOut = true;
      if (child.pid !== undefined) killGroup(child.pid);
    }, timeoutMs);
    const finish = () => {
      clearTimeout(timer);
      if (child.pid !== undefined) running.delete(child.pid);
    };
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", (error) => {
      finish();
      reject(error);
    });
    child.on("close", (code) => {
      finish();
      resolve({
        code,
        stdout: Buffer.concat(stdout).toString(),
        stderr: Buffer.concat(stderr).toString(),
        isTimedOut,
      });
    });
  });
