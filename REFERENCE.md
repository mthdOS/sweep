# Reference

Everything past the [README](README.md).

## Commands

| Command | What it does |
| --- | --- |
| `sweep init` | Writes `sweep.config.json` from what the repo contains |
| `sweep check` | Runs every check |
| `sweep fix` | Fixes lint and formatting problems |
| `sweep doctor` | Shows the tool behind each check, and what is missing |

`sweep check packages/web --only lint,types` checks one package. `sweep --help` lists the other options.

| Exit status | Meaning |
| --- | --- |
| 0 | Every check passed |
| 1 | A check found a problem |
| 2 | Sweep or one of its tools couldn't run, so nothing is known about the code |

## Install

`install.sh --bin` puts one file, which needs no runtime, in `~/.local/bin`. It has builds for Linux (glibc) and macOS, on x64 and arm64. `--version 0.1.0` installs that version, and `--dir` changes the folder. The npm package needs Node 22.12 or later, and brings oxfmt, oxlint, TypeScript and TLA-ts, which take about 140 MB.

## What it runs

| | `ts` | `rs` | `py` | `go` | `blood` |
| --- | --- | --- | --- | --- | --- |
| `format` | oxfmt | `cargo fmt` | `ruff format` | `gofmt` | none yet |
| `lint` | oxlint | `cargo clippy -D warnings` | `ruff check` | `go vet` | `blood lint` |
| `types` | `tsc --noEmit` | covered by clippy | mypy | covered by `go vet` | `blood check` |
| `test` | the `test` script | `cargo test` | pytest | `go test` | `blood test` |
| `verify` | [TLA-ts](https://tla-ts.com) | use `tla` | use `tla` | use `tla` | Blood's `verify` library |

Any package can add `tla` to check its `.tla` specs with TLA-ts.

TypeScript and TLA+ tools come from the repo's `node_modules`, or else from the npm package of sweep. The binary brings no tools. Python tools come from the repo's `.venv` or else your `PATH`, and the rest from your `PATH`. Each tool also reads its own config file as usual.

## Configure it

```json
{
  "$schema": "https://raw.githubusercontent.com/mthdOS/sweep/main/src/config/schema.json",
  "version": "0.1.0",
  "setup": ["bun run codegen"],
  "checks": { "lint": "warn" },
  "packages": {
    "packages/web": {
      "extends": ["ts"],
      "checks": {
        "format": { "paths": ["src", "package.json"] },
        "verify": { "include": ["src/**/*.tla.ts"], "timeout": "2m" }
      }
    },
    "packages/api": {
      "extends": ["rs", "tla"],
      "checks": { "test": { "args": ["--all-features"] } }
    },
    "packages/cli": {
      "extends": ["go"],
      "checks": { "lint": { "run": "golangci-lint run", "fix": "golangci-lint run --fix" } }
    }
  }
}
```

- **`packages`** lists each folder to check, and `extends` names its languages.
- **`checks`** sets each check to `error`, `warn` or `off`, or to an object with the settings below. A package's settings win over the shared ones.
- **`setup`** runs before the checks, for repos that generate code. Sweep doesn't install dependencies, so run `bun install` or `blood pkg fetch` first, or list them here.
- **`version`** makes any other version of sweep refuse to run.

| Setting | What it does |
| --- | --- |
| `level` | `error` fails the run (the default), `warn` only reports |
| `args` | Extra arguments for the tool |
| `paths` | What oxfmt, oxlint and ruff look at, instead of the whole package |
| `include` | Globs that find the models for `verify` |
| `timeout` | Such as `60s` or `10m`. The default is 10 minutes, and 1 minute for each TLA+ or TypeScript model |
| `run` | A command to use instead of the built-in tool, which also covers languages that sweep doesn't know |
| `fix` | What `sweep fix` runs when `run` is set |

## Verification

A model checker that exits with 0 may have checked nothing, so sweep reports what a pass shows:

| Verdict | Meaning | Passes |
| --- | --- | --- |
| `proved` | Every state of the model was checked | Yes |
| `bounded` | No violation was found, but some inputs or states were left out | Yes |
| `violated` | There is a counterexample, and the report shows its steps | No |
| nothing verified | There was no model, state or invariant to check, or the model ran out of time | No |

- **TypeScript:** name a model `*.tla.ts`. A pass is always `bounded`, because TLA-ts tries only a few values for each parameter.
- **TLA+:** sweep checks each `.tla` file that has a `.cfg` with the same name. `proved` holds for the constants in that `.cfg`, and for the design, not for the code.
- **Blood:** sweep runs the tests in files that use the `verify` library. Blood doesn't report which verdict a passing test reached, so sweep reads the source, and says `proved` only when every driver in those files has to cover all states.

Without a `verify` setting, sweep verifies the packages that have models. With one, a package without models fails.

## Develop

`bun install && bun run build` writes `dist/sweep`, and `bun run sweep check` checks this repo with itself. Each language is a file in `src/adapters`, and the shape of one is in [`adapter.ts`](src/adapters/adapter.ts). After changing `src/config/schema.ts`, run `bun run schema`.

Keep the tree thin. Code stays in the file that uses it until a second file needs it, related files share a folder rather than a name prefix, and a folder needs more than one file. Check this after each large change.

To release, raise `version` in `package.json` and `sweep.config.json`, merge that, then run the Release workflow on `main`. It publishes the binaries on GitHub, and stages the npm package until a maintainer runs `npm stage approve`.
