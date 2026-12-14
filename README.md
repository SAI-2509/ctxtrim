# ctxtrim

**Pack, rank, and trim editor tabs, Git diffs, and noisy logs to fit any AI token budget—and copy the clean bundle straight to your clipboard.**

Built with **Codex** for the *SWoC Community Challenge*.

---

## Why `ctxtrim`?

When debugging with AI coding assistants, copying context by hand is slow and wasteful:
- **Repetitive log lines** drown out the actual error message.
- **Background tabs and lockfiles** eat thousands of tokens before you even ask your question.
- **Whole-file pastes** hide small recent edits that `git diff` already isolates.

`ctxtrim` bridges your **VS Code editor state** and **terminal workflow** so you can weigh, prune, and pack only high-signal context before hitting `Ctrl + V`.

---

## Architecture

`ctxtrim` pairs two lightweight TypeScript components:

1. **VS Code Extension (`vscode-ext/`)**
   - Listens to active/open editor tab events inside VS Code.
   - Writes live tab metadata (`ACTIVE` vs. `INACTIVE` paths) to `%USERPROFILE%\.cache\ctxtrim\tabs.json` (or `~/.cache/ctxtrim/tabs.json` on macOS/Linux).
2. **CLI (`src/` → `dist/`)**
   - Reads cached tab state, local Git diffs, and `.log` files.
   - Estimates token weights, ranks sources by relevance, trims items exceeding `--limit`, and copies the formatted bundle to your clipboard when `--emit` is passed.

---

## Project Structure

```text
ctxtrim/
├── src/               # CLI TypeScript source (budget, diff, log, ranking & token logic)
├── dist/              # Compiled CLI JavaScript output
├── scripts/           # Build and helper scripts
├── tests/             # Vitest test suite
├── vscode-ext/        # Companion VS Code extension tracking live editor tabs
│   ├── src/           # Extension source
│   └── out/           # Compiled extension output
├── AGENTS.md          # Agent/Codex project guidelines
├── package.json       # CLI dependencies & scripts
├── tsconfig.json      # TypeScript configuration
└── vitest.config.ts   # Test runner configuration
