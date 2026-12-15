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

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Uint16Array(n + 1);
  let curr = new Uint16Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ai = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ai === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n];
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
    if (ctxIdx !== -1) {
      const fragInCtx = cleanCtx.indexOf(fragment);
      if (fragInCtx !== -1) {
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
  if (exactMatches.length > 1) {
    const normCtx = normalizeSoft(contextSnippet || '');
    let bestIdx = exactMatches[0];
    let bestScore = -1;
    for (const pos of exactMatches) {
      const localCtx = normalizeSoft(
        slice.slice(Math.max(0, pos - 24), Math.min(slice.length, pos + fragment.length + 24))
      );
      let score = 0;
      if (normCtx && localCtx.includes(normCtx)) score += 100;
      else if (normCtx) {
        const words = normCtx.split(' ').filter((w) => w.length > 1);
        for (const w of words) {
          if (localCtx.includes(w)) score += w.length;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = pos;
      }
    }
    const startOffset = safeStart + bestIdx;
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
    if (normMatches.length > 1 && contextSnippet) {
      const normCtx = normalizeSoft(contextSnippet);
      let bestScore = -1;
      for (const pos of normMatches) {
        const localCtx = normSlice.slice(
          Math.max(0, pos - 24),
          Math.min(normSlice.length, pos + normFrag.length + 24)
        );
        let score = 0;
        if (normCtx && localCtx.includes(normCtx)) score += 100;
        else if (normCtx) {
          for (const w of normCtx.split(' ')) {
            if (w.length > 1 && localCtx.includes(w)) score += w.length;
          }
        }
        if (score > bestScore) {
          bestScore = score;
          bestNormIdx = pos;
        }
      }
    }
    const rawStart = origIdxMap[bestNormIdx];
    const lastNormPos = Math.min(origIdxMap.length - 1, bestNormIdx + normFrag.length - 1);
    const rawEnd = origIdxMap[lastNormPos] + 1;
    return { startOffset: safeStart + rawStart, endOffset: safeStart + rawEnd };
  }

  // 4. Sliding-window fuzzy match (only for fragments >= 4 chars, max ~20% edit distance)
  if (normFrag.length >= 4 && normSlice.length >= normFrag.length && normSlice.length <= 2000) {
    const targetLen = normFrag.length;
    const maxAllowedDist = Math.max(1, Math.floor(targetLen * 0.22));
    let bestDist = maxAllowedDist + 1;
    let bestPos = -1;

    for (let pos = 0; pos <= normSlice.length - targetLen; pos++) {
      // Quick character overlap pre-filter
      const candidate = normSlice.slice(pos, pos + targetLen);
      const dist = levenshtein(candidate, normFrag);
      if (dist < bestDist) {
        bestDist = dist;
        bestPos = pos;
        if (dist === 1) break;
      }
    }

    if (bestPos !== -1 && bestDist <= maxAllowedDist) {
      const rawStart = origIdxMap[bestPos];
      const lastNormPos = Math.min(origIdxMap.length - 1, bestPos + targetLen - 1);
      const rawEnd = origIdxMap[lastNormPos] + 1;
      return { startOffset: safeStart + rawStart, endOffset: safeStart + rawEnd };
    }
  }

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
      ) ??
      resolveFragmentOffsets(fullText, raw.originalFragment, raw.contextSnippet ?? '');

    if (!loc || loc.endOffset <= loc.startOffset) continue;

    // Extract actual substring from fullText so replacement is always consistent
    const actualFragment = fullText.slice(loc.startOffset, loc.endOffset);
    if (actualFragment.includes('\uFFFC')) continue;
    const finalReplacements = cleanedReplacements.filter((r) => r !== actualFragment);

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
