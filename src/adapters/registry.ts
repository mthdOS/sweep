import type { AdapterName } from "../config/schema.ts";
import type { Adapter } from "./adapter.ts";
import { blood } from "./blood/blood.ts";
import { rs } from "./rs/rs.ts";
import { tla } from "./tla/tla.ts";
import { ts } from "./ts/ts.ts";

export const adapters: Record<AdapterName, Adapter> = { ts, rs, blood, tla };
