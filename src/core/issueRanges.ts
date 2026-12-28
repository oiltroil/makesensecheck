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

function commaInsertionSlots(issue: TextIssue): number[] | null {
  const { originalFragment: from, replacements, startOffset } = issue;
  const to = replacements[0];
  if (issue.category !== 'punctuation' || replacements.length !== 1 || !to || to.length <= from.length) {
    return null;
  }
  let i = 0;
  const slots: number[] = [];
  for (let j = 0; j < to.length; j++) {
    if (to[j] === from[i]) i++;
    else if (to[j] === ',') slots.push(startOffset + i);
    else return null;
  }
  return slots.length === to.length - from.length && i === from.length ? slots : null;
}

// A paired suggestion such as «проверьте, пожалуйста,» can also
// include the comma proposed by a neighbouring clause rule at its edge.
// Consider only pure insertions. Never collapse edits that change words.
export function distinctCommaEdits(issues: TextIssue[]): TextIssue[] {
  const claimed = new Set<number>();
  const accepted: TextIssue[] = [];
  for (const issue of issues) {
    const slots = commaInsertionSlots(issue);
    if (slots) {
      if (slots.some(p => claimed.has(p))) continue;
      for (const pos of slots) claimed.add(pos);
    }
    accepted.push(issue);
  }
  return accepted;
}

// Apply one priority policy in the background and after a delayed field check.
// A model may replace a fuzzy dictionary guess for the same word, or a strict
// subset of local pure-comma insertions when the AI supplies additional commas
// without altering any words. Compare actual punctuation edits, not display spans.
export function mergeReviewedIssues(local: TextIssue[], reviewed: TextIssue[]): TextIssue[] {
  const localEdits = local.map(issue => ({
    bounds: editBounds(issue),
    slots: commaInsertionSlots(issue),
    issue,
  }));
  const ai: TextIssue[] = [];
  for (const issue of reviewed) {
    const bounds = editBounds(issue);
    const conflicting = localEdits.filter(edit => conflict(edit.bounds, bounds));
    let blocked = false;
    if (conflicting.length > 0) {
      const aiSlots = commaInsertionSlots(issue);
      const isStrictCommaSuperset =
        aiSlots !== null &&
        conflicting.every(
          edit => edit.slots !== null && edit.slots.every(p => aiSlots.includes(p))
        ) &&
        new Set(conflicting.flatMap(edit => edit.slots ?? [])).size < aiSlots.length;

      if (!isStrictCommaSuperset) {
        blocked = conflicting.some(edit => {
          const other = edit.issue;
          return !/^msc-local-sp-\d+$/.test(other.id) || issue.category !== 'spelling' ||
            !issue.replacements.length || issue.startOffset !== other.startOffset ||
            issue.endOffset !== other.endOffset || issue.replacements[0] === other.replacements[0];
        });
      }
    }
    if (!blocked && !ai.some(other => conflict(editBounds(other), bounds))) ai.push(issue);
  }
  const aiBounds = ai.map(editBounds);
  const merged = [...ai];
  for (const { bounds, issue } of localEdits) {
    if (!aiBounds.some(llm => conflict(bounds, llm))) merged.push(issue);
  }
  return distinctCommaEdits(merged).sort((a, b) => a.startOffset - b.startOffset || a.endOffset - b.endOffset);
}

function isSwap(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let k = 0;
  while (k < a.length && a[k] === b[k]) k++;
  return k + 1 < a.length && a[k] === b[k + 1] && a[k + 1] === b[k] && a.slice(k + 2) === b.slice(k + 2);
}

function oneEditAway(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let k = 0;
  while (k < a.length && a[k] === b[k]) k++;
  if (a.length < b.length) return a.slice(k) === b.slice(k + 1);
  if (a.length > b.length) return a.slice(k + 1) === b.slice(k);
  return a.slice(k + 1) === b.slice(k + 1) || isSwap(a, b);
}

// Manual decisions stay on their cards. Only local, reversible edits from
// known rule families may enter a batch, including a category-filtered one.
export function isBatchFixable(issue: TextIssue): boolean {
  const fix = issue.replacements[0];
  const from = issue.originalFragment;
  if (issue.requiresReview || issue.source !== 'local' || !issue.id.startsWith('msc-local-') || !fix || fix === from || /[\r\n\uFFFC]/.test(from + fix)) return false;
  if (issue.category === 'punctuation') {
    // Don't rewrite words, reorder tokens or remove punctuation in a bulk action.
    const normalize = (s: string) => s.replace(/[,\p{Zs}\t]/gu, '');
    return issue.replacements.length === 1 && normalize(from) === normalize(fix) &&
      !/-(?:vocname\d|takkak2|grnd|discourse)-/.test(issue.id) &&
      (!issue.id.includes('-interj-') || /^пожалуй(?:ста)? /i.test(from)) &&
      (!issue.id.includes('-paren-open-') || /пожалуйста,/i.test(from)) &&
      (from.match(/,/g)?.length ?? 0) <= (fix.match(/,/g)?.length ?? 0);
  }
  if (issue.category !== 'spelling') return false;
  if (/^msc-local-(?:layout-|mix-|dup-|gram-|morph-|word-break-|sp-known-)/.test(issue.id)) {
    return issue.replacements.length === 1;
  }
  if (/^msc-local-syn-(?:gov|sv|prep-agr|coord-subj|abbr|form|homophone|prod|neg|num)-/.test(issue.id)) return issue.replacements.length === 1;
  if (issue.id.startsWith('msc-local-syn-tsya-')) {
    return issue.replacements.length === 1 && from.replace(/ть?ся$/i, '') === fix.replace(/ть?ся$/i, '');
  }
  if (!issue.id.startsWith('msc-local-sp-')) return false;
  const a = from.toLowerCase(), b = fix.toLowerCase();
  if (!/^[а-яё]{4,}$/u.test(a) || !/^[а-яё]+$/u.test(b)) return false;
  // Preserve the repeated-key and ending rules below. A fuzzy change or
  // transposition should not beat a competing one-key omission (or vice versa).
  if (issue.replacements.slice(1).some(other =>
    a.length === b.length ? oneEditAway(a, other.toLowerCase()) : isSwap(a, other.toLowerCase()))) return false;
  if (isSwap(a, b)) return true;
  let k = 0;
  while (k < a.length && a[k] === b[k]) k++;
  if (k > 0 && a[k - 1] === a[k] && a.slice(k + 1) === b.slice(k)) {
    return !b.endsWith('ись') || issue.replacements.length === 1;
  }
  if (b.endsWith('те') && a === b.replace(/(?:и|ь)те$/, 'те')) return true;
  if (a.length >= 5 && b.length === a.length + 1 && a.slice(k) === b.slice(k + 1) &&
      (b[k] === b[k - 1] || issue.replacements.slice(1).every(other => other.length !== b.length))) return true;
  if (/[лм]ься$/.test(a) && b === a.replace(/ься$/, 'ся')) return true;
  if (a.length >= 7 && a.length === b.length && a.slice(k + 1) === b.slice(k + 1)) return true;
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
