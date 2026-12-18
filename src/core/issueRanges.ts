import type { TextIssue } from '../types';

export interface IssueEdit {
  start: number;
  originalFragment: string;
  replacement: string;
}

// The suggestion card needs a readable phrase. Editing that whole phrase in a
// document, however, can destroy inline styles and move the caret unnecessarily.
export function issueEdit(issue: TextIssue, replacement = issue.replacements[0]): IssueEdit {
  const { originalFragment: old, startOffset } = issue;
  if (issue.category !== 'punctuation' || replacement === undefined || replacement === old) {
    return { start: startOffset, originalFragment: old, replacement: replacement ?? old };
  }
  let a = 0, b = old.length, c = replacement.length;
  while (a < b && a < c && old[a] === replacement[a]) a++;
  while (b > a && c > a && old[b - 1] === replacement[c - 1]) { b--; c--; }
  // Restrict narrowing to punctuation/spacing. Avoid splitting Unicode text,
  // and treat any lexical rewrite from a provider as one indivisible edit.
  const from = old.slice(a, b), to = replacement.slice(a, c);
  if (!/^[\p{P}\p{Zs}\t]*$/u.test(from + to)) {
    return { start: startOffset, originalFragment: old, replacement };
  }
  return { start: startOffset + a, originalFragment: from, replacement: to };
}

export function editBounds(issue: TextIssue) {
  const edit = issueEdit(issue);
  return { start: edit.start, end: edit.start + edit.originalFragment.length };
}

export function conflict(a: { start: number; end: number }, b: { start: number; end: number }) {
  // Adjacent edits are valid, but two insertions at the same offset compete.
  return a.start === b.start && a.end === b.end || a.start < b.end && b.start < a.end;
}

// Manual decisions stay on their cards. Only local, reversible edits from
// known rule families may enter a batch, including a category-filtered one.
export function isBatchFixable(issue: TextIssue): boolean {
  const fix = issue.replacements[0];
  const from = issue.originalFragment;
  if (issue.source !== 'local' || !issue.id.startsWith('msc-local-') || !fix || fix === from || /[\r\n\uFFFC]/.test(from + fix)) return false;
  if (issue.category === 'punctuation') {
    // Don't rewrite words, reorder tokens or remove punctuation in a bulk action.
    const normalize = (s: string) => s.replace(/[,\p{Zs}\t]/gu, '');
    return issue.replacements.length === 1 && normalize(from) === normalize(fix) &&
      !/-(?:vocname\d|takkak2|grnd)-/.test(issue.id) &&
      (!issue.id.includes('-interj-') || /^пожалуй(?:ста)? /i.test(from)) &&
      (!issue.id.includes('-paren-open-') || /пожалуйста,/i.test(from)) &&
      (from.match(/,/g)?.length ?? 0) <= (fix.match(/,/g)?.length ?? 0);
  }
  if (issue.category !== 'spelling') return false;
  if (/^msc-local-(?:layout-|mix-|dup-|gram-|morph-|word-break-|sp-known-)/.test(issue.id)) {
    return issue.replacements.length === 1;
  }
  if (/^msc-local-syn-(?:gov|sv|prep-agr|coord-subj|abbr)-/.test(issue.id)) return issue.replacements.length === 1;
  if (issue.id.startsWith('msc-local-syn-tsya-')) {
    return issue.replacements.length === 1 && from.replace(/ть?ся$/i, '') === fix.replace(/ть?ся$/i, '');
  }
  if (!issue.id.startsWith('msc-local-sp-')) return false;
  const a = from.toLowerCase(), b = fix.toLowerCase();
  if (!/^[а-яё]{4,}$/u.test(a) || !/^[а-яё]+$/u.test(b)) return false;
  // A swap or a repeated key is stronger evidence than a fuzzy dictionary guess.
  let k = 0;
  while (k < a.length && a[k] === b[k]) k++;
  if (a.length === b.length && k + 1 < a.length &&
      a[k] === b[k + 1] && a[k + 1] === b[k] && a.slice(k + 2) === b.slice(k + 2)) return true;
  if (k > 0 && a[k - 1] === a[k] && a.slice(k + 1) === b.slice(k)) {
    return !b.endsWith('ись') || issue.replacements.length === 1;
  }
  if (b.endsWith('те') && a === b.replace(/(?:и|ь)те$/, 'те')) return true;
  if (a.length >= 5 && b.length === a.length + 1 && a.slice(k) === b.slice(k + 1) &&
      (b[k] === b[k - 1] || issue.replacements.slice(1).every(other => other.length !== b.length))) return true;
  if (/[лм]ься$/.test(a) && b === a.replace(/ься$/, 'ся')) return true;
  if (a.length >= 7 && a.slice(k + 1) === b.slice(k + 1) && a.length === b.length &&
      issue.replacements.slice(1).every(other => other.length !== a.length ||
        other.toLowerCase().split('').filter((c,i) => c !== a[i]).length > 1)) return true;
  if (issue.replacements.length !== 1 || (a.length < 6 && b.length <= a.length)) return false;
  return a.slice(k + 1) === b.slice(k + 1) || a.slice(k) === b.slice(k + 1) ||
    (a.length >= 8 && a.slice(k + 1) === b.slice(k));
}

export function chooseEdits(text: string, issues: TextIssue[], singleReplacement?: string) {
  const candidates: { issue: TextIssue; edit: IssueEdit }[] = [];
  for (const issue of issues) {
    const { startOffset: start, endOffset: end, originalFragment } = issue;
    const replacement = singleReplacement ?? issue.replacements[0];
    if (replacement === undefined || replacement === originalFragment ||
        !Number.isInteger(start) || !Number.isInteger(end) ||
        start < 0 || end <= start || end > text.length ||
        originalFragment.includes('\uFFFC') || replacement.includes('\uFFFC') ||
        text.slice(start, end) !== originalFragment) continue;
    candidates.push({ issue, edit: issueEdit(issue, replacement) });
  }
  candidates.sort((a, b) => b.edit.start - a.edit.start ||
    b.edit.originalFragment.length - a.edit.originalFragment.length);
  const chosen = new Map<IssueEdit, TextIssue>();
  let last = Infinity, inserted = false;
  for (const { issue, edit } of candidates) {
    if (edit.start + edit.originalFragment.length > last ||
        (inserted && edit.start === last)) continue;
    chosen.set(edit, issue);
    last = edit.start;
    inserted = !edit.originalFragment.length;
  }
  return chosen;
}

// CSS highlights and mirrors need at least one visible character to draw a
// caret-sized mark. Hit testing must retain the full original card and ID.
export function issueMark(issue: TextIssue) {
  const { startOffset, endOffset, originalFragment } = issue;
  const full = { startOffset, endOffset, originalFragment, issue };
  if (issue.category !== 'punctuation') return full;
  const { start, end } = editBounds(issue);
  let a = start - startOffset, b = end - startOffset;
  if (a === b || !originalFragment.slice(a, b).trim()) {
    // Include the preceding grapheme for an insertion or whitespace-only edit.
    if (!a || !/[а-яёa-z0-9.,:;!?»)]/i.test(originalFragment[a - 1])) return full;
    a--;
  }
  return { startOffset: startOffset + a, endOffset: end, originalFragment: originalFragment.slice(a, b), issue };
}
