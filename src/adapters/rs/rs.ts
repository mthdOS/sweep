import type { Adapter } from "../adapter.ts";
import { lint } from "./clippy.ts";
import { format } from "./rustfmt.ts";
import { test } from "./test.ts";

/** Clippy type checks the code too, so there is no separate check for types. */
export const rs: Adapter = { format, lint, test };
