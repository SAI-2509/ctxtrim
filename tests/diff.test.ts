import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getDiffEntries } from '../src/diff.js';

const temporaryRepos: string[] = [];

function createRepo(files: Record<string, string>): string {
  const directory = mkdtempSync(join(tmpdir(), 'ctxtrim-diff-'));
  temporaryRepos.push(directory);
  execFileSync('git', ['init', '-q'], { cwd: directory });
  execFileSync('git', ['config', 'user.email', 'ctxtrim@example.test'], { cwd: directory });
  execFileSync('git', ['config', 'user.name', 'ctxtrim tests'], { cwd: directory });
  for (const [path, contents] of Object.entries(files)) {
    const fullPath = join(directory, path);
    mkdirSync(join(fullPath, '..'), { recursive: true });
    writeFileSync(fullPath, contents);
  }
  execFileSync('git', ['add', '.'], { cwd: directory });
  execFileSync('git', ['commit', '-qm', 'initial'], { cwd: directory });
  return directory;
}

function replaceFile(directory: string, path: string, contents: string): void {
  const fullPath = join(directory, path);
  mkdirSync(join(fullPath, '..'), { recursive: true });
  writeFileSync(fullPath, contents);
}

afterEach(() => {
  for (const directory of temporaryRepos.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('getDiffEntries', () => {
  it('returns no entries for a directory without Git history', () => {
    const directory = mkdtempSync(join(tmpdir(), 'ctxtrim-no-git-'));
    temporaryRepos.push(directory);
    expect(getDiffEntries(directory)).toEqual([]);
  });

  it('flags nested lockfiles and replaces the verbose diff with a summary', () => {
    const directory = createRepo({ 'packages/app/package-lock.json': '{"old":true}\n' });
    replaceFile(directory, 'packages/app/package-lock.json', '{"new":true}\n');

    const entry = getDiffEntries(directory)[0];
    expect(entry.filePath).toBe('packages/app/package-lock.json');
    expect(entry.tags).toContain('LOCKFILE');
    expect(entry.trimmedDiff).toContain('LOCKFILE');
    expect(entry.trimmedDiff).toContain('tokens saved');
    expect(entry.rawDiff).toContain('"new"');
  });

  it.each(['src/app.min.js', 'src/app.map', 'src/app.snap', 'src/app.generated.ts', 'dist/app.js'])(
    'flags generated file %s',
    (path) => {
      const directory = createRepo({ [path]: 'old value\n' });
      replaceFile(directory, path, 'new value\n');
      expect(getDiffEntries(directory).find((entry) => entry.filePath === path)?.tags).toContain('GENERATED');
    },
  );

  it('flags whitespace-only edits and reports line totals', () => {
    const directory = createRepo({ 'src/code.ts': 'const value = 1;\n' });
    replaceFile(directory, 'src/code.ts', 'const  value = 1;\n');

    const entry = getDiffEntries(directory)[0];
    expect(entry.tags).toContain('WHITESPACE_ONLY');
    expect(entry.linesAdded).toBe(1);
    expect(entry.linesRemoved).toBe(1);
    expect(entry.trimmedDiff).toContain('WHITESPACE_ONLY');
  });

  it('keeps real code hunks and includes staged changes', () => {
    const directory = createRepo({ 'src/code.ts': 'export const value = 1;\n' });
    replaceFile(directory, 'src/code.ts', 'export const value = 2;\n');
    execFileSync('git', ['add', 'src/code.ts'], { cwd: directory });
    replaceFile(directory, 'src/code.ts', 'export const value = 3;\n');

    const entry = getDiffEntries(directory)[0];
    expect(entry.tags).toEqual([]);
    expect(entry.trimmedDiff).toBe(entry.rawDiff);
    expect(entry.rawDiff).toContain('+export const value = 2;');
    expect(entry.rawDiff).toContain('+export const value = 3;');
  });
});
