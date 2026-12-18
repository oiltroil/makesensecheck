import { chooseEdits, isBatchFixable } from './issueRanges';
import type { IssueCategory, TextIssue } from '../types';
import { collectCleanFixedSentences, type EditedRange } from './acceptedFixes';

export interface AppliedEditMeta {
  id: string;
  start: number;
  end: number;
  delta: number;
  replacement: string;
}

export interface ApplyIssuesResult {
  text: string;
  remainingIssues: TextIssue[];
  cleanSentences: string[];
  appliedCount: number;
  editedRanges: EditedRange[];
}

export function shiftIssuesAfterEdits(
  issues: TextIssue[],
  appliedIds: ReadonlySet<string>,
  appliedEdits: AppliedEditMeta[]
): TextIssue[] {
  return issues
    .filter((i) => !appliedIds.has(i.id) && !appliedEdits.some(
      e => e.start < i.endOffset && i.startOffset < e.end
    ))
    .map((i) => {
      let shift = 0;
      for (const edit of appliedEdits) {
        if (edit.end <= i.startOffset) {
          shift += edit.delta;
        }
      }
      return shift !== 0
        ? { ...i, startOffset: i.startOffset + shift, endOffset: i.endOffset + shift }
        : i;
    });
}

export function computeFinalEditedRanges(appliedEdits: AppliedEditMeta[]): EditedRange[] {
  return appliedEdits.map((edit) => {
    let shiftBefore = 0;
    for (const other of appliedEdits) {
      if (other !== edit && other.end <= edit.start) {
        shiftBefore += other.delta;
      }
    }
    const finalStart = edit.start + shiftBefore;
    return { start: finalStart, end: finalStart + edit.replacement.length };
  });
}

export function applySingleIssueToText(
  text: string,
  issues: TextIssue[],
  issue: TextIssue,
  replacement: string
): ApplyIssuesResult {
  return applyChosen(text, issues, chooseEdits(text, [issue], replacement));
}

export function applyBatchIssuesToText(
  text: string,
  issues: TextIssue[],
  category?: IssueCategory
): ApplyIssuesResult {
  const candidates = issues.filter(i => (!category || i.category === category) && isBatchFixable(i));
  return applyChosen(text, issues, chooseEdits(text, candidates));
}

// For benchmark replay of the first suggestions, including manual-only ones.
// UI actions must use the guarded batch or apply an explicit single choice.
export function replayFirstSuggestions(text: string, issues: TextIssue[]): ApplyIssuesResult {
  return applyChosen(text, issues, chooseEdits(text, issues));
}

function applyChosen(text: string, issues: TextIssue[], chosen: ReturnType<typeof chooseEdits>): ApplyIssuesResult {
  const appliedIds = new Set<string>();
  const appliedEdits: AppliedEditMeta[] = [];
  let nextText = text;
  for (const [{ start, originalFragment, replacement }, { id }] of chosen) {
    const end = start + originalFragment.length;
    nextText = nextText.slice(0, start) + replacement + nextText.slice(end);
    appliedIds.add(id);
    appliedEdits.push({ id, start, end, delta: replacement.length - originalFragment.length, replacement });
  }

  if (appliedEdits.length === 0) {
    return {
      text,
      remainingIssues: issues,
      cleanSentences: [],
      appliedCount: 0,
      editedRanges: [],
    };
  }

  const remainingIssues = shiftIssuesAfterEdits(issues, appliedIds, appliedEdits);
  const editedRanges = computeFinalEditedRanges(appliedEdits);
  const cleanSentences = collectCleanFixedSentences(nextText, editedRanges, remainingIssues);

  return {
    text: nextText,
    remainingIssues,
    cleanSentences,
    appliedCount: appliedEdits.length,
    editedRanges,
  };
}
