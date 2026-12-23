import type { TextIssue } from '../types';
import type { MaskMatcher } from './textMasking';

const WS = '[ \\t\\u00a0\\u202f]';
const NUM = '(?:\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3}){1,3}(?:[,.]\\d{1,2})?|\\d{1,12}(?:[,.]\\d{1,2})?)';
const PCT = '(\\d{1,6}(?:[,.]\\d{1,2})?)' + WS + '*%';

// The second count elides the same unit. The comparison must explicitly
// name the first month again. Never infer a base from unrelated numbers.
const MONTH = '(?:январе|феврале|марте|апреле|мае|июне|июле|августе|сентябре|октябре|ноябре|декабре)';
const COUNT = '(?:\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3}){1,3}|\\d{1,12})';
const COUNT_VERB = '(?:получили|получено|поступило|пришло|зарегистрировали|обработали|было|зафиксировали|продали|оформили|закрыли)';

const MONTH_COMPARISON = new RegExp([
  '(?:^|(?<=[.!?\\n]))' + WS + '*в', '(' + MONTH + ')', '(?:мы' + WS + '+)?' + COUNT_VERB,
  '(' + COUNT + ')', '[а-яё]{2,30},', '(?:а' + WS + '+)?в', '(' + MONTH + ')', '[—–-]', '(' + COUNT + ')\\.',
  'это', '(на', PCT, '(больше|меньше)),',
  'чем', 'в', '(' + MONTH + ')(?=[.!]|$)',
].join(WS + '+'), 'giu');

// Explicit "с A до B" transition immediately followed by a stated relative percentage:
//   "выросла с 120 до 150 (на 20 %)"
//   "снизилось с 160 до 100 — падение на 60 %"
//   "изменилось с 200 до 250 (+20 %)"
const UP_VERB_RE = /^(?:вырос|увеличил|поднял|выросло|выросла|выросли|рост|увеличение|подъ[ёе]м)/i;
const DOWN_VERB_RE = /^(?:снизил|упал|уменьшил|сократил|снижение|падение|уменьшение|сокращение)/i;

const NA_DELTA_CLAUSE =
  '(?:(рост|увеличение|снижение|падение|уменьшение|сокращение)' + WS + '+)?' +
  'на' + WS + '+' + PCT + '(?:' + WS + '+(больше|меньше))?';

const FROM_TO_CHANGE = new RegExp(
  '(?<![а-яё])(' +
    'вырос(?:ла|ло|ли)?|увеличил(?:ся|ась|ось|ись)|поднял(?:ся|ась|ось|ись)|' +
    'снизил(?:ся|ась|ось|ись)|упал(?:а|о|и)?|уменьшил(?:ся|ась|ось|ись)|' +
    'сократил(?:ся|ась|ось|ись)|изменил(?:ся|ась|ось|ись)|' +
    'рост|увеличение|снижение|падение|уменьшение|сокращение|изменение' +
  ')' + WS + '+со?' + WS + '+(' + NUM + ')(?!' + WS + '*(?:%|процент|п\\.\\s*п\\.|час|ч\\b|мин|сек|дн|лет|год|г\\.))' +
  '(?:' + WS + '+[а-яё₽$€₸.]{1,20})?' + WS + '+до' + WS + '+(' + NUM + ')' +
  '(?!' + WS + '*(?:%|процент|п\\.\\s*п\\.|час|ч\\b|мин|сек|дн|лет|год|г\\.))' +
  '(?:' + WS + '+[а-яё₽$€₸.]{1,20})?' +
  '(?:' + WS + '*[,(—–-]' + WS + '*|' + WS + '+)' +
  '(?:(?:то' + WS + '+есть|или|это)' + WS + '+)?' +
  '(' + NA_DELTA_CLAUSE + '|([+−-])' + WS + '*' + PCT + ')' +
  '(?!' + WS + '*(?:п\\.\\s*п\\.|пункт))',
  'giu'
);

// Explicit "Было A ..., стало B ..." immediately followed by a stated percentage:
//   "Было 200 обращений, стало 150 — на 30 % меньше."
//   "Было 120 заказов, а стало 150 (рост на 20 %)."
const WAS_BECAME_CHANGE = new RegExp(
  '(?:^|(?<=[.!?;\\n]))' + WS + '*было' + WS + '+(' + NUM + ')' +
  '(?!' + WS + '*(?:%|процент|п\\.\\s*п\\.))' +
  '(?:' + WS + '+[а-яё₽$€₸.]{1,24})?' + WS + '*,' + WS + '*(?:а' + WS + '+)?стало' + WS + '+(' + NUM + ')' +
  '(?!' + WS + '*(?:%|процент|п\\.\\s*п\\.))' +
  '(?:' + WS + '+[а-яё₽$€₸.]{1,24})?' +
  '(?:' + WS + '*[.,(—–-]' + WS + '*|' + WS + '+)' +
  '(?:(?:это|то' + WS + '+есть)' + WS + '+)?' +
  '(' + NA_DELTA_CLAUSE + '|([+−-])' + WS + '*' + PCT + ')' +
  '(?!' + WS + '*(?:п\\.\\s*п\\.|пункт))',
  'giu'
);

// Explicit share of total:
//   "30 из 120 клиентов ответили — это 20 %."
//   "Из 200 заявок обработано 50 (30 %)."
const SHARE_PART_FIRST = new RegExp(
  '(?<![\\d.,%])(' + NUM + ')(?!' + WS + '*%)' + WS + '+из' + WS + '+(' + NUM + ')(?!' + WS + '*%)' +
  '(?:' + WS + '+[а-яё]{2,24}){0,3}' +
  '(?:' + WS + '*[(—–-]' + WS + '*|' + WS + '*,?' + WS + '+(?:это|то' + WS + '+есть|что' + WS + '+составляет)' + WS + '+)' +
  '(?:это' + WS + '+)?' +
  '(' + PCT + ')' +
  '(?!' + WS + '*(?:больше|меньше|выше|ниже|п\\.\\s*п\\.|пункт))',
  'giu'
);

const SHARE_TOTAL_FIRST = new RegExp(
  '(?:^|(?<=[.!?;\\n,]))' + WS + '*из' + WS + '+(' + NUM + ')(?!' + WS + '*%)' +
  '(?:' + WS + '+[а-яё]{2,24}){1,3}' + WS + '+(' + NUM + ')(?!' + WS + '*%)' +
  '(?:' + WS + '+[а-яё]{2,24}){0,1}' +
  '(?:' + WS + '*[(—–-]' + WS + '*|' + WS + '*,?' + WS + '+(?:это|то' + WS + '+есть|что' + WS + '+составляет)' + WS + '+)' +
  '(?:это' + WS + '+)?' +
  '(' + PCT + ')' +
  '(?!' + WS + '*(?:больше|меньше|выше|ниже|п\\.\\s*п\\.|пункт))',
  'giu'
);

// Restrict optional shortening to a topic, not stages, duration or ownership.
const TOPIC = /(?<![а-яё])(?:вопрос(?:ы|ов)?|жалоб(?:а|ы)?|обращени[еяй]|запрос(?:ы|ов)?)[ \t]+касал(?:ся|ась|ись|ось)[ \t]+(процесса[ \t]+((?:доставки|обработки|оформления|возврата|оплаты|проверки|рассмотрения|согласования)(?:[ \t]+(?:заказов|заказа|заявок|заявки|обращений|документов|товаров|товара|платежей|платежа))?))(?=[.!]|$)/giu;

function parseRuNumber(raw: string): number {
  return Number(raw.replace(/[ \u00a0\u202f]/g, '').replace(',', '.'));
}

function formatRatio(ratio: number, originalPercent: string): { rounded: number; text: string } | null {
  const rounded = Math.round(ratio * 100) / 100;
  if (!rounded || !Number.isFinite(rounded)) return null;
  const text = String(rounded).replace('.', originalPercent.includes('.') ? '.' : ',');
  return { rounded, text };
}

function isWithinRounding(statedRaw: string, exactRatio: number): boolean {
  const stated = Number(statedRaw.replace(',', '.'));
  if (!Number.isFinite(stated)) return true;
  const precision = statedRaw.split(/[.,]/)[1]?.length ?? 0;
  return Math.abs(stated - exactRatio) <= 0.5 * 10 ** -precision + 1e-9;
}

function directionFromLabel(
  noun?: string,
  dirWord?: string,
  sign?: string,
  leadWord?: string
): 'up' | 'down' | null {
  if (dirWord) return dirWord.toLowerCase() === 'больше' ? 'up' : 'down';
  if (sign) return sign === '+' ? 'up' : 'down';
  if (noun) {
    if (UP_VERB_RE.test(noun)) return 'up';
    if (DOWN_VERB_RE.test(noun)) return 'down';
  }
  if (leadWord) {
    if (UP_VERB_RE.test(leadWord)) return 'up';
    if (DOWN_VERB_RE.test(leadWord)) return 'down';
  }
  return null;
}

export function reportIssues(text: string, mask: MaskMatcher, logic: boolean, style: boolean): TextIssue[] {
  const issues: TextIssue[] = [];
  const overlaps = (start: number, end: number) =>
    issues.some((ex) => start < ex.endOffset && ex.startOffset < end);

  function suggest(
    m: RegExpMatchArray,
    category: 'logic' | 'style',
    original: string,
    fix: string,
    explanation: string
  ) {
    const pos = m.index!;
    if (mask.isMasked(pos, pos + m[0].length)) return;
    const start = pos + m[0].lastIndexOf(original);
    const end = start + original.length;
    if (overlaps(start, end) || original === fix) return;
    issues.push({
      id: 'msc-local-report-' + category + '-' + start,
      category,
      source: 'local',
      startOffset: start,
      endOffset: end,
      originalFragment: original,
      replacements: [fix],
      contextSnippet: m[0].trim(),
      explanation,
    });
  }

  function evaluateDelta(
    m: RegExpMatchArray,
    a: number,
    b: number,
    span: string,
    noun: string | undefined,
    pctNa: string | undefined,
    dirWord: string | undefined,
    sign: string | undefined,
    pctSign: string | undefined,
    leadWord?: string
  ) {
    if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b < 0 || a === b) return;
    const percentRaw = pctNa ?? pctSign;
    if (!percentRaw) return;
    const actualDir: 'up' | 'down' = b > a ? 'up' : 'down';
    const statedDir = directionFromLabel(noun, dirWord, sign, leadWord);
    const ratio = (Math.abs(b - a) * 100) / a;
    const dirMatches = statedDir === null || statedDir === actualDir;
    if (dirMatches && isWithinRounding(percentRaw, ratio)) return;
    const formatted = formatRatio(ratio, percentRaw);
    if (!formatted) return;

    let replacement = span.replace(percentRaw, formatted.text);
    if (dirWord) {
      const expectedDirWord = actualDir === 'up' ? 'больше' : 'меньше';
      replacement = replacement.replace(dirWord, expectedDirWord);
    } else if (sign) {
      const expectedSign = actualDir === 'up' ? '+' : sign === '−' ? '−' : '-';
      replacement = replacement.replace(sign, expectedSign);
    } else if (noun && statedDir && statedDir !== actualDir) {
      const flipped = actualDir === 'up' ? 'рост' : 'снижение';
      replacement = replacement.replace(noun, noun[0] === noun[0].toUpperCase() ? flipped[0].toUpperCase() + flipped.slice(1) : flipped);
    }

    const diff = Math.round(Math.abs(b - a) * 100) / 100;
    suggest(
      m,
      'logic',
      span,
      replacement,
      `Разница между ${a} и ${b} составляет ${diff}. Это ${formatted.rounded === ratio ? '' : 'примерно '}${formatted.text} % от ${a}. Сверьте числа с отчётом.`
    );
  }

  if (logic && text.includes('%')) {
    // 1. Month-to-month explicit comparison
    for (const m of text.matchAll(MONTH_COMPARISON)) {
      const [, first, before, second, after, span, percent, direction, base] = m;
      if (first.toLowerCase() !== base.toLowerCase() || first.toLowerCase() === second.toLowerCase()) continue;
      const a = parseRuNumber(before);
      const b = parseRuNumber(after);
      evaluateDelta(m, a, b, span, undefined, percent, direction, undefined, undefined);
    }

    // 2. Explicit "с A до B" change with stated percent
    for (const m of text.matchAll(FROM_TO_CHANGE)) {
      const [, leadWord, before, after, span, noun, pctNa, dirWord, sign, pctSign] = m;
      const a = parseRuNumber(before);
      const b = parseRuNumber(after);
      evaluateDelta(m, a, b, span, noun, pctNa, dirWord, sign, pctSign, leadWord);
    }

    // 3. Explicit "Было A, стало B" change with stated percent
    for (const m of text.matchAll(WAS_BECAME_CHANGE)) {
      const [, before, after, span, noun, pctNa, dirWord, sign, pctSign] = m;
      const a = parseRuNumber(before);
      const b = parseRuNumber(after);
      evaluateDelta(m, a, b, span, noun, pctNa, dirWord, sign, pctSign);
    }

    // 4a. Share: "X из Y ... — это P %"
    for (const m of text.matchAll(SHARE_PART_FIRST)) {
      const [, partRaw, totalRaw, span, percentRaw] = m;
      const part = parseRuNumber(partRaw);
      const total = parseRuNumber(totalRaw);
      if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0 || part <= 0 || part > total) continue;
      const ratio = (part * 100) / total;
      if (isWithinRounding(percentRaw, ratio)) continue;
      const formatted = formatRatio(ratio, percentRaw);
      if (!formatted) continue;
      const replacement = span.replace(percentRaw, formatted.text);
      suggest(
        m,
        'logic',
        span,
        replacement,
        `${part} из ${total} составляет ${formatted.rounded === ratio ? '' : 'примерно '}${formatted.text} %. Сверьте долю с отчётом.`
      );
    }

    // 4b. Share: "Из Y заявок обработано X (P %)"
    for (const m of text.matchAll(SHARE_TOTAL_FIRST)) {
      const [, totalRaw, partRaw, span, percentRaw] = m;
      const part = parseRuNumber(partRaw);
      const total = parseRuNumber(totalRaw);
      if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0 || part <= 0 || part > total) continue;
      const ratio = (part * 100) / total;
      if (isWithinRounding(percentRaw, ratio)) continue;
      const formatted = formatRatio(ratio, percentRaw);
      if (!formatted) continue;
      const replacement = span.replace(percentRaw, formatted.text);
      suggest(
        m,
        'logic',
        span,
        replacement,
        `${part} из ${total} составляет ${formatted.rounded === ratio ? '' : 'примерно '}${formatted.text} %. Сверьте долю с отчётом.`
      );
    }
  }

  if (style && /процесса/i.test(text)) {
    for (const m of text.matchAll(TOPIC)) {
      suggest(
        m,
        'style',
        m[1],
        m[2],
        'Можно короче. Оставьте «процесса», если важен именно порядок действий.'
      );
    }
  }
  return issues;
}
