# ctxtrim

**Trim. Pack. Prompt.**

**Stop manually copying bloated logs, background tabs, and whole files into AI prompts—pack, rank, and trim your context to fit any token budget with one command.**

---

## The Manual Task It Replaces

When debugging or coding with an AI assistant, preparing context by hand takes repetitive, error-prone work:
- Hunting through noisy `.log` files for the actual error while skipping repeated status spam.
- Remembering which editor tabs you actually care about versus background tabs or huge generated/lock files.
- Pasting full files when only a small local Git diff changed, or accidentally crossing token limits and losing signal.

`ctxtrim` automates that prep step by connecting live **VS Code** tab tracking with a **CLI** that weighs, ranks, prunes, and copies a clean context bundle to your clipboard (`Ctrl + V`).

---

## How It Works (Architecture)

`ctxtrim` consists of two cooperating TypeScript parts:

1. **VS Code Extension (`vscode-ext/`)**
   - Hooks into VS Code editor/tab events (`onDidChangeActiveTextEditor`, `onDidChangeTabs`) as you work.
   - Writes live tab metadata (`ACTIVE` vs. `INACTIVE` paths) to a shared cache file (`%USERPROFILE%\.cache\ctxtrim\tabs.json` on Windows, or `~/.cache/ctxtrim/tabs.json` on macOS/Linux).
2. **CLI (`src/` → `dist/`)**
   - Reads the cached editor tabs, local Git diffs, and `.log` files.
   - Estimates token weights ($\approx \text{characters} / 4$), ranks higher-priority items ahead of lower-priority ones, trims items that exceed `--limit`, and copies the formatted bundle to your clipboard when `--emit` is passed.

---

## Engineering Deep Dive: Problem, Root Cause, Solution & Outcome

- **The Specific Problem:** Getting focused, token-budgeted context from open VS Code tabs, recent Git changes, and `.log` files without manually copy-pasting chunks or exceeding AI token budgets.
- **The Root Cause:** VS Code's editor UI and the terminal CLI run in separate environments without shared live tab state, while raw logs and unpruned diffs contain heavy repetition and low-priority text that crowd out useful details.
- **Your Solution:** Built a VS Code extension that records live `ACTIVE`/`INACTIVE` tab snapshots to `tabs.json` alongside a CLI (`budget`, `diff`, `log`, `--emit`) that estimates tokens, ranks sources by relevance, deduplicates repetitive log lines while preserving error/warning context, copies the trimmed bundle to the clipboard, and handles practical environment constraints like quoted Windows paths and Git baseline alignment.
- **The Outcome / Lesson Learned:** Eliminates repetitive manual context assembly and prunes noisy log bloat before prompting (for example, trimming `1,063` tokens in a sample log run), showing how lightweight state sharing and rule-based preprocessing keep AI context crisp and predictable.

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
```

---

## Quick Start

### 1. Build & Link the CLI
```bash
npm install
npm run build
npm link
```

### 2. Build & Install the VS Code Extension
```bash
cd vscode-ext
npm install
npm run compile
```
Install or package the `.vsix` build (`Extensions: Install from VSIX...` in VS Code) so VS Code updates `tabs.json` as you switch or open tabs.

### 3. Run Tests
```bash
npm test
```

---

## Usage & Commands

### 1. Check & Pack Your Token Budget (`budget`)
Inspect open/active VS Code tabs, Git diffs, and detected logs ranked against a token limit:
```bash
ctxtrim budget --limit 8000
```

Trim context to fit your budget and copy the formatted bundle directly to your clipboard (`Ctrl + V`):
```bash
ctxtrim budget --limit 2500 --emit
```

**Example Output:**
```text
Raw context: 1,987 tokens (limit 2,500)

RANK  SOURCE  TOKENS  TAGS / REASONS             PATH
   1  log      1,135  PRUNED (1063 tokens), ERROR/WARN CONTEXT ...debug-0.log
   2  tab        852  ACTIVE                      ...chatbotIntents.json

1,987 tokens -> 1,998 tokens
Context bundle copied to clipboard.
```

### 2. Inspect Local Git Changes (`diff`)
Measure and extract recent local changes against your Git baseline instead of pasting entire files:
```bash
ctxtrim diff
```

### 3. Prune Noisy Log Files (`log`)
Deduplicate repeated log lines while preserving error/warning lines and surrounding context:
```bash
ctxtrim log "path/to/error.log"
```

### 4. View Available Flags
```bash
ctxtrim --help
ctxtrim budget --help
ctxtrim diff --help
ctxtrim log --help
```

---

## Practical Tips (Windows & Git)

- **Quote paths containing spaces:** Wrap paths such as `"D:\my works\project\app.log"` in double quotes in `cmd.exe`.
- **Pass a `.log` file path:** `ctxtrim log` targets a log file rather than a folder.
- **Keep a Git baseline aligned:** Ensure your branch has a commit baseline (`git fetch origin && git reset --mixed origin/main`) so `ctxtrim diff` can compare changes cleanly.
