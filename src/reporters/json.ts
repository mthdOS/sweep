import { exitCode, type Result } from "../runner.ts";
import { VERSION } from "../version.ts";

export const formatJson = (results: readonly Result[]): string =>
  `${JSON.stringify({ version: VERSION, exitCode: exitCode(results), results }, null, 2)}\n`;
