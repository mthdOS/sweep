import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathBin } from "../adapter.ts";

export const cargo = pathBin("cargo", "install Rust from https://rustup.rs");

/** Keeps Cargo from changing a lockfile that is there. */
export const locked = (dir: string) => (existsSync(join(dir, "Cargo.lock")) ? ["--locked"] : []);
