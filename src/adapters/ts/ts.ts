import type { Adapter } from "../adapter.ts";
import { verifyModels } from "../tla/verify.ts";
import { format } from "./oxfmt.ts";
import { lint } from "./oxlint.ts";
import { test } from "./test.ts";
import { types } from "./tsc.ts";

export const ts: Adapter = { format, lint, types, test, verify: verifyModels(["**/*.tla.ts", "**/*.tla"]) };
