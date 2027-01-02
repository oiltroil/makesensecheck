import type { RawLlmIssue, TextIssue } from '../types';

function normalizeSoft(str: string): string {
  return str
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»„“"”]/g, '"')
    .replace(/[—–−]/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ');
}

function findAllOccurrences(haystack: string, needle: string): number[] {
  const result: number[] = [];
  if (!needle) return result;
  let idx = haystack.indexOf(needle, 0);
  while (idx !== -1) {
    result.push(idx);
    idx = haystack.indexOf(needle, idx + 1);
  }
  return result;
}

/**
 * Resolves a fragment returned by an LLM into exact [start, end] offsets inside `fullText`,
 * using a search window [windowStart, windowEnd] and contextSnippet for disambiguation.
 */
export function resolveFragmentOffsets(
  fullText: string,
  originalFragment: string,
  contextSnippet: string,
  windowStart = 0,
  windowEnd = fullText.length
): { startOffset: number; endOffset: number } | null {
  const fragment = originalFragment.trim();
  if (!fragment) return null;

  const safeStart = Math.max(0, windowStart);
  const safeEnd = Math.min(fullText.length, windowEnd);
  const slice = fullText.slice(safeStart, safeEnd);

  // 1. Exact contextSnippet localization (most accurate for duplicate words)
  if (contextSnippet && contextSnippet.trim().length >= fragment.length) {
    const cleanCtx = contextSnippet.trim();
    const ctxIdx = slice.indexOf(cleanCtx);
    if (ctxIdx !== -1 && slice.indexOf(cleanCtx, ctxIdx + 1) === -1) {
      const fragInCtx = cleanCtx.indexOf(fragment);
      if (fragInCtx !== -1 && cleanCtx.indexOf(fragment, fragInCtx + 1) === -1) {
        const startOffset = safeStart + ctxIdx + fragInCtx;
        return { startOffset, endOffset: startOffset + fragment.length };
      }
    }
  }

  // 2. Exact match within slice, disambiguated by surrounding context overlap
  const exactMatches = findAllOccurrences(slice, fragment);
  if (exactMatches.length === 1) {
    const startOffset = safeStart + exactMatches[0];
    return { startOffset, endOffset: startOffset + fragment.length };
  }
  // 3. Soft-normalized match (handles ё/е, quote variants, dash variants, case)
  // Build index mapping from normalized string back to original slice indices
  const normChars: string[] = [];
  const origIdxMap: number[] = [];
  let prevSpace = false;
  for (let i = 0; i < slice.length; i++) {
    let ch = slice[i].toLowerCase();
    if (/\s/.test(ch)) {
      if (prevSpace) continue;
      ch = ' ';
      prevSpace = true;
    } else {
      prevSpace = false;
      if (ch === 'ё') ch = 'е';
      else if (/[«»„“"”]/.test(ch)) ch = '"';
      else if (/[—–−]/.test(ch)) ch = '-';
    }
    normChars.push(ch);
    origIdxMap.push(i);
  }
  const normSlice = normChars.join('');
  const normFrag = normalizeSoft(fragment);

  const normMatches = findAllOccurrences(normSlice, normFrag);
  if (normMatches.length > 0 && normFrag.length > 0) {
    let bestNormIdx = normMatches[0];
    if (normMatches.length > 1) {
      // Only a unique, anchored context may choose among identical fragments.
      const context = normalizeSoft(contextSnippet || '').trim();
      const within = findAllOccurrences(context, normFrag);
      const positions = findAllOccurrences(normSlice, context);
      if (within.length !== 1 || positions.length !== 1) return null;
      bestNormIdx = positions[0] + within[0];
    }
    const rawStart = origIdxMap[bestNormIdx];
    const lastNormPos = Math.min(origIdxMap.length - 1, bestNormIdx + normFrag.length - 1);
    const rawEnd = origIdxMap[lastNormPos] + 1;
    return { startOffset: safeStart + rawStart, endOffset: safeStart + rawEnd };
  }

  // Approximate text is unsafe to replace in an editor.
  return null;
}

/**
 * Converts RawLlmIssue[] to anchored TextIssue[] within a given sentence span or full text.
 */
export function anchorIssuesToText(
  rawIssues: RawLlmIssue[],
  fullText: string,
  windowStart = 0,
  windowEnd = fullText.length,
  sentenceHash?: string
): TextIssue[] {
  const anchored: TextIssue[] = [];

  for (const raw of rawIssues) {
    if (!raw.originalFragment?.trim()) continue;
    // Never anchor LLM hallucinations about the synthetic mention placeholder or U+FFFC sentinel
    if (
      raw.originalFragment.includes('\uFFFC') ||
      raw.originalFragment.includes('@упоминание')
    ) {
      continue;
    }
    // Skip no-op replacements where the only replacement equals the original fragment
    const cleanedReplacements = (raw.replacements ?? [])
      .map((r) => (typeof r === 'string' ? r.trim() : ''))
      .filter((r) => r.length > 0 && r !== raw.originalFragment.trim());

    const loc =
      resolveFragmentOffsets(
        fullText,
        raw.originalFragment,
        raw.contextSnippet ?? '',
        windowStart,
        windowEnd
      );

    if (!loc || loc.endOffset <= loc.startOffset) continue;

    // Extract actual substring from fullText so replacement is always consistent
    const actualFragment = fullText.slice(loc.startOffset, loc.endOffset);
    if (actualFragment.includes('\uFFFC')) continue;
    const letter = /[\p{L}\p{N}_]/u;
    if ((letter.test(actualFragment[0]) && letter.test(fullText[loc.startOffset - 1] ?? '')) ||
        (letter.test(actualFragment.at(-1)!) && letter.test(fullText[loc.endOffset] ?? ''))) continue;
    const actualNorm = actualFragment.replace(/\u00A0/g, ' ');
    const finalReplacements = cleanedReplacements.filter(
      (r) => r !== actualFragment && r.replace(/\u00A0/g, ' ') !== actualNorm
    );
    // Compare with the real text too, since an anchor may normalize ё or quotes.
    if (!finalReplacements.length && (raw.category !== 'logic' || raw.replacements.length > 0)) continue;

    anchored.push({
      ...raw,
      originalFragment: actualFragment,
      replacements: finalReplacements.slice(0, 3),
      startOffset: loc.startOffset,
      endOffset: loc.endOffset,
      source: 'llm',
      sentenceHash,
    });
  }

  return anchored;
}
