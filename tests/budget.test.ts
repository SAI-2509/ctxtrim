import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildBudgetBundle, collectBudget } from '../src/budget.js';
import { countTokens } from '../src/tokenizer.js';

const temporaryDirectories: string[] = [];

function createRepo(): string {
  const cwd = mkdtempSync(join(tmpdir(), 'ctxtrim-budget-'));
  temporaryDirectories.push(cwd);
  execFileSync('git', ['init', '-q'], { cwd });
  execFileSync('git', ['config', 'user.email', 'ctxtrim@example.test'], { cwd });
  execFileSync('git', ['config', 'user.name', 'ctxtrim tests'], { cwd });
  writeFileSync(join(cwd, 'package-lock.json'), '{"packages":{}}\n');
  writeFileSync(join(cwd, 'src.ts'), 'export const value = 1;\n');
  execFileSync('git', ['add', '.'], { cwd });
  execFileSync('git', ['commit', '-qm', 'initial'], { cwd });
  return cwd;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('collectBudget', () => {
  it('calculates raw totals and ranks offenders by token cost', () => {
    const cwd = createRepo();
    writeFileSync(join(cwd, 'package-lock.json'), `${JSON.stringify({ packages: Array.from({ length: 80 }, (_, index) => `dependency-${index}`) })}\n`);
    const logPath = join(cwd, 'server.log');
    writeFileSync(logPath, Array.from({ length: 100 }, (_, index) => `routine event number ${index}`).join('\n'));
    const tabFile = join(cwd, 'tabs.json');
    writeFileSync(tabFile, JSON.stringify([{ path: 'src.ts', tokens: 5_000, isDirty: true, isActive: true }]));

    const report = collectBudget({ cwd, limit: 100, tabsFile: tabFile });
    expect(report.totalTokens).toBe(report.entries.reduce((sum, entry) => sum + entry.tokens, 0));
    expect(report.entries[0]?.source).toBe('tab');
    expect(report.entries[0]?.tokens).toBe(5_000);
    expect(report.entries.map((entry) => entry.source)).toContain('diff');
    expect(report.entries.map((entry) => entry.source)).toContain('log');
  });

  it('includes log paths passed explicitly outside the working directory', () => {
    const cwd = createRepo();
    const externalDirectory = mkdtempSync(join(tmpdir(), 'ctxtrim-budget-log-'));
    temporaryDirectories.push(externalDirectory);
    const logPath = join(externalDirectory, 'explicit.log');
    writeFileSync(logPath, 'A manually selected log line.');

    const report = collectBudget({ cwd, logFiles: [logPath], tabsFile: join(cwd, 'missing-tabs.json') });
    expect(report.entries.some((entry) => entry.source === 'log' && entry.path.endsWith('explicit.log'))).toBe(true);
  });

  it('trims low-signal diffs and logs while preserving actionable error lines', () => {
    const cwd = createRepo();
    const originalLockfile = Array.from({ length: 120 }, (_, index) => `package-${index}`).join('\n') + '\n';
    writeFileSync(join(cwd, 'package-lock.json'), originalLockfile);
    execFileSync('git', ['add', 'package-lock.json'], { cwd });
    execFileSync('git', ['commit', '-qm', 'large lockfile'], { cwd });
    writeFileSync(join(cwd, 'package-lock.json'), `${originalLockfile}package-extra\n`);

    const log = [
      ...Array.from({ length: 500 }, (_, index) => `routine line ${index} with low value details`),
      'ERROR database connection failed',
      'request id 42',
    ].join('\n');
    writeFileSync(join(cwd, 'server.log'), log);
    const report = collectBudget({ cwd, limit: 80, tabsFile: join(cwd, 'missing-tabs.json') });
    const bundle = buildBudgetBundle(report, 80);

    expect(report.totalTokens).toBeGreaterThan(80);
    expect(bundle.beforeTokens).toBe(report.totalTokens);
    expect(bundle.afterTokens).toBeLessThan(bundle.beforeTokens);
    expect(bundle.afterTokens).toBeLessThanOrEqual(80);
    expect(bundle.bundle).toContain('ERROR database connection failed');
    expect(bundle.trimmedEntries.some((entry) => entry.includes('LOCKFILE'))).toBe(true);
    expect(countTokens(bundle.bundle)).toBe(bundle.afterTokens);
  });
});
