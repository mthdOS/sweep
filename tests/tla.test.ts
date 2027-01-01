import { expect, setDefaultTimeout, test } from "bun:test";
import { readdirSync } from "node:fs";
import type { Verdict } from "../src/finding.ts";
import { runCheck, sandbox } from "./sandbox.ts";

// Each model starts Node twice.
setDefaultTimeout(30_000);

const verify = (include: string, args: string[] = []) =>
  runCheck(sandbox("models"), { extends: ["ts"], checks: { verify: { include: [include], args } } }, "verify");

test.each<[string, Verdict, string | undefined]>([
  ["Proved.tla", "proved", undefined],
  ["Constrained.tla", "bounded", undefined],
  ["Violated.tla", "violated", "Invariant Small is violated."],
  ["NoProperty.tla", "nothing", "has no invariant or property, so nothing was checked"],
  ["Library.tla", "nothing", "no model matches Library.tla"],
  // It breaks its invariant with a value that TLA-ts doesn't try, which is why a pass is never "proved".
  ["parameter.tla.ts", "bounded", undefined],
  ["violated.tla.ts", "violated", "Invariant isSmall is violated."],
  ["stateless.tla.ts", "nothing", "has no states to check"],
  ["no-invariant.tla.ts", "nothing", "has no invariant or property, so nothing was checked"],
  ["io.tla.ts", "nothing", "can't be checked"],
])("%s: %s", async (model, verdict, message) => {
  const result = await verify(model);
  expect(result.verdict).toBe(verdict);
  expect(result.findings[0]?.message).toBe(message as string);
  expect(result.status).toBe(message === undefined ? "passed" : "failed");
});

test("shows the steps to a violation", async () => {
  const { findings } = await verify("violated.tla.ts");
  expect(findings[0]?.detail).toContain("count = 3");
});

test("several models are only as good as the weakest", async () => {
  expect((await verify("{Proved,Constrained}.tla")).verdict).toBe("bounded");
  expect((await verify("{Proved,NoProperty}.tla")).verdict).toBe("nothing");
});

test("a simulation isn't a proof", async () => {
  expect((await verify("Proved.tla", ["-simulate", "num=5"])).verdict).not.toBe("proved");
});

test("a model that runs out of time verifies nothing", async () => {
  const dir = sandbox("models");
  await Bun.write(
    `${dir}/Endless.tla`,
    (await Bun.file(`${dir}/Proved.tla`).text())
      .replaceAll("Proved", "Endless")
      .replace("(n + 1) % 4", "n + 1")
      .replace("n < 4", "n >= 0"),
  );
  await Bun.write(`${dir}/Endless.cfg`, await Bun.file(`${dir}/Proved.cfg`).text());
  const checks = { verify: { include: ["Endless.tla"], timeout: "2s" } };
  const result = await runCheck(dir, { extends: ["tla"], checks }, "verify");
  expect(result).toMatchObject({ status: "failed", verdict: "nothing" });
  expect(result.findings[0]?.message).toBe("was still running after 2s");
});

test("leaves no files behind", async () => {
  const dir = sandbox("models");
  const before = readdirSync(dir);
  await runCheck(dir, { extends: ["tla"] }, "verify");
  expect(readdirSync(dir).filter((file) => file !== "sweep.config.json")).toEqual(before);
});
