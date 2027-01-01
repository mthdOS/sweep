import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_FILE, ConfigError } from "../config/load.ts";
import type { SweepConfig } from "../config/schema.ts";
import { detect } from "../detect.ts";
import { VERSION } from "../version.ts";

const SCHEMA_URL = "https://raw.githubusercontent.com/mthdOS/sweep/main/schema/sweep.schema.json";

/** Keeps each list on one line, which is how formatters leave the file. */
const render = (config: SweepConfig) =>
  `${JSON.stringify(config, null, 2).replace(/\[\s+([^\]]*?)\s+\]/g, (_, items: string) => `[${items.replace(/\s*\n\s*/g, " ")}]`)}\n`;

export const init = (cwd: string): number => {
  const path = join(cwd, CONFIG_FILE);
  if (existsSync(path)) throw new ConfigError(`${path} already exists`);
  const packages = detect(cwd);
  const found = Object.entries(packages);
  if (found.length === 0) throw new ConfigError(`found no TypeScript, Rust or Blood package in ${cwd}`);
  const config: SweepConfig = { $schema: SCHEMA_URL, version: VERSION, packages };
  writeFileSync(path, render(config));
  const lines = found.map(([dir, { extends: languages = [] }]) => `  ${dir}  ${languages.join(", ")}`);
  process.stdout.write(`Wrote ${CONFIG_FILE}:\n${lines.join("\n")}\n`);
  return 0;
};
