import { countTokens } from './tokenizer.js';

export interface LogPruneStats {
  dedupedLines: number;
  collapsedFrames: number;
  keptErrorWindows: number;
}

export interface PrunedLog {
  prunedLog: string;
  originalTokens: number;
  prunedTokens: number;
  stats: LogPruneStats;
}

interface LogLine {
  text: string;
  sourceIndex: number;
  keep: boolean;
}

const ACTIONABLE = /\b(ERROR|FATAL|EXCEPTION|WARN|WARNING|PANIC|FAIL|ERR|Traceback)\b/i;
const LOW_SIGNAL = /\b(DEBUG|TRACE|INFO)\b/i;
const ANSI = /\x1b\[[0-9;]*[a-zA-Z]/g;
const STACK_FRAME = /^\s*at\s+.+$/i;
const FRAME_PATH = /(?:node_modules[\\/]|(?:react|webpack|vite|next|express|angular|vue|spring|django|rails)[\\/])/i;

/** Remove a leading timestamp for comparisons, leaving the display line untouched. */
function comparisonText(line: string): string {
  return line
    .replace(/^\s*\[\d{4}-\d{2}-\d{2}[T ][^\]]+\]\s*/, '')
    .replace(/^\s*\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\s*/, '')
    .replace(/^\s*\[\d{2}:\d{2}:\d{2}(?:\.\d+)?\]\s*/, '')
    .replace(/^\s*\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}(?:,\d+|\.\d+)?\s*/, '');
}

function isStackOrFrameworkFrame(line: string): boolean {
  return STACK_FRAME.test(line) || FRAME_PATH.test(line);
}

/** Deterministically remove repetitive log noise while keeping error context. */
export function pruneLog(rawLog: string): PrunedLog {
  const originalTokens = countTokens(rawLog);
  const cleanedLines = rawLog.replace(ANSI, '').split(/\r?\n/);
  if (cleanedLines.at(-1) === '') cleanedLines.pop();

  const keepSourceIndexes = new Set<number>();
  let keptErrorWindows = 0;
  cleanedLines.forEach((line, index) => {
    if (!ACTIONABLE.test(line)) return;
    keptErrorWindows += 1;
    for (let context = Math.max(0, index - 3); context <= Math.min(cleanedLines.length - 1, index + 8); context += 1) {
      keepSourceIndexes.add(context);
    }
  });

  const deduped: LogLine[] = [];
  let dedupedLines = 0;
  for (let index = 0; index < cleanedLines.length;) {
    const text = cleanedLines[index] ?? '';
    const comparison = comparisonText(text);
    let end = index + 1;
    while (end < cleanedLines.length && comparisonText(cleanedLines[end] ?? '') === comparison) end += 1;
    const repeatedCount = end - index;
    const output = repeatedCount > 1 ? `${text} [repeated x${repeatedCount}]` : text;
    if (repeatedCount > 1) dedupedLines += repeatedCount - 1;
    deduped.push({
      text: output,
      sourceIndex: index,
      keep: Array.from({ length: repeatedCount }, (_, offset) => keepSourceIndexes.has(index + offset)).some(Boolean),
    });
    index = end;
  }

  const retained = deduped.filter((line) => line.keep || !LOW_SIGNAL.test(line.text));
  const collapsed: string[] = [];
  let collapsedFrames = 0;
  for (let index = 0; index < retained.length;) {
    if (!isStackOrFrameworkFrame(retained[index]?.text ?? '')) {
      collapsed.push(retained[index]?.text ?? '');
      index += 1;
      continue;
    }

    let end = index + 1;
    while (end < retained.length && isStackOrFrameworkFrame(retained[end]?.text ?? '')) end += 1;
    const frameCount = end - index;
    if (frameCount >= 4) {
      collapsed.push(`... [collapsed ${frameCount} stack/framework frames] ...`);
      collapsedFrames += frameCount;
    } else {
      collapsed.push(...retained.slice(index, end).map((line) => line.text));
    }
    index = end;
  }

  const prunedLog = collapsed.join('\n');
  return {
    prunedLog,
    originalTokens,
    prunedTokens: countTokens(prunedLog),
    stats: { dedupedLines, collapsedFrames, keptErrorWindows },
  };
}
