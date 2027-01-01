import type { Adapter } from "../adapter.ts";
import { verifyModels } from "./verify.ts";

/** TLA+ specs next to code in a language that has no checker of its own. */
export const tla: Adapter = { verify: verifyModels(["**/*.tla"]) };
