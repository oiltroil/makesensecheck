import type { IssueCategory, ParaphraseStyle, TextIssue } from '../types';
import { dictionaryReadings, isPersonalName, personalNameLemmas } from './russianMorphAnalyzer';
import { COMMON_RU_NAMES_SET } from './russianGrammarRules';
import { countPassiveConstructions } from './passiveConstructions';
import { buildNonProseMask } from './textMasking';

const DATE_WORD = /(?<![а-яё])(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря|понедельник[ау]?|вторник[ау]?|сред[ау]|четверг[ау]?|пятниц[ауы]|суббот[ауы]|воскресень[ея]|завтра|сегодня|вчера|послезавтра)(?![а-яё])/gi;
const NUMBER = /[+−-]?\d+(?:[ \u00a0\u202f]\d{3}(?!\d))*(?:[.,:/-]\d+)*(?:[ \u00a0\u202f]?(?:[₽$€₸%]|руб(?:ля|лей|ль)?(?![а-яё])|тенге|доллар(?:ов|а)?|евро))?/gi;
const NEGATIVE = /(?<![а-яё])(?:не|нет|ни|нельзя|без|никогда|никто|ничего|невозможно)(?![а-яё])/gi;
const PROMISE = /(?<![а-яё])(?:гарантир[а-яё]*|гаранти[яиюей]|обеща[а-яё]*|обязуемся|точно|обязательно)(?![а-яё])/gi;
const END_DECORATION = /^[\s\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]*$/u;
const AUX_PASSIVE = /^(?:был|была|было|были|будет|будут|стал|стала|стало|стали)$/i;
const RHETORICAL_NOT_ONLY_RE =
  /(?<![а-яё])не(?=\s+(?:просто|только|лишь)\s+[^.!?\n]{1,80},\s*(?:а|но\s+и|это)(?![а-яё]))/gi;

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

function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return Math.abs(m - n);
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

function hasCommonNameLemma(word: string): boolean {
  const lower = word.toLowerCase();
  if (COMMON_RU_NAMES_SET.has(lower)) return true;
  return personalNameLemmas(word).some(l => COMMON_RU_NAMES_SET.has(l));
}

function isTypoCorrection(srcWord: string, dstWord: string): boolean {
  const sLower = srcWord.toLowerCase();
  const dLower = dstWord.toLowerCase();
  if (sLower === dLower) return false;
  const minLen = Math.min(sLower.length, dLower.length);
  if (minLen < 3) return false;

  const sNorm = sLower.replace(/ё/g, 'е');
  const dNorm = dLower.replace(/ё/g, 'е');
  const dist = damerauLevenshtein(sNorm, dNorm);

  const dstReadings = dictionaryReadings(dstWord);
  const dstIsKnown = dstReadings.length > 0 || hasCommonNameLemma(dstWord) || isPersonalName(dstWord);
  if (!dstIsKnown) return false;

  const srcReadings = dictionaryReadings(srcWord);
  const srcNameLemmas = personalNameLemmas(srcWord);
  const srcIsOov =
    srcReadings.length === 0 &&
    !COMMON_RU_NAMES_SET.has(sLower) &&
    srcNameLemmas.length === 0;

  if (srcIsOov) {
    const dstIsName = isPersonalName(dstWord) || hasCommonNameLemma(dstWord);
    if (dstIsName) {
      return minLen >= 5 && dist === 1 && sNorm[0] === dNorm[0];
    }
    if (minLen <= 4) return dist === 1;
    return dist <= 1 || (minLen >= 7 && dist <= 2);
  }

  // Rare dictionary name variant (e.g. "Алесандру" in OpenCorpora) corrected to a common Russian name ("Александру")
  const srcIsOnlyRareName =
    srcReadings.length === 0 &&
    srcNameLemmas.length > 0 &&
    !hasCommonNameLemma(srcWord);
  if (srcIsOnlyRareName && hasCommonNameLemma(dstWord)) {
    return minLen >= 6 && dist === 1 && sNorm[0] === dNorm[0];
  }

  return false;
}

function normalizeOovTypos(before: string, after: string): string {
  const srcMatches = Array.from(before.matchAll(/[а-яё]+/gi));
  const dstWords = after.match(/[а-яё]+/gi) ?? [];
  if (!srcMatches.length || !dstWords.length) return before;

  const dstCounts = new Map<string, number>();
  for (const w of dstWords) {
    const k = w.toLowerCase();
    dstCounts.set(k, (dstCounts.get(k) ?? 0) + 1);
  }
  const srcCounts = new Map<string, number>();
  for (const m of srcMatches) {
    const k = m[0].toLowerCase();
    srcCounts.set(k, (srcCounts.get(k) ?? 0) + 1);
  }

  const onlyDstPool: string[] = [];
  for (const w of dstWords) {
    const k = w.toLowerCase();
    const sCount = srcCounts.get(k) ?? 0;
    if (sCount > 0) {
      srcCounts.set(k, sCount - 1);
    } else {
      onlyDstPool.push(w);
    }
  }
  if (!onlyDstPool.length) return before;

  const replacements: Array<{ start: number; end: number; value: string }> = [];
  const usedDst = new Set<number>();

  for (const m of srcMatches) {
    const word = m[0];
    const k = word.toLowerCase();
    const dCount = dstCounts.get(k) ?? 0;
    if (dCount > 0) {
      dstCounts.set(k, dCount - 1);
      continue;
    }

    const candidates: number[] = [];
    for (let j = 0; j < onlyDstPool.length; j++) {
      if (usedDst.has(j)) continue;
      if (isTypoCorrection(word, onlyDstPool[j])) {
        candidates.push(j);
      }
    }
    const uniqueTargets = new Set(candidates.map(j => onlyDstPool[j].toLowerCase()));
    if (uniqueTargets.size === 1) {
      const chosen = candidates[0];
      usedDst.add(chosen);
      replacements.push({ start: m.index, end: m.index + word.length, value: onlyDstPool[chosen] });
    }
  }

  if (!replacements.length) return before;
  let out = before;
  for (let i = replacements.length - 1; i >= 0; i--) {
    const r = replacements[i];
    out = out.slice(0, r.start) + r.value + out.slice(r.end);
  }
  return out;
}

// Compare multisets so reordering whole clauses remains possible. These are
// deterministic tripwires, not a proof of semantic equivalence.
function facts(text: string, allowRhetoricalContrastDrop: boolean) {
  const values = (re: RegExp, input = text) =>
    (input.match(re) ?? []).map(t => t.toLowerCase()).sort().join('|');
  const words = text.match(/[а-яё]+/gi) ?? [];
  const names = words.filter(w => isPersonalName(w) || COMMON_RU_NAMES_SET.has(w.toLowerCase()))
    .map(w => w.toLowerCase()).sort().join('|');
  const numeric = (text.match(NUMBER) ?? []).map(t =>
    t.toLowerCase().replace(/[ \u00a0\u202f]/g, '').replace(/руб(?:лей|ля|ль)?/g, '₽'));
  const numbers = numeric.slice().sort().join('|');
  // Do not accept swapping the amount charged and the amount refunded.
  const amounts = numeric.filter(t => /(?:[₽$€₸%]|евро|тенге|доллар(?:ов|а)?)$/.test(t)).join('|');
  const identifiers = buildNonProseMask(text).ranges.map(([a, b]) =>
    text.slice(a, b).trim().replace(/[.,!?;:]+$/, '')).sort().join('|');
  let passive = 0;
  for (let i = 0; i < words.length; i++) {
    const readings = dictionaryReadings(words[i]);
    if (!readings.length) continue;
    if (
      readings.every(p => p.tag.POS === 'PRTS') &&
      readings.some(p => p.tag.stat.includes('pssv'))
    ) {
      passive++;
      continue;
    }
    if (i > 0 && AUX_PASSIVE.test(words[i - 1])) {
      if (readings.some(p => p.tag.POS === 'PRTS' && p.tag.stat.includes('pssv'))) {
        passive++;
        continue;
      }
      if (
        readings.every(p => p.tag.POS === 'PRTF') &&
        readings.some(p => p.tag.stat.includes('pssv'))
      ) {
        const nextWord = words[i + 1];
        const modifiesFollowingNoun =
          Boolean(nextWord) && dictionaryReadings(nextWord).some(p => p.tag.POS === 'NOUN');
        if (!modifiesFollowingNoun) {
          passive++;
        }
      }
    }
  }
  const negSource = allowRhetoricalContrastDrop
    ? text.replace(RHETORICAL_NOT_ONLY_RE, '')
    : text;
  return {
    numbers,
    amounts,
    names,
    identifiers,
    calendar: values(DATE_WORD),
    negative: values(NEGATIVE, negSource),
    promises: values(PROMISE),
    passive,
  };
}

export function rewriteRisk(
  before: string,
  after: string,
  options?: RewriteRiskOptions
): string | undefined {
  if (/[\uFFFC]|@упоминание/i.test(before + after)) return 'В тексте есть упоминание или вложение.';
  const normalizedBefore = normalizeOovTypos(before, after);
  const allowRhetoricalContrastDrop =
    options?.style === 'humanize' || options?.category === 'style';
  const src = facts(normalizedBefore, allowRhetoricalContrastDrop);
  const dst = facts(after, allowRhetoricalContrastDrop);
  if (src.numbers !== dst.numbers || src.amounts !== dst.amounts || src.calendar !== dst.calendar) return 'Изменились числа, суммы или даты.';
  if (src.identifiers !== dst.identifiers) return 'Изменились ссылки, коды или номера.';
  if (src.names !== dst.names) return 'Возможно, изменилось имя.';
  if (src.negative !== dst.negative) return 'Изменилось отрицание.';
  if (src.promises !== dst.promises) return 'Изменилось обещание или степень уверенности.';
  if (dst.passive > src.passive || countPassiveConstructions(after) > countPassiveConstructions(normalizedBefore)) {
    return 'ИИ добавил страдательный оборот.';
  }
  // A change of status can preserve every name and number.
  for (const [yes, no] of [
    [/одобр[еяи]|согласова|подтвер[дж]|приня[лт]/iu, /отклон|отказа|отмен[еёи]/iu],
    [/получил|достав[ли]|заверш[еёи]/iu, /отмен[еёи]|отклон/iu],
    [/списа[нлт]/iu, /верну[лт]|возвра[тщ]/iu],
  ]) {
    if ((yes.test(normalizedBefore) && !yes.test(after) && no.test(after)) ||
        (no.test(normalizedBefore) && !no.test(after) && yes.test(after))) return 'Возможно, изменился статус или действие.';
  }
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
  let unsafe = false;
  for (const raw of issue.replacements) {
    const after = respectFinalPeriod(before, raw, end);
    if (!after || after === before) continue;
    const revised = left + after + right;
    if (addsOptionalThat(original, revised)) continue;
    if (/(?:^|[^\p{L}\d \t])[ \t]*всегда[ \t]+пожалуйста/iu.test(original) &&
        /всегда,\s*пожалуйста/iu.test(revised)) continue;
    if (rewriteRisk(before, after, { category: issue.category })) {
      unsafe = true;
      continue;
    }
    replacements.add(after);
  }
  // Real contradictions may need a question instead of an invented correction.
  // Never turn rejected suggestions into crossed-out spelling/style cards.
  if (!replacements.size && (issue.category !== 'logic' || (!unsafe && issue.replacements.length))) return null;
  return { ...issue, replacements: [...replacements] };
}
