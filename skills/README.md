# Agent skills

Skills for design, motion, review, engineering and decision-making, plus [ratchet](https://github.com/itsthecsguy/ratchet) checks that sweep your code for what they forbid. Works with Claude Code, Codex and any agent that loads `SKILL.md` folders. `sweep check` doesn't run these rules yet.

## Install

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

## Checks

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
