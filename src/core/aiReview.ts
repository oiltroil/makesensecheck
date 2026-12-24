import type { IssueCategory, ParaphraseStyle, TextIssue } from '../types';

const END_DECORATION = /^[\s\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]*$/u;

export interface RewriteRiskOptions {
  style?: ParaphraseStyle;
  category?: IssueCategory;
}

function isMessageEnd(tail: string): boolean {
  return END_DECORATION.test(tail);
}

export function respectFinalPeriod(before: string, after: string, allow: boolean): string {
  if (!allow || /[.!?…][\s\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]*$/u.test(before)) return after;
  // Do not turn an ellipsis into two dots or remove an existing stop.
  return after.replace(/(?<!\.)\.(?=[\s\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]*$)/u, '').trimEnd();
}

/**
 * Retained as a no-op export for CLI benchmark compatibility.
 * AI rewrites are shown directly to the author (with diff preview / manual apply)
 * instead of being blocked by brittle regex/morphological heuristics.
 */
export function rewriteRisk(
  _before: string,
  _after: string,
  _options?: RewriteRiskOptions
): string | undefined {
  return undefined;
}

function addsOptionalThat(before: string, after: string): boolean {
  // Do not ban «что» in general. Only ignore a bare insertion after an
  // introductory first-person verb with the comma already in place.
  const short = after.replace(/(?<![а-яё])((?:(?:предполага|дума|счита|полага)(?:ем|ю)|наде(?:емся|юсь)),\s+)что\s+/iu, '$1');
  return short !== after && (short === before || short === before + '.');
}

const APPROVAL = /(?:правк[аи] не требу[ею]тся|исправлени[яей] не требу[ею]тся|ошиб(?:ок нет|ки нет)|(?:написание|вариант|фраза|предложение|текст|слово|всё|все) (?:верн|правильн|корректн)(?:о|а|ы|ое|ый|ая|ые)?(?![а-яё])|можно оставить как есть)/iu;

export function reviewAiIssue(text: string, issue: TextIssue, allowMissingFinalPeriod: boolean): TextIssue | null {
  const before = issue.originalFragment;
  const end = allowMissingFinalPeriod && isMessageEnd(text.slice(issue.endOffset));
  if (APPROVAL.test(issue.explanation)) return null;
  const left = text.slice(Math.max(0, issue.startOffset - 32), issue.startOffset);
  const right = text.slice(issue.endOffset, issue.endOffset + 20);
  const original = left + before + right;
  const replacements = new Set<string>();
  for (const raw of issue.replacements) {
    const after = respectFinalPeriod(before, raw, end);
    if (!after || after === before) continue;
    const revised = left + after + right;
    if (addsOptionalThat(original, revised)) continue;
    if (/(?:^|[^\p{L}\d \t])[ \t]*всегда[ \t]+пожалуйста/iu.test(original) &&
        /всегда,\s*пожалуйста/iu.test(revised)) continue;
    replacements.add(after);
  }
  // Real contradictions may arrive with an empty replacements list so the author can clarify.
  if (!replacements.size && (issue.category !== 'logic' || issue.replacements.length > 0)) return null;
  return { ...issue, replacements: [...replacements] };
}
