# Fleet

Agent dashboard TUI for managing AI agent sessions in tmux. Also a Claude Code plugin for hook auto-discovery.

## Architecture

Bash hooks write state -> Blood native binary reads state and renders TUI. Three-layer state engine: hook signals, JSONL event stream, pane scraping.

## Development

- Language/Toolchain: Blood `0.0.25` (`package.blood`)
- Build: `blood build fleet.main -o dist/fleet` (or `bun run build`)
- Test (unit + real-tmux integration): `blood test` (or `bun test`)
- Check: `blood check`
- Lint: `blood lint`
- Dev: `blood run fleet.main --`
- Smoke & E2E parity suites: `bun run test:smoke`, `bun run test:e2e`, `bun run test:pi`

## Conventions

- First-party Blood packages (`regex`, `toml`, `terminal`, `watch`) with explicit capability grants in `package.blood`
- Collocated tests: `*_tests.blood` next to source
- Raw ANSI rendering (no TUI framework)
- Single-string-per-frame rendering (no flicker)
