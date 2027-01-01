import { broken, failed, passed, tail } from "../../finding.ts";
import { type Check, localBin } from "../adapter.ts";

export const format: Check = {
  tool: localBin("oxfmt"),
  run: async ({ run, settings }) => {
    const result = await run(["--list-different", ...settings.args, ...settings.paths]);
    if (result.code === 0) return passed();
    // Status 1 is for unformatted files, and the others are for a run that failed.
    const files = result.stdout.split("\n").filter((line) => line !== "");
    if (result.code !== 1 || files.length === 0) return broken(tail(result));
    return failed(files.map((file) => ({ file, message: "is not formatted", severity: "error" })));
  },
  fix: ({ run, settings }) => run(["--write", ...settings.args, ...settings.paths]),
};
