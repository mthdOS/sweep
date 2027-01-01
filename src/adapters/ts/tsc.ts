import { broken, type Finding, failed, passed, tail } from "../../finding.ts";
import { type Check, localBin } from "../adapter.ts";

/** Reads `file(line,column): error TS1: message`, where a problem with the whole project has no file. */
export const parseTsc = (stdout: string): Finding[] => {
  const findings: Finding[] = [];
  for (const line of stdout.split("\n")) {
    const match = /^(?:(.+)\((\d+),(\d+)\): )?error (TS\d+): (.*)$/.exec(line.trimEnd());
    const last = findings.at(-1);
    if (match) {
      const [, file, row, column, rule, message = ""] = match;
      const place = file === undefined ? {} : { file, line: Number(row), column: Number(column) };
      findings.push({ ...place, rule, message, severity: "error" });
    } else if (last && line.startsWith("  ")) {
      last.detail = last.detail === undefined ? line : `${last.detail}\n${line}`;
    }
  }
  return findings;
};

export const types: Check = {
  tool: localBin("tsc", ["--version"], "typescript"),
  run: async ({ run, settings }) => {
    const result = await run(["--noEmit", "--pretty", "false", ...settings.args]);
    if (result.code === 0) return passed();
    const findings = parseTsc(result.stdout);
    return findings.length > 0 ? failed(findings) : broken(tail(result));
  },
};
