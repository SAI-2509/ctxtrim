import { readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import clipboard from 'clipboardy';
import { getDiffEntries, type DiffEntry, type DiffTag } from './diff.js';
import { pruneLog } from './log.js';
import { countTokens } from './tokenizer.js';

export type BudgetSource = 'diff' | 'log' | 'tab';

export interface BudgetEntry {
  source: BudgetSource;
  path: string;
  tokens: number;
  tags: string[];
  content: string;
  trimmedContent?: string;
  isActive?: boolean;
  isDirty?: boolean;
  criticalTokens?: number;
}

export interface BudgetOptions {
  cwd?: string;
  limit?: number;
  logFiles?: string[];
  tabsFile?: string;
}

export interface BudgetReport {
  limit: number;
  totalTokens: number;
  entries: BudgetEntry[];
  recommendations: string[];
}

export interface BudgetBundle {
  bundle: string;
  beforeTokens: number;
  afterTokens: number;
  trimmedEntries: string[];
}

interface TabMetadata {
  path: string;
  tokens: number;
  isDirty: boolean;
  isActive: boolean;
}

const ACTIONABLE = /\b(ERROR|FATAL|EXCEPTION|WARN|WARNING|PANIC|FAIL|ERR|Traceback)\b/i;
const DIFF_TAG_ORDER: DiffTag[] = ['WHITESPACE_ONLY', 'LOCKFILE', 'GENERATED'];

function walkLogFiles(directory: string): string[] {
  let items;
  try {
    items = readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const item of items) {
    if (item.name === '.git' || item.name === 'node_modules' || item.name === 'dist' || item.name === 'coverage') continue;
    const fullPath = join(directory, item.name);
    if (item.isDirectory()) files.push(...walkLogFiles(fullPath));
    else if (item.isFile() && item.name.toLowerCase().endsWith('.log')) files.push(fullPath);
  }
  return files;
}

function readText(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

function readTabs(tabsFile: string, cwd: string): BudgetEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(tabsFile, 'utf8')) as unknown;
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((item: unknown): BudgetEntry[] => {
    if (typeof item !== 'object' || item === null) return [];
    const value = item as Partial<TabMetadata>;
    if (typeof value.path !== 'string') return [];
    const filePath = resolve(cwd, value.path);
    const content = readText(filePath);
    const tokens = typeof value.tokens === 'number' && Number.isFinite(value.tokens) && value.tokens >= 0
      ? value.tokens
      : countTokens(content);
    return [{
      source: 'tab',
      path: value.path,
      tokens,
      tags: [value.isActive ? 'ACTIVE' : 'INACTIVE', ...(value.isDirty ? ['DIRTY'] : [])],
      content: content || `[Open tab: ${value.path}]`,
      isActive: Boolean(value.isActive),
      isDirty: Boolean(value.isDirty),
    }];
  });
}

function recommendationsFor(entries: BudgetEntry[], total: number, limit: number): string[] {
  const recommendations: string[] = [];
  for (const tag of DIFF_TAG_ORDER) {
    const matches = entries.filter((entry) => entry.source === 'diff' && entry.tags.includes(tag));
    if (matches.length > 0) recommendations.push(`Trim ${matches.length} ${tag.toLowerCase().replaceAll('_', ' ')} diff${matches.length === 1 ? '' : 's'} first.`);
  }
  if (entries.some((entry) => entry.source === 'log')) recommendations.push('Use pruned logs; error and warning context is retained.');
  if (entries.some((entry) => entry.source === 'tab' && !entry.isActive)) recommendations.push('Close or exclude inactive open tabs to reduce context.');
  if (total > limit) recommendations.push(`The bundle is ${total - limit} tokens over the ${limit} token limit; trim the largest remaining sources.`);
  else recommendations.push('The current context is within the token limit.');
  return recommendations;
}

/** Gather diffs, log files, and optional editor open-tab metadata. */
export function collectBudget(options: BudgetOptions = {}): BudgetReport {
  const cwd = resolve(options.cwd ?? process.cwd());
  const limit = options.limit ?? 8_000;
  const entries: BudgetEntry[] = [];
  const diffs: DiffEntry[] = getDiffEntries(cwd);
  for (const diff of diffs) {
    entries.push({
      source: 'diff', path: diff.filePath, tokens: diff.tokens, tags: [...diff.tags],
      content: diff.rawDiff, trimmedContent: diff.trimmedDiff,
    });
  }

  const logPaths = new Set([
    ...walkLogFiles(cwd),
    ...(options.logFiles ?? []).map((path) => resolve(cwd, path)),
  ]);
  for (const path of [...logPaths].sort()) {
    const raw = readText(path);
    if (!raw) continue;
    const pruned = pruneLog(raw);
    const criticalTokens = countTokens(pruned.prunedLog.split(/\r?\n/).filter((line) => ACTIONABLE.test(line)).join('\n'));
    entries.push({
      source: 'log', path: relative(cwd, path) || path,
      tokens: pruned.originalTokens,
      tags: [`PRUNED (${pruned.prunedTokens} tokens)`, ...(pruned.stats.keptErrorWindows > 0 ? ['ERROR/WARN CONTEXT'] : [])],
      content: pruned.prunedLog,
      criticalTokens,
    });
  }

  const tabsFile = options.tabsFile ?? join(homedir(), '.cache', 'ctxtrim', 'tabs.json');
  entries.push(...readTabs(tabsFile, cwd));
  entries.sort((a, b) => b.tokens - a.tokens);
  const totalTokens = entries.reduce((sum, entry) => sum + entry.tokens, 0);
  return { limit, totalTokens, entries, recommendations: recommendationsFor(entries, totalTokens, limit) };
}

function makeBundle(entries: BudgetEntry[], content: Map<BudgetEntry, string>): string {
  const parts = ['# ctxtrim context bundle'];
  for (const entry of entries) {
    const body = content.get(entry) ?? entry.content;
    if (!body.trim()) continue;
    parts.push(`## ${entry.source}: ${entry.path}\n\n${body}`);
  }
  return `${parts.join('\n\n')}\n`;
}

function contextualLogOnly(log: string): string {
  const lines = log.split(/\r?\n/);
  const keep = new Set<number>();
  lines.forEach((line, index) => {
    if (!ACTIONABLE.test(line)) return;
    for (let cursor = Math.max(0, index - 3); cursor <= Math.min(lines.length - 1, index + 8); cursor += 1) keep.add(cursor);
  });
  return lines.filter((_line, index) => keep.has(index)).join('\n');
}

function shorten(text: string, targetTokens: number, label: string): string {
  if (countTokens(text) <= targetTokens) return text;
  const lines = text.split(/\r?\n/);
  const suffix = `\n... [ctxtrim trimmed ${label}] ...`;
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = `${lines.slice(0, mid).join('\n')}${suffix}`;
    if (countTokens(candidate) <= targetTokens) low = mid;
    else high = mid - 1;
  }
  if (low === 0) return targetTokens > countTokens(suffix) ? suffix.trimStart() : '';
  return `${lines.slice(0, low).join('\n')}${suffix}`;
}

/** Apply low-signal reductions and format a Markdown prompt bundle. */
export function buildBudgetBundle(report: BudgetReport, limit = report.limit): BudgetBundle {
  const entries = report.entries;
  const content = new Map<BudgetEntry, string>(entries.map((entry) => [entry, entry.content]));
  const trimmedEntries: string[] = [];
  const beforeTokens = report.totalTokens;
  const emittedTokens = (): number => countTokens(makeBundle(entries, content));
  if (emittedTokens() > limit) for (const tag of DIFF_TAG_ORDER) {
    for (const entry of entries.filter((value) => value.source === 'diff' && value.tags.includes(tag))) {
      content.set(entry, entry.trimmedContent ?? entry.content);
      trimmedEntries.push(`${entry.source}:${entry.path} (${tag})`);
      if (emittedTokens() <= limit) break;
    }
    if (emittedTokens() <= limit) break;
  }

  // Logs are already deduplicated and frame-collapsed. If the budget is still
  // exceeded, reduce them to actionable lines with their adjacent context.
  if (emittedTokens() > limit) {
    for (const entry of entries.filter((value) => value.source === 'log')) {
      const compacted = contextualLogOnly(content.get(entry) ?? '');
      if (compacted !== content.get(entry)) {
        content.set(entry, compacted);
        trimmedEntries.push(`${entry.source}:${entry.path} (kept error context)`);
      }
      if (emittedTokens() <= limit) break;
    }
  }

  // Last resort: trim inactive tabs before active tabs, then large diffs. Each
  // diff retains its leading headers/hunk context; active tab contents are kept.
  if (emittedTokens() > limit) {
    const candidates = entries
      .filter((entry) => (entry.source === 'tab' && !entry.isActive) || entry.source === 'diff')
      .sort((a, b) => {
        const priority = (entry: BudgetEntry): number => entry.source === 'tab'
          ? (entry.isDirty ? 1 : 0)
          : 2;
        return priority(a) - priority(b) || b.tokens - a.tokens;
      });
    for (const entry of candidates) {
      const current = content.get(entry) ?? '';
      const total = emittedTokens();
      const excess = total - limit;
      const currentTokens = countTokens(current);
      const target = Math.max(0, currentTokens - excess);
      let compacted = shorten(current, target, entry.path);
      if (entry.source === 'diff' && compacted.length === 0) {
        compacted = `... [diff retained: ${entry.path}] ...`;
      }
      if (compacted !== current) {
        content.set(entry, compacted);
        trimmedEntries.push(`${entry.source}:${entry.path} (oversized)`);
      }
      if (emittedTokens() <= limit) break;
    }
  }

  const bundle = makeBundle(entries, content);
  const afterTokens = countTokens(bundle);
  return { bundle, beforeTokens, afterTokens, trimmedEntries };
}

/** Copy the generated bundle if a system clipboard is available. */
export async function copyBudgetBundle(bundle: string): Promise<boolean> {
  try {
    await clipboard.write(bundle);
    return true;
  } catch {
    return false;
  }
}

