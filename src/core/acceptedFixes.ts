import type { TextIssue } from '../types';
import { splitIntoSentences } from './sentenceSplitter';

export interface EditedRange {
  start: number;
  end: number;
}

/**
 * Normalizes a fragment for exact-match comparison (collapses whitespace, trims).
 */
export function normalizeAcceptedFragment(fragment: string): string {
  return fragment.replace(/\s+/g, ' ').trim().toLowerCase();
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  if (aStart === aEnd) {
    return aStart >= bStart && aStart <= bEnd;
  }
  if (bStart === bEnd) {
    return bStart >= aStart && bStart <= aEnd;
  }
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Given the text AFTER applying one or more MakeSenseCheck replacements,
 * returns the exact sentence strings that:
 *  1) were modified by at least one applied replacement, AND
 *  2) have NO remaining unfixed issues overlapping them.
 *
 * Seeding these sentences into the background sentence LRU cache prevents the LLM
 * from re-evaluating already-fixed sentences when the user continues typing new sentences.
 */
export function collectCleanFixedSentences(
  textAfterFix: string,
  editedRangesInNewText: EditedRange[],
  remainingIssues: Array<Pick<TextIssue, 'startOffset' | 'endOffset'>>
): string[] {
  if (!textAfterFix.trim() || editedRangesInNewText.length === 0) {
    return [];
  }

  const sentences = splitIntoSentences(textAfterFix);
  const clean: string[] = [];

  for (const s of sentences) {
    if (s.text.length < 3 || !/[А-Яа-яЁё]/.test(s.text)) {
      continue;
    }

    const wasTouched = editedRangesInNewText.some((r) =>
      rangesOverlap(r.start, r.end, s.startOffset, s.endOffset)
    );
    if (!wasTouched) continue;

    const hasRemainingIssue = remainingIssues.some((iss) =>
      rangesOverlap(iss.startOffset, iss.endOffset, s.startOffset, s.endOffset)
    );
    if (hasRemainingIssue) continue;

    clean.push(s.text);
  }

  return clean;
}

/**
 * Returns true if an LLM style/logic issue is nitpicking a fragment that was already
 * produced by an accepted MakeSenseCheck replacement in the same field.
 * Spelling and punctuation issues are never suppressed so real errors introduced
 * by subsequent edits are still caught.
 */
export function isNitpickOnAcceptedFragment(
  issue: Pick<TextIssue, 'source' | 'category' | 'originalFragment'>,
  acceptedFragments: ReadonlySet<string> | undefined
): boolean {
  if (!acceptedFragments || acceptedFragments.size === 0) return false;
  if (issue.source !== 'llm') return false;
  if (issue.category !== 'style' && issue.category !== 'logic') return false;

  const norm = normalizeAcceptedFragment(issue.originalFragment);
  if (norm.length < 3) return false;

  if (acceptedFragments.has(norm)) return true;

  for (const accepted of acceptedFragments) {
    if (accepted.length >= norm.length && accepted.includes(norm)) {
      return true;
    }
  }
  return false;
}
