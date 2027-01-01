import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { selectPackages } from "../src/commands/check.ts";
import { ConfigError, loadProject } from "../src/config/load.ts";
import { renderSchema, validate } from "../src/config/schema.ts";
import { detect } from "../src/config/detect.ts";
import { plan } from "../src/runner.ts";
import { tempDir } from "./sandbox.ts";

const project = (config: unknown, dirs: string[] = ["a", "a/deep", "b"]) => {
  const root = tempDir();
  for (const dir of dirs) mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, "sweep.config.json"), typeof config === "string" ? config : JSON.stringify(config));
  return root;
};

describe("validate", () => {
  test("accepts every setting", () => {
    const check = {
      level: "warn",
      args: ["-x"],
      paths: ["src"],
      include: ["*.tla"],
      timeout: "5m",
      run: "x",
      fix: "y",
    };
    const config = {
      $schema: "x",
      version: "0.1.0",
      setup: ["make"],
      checks: { lint: "warn" },
      packages: { a: { extends: ["ts", "tla"], checks: { verify: check, test: "off" } } },
    };
    expect(validate(config)).toEqual([]);
  });

  test("names each problem and where it is", () => {
    const config = {
      extra: 1,
      packages: { a: { extends: ["python"], checks: { lint: "loud", test: { timeout: "soon" }, tests: "off" } } },
    };
    expect(validate(config)).toEqual([
      "config.extra is not a known setting",
      "config.packages.a.extends[0] must be one of: ts, rs, py, go, blood, tla",
      "config.packages.a.checks.lint must be one of: off, warn, error",
      "config.packages.a.checks.test.timeout must match ^[1-9][0-9]*(s|m)$",
      "config.packages.a.checks.tests is not a known setting",
    ]);
  });

  test("doesn't take inherited names for settings", () => {
    expect(validate({ packages: {}, toString: 1 })).toEqual(["config.toString is not a known setting"]);
  });

  test("the published schema is up to date", () => {
    const path = join(import.meta.dir, "../src/config/schema.json");
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(JSON.parse(renderSchema()));
  });
});

describe("loadProject", () => {
  test("a package's settings win over the shared ones, one setting at a time", () => {
    const root = project({
      checks: { test: { level: "warn", timeout: "2m" } },
      packages: { a: { extends: ["ts"], checks: { test: { args: ["--all"] } } } },
    });
    const settings = loadProject(root).packages[0]?.checks.test;
    expect(settings).toMatchObject({ level: "warn", timeoutMs: 120_000, args: ["--all"], isOwn: true });
  });

  test("finds the config above the current folder", () => {
    const root = project({ packages: { a: {} } });
    expect(loadProject(join(root, "a/deep")).root).toBe(root);
  });

  test.each([
    ["JSON that doesn't parse", "{", "can't be read"],
    ["another version", { version: "9.9.9", packages: { a: {} } }, "needs sweep 9.9.9"],
    ["a folder that doesn't exist", { packages: { nope: {} } }, "not a folder"],
    ["a folder outside the root", { packages: { "../x": {} } }, "is outside"],
    ["no packages", { packages: {} }, "found no packages"],
  ])("refuses %s", (_, config, message) => {
    const root = project(config);
    expect(() => loadProject(root)).toThrow(ConfigError);
    expect(() => loadProject(root)).toThrow(message);
  });
});

describe("plan", () => {
  test("refuses a check that the language doesn't have", () => {
    const root = project({ packages: { a: { extends: ["rs"], checks: { verify: "error" } } } });
    expect(() => plan(loadProject(root))).toThrow("sweep has no verify check for rs");
  });

  test("lets a shared setting skip the languages that don't have the check", () => {
    const root = project({ checks: { types: "error" }, packages: { a: { extends: ["rs"] } } });
    expect(plan(loadProject(root)).map(({ check }) => check)).toEqual(["format", "lint", "test"]);
  });

  test("verifies without being asked only where there are models", () => {
    const root = project({
      packages: { a: { extends: ["tla"] }, b: { extends: ["tla"], checks: { verify: "warn" } } },
    });
    expect(plan(loadProject(root)).map((task) => task.package.path)).toEqual(["b"]);
  });
});

describe("selectPackages", () => {
  const select = (...paths: string[]) => {
    const root = project({ packages: { ".": {}, a: {}, "a/deep": {}, b: {} } }, ["a/deep/src", "b"]);
    return selectPackages(loadProject(root), root, paths).packages.map(({ path }) => path);
  };

  test("takes the packages under a path, else the closest one that holds it", () => {
    expect(select()).toEqual([".", "a", "a/deep", "b"]);
    expect(select("a")).toEqual(["a", "a/deep"]);
    expect(select("a/deep/src/x.ts")).toEqual(["a/deep"]);
    expect(select("c")).toEqual(["."]);
  });
});

describe("detect", () => {
  test("finds each language and leaves workspace members to their workspace", () => {
    const root = tempDir();
    const files = {
      "web/package.json": "{}",
      "web/tsconfig.json": "{}",
      "web/node_modules/x/package.json": "{}",
      "web/node_modules/x/tsconfig.json": "{}",
      "plain-js/package.json": "{}",
      "rust/Cargo.toml": "[workspace]\nmembers = ['member']",
      "rust/member/Cargo.toml": "[package]",
      "rust-two/Cargo.toml": "[package]",
      "rules/package.blood": "Package {}",
      "web/Cargo.toml": "[package]",
      "python/pyproject.toml": "[project]\n[tool.uv.workspace]\nmembers = ['member']",
      "python/member/pyproject.toml": "[project]",
      "go/go.mod": "module a",
      "go/testdata/go.mod": "module b",
    };
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(root, file, ".."), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    expect(detect(root)).toEqual({
      go: { extends: ["go"] },
      python: { extends: ["py"] },
      rules: { extends: ["blood"] },
      rust: { extends: ["rs"] },
      "rust-two": { extends: ["rs"] },
      web: { extends: ["ts", "rs"] },
    });
  });
});
