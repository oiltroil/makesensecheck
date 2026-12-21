import type { TextIssue } from '../types';
import { dictionaryReadings, isPersonalName } from './russianMorphAnalyzer';
import { COMMON_RU_NAMES_SET } from './russianGrammarRules';
import { countPassiveConstructions } from './humanizerRules';
import { buildNonProseMask } from './textMasking';

const DATE_WORD = /(?<![а-яё])(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря|понедельник[ау]?|вторник[ау]?|сред[ау]|четверг[ау]?|пятниц[ауы]|суббот[ауы]|воскресень[ея]|завтра|сегодня|вчера|послезавтра)(?![а-яё])/gi;
const NUMBER = /[+−-]?\d+(?:[ \u00a0\u202f]\d{3}(?!\d))*(?:[.,:/-]\d+)*(?:[ \u00a0\u202f]?(?:[₽$€₸%]|руб(?:ля|лей|ль)?(?![а-яё])|тенге|доллар(?:ов|а)?|евро))?/gi;
const NEGATIVE = /(?<![а-яё])(?:не|нет|ни|нельзя|без|никогда|никто|ничего|невозможно)(?![а-яё])/gi;
const PROMISE = /(?<![а-яё])(?:гарантир[а-яё]*|гаранти[яиюей]|обеща[а-яё]*|обязуемся|точно|обязательно)(?![а-яё])/gi;
const END_DECORATION = /^[\s\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]*$/u;

function isMessageEnd(tail: string): boolean {
  return END_DECORATION.test(tail);
}

export function respectFinalPeriod(before: string, after: string, allow: boolean): string {
  if (!allow || /[.!?…][\s\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]*$/u.test(before)) return after;
  // Do not turn an ellipsis into two dots or remove an existing stop.
  return after.replace(/(?<!\.)\.(?=[\s\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]*$)/u, '').trimEnd();
}

// Compare multisets so reordering whole clauses remains possible. These are
// deterministic tripwires, not a proof of semantic equivalence.
function facts(text: string) {
  const values = (re: RegExp) => (text.match(re) ?? []).map(t => t.toLowerCase()).sort().join('|');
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
  const passive = words.filter(word => {
    const readings = dictionaryReadings(word);
    return readings.length > 0 && readings.every(p => p.tag.POS === 'PRTS' || p.tag.POS === 'PRTF') &&
      readings.some(p => p.tag.stat.includes('pssv'));
  }).length;
  return { numbers, amounts, names, identifiers, calendar: values(DATE_WORD), negative: values(NEGATIVE),
    promises: values(PROMISE), passive };
}

export function rewriteRisk(before: string, after: string): string | undefined {
  if (/[\uFFFC]|@упоминание/i.test(before + after)) return 'В тексте есть упоминание или вложение.';
  const src = facts(before), dst = facts(after);
  if (src.numbers !== dst.numbers || src.amounts !== dst.amounts || src.calendar !== dst.calendar) return 'Изменились числа, суммы или даты.';
  if (src.identifiers !== dst.identifiers) return 'Изменились ссылки, коды или номера.';
  if (src.names !== dst.names) return 'Возможно, изменилось имя.';
  if (src.negative !== dst.negative) return 'Изменилось отрицание.';
  if (src.promises !== dst.promises) return 'Изменилось обещание или степень уверенности.';
  if (dst.passive > src.passive || countPassiveConstructions(after) > countPassiveConstructions(before)) {
    return 'ИИ добавил страдательный оборот.';
  }
  // A change of status can preserve every name and number.
  for (const [yes, no] of [
    [/одобр[еяи]|согласова|подтвер[дж]|приня[лт]/iu, /отклон|отказа|отмен[еёи]/iu],
    [/получил|достав[ли]|заверш[еёи]/iu, /отмен[еёи]|отклон/iu],
    [/списа[нлт]/iu, /верну[лт]|возвра[тщ]/iu],
  ]) {
    if ((yes.test(before) && !yes.test(after) && no.test(after)) ||
        (no.test(before) && !no.test(after) && yes.test(after))) return 'Возможно, изменился статус или действие.';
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
    if (rewriteRisk(before, after)) {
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
