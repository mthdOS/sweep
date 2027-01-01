# sweep

One command that formats, lints, type checks, tests and formally verifies a repo, whatever languages it holds. It runs the tools that each language already has, and reports their results in one format with one exit status.

The repo also holds [agent skills](#agent-skills) for design, review, engineering and decision-making. They install separately.

> [!NOTE]
> The command is new, so expect its config to change between versions.

## Use it

```bash
curl -fsSL https://raw.githubusercontent.com/mthdOS/sweep/main/install.sh | sh -s -- --bin
```

This puts one file, which needs no runtime, in `~/.local/bin`. It has builds for Linux (glibc) and macOS, on x64 and arm64. `--version 0.1.0` installs that version, which is what CI should do, and `--dir` changes the folder.

Then, in your repo:

```bash
sweep init     # write sweep.config.json from what the repo contains
sweep doctor   # show the tool behind each check, and what is missing
sweep check    # run everything
sweep fix      # fix lint and formatting problems
```

`sweep check packages/web --only lint,types` checks one package, and `--reporter github` or `--reporter json` is for CI.

| Exit status | Meaning |
| --- | --- |
| 0 | Every check passed |
| 1 | A check found a problem |
| 2 | Sweep or one of its tools couldn't run, so nothing is known about the code |

## What it runs

| | `ts` | `rs` | `blood` | `tla` |
| --- | --- | --- | --- | --- |
| `format` | oxfmt | `cargo fmt` | none yet | |
| `lint` | oxlint | `cargo clippy -D warnings` | `blood lint` | |
| `types` | `tsc --noEmit` | covered by clippy | `blood check` | |
| `test` | the `test` script | `cargo test` | `blood test` | |
| `verify` | [TLA-ts](https://tla-ts.com) | use `run` | Blood's `verify` library | TLA-ts, for `.tla` specs |

Sweep doesn't install tools. TypeScript tools come from the repo's `node_modules`, and `cargo` and `blood` from your `PATH`, so each repo keeps its own versions. Each tool also reads its own config file as usual.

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
      "checks": { "lint": { "run": "golangci-lint run" }, "test": { "run": "go test ./..." } }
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
| `paths` | What oxfmt and oxlint look at, instead of the whole package |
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

To release, raise `version` in `package.json` and `sweep.config.json`, merge that, then run the Release workflow on `main`.

# Agent skills

Skills for design, motion, review, engineering and decision-making, plus [ratchet](https://github.com/itsthecsguy/ratchet) checks that sweep your code for what they forbid. Works with Claude Code, Codex and any agent that loads `SKILL.md` folders. `sweep check` doesn't run these rules yet.

## Install the skills

```bash
curl -fsSL https://raw.githubusercontent.com/mthdOS/sweep/main/install.sh | sh
```

Installs all skills into `~/.claude/skills` (existing ones are skipped). Options go after `sh -s --`:

```bash
... | sh -s -- better-typography oklch-skill        # specific skills
... | sh -s -- --group design                      # a whole group
... | sh -s -- --dir ~/.codex/skills               # another agent
... | sh -s -- --dir .claude/skills better-motion  # one project, with checks
... | sh -s -- --list                              # show what's available
... | sh -s -- --force                             # overwrite existing
```

Then invoke by name (`/better-colors`) or let the agent pick it from the description.

## Skill checks

16 skills end with an `## Automated checks` section: 61 [ratchet](https://github.com/itsthecsguy/ratchet) rules that flag what the skill forbids, e.g. `transition: all`, `ease-in`, `text-align: justify`, hex colors where OKLCH is required, positive `tabindex`. Skills work the same without them; judgment guidance stays prose.

```bash
# 1. install ratchet (once)
curl -fsSL https://raw.githubusercontent.com/itsthecsguy/ratchet/main/scripts/install.sh | sh

# 2. in your project: install the skills you want (copies; ratchet doesn't follow symlinks)
curl -fsSL https://raw.githubusercontent.com/mthdOS/sweep/main/install.sh | sh -s -- --dir .claude/skills better-typography better-motion oklch-skill

# 3. run
ratchet lint              # validate rules and fixtures
ratchet check --staged    # check staged changes (warn level)
ratchet git-hook install  # run on every commit
ratchet ci init           # run in GitHub Actions
```

All rules are `warn`. Checked skills: `design/` better-accessibility, better-colors, better-layout, better-typography, better-ui, better-writing, make-interfaces-feel-better, emil-design-eng, apple-design, oklch-skill; `motion/` better-motion, animate, animate-expo; `engineering/` react-doctor, install-anti-slop; `review/` break-ui. Several motion skills share rules like `transition: all`, so enabling many at once reports one line more than once.

## Skills

† needs [gstack](https://github.com/garrytan/gstack) installed.

### `design/`

| Skill | Use when |
| --- | --- |
| `better-accessibility` | Fixing keyboard, focus, ARIA and contrast issues (WCAG 2.2) |
| `better-colors` | Building palettes, semantic tokens, checking contrast |
| `better-layout` | Grouping, alignment and responsive structure |
| `better-typography` | Type scale, spacing, wrapping, font features |
| `better-ui` | Radius, shadows, optical alignment, icon states |
| `better-writing` | Labels, errors, empty states, confirmations |
| `make-interfaces-feel-better` | General polish pass on UI details |
| `emil-design-eng` | Component and animation decisions, Emil Kowalski style |
| `apple-design` | Gesture-driven, spring-based, Apple-style interfaces |
| `glyph-kit` | Text-based figures, dashboards and status readouts |
| `oklch-skill` | OKLCH conversion, palettes, gamut and Tailwind v4 theming |

### `motion/`

| Skill | Use when |
| --- | --- |
| `better-motion` | Choosing durations, easing and enter/exit recipes |
| `animate` | Building an animation from scratch |
| `animate-expo` | Animating in Expo / React Native |
| `animation-vocabulary` | Naming an effect you can only describe |
| `choreograph` | Staggering and sequencing several elements |
| `find-animation-opportunities` | Finding places that should animate (read-only) |

### `review/`

| Skill | Use when |
| --- | --- |
| `better-interface` | Ranked review of a screen or flow |
| `interface-review` | Reviewing a branch or PR for UI regressions |
| `critique` | UX critique with scoring and persona testing |
| `break-ui` | Stress-testing UI with worst-case data |
| `explain-interface` | Working out how a site or effect was built |

### `engineering/`

| Skill | Use when |
| --- | --- |
| `ponytail` | Keeping changes minimal; fighting over-engineering |
| `ponytail-audit` | Whole-repo audit: bugs, security, dead code |
| `ponytail-review` | Reviewing a diff the ponytail way |
| `ponytail-debt` | Surveying tech debt |
| `ponytail-gain` | Measuring what simplification saved |
| `ponytail-help` | Listing ponytail commands and levels |
| `karpathy-guidelines` | Surgical changes, stated assumptions, verifiable goals |
| `review`† | Reviewing a PR diff |
| `cso`† | Security audit |
| `test-audit`† | Finding low-value or duplicate tests |
| `deslop-shared-libs`† | Spotting worthwhile shared-code extractions |
| `modernize`† | Deciding whether to modernize, rework or close an old PR |
| `react-doctor` | Diagnosing React code health |
| `babysit` | Keeping a PR merge-ready (comments, conflicts, CI) |
| `split-to-prs` | Splitting work into small reviewable PRs |
| `install-anti-slop` | Installing or updating anti-slop Oxlint plugins |
| `ast-grep` | Structural code search with AST rules |
| `ast-grep-outline` | Cheap structural map of a codebase |

### `decision/`

| Skill | Use when |
| --- | --- |
| `regret-minimization` | Simulating the future to find what you'd regret choosing today |
| `plan-ceo-review`† | Challenging scope and ambition of a plan |
| `plan-eng-review`† | Locking architecture, edge cases and tests |
| `office-hours`† | Pressure-testing an idea |
| `autoplan`† | Running the full plan-review pipeline |
| `spec`† | Turning vague intent into an executable spec |

## Credits

Copies of upstream skills, each under its original license (all MIT where checked). Re-sync from upstream for updates.

| Upstream | Skills |
| --- | --- |
| [jakubkrehel/skills](https://github.com/jakubkrehel/skills) | `better-*`, `explain-interface`, `interface-review` |
| [jakubkrehel/make-interfaces-feel-better](https://github.com/jakubkrehel/make-interfaces-feel-better) | `make-interfaces-feel-better` |
| [jakubkrehel/oklch-skill](https://github.com/jakubkrehel/oklch-skill) | `oklch-skill` |
| [emilkowalski/skills](https://github.com/emilkowalski/skills) | `emil-design-eng`, `animate`, `animate-expo`, `animation-vocabulary`, `apple-design`, `break-ui`, `choreograph`, `find-animation-opportunities` |
| [alextraykov/glyph-kit](https://github.com/alextraykov/glyph-kit) | `glyph-kit` |
| [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail) | `ponytail*` |
| [garrytan/gstack](https://github.com/garrytan/gstack) | `review`, `cso`, `test-audit`, `deslop-shared-libs`, `modernize`, `plan-*-review`, `office-hours`, `autoplan`, `spec` |
| [pbakaus/impeccable](https://github.com/pbakaus/impeccable) | `critique` |
| [millionco/react-doctor](https://github.com/millionco/react-doctor) | `react-doctor` |
| [dmmulroy/anti-slop](https://github.com/dmmulroy/anti-slop) | `install-anti-slop` |
| [ast-grep/agent-skill](https://github.com/ast-grep/agent-skill) | `ast-grep`, `ast-grep-outline` |

Origin not recorded: `karpathy-guidelines`, `regret-minimization`, `babysit`, `split-to-prs`.
