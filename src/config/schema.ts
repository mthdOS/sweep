import { CHECKS, type CheckName } from "../finding.ts";

const ADAPTERS = ["ts", "rs", "py", "go", "blood", "tla"] as const;
export type AdapterName = (typeof ADAPTERS)[number];

export type Level = "off" | "warn" | "error";

export interface CheckConfig {
  level?: Level;
  args?: string[];
  paths?: string[];
  include?: string[];
  timeout?: string;
  run?: string;
  fix?: string;
}

export type ChecksConfig = Partial<Record<CheckName, Level | CheckConfig>>;

export interface PackageConfig {
  extends?: AdapterName[];
  checks?: ChecksConfig;
}

export interface SweepConfig {
  $schema?: string;
  version?: string;
  setup?: string[];
  checks?: ChecksConfig;
  packages: Record<string, PackageConfig>;
}

interface Schema {
  type?: "object" | "array" | "string";
  description?: string;
  enum?: readonly string[];
  pattern?: string;
  minLength?: number;
  items?: Schema;
  properties?: Record<string, Schema>;
  additionalProperties?: false | Schema;
  required?: readonly string[];
  anyOf?: readonly Schema[];
}

const text: Schema = { type: "string", minLength: 1 };
const texts = (description: string): Schema => ({ type: "array", items: text, description });

const level: Schema = {
  enum: ["off", "warn", "error"],
  description: "error fails the run, warn only reports, off skips the check.",
};

const check: Schema = {
  anyOf: [
    level,
    {
      type: "object",
      additionalProperties: false,
      properties: {
        level,
        args: texts("Extra arguments for the tool."),
        paths: texts(
          "What to format or lint, relative to the package. Defaults to the whole package. Only for ts and py.",
        ),
        include: texts("Globs that find the models to verify, relative to the package."),
        timeout: {
          type: "string",
          pattern: "^[1-9][0-9]*(s|m)$",
          description: "How long the tool may run, such as 60s or 10m. For verify, the limit is per model.",
        },
        run: { ...text, description: "A shell command to run in place of the built-in tool. Exit status 0 passes." },
        fix: { ...text, description: "The shell command that `sweep fix` runs when `run` is set." },
      },
    },
  ],
};

const checks: Schema = {
  type: "object",
  additionalProperties: false,
  properties: Object.fromEntries(CHECKS.map((name) => [name, check])),
};

const configSchema: Schema = {
  type: "object",
  additionalProperties: false,
  required: ["packages"],
  properties: {
    $schema: { type: "string" },
    version: { ...text, description: "The exact sweep version this repo uses. Another version refuses to run." },
    setup: texts("Shell commands to run at the root before the checks, such as a code generator."),
    checks: { ...checks, description: "Settings for every package." },
    packages: {
      type: "object",
      description: "Each folder to check, relative to this file.",
      additionalProperties: {
        type: "object",
        additionalProperties: false,
        properties: {
          extends: {
            type: "array",
            items: { enum: ADAPTERS },
            description: "The languages in this folder, which decide the checks it gets.",
          },
          checks: { ...checks, description: "Settings for this package, which win over the ones for every package." },
        },
      },
    },
  },
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Lists what is wrong with `value`. Covers only the JSON Schema keywords that `Schema` names. */
export const validate = (value: unknown, schema: Schema = configSchema, at = "config"): string[] => {
  if (schema.anyOf) {
    // An object is a wrong object, not a wrong level, so its own problems are the useful ones.
    const match = schema.anyOf.find((option) => (option.type === "object") === isObject(value));
    return match ? validate(value, match, at) : [`${at} has the wrong type`];
  }
  if (schema.enum) {
    const isKnown = typeof value === "string" && schema.enum.includes(value);
    return isKnown ? [] : [`${at} must be one of: ${schema.enum.join(", ")}`];
  }
  if (schema.type === "string") {
    if (typeof value !== "string") return [`${at} must be a string`];
    if (value.length < (schema.minLength ?? 0)) return [`${at} must not be empty`];
    const isMatch = schema.pattern === undefined || new RegExp(schema.pattern).test(value);
    return isMatch ? [] : [`${at} must match ${schema.pattern}`];
  }
  if (schema.type === "array") {
    if (!Array.isArray(value)) return [`${at} must be a list`];
    return value.flatMap((item, index) => validate(item, schema.items, `${at}[${index}]`));
  }
  if (!isObject(value)) return [`${at} must be an object`];
  const missing = (schema.required ?? []).filter((key) => !(key in value)).map((key) => `${at}.${key} is missing`);
  const wrong = Object.entries(value).flatMap(([key, item]) => {
    const known = schema.properties && Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined;
    const property = known ?? schema.additionalProperties;
    return property ? validate(item, property, `${at}.${key}`) : [`${at}.${key} is not a known setting`];
  });
  return [...missing, ...wrong];
};

/** The schema that editors read, which `bun run schema` writes to schema.json. */
export const renderSchema = (): string => {
  const head = { $schema: "http://json-schema.org/draft-07/schema#", title: "sweep config" };
  return `${JSON.stringify({ ...head, ...configSchema }, null, 2)}\n`;
};
