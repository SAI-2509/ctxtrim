import { describe, expect, it } from 'vitest';
import { countTokens, formatTokenCount } from '../src/tokenizer.js';

describe('countTokens', () => {
  it('returns zero for an empty string', () => {
    expect(countTokens('')).toBe(0);
  });

  it('counts code blocks', () => {
    const code = '```ts\nconst answer = 42;\nconsole.log(answer);\n```';
    expect(countTokens(code)).toBeGreaterThan(0);
  });

  it('counts log lines', () => {
    const log = '2026-12-13T10:15:30.000Z ERROR request failed: ECONNRESET';
    expect(countTokens(log)).toBeGreaterThan(0);
  });

  it('counts diff hunks', () => {
    const diff = '@@ -1,2 +1,2 @@\n-oldValue();\n+newValue();';
    expect(countTokens(diff)).toBeGreaterThan(0);
  });
});

describe('formatTokenCount', () => {
  it('groups smaller counts', () => {
    expect(formatTokenCount(2310)).toBe('2,310');
  });

  it('uses compact notation for large counts', () => {
    expect(formatTokenCount(42_310)).toBe('42.3k');
    expect(formatTokenCount(42_000)).toBe('42k');
  });
});
