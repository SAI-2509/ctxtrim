import { encode } from 'gpt-tokenizer/encoding/o200k_base';

/** Count tokens using the offline o200k_base encoding. */
export function countTokens(text: string): number {
  return encode(text).length;
}

/** Format token counts with grouping for smaller values and compact k notation for large values. */
export function formatTokenCount(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens < 0) {
    throw new RangeError('Token count must be a finite, non-negative number');
  }

  if (tokens < 10_000) {
    return Math.round(tokens).toLocaleString('en-US');
  }

  const thousands = tokens / 1_000;
  return `${Number.isInteger(thousands) ? thousands.toFixed(0) : thousands.toFixed(1)}k`;
}
