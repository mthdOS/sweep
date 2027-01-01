# sweep

Finds the mess in your code. One command, any language.

- **One command.** It formats, lints, type checks, tests and verifies.
- **Every language.** TypeScript, Rust, Python, Go and Blood, even in one repo.
- **Your tools.** It runs the ones you already use, and shows one answer.

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/mthdOS/sweep/main/install.sh | sh -s -- --bin
```

Or with npm: `npm install -D @mthd/sweep`, then put `npx` before each command. It brings the TypeScript and TLA+ tools with it.

## Use

Go to your project and run:

```bash
sweep init    # once: looks at your code and writes sweep.config.json
sweep check   # finds the mess
sweep fix     # cleans up what it can
```

You see what is fine, and where the mess is:

```text
api
  ✓ format  go  0.0s
  ✓ lint    go  0.0s
  ✓ test    go  0.1s · 1 tests

web
  ✓ format  ruff  0.0s
  ✗ lint    ruff  0.0s
      web/app.py:1:8 `os` imported but unused (F401)
  ✓ types   mypy  0.6s
  ✓ test    pytest  0.2s · 1 tests

6 passed, 1 failed
```

In CI, run `sweep check --reporter github`. It fails when there is a mess.

## Why?

Each language has its own tools, and each tool has its own command and its own output. With sweep, you and your CI learn one.

It can also [prove your logic](REFERENCE.md#verification) with TLA+, and it tells you when a check proved nothing.

## More

- [Reference](REFERENCE.md): every setting, tool and exit status
- [Agent skills](skills/README.md): design, review and engineering skills for coding agents

## License

[MIT](LICENSE). Copied [skills](skills/README.md#credits) keep their own.
