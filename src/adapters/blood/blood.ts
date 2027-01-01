import type { Adapter } from "../adapter.ts";
import { lint, types } from "./check.ts";
import { test } from "./test.ts";
import { verify } from "./verify.ts";

/** Blood has no formatter yet, so there is no check for it. */
export const blood: Adapter = { lint, types, test, verify };
