# ctxtrim

**Pack, rank, and trim editor tabs, Git diffs, and noisy logs to fit any AI token budget—and copy the clean bundle straight to your clipboard.**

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
```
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
Package or install the `.vsix` build (`Extensions: Install from VSIX...` in VS Code) so VS Code updates `tabs.json` automatically as you switch files.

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

Pack the trimmed context and copy it directly to your clipboard (`Ctrl + V`):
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
Measure and extract only recent local edits against your Git baseline instead of pasting whole files:
```bash
ctxtrim diff
```

### 3. Prune Noisy Log Files (`log`)
Deduplicate repetitive status lines in a `.log` file while preserving error/warning lines and surrounding context:
```bash
ctxtrim log "path/to/error.log"
```

### 4. View All Flags
```bash
ctxtrim --help
ctxtrim budget --help
ctxtrim diff --help
ctxtrim log --help
```
