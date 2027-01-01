import { configSchema } from "../src/config/schema.ts";

/** Writes the schema that editors read, from the one that sweep validates with. */
export const renderSchema = () =>
  `${JSON.stringify({ $schema: "http://json-schema.org/draft-07/schema#", title: "sweep config", ...configSchema }, null, 2)}\n`;

if (import.meta.main) await Bun.write(new URL("../schema/sweep.schema.json", import.meta.url), renderSchema());
