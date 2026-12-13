import { describe, expect, it } from 'vitest';
import { pruneLog } from '../src/log.js';

describe('pruneLog', () => {
  it('prunes a multi-thousand-line log while preserving actionable windows', () => {
    const lines = ['2026-12-13 10:00:00 INFO service started'];
    for (let index = 0; index < 1200; index += 1) {
      lines.push(`2026-12-13 10:00:01 DEBUG poll cycle ${index}`);
      lines.push(`2026-12-13T10:00:02.000Z INFO cache heartbeat`);
      lines.push(`2026-12-13T10:00:03.000Z INFO cache heartbeat`);
    }
    lines.push('Worker connected');
    lines.push('Worker connected');
    lines.push('\u001b[31m2026-12-13T10:30:00.000Z ERROR payment request failed\u001b[0m');
    lines.push('request id: 9a21');
    for (let index = 0; index < 12; index += 1) {
      lines.push(`    at handler${index} (node_modules/framework/lib/handler.js:${index + 1}:4)`);
    }
    lines.push('2026-12-13 10:31:00 WARN retrying request');
    lines.push('warning context remains visible');
    const raw = lines.join('\n');

    const result = pruneLog(raw);
    expect(result.prunedLog).not.toContain('\u001b[');
    expect(result.prunedLog).toContain('ERROR payment request failed');
    expect(result.prunedLog).toContain('WARN retrying request');
    expect(result.prunedLog).toContain('Worker connected [repeated x2]');
    expect(result.prunedLog).toContain('[collapsed 12 stack/framework frames]');
    expect(result.prunedLog).not.toContain('DEBUG poll cycle');
    expect(result.stats.dedupedLines).toBeGreaterThanOrEqual(1200);
    expect(result.stats.collapsedFrames).toBe(12);
    expect(result.stats.keptErrorWindows).toBe(3);
    expect(result.prunedTokens).toBeLessThan(result.originalTokens);
  });

  it('normalizes timestamped lines only for deduplication', () => {
    const result = pruneLog([
      '2026-12-13T10:00:00.000Z Connection reset',
      '2026-12-13T10:00:01.000Z Connection reset',
    ].join('\n'));

    expect(result.prunedLog).toBe('2026-12-13T10:00:00.000Z Connection reset [repeated x2]');
    expect(result.stats.dedupedLines).toBe(1);
  });
});
