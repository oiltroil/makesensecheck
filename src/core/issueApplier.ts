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
    .filter((i) => !appliedIds.has(i.id))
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
      if (other.end <= edit.start) {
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
  if (
    issue.startOffset < 0 ||
    issue.endOffset > text.length ||
    issue.endOffset < issue.startOffset
  ) {
    return {
      text,
      remainingIssues: issues,
      cleanSentences: [],
      appliedCount: 0,
      editedRanges: [],
    };
  }

  const nextText =
    text.slice(0, issue.startOffset) + replacement + text.slice(issue.endOffset);
  const edit: AppliedEditMeta = {
    id: issue.id,
    start: issue.startOffset,
    end: issue.endOffset,
    delta: replacement.length - (issue.endOffset - issue.startOffset),
    replacement,
  };
  const remainingIssues = shiftIssuesAfterEdits(issues, new Set([issue.id]), [edit]);
  const editedRanges: EditedRange[] = [
    { start: issue.startOffset, end: issue.startOffset + replacement.length },
  ];
  const cleanSentences = collectCleanFixedSentences(nextText, editedRanges, remainingIssues);

  return {
    text: nextText,
    remainingIssues,
    cleanSentences,
    appliedCount: 1,
    editedRanges,
  };
}

export function applyBatchIssuesToText(
  text: string,
  issues: TextIssue[],
  category?: IssueCategory
): ApplyIssuesResult {
  const candidates = [...issues]
    .filter((i) => (!category || i.category === category) && i.replacements.length > 0)
    .sort((a, b) => b.startOffset - a.startOffset);

  let nextText = text;
  let lastStart = Infinity;
  const appliedIds = new Set<string>();
  const appliedEdits: AppliedEditMeta[] = [];

  for (const iss of candidates) {
    if (
      iss.endOffset <= lastStart &&
      iss.startOffset >= 0 &&
      iss.endOffset <= nextText.length
    ) {
      const rep = iss.replacements[0];
      nextText = nextText.slice(0, iss.startOffset) + rep + nextText.slice(iss.endOffset);
      lastStart = iss.startOffset;
      appliedIds.add(iss.id);
      appliedEdits.push({
        id: iss.id,
        start: iss.startOffset,
        end: iss.endOffset,
        delta: rep.length - (iss.endOffset - iss.startOffset),
        replacement: rep,
      });
    }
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
