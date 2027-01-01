#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { check, fix, REPORTERS, type RunOptions } from "./commands/check.ts";
import { doctor } from "./commands/doctor.ts";
import { init } from "./commands/init.ts";
import { ConfigError } from "./config/load.ts";
import { killAll } from "./exec.ts";
import { CHECKS, type CheckName } from "./finding.ts";
import { VERSION } from "./version.ts";

const HELP = `sweep ${VERSION}

Usage: sweep <command> [options] [path...]

Commands:
  check     Run every check (format, lint, types, test, verify)
  fix       Fix lint and formatting problems
  init      Write sweep.config.json from what this repo contains
  doctor    Show the tool behind each check, and what is missing

Options:
  --only <checks>      Only these checks, such as lint,types
  --reporter <name>    text, json or github (default: text)
  --config <path>      Use this config instead of the closest sweep.config.json
  --jobs <n>           How many packages to check at once
  --no-setup           Skip the config's setup commands
  -v, --version
  -h, --help

Exit status: 0 when everything passed, 1 when a check found a problem,
2 when sweep or one of its tools couldn't run.
`;

const parseOnly = (value: string | undefined): CheckName[] | undefined =>
  value?.split(",").map((name) => {
    const known = CHECKS.find((check) => check === name.trim());
    if (!known) throw new ConfigError(`--only: ${name} is not one of ${CHECKS.join(", ")}`);
    return known;
  });

const parseReporter = (value: string): RunOptions["reporter"] => {
  if (!Object.hasOwn(REPORTERS, value)) {
    throw new ConfigError(`--reporter: ${value} is not one of ${Object.keys(REPORTERS).join(", ")}`);
  }
  return value as RunOptions["reporter"];
};

const parseJobs = (value: string | undefined) => {
  if (value === undefined) return undefined;
  if (!/^[1-9]\d*$/.test(value)) throw new ConfigError("--jobs must be a number above 0");
  return Number(value);
};

const parseCommand = (args: string[]) => {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: {
        only: { type: "string" },
        reporter: { type: "string", default: "text" },
        config: { type: "string" },
        jobs: { type: "string" },
        "no-setup": { type: "boolean", default: false },
        version: { type: "boolean", short: "v", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
  } catch (error) {
    throw new ConfigError((error as Error).message);
  }
};

const main = async (args: string[]): Promise<number> => {
  const { values, positionals } = parseCommand(args);
  const [command, ...paths] = positionals;
  if (values.version) {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (values.help || command === undefined) {
    process.stdout.write(HELP);
    return values.help ? 0 : 2;
  }
  const cwd = process.cwd();
  const options: RunOptions = {
    cwd,
    paths,
    config: values.config,
    only: parseOnly(values.only),
    reporter: parseReporter(values.reporter),
    jobs: parseJobs(values.jobs),
    isSetupSkipped: values["no-setup"],
  };
  switch (command) {
    case "check":
      return check(options);
    case "fix":
      return fix(options);
    case "init":
      return init(cwd);
    case "doctor":
      return doctor(cwd, values.config);
    default:
      throw new ConfigError(`unknown command: ${command} (see sweep --help)`);
  }
};

for (const [signal, status] of [
  ["SIGINT", 130],
  ["SIGTERM", 143],
] as const) {
  process.on(signal, () => {
    killAll();
    process.exit(status);
  });
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (error) {
  // A bug in sweep also ends with 2, because 1 would say that the code has a problem.
  const text = error instanceof ConfigError ? error.message : (error as Error).stack;
  process.stderr.write(`sweep: ${text}\n`);
  process.exitCode = 2;
}
