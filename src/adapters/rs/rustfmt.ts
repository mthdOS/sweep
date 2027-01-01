import { relative } from "node:path";
import { broken, failed, passed, tail } from "../../finding.ts";
import type { Check } from "../adapter.ts";
import { cargo } from "./cargo.ts";

export const format: Check = {
  tool: cargo,
  run: async ({ dir, run, settings }) => {
    const result = await run(["fmt", "--all", "--check", "--", "-l", ...settings.args]);
    if (result.code === 0) return passed();
    const files = [...new Set(result.stdout.split("\n").filter((line) => line.startsWith("/")))];
    if (files.length === 0) return broken(tail(result));
    return failed(files.map((file) => ({ file: relative(dir, file), message: "is not formatted", severity: "error" })));
  },
  fix: ({ run, settings }) => run(["fmt", "--all", "--", ...settings.args]),
};
