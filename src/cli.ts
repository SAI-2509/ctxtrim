#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { Command } from 'commander';
import { buildBudgetBundle, collectBudget, copyBudgetBundle } from './budget.js';
import { getDiffEntries } from './diff.js';
import { pruneLog } from './log.js';
import { formatTokenCount } from './tokenizer.js';

const program = new Command();
program.name('ctxtrim').description('Estimate and trim noisy AI context inputs');

program.command('diff')
  .description('Summarize working tree and staged diffs')
  .action(() => {
    const entries = getDiffEntries();
    if (entries.length === 0) {
      process.stdout.write('No Git diffs found.\n');
      return;
    }
    process.stdout.write('SOURCE  TOKENS  +ADDED  -REMOVED  TAGS                     PATH\n');
    for (const entry of entries) {
      process.stdout.write(`diff    ${formatTokenCount(entry.tokens).padStart(6)}  ${String(entry.linesAdded).padStart(6)}  ${String(entry.linesRemoved).padStart(8)}  ${(entry.tags.join(', ') || '—').padEnd(24)} ${entry.filePath}\n`);
    }
  });

program.command('log')
  .description('Prune repetitive noise from a log file')
  .argument('<file>', 'path to the log file')
  .action((file: string) => {
    let rawLog: string;
    try {
      rawLog = readFileSync(file, 'utf8');
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      program.error(`Unable to read ${file}: ${reason}`);
      return;
    }
    const result = pruneLog(rawLog);
    const saved = Math.max(0, result.originalTokens - result.prunedTokens);
    const percent = result.originalTokens === 0 ? 0 : (saved / result.originalTokens) * 100;
    process.stdout.write(`Original: ${formatTokenCount(result.originalTokens)} tokens\n`);
    process.stdout.write(`Pruned:   ${formatTokenCount(result.prunedTokens)} tokens\n`);
    process.stdout.write(`Saved:    ${formatTokenCount(saved)} tokens (${percent.toFixed(1)}%)\n\n`);
    process.stdout.write(result.prunedLog);
    if (!result.prunedLog.endsWith('\n')) process.stdout.write('\n');
  });

program.command('budget')
  .description('Rank context sources and optionally emit a trimmed prompt bundle')
  .option('--limit <n>', 'maximum token budget', (value: string) => {
    const limit = Number(value);
    if (!Number.isFinite(limit) || limit < 0) throw new Error('--limit must be a non-negative number');
    return limit;
  }, 8_000)
  .option('--emit', 'trim the context bundle and copy it to the clipboard')
  .option('--json', 'print the budget report as JSON')
  .option('--log <file>', 'include a log file (may be passed more than once)', (file: string, files: string[] = []) => [...files, file], [] as string[])
  .action(async (options: { limit: number; emit?: boolean; json?: boolean; log: string[] }) => {
    const report = collectBudget({ limit: options.limit, logFiles: options.log });
    const bundleResult = options.emit ? buildBudgetBundle(report, options.limit) : undefined;
    if (options.json) {
      process.stdout.write(`${JSON.stringify({ ...report, bundle: bundleResult }, null, 2)}\n`);
      if (bundleResult) {
        const copied = await copyBudgetBundle(bundleResult.bundle);
        if (!copied) process.stderr.write('Clipboard unavailable; bundle is included in JSON output.\n');
      }
      return;
    }

    process.stdout.write(`Raw context: ${formatTokenCount(report.totalTokens)} tokens (limit ${formatTokenCount(options.limit)})\n\n`);
    if (report.entries.length === 0) {
      process.stdout.write('No diffs, log files, or open tabs found.\n');
    } else {
      process.stdout.write('RANK  SOURCE  TOKENS  TAGS / REASONS             PATH\n');
      report.entries.forEach((entry, index) => {
        process.stdout.write(`${String(index + 1).padStart(4)}  ${entry.source.padEnd(6)}  ${formatTokenCount(entry.tokens).padStart(6)}  ${(entry.tags.join(', ') || '—').padEnd(27)} ${entry.path}\n`);
      });
    }
    process.stdout.write('\nRecommendations:\n');
    for (const recommendation of report.recommendations) process.stdout.write(`- ${recommendation}\n`);

    if (!bundleResult) return;
    const copied = await copyBudgetBundle(bundleResult.bundle);
    process.stdout.write(`\n${formatTokenCount(bundleResult.beforeTokens)} tokens -> ${formatTokenCount(bundleResult.afterTokens)} tokens\n`);
    if (bundleResult.trimmedEntries.length > 0) process.stdout.write(`Trimmed: ${bundleResult.trimmedEntries.join(', ')}\n`);
    if (copied) {
      process.stdout.write('Context bundle copied to clipboard.\n');
    } else {
      process.stdout.write('Clipboard unavailable; writing the Markdown bundle to stdout.\n\n');
      process.stdout.write(bundleResult.bundle);
    }
  });

await program.parseAsync();
