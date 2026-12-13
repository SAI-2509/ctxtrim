import { execFileSync } from 'node:child_process';
import { countTokens } from './tokenizer.js';

export type DiffTag = 'LOCKFILE' | 'GENERATED' | 'WHITESPACE_ONLY';

export interface DiffEntry {
  filePath: string;
  rawDiff: string;
  tokens: number;
  linesAdded: number;
  linesRemoved: number;
  tags: DiffTag[];
  trimmedDiff: string;
}

const MAX_BUFFER = 50 * 1024 * 1024;
const LOCKFILES = new Set([
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'Cargo.lock',
  'poetry.lock', 'composer.lock', 'Gemfile.lock', 'go.sum',
]);

function runGit(args: string[], cwd: string): string {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: MAX_BUFFER,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    // A missing Git binary, a non-repository directory, or a repository without
    // a usable HEAD all mean there is no diff we can report for this command.
    return '';
  }
}

function unquotePath(path: string): string {
  if (!path.startsWith('"')) return path;
  try {
    return JSON.parse(path) as string;
  } catch {
    return path.slice(1, -1);
  }
}

function parseSections(diff: string): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let currentPath: string | undefined;
  let lines: string[] = [];

  const save = (): void => {
    if (!currentPath) return;
    const existing = sections.get(currentPath) ?? [];
    existing.push(lines.join('\n'));
    sections.set(currentPath, existing);
  };

  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) {
      save();
      const header = line.slice('diff --git '.length);
      const match = header.match(/^(?:"((?:\\.|[^"])*)"|(\S+))\s+(?:"((?:\\.|[^"])*)"|(\S+))$/);
      const rawPath = match ? (match[3] ?? match[4]) : undefined;
      currentPath = rawPath ? unquotePath(rawPath).replace(/^b\//, '') : undefined;
      lines = [line];
      continue;
    }
    if (currentPath) lines.push(line);
  }
  save();
  return sections;
}

function countChanges(rawDiff: string): { linesAdded: number; linesRemoved: number } {
  let linesAdded = 0;
  let linesRemoved = 0;
  for (const line of rawDiff.split(/\r?\n/)) {
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    if (line.startsWith('+')) linesAdded += 1;
    else if (line.startsWith('-')) linesRemoved += 1;
  }
  return { linesAdded, linesRemoved };
}

function isLockfile(filePath: string): boolean {
  return LOCKFILES.has(filePath.replaceAll('\\', '/').split('/').at(-1) ?? '');
}

function isGenerated(filePath: string): boolean {
  const normalized = filePath.replaceAll('\\', '/');
  return /(?:\.min\.(?:js|css)|\.map|\.snap|\.generated\.[^/]+)$/i.test(normalized)
    || /(?:^|\/)(?:dist|build|out|coverage)\//i.test(normalized);
}

function makeSummary(entry: Omit<DiffEntry, 'trimmedDiff'>): string {
  const label = `ctxtrim: ${entry.filePath} [${entry.tags.join(', ')}] +${entry.linesAdded} -${entry.linesRemoved}`;
  let saved = Math.max(0, entry.tokens - countTokens(label));
  let summary = `${label}; ${saved} tokens saved`;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const nextSaved = Math.max(0, entry.tokens - countTokens(summary));
    const next = `${label}; ${nextSaved} tokens saved`;
    if (next === summary) break;
    saved = nextSaved;
    summary = next;
  }
  return summary;
}

/** Collect and rank working tree and staged diffs for a repository. */
export function getDiffEntries(cwd = process.cwd()): DiffEntry[] {
  const working = parseSections(runGit(['diff', '--unified=3'], cwd));
  const staged = parseSections(runGit(['diff', '--cached', '--unified=3'], cwd));
  if (working.size === 0 && staged.size === 0) return [];

  const workingWithoutWhitespace = parseSections(runGit(['diff', '-w', '--unified=3'], cwd));
  const stagedWithoutWhitespace = parseSections(runGit(['diff', '--cached', '-w', '--unified=3'], cwd));
  const paths = new Set([...working.keys(), ...staged.keys()]);
  const entries: DiffEntry[] = [];

  for (const filePath of paths) {
    const rawDiff = [...(working.get(filePath) ?? []), ...(staged.get(filePath) ?? [])].join('\n');
    const { linesAdded, linesRemoved } = countChanges(rawDiff);
    const tags: DiffTag[] = [];
    if (isLockfile(filePath)) tags.push('LOCKFILE');
    if (isGenerated(filePath)) tags.push('GENERATED');
    if (!workingWithoutWhitespace.has(filePath) && !stagedWithoutWhitespace.has(filePath)) {
      tags.push('WHITESPACE_ONLY');
    }

    const base = {
      filePath,
      rawDiff,
      tokens: countTokens(rawDiff),
      linesAdded,
      linesRemoved,
      tags,
    };
    const trimmedDiff = tags.length > 0 ? makeSummary(base) : rawDiff;
    entries.push({ ...base, trimmedDiff });
  }

  return entries.sort((a, b) => b.tokens - a.tokens);
}

// Descriptive alias for callers that prefer an explicit verb.
export const collectDiffs = getDiffEntries;
