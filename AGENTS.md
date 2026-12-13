# AGENTS.md — ctxtrim

## Project Overview
`ctxtrim` is a zero-cost, offline CLI and library that estimates token bloat across git diffs, raw logs, and open files, prunes low-signal noise, and emits a budgeted context bundle ready for AI prompts.

## Tech Stack & Constraints
- **Language:** TypeScript (Node.js >= 20, strict mode enabled, ESM).
- **Tokenizer:** `gpt-tokenizer` (default `o200k_base` encoding; fully offline, no API calls).
- **CLI & System:** Node built-ins (`node:child_process`, `node:fs`, `node:path`) + `commander` for CLI parsing + `clipboardy` (or OS clipboard fallback `pbcopy`/`xclip`/`clip`) for `--emit`.
- **Testing:** `vitest`.
- **Zero-LLM Rule:** Never call external LLM APIs in core or CLI logic. All pruning must be deterministic and execute in <100ms on typical repos.

## Repository Structure
- `src/tokenizer.ts` — Wrapper around `gpt-tokenizer` (`countTokens`, `formatTokenCount`).
- `src/diff.ts` — Runs `git diff` / `git diff --cached`, parses file hunks, flags lockfiles, minified assets, generated files, and whitespace-only diffs, and ranks by token cost.
- `src/log.ts` — Deduplicates repeated consecutive lines, strips ANSI escape codes and repetitive timestamps, collapses repetitive stack frames, and preserves `ERROR`/`WARN` windows.
- `src/budget.ts` — Aggregates diffs, logs, and optional tab state JSON; compares total tokens against `--limit` (default `8000`); generates ranked trim suggestions; builds the clean Markdown prompt bundle.
- `src/cli.ts` — Entrypoint for `ctxtrim diff`, `ctxtrim log <file>`, and `ctxtrim budget --limit <n> --emit`.
- `vscode-ext/` — (Stretch) VS Code extension writing active/open tab metadata to `~/.cache/ctxtrim/tabs.json` and rendering a sidebar webview.

## Commands
- Install: `npm install`
- Build: `npm run build`
- Test: `npm test` (runs `vitest run`)
- Typecheck: `npm run typecheck` (`tsc --noEmit`)

## Code & Testing Rules
- Always run `npm run typecheck && npm test` after modifying files in `src/`.
- Never mutate user repository files or git working trees during `diff`, `log`, or `budget` runs.
- Every pruner heuristic (lockfile detection, whitespace-only diff filtering, repeated log collapsing, stack-trace trimming) must have unit tests in `tests/` with realistic noisy fixtures.