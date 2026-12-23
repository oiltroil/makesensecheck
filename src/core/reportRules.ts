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

// Generalised single-sentence month comparison:
// "В мае сеть оформила 80 корпоративных заказов, а в июне — 100, так что рост составил 20 %."
const MONTH_INLINE_DELTA = new RegExp(
  '(?:^|(?<=[.!?;\\n]))' + WS + '*в' + WS + '+(' + MONTH + ')' +
  '(?:' + WS + '+[а-яё-]{2,24}){1,3}' + WS + '+(' + COUNT + ')' +
  '(?:' + WS + '+[а-яё-]{2,24}){1,3}' + WS + '*,' + WS + '*(?:а' + WS + '+)?в' + WS + '+(' + MONTH + ')' +
  '(?:' + WS + '+[—–-]' + WS + '+|' + WS + '+)' + '(' + COUNT + ')' +
  '(?:' + WS + '+[а-яё-]{2,24}){0,2}' +
  '(?:' + WS + '*[,(—–-]' + WS + '*|' + WS + '+)' +
  '(?:(?:так' + WS + '+что|поэтому|итого|это|то' + WS + '+есть)' + WS + '+)?' +
  '(?:(рост|прирост|увеличение|снижение|падение|уменьшение|сокращение)' + WS + '+(?:составил[ао]?|равен|равна|достиг(?:ла|ло)?' + WS + '+)?|на' + WS + '+)' +
  '(' + PCT + ')' +
  '(?!' + WS + '*(?:п\\.\\s*п\\.|пункт))',
  'giu'
);

// Explicit "с A до B" transition immediately followed by a stated relative percentage:
const UP_VERB_RE = /^(?:вырос|увеличил|поднял|выросло|выросла|выросли|рост|прирост|увеличение|подъ[ёе]м)/i;
const DOWN_VERB_RE = /^(?:снизил|упал|уменьшил|сократил|снижение|падение|уменьшение|сокращение)/i;

const NA_DELTA_CLAUSE =
  '(?:(рост|прирост|увеличение|снижение|падение|уменьшение|сокращение)' + WS + '+(?:(?:составил[ао]?|равен|равна|достиг(?:ла|ло)?)' + WS + '+)?)?' +
  '(?:на' + WS + '+)?' + PCT + '(?:' + WS + '+(больше|меньше))?';

const WORD_NUM_RE = '(?:[а-яё]{2,15}(?:' + WS + '+[а-яё]{2,15}){0,2})';
const NUM_OR_WORD = '(?:' + NUM + '|' + WORD_NUM_RE + ')';

const FROM_TO_CHANGE = new RegExp(
  '(?<![а-яё])(' +
    'вырос(?:ла|ло|ли)?|увеличил(?:ся|ась|ось|ись)|поднял(?:ся|ась|ось|ись)|' +
    'снизил(?:ся|ась|ось|ись)|упал(?:а|о|и)?|уменьшил(?:ся|ась|ось|ись)|' +
    'сократил(?:ся|ась|ось|ись)|изменил(?:ся|ась|ось|ись)|' +
    'рост|увеличение|снижение|падение|уменьшение|сокращение|изменение' +
  ')' + WS + '+со?' + WS + '+(' + NUM_OR_WORD + ')(?!' + WS + '*(?:%|процент|п\\.\\s*п\\.|час|ч\\b|мин|сек|дн|лет|год|г\\.))' +
  '(?:' + WS + '+[а-яё₽$€₸.]{1,20})?' + WS + '+до' + WS + '+(' + NUM_OR_WORD + ')' +
  '(?!' + WS + '*(?:%|процент|п\\.\\s*п\\.|час|ч\\b|мин|сек|дн|лет|год|г\\.))' +
  '(?:' + WS + '+[а-яё₽$€₸.]{1,20})?' +
  '(?:' + WS + '*[,(—–-]' + WS + '*|' + WS + '+)' +
  '(?:(?:то' + WS + '+есть|или|это)' + WS + '+)?' +
  '(' + NA_DELTA_CLAUSE + '|([+−-])' + WS + '*' + PCT + ')' +
  '(?!' + WS + '*(?:п\\.\\s*п\\.|пункт))',
  'giu'
);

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
//   "Из 50 обращений в техническую поддержку 40 закрыли в первый час — доля быстрых решений составила 75 %."
//   "Из сорока запланированных релизов вовремя вышли тридцать шесть, итоговая доля равна 85 %."
const SHARE_PART_FIRST = new RegExp(
  '(?<![\\d.,%])(' + NUM + ')(?!' + WS + '*%)' + WS + '+из' + WS + '+(' + NUM + ')(?!' + WS + '*%)' +
  '(?:' + WS + '+[а-яё-]{2,24}){0,3}' +
  '(?:' + WS + '*[(—–-]' + WS + '*|' + WS + '*,?' + WS + '+(?:это|то' + WS + '+есть|что' + WS + '+составляет)' + WS + '+)' +
  '(?:это' + WS + '+)?' +
  '(' + PCT + ')' +
  '(?!' + WS + '*(?:больше|меньше|выше|ниже|п\\.\\s*п\\.|пункт))',
  'giu'
);

const SHARE_TOTAL_FIRST = new RegExp(
  '(?:^|(?<=[.!?;\\n,]))' + WS + '*(?:из|среди)' + WS + '+(' + NUM_OR_WORD + ')(?!' + WS + '*%)' +
  '(?:' + WS + '+[а-яё-]{1,26}){1,8}' + WS + '+(' + NUM_OR_WORD + ')(?!' + WS + '*%)' +
  '(?:' + WS + '+[а-яё-]{1,26}){0,6}' +
  '(?:' + WS + '*[,(—–-]' + WS + '*|' + WS + '+)' +
  '(?:(?:это|то' + WS + '+есть|поэтому|что' + WS + '+составляет|итоговая|доля|конверсия|охват|показатель|доходимость)(?:' + WS + '+[а-яё-]{2,24}){0,4}' + WS + '+)?' +
  '(?:(?:составил[ао]?|составляет|равна|равен|достиг(?:ла|ло)?|вышла|оказал(?:ся|ась|ось))' + WS + '+)?' +
  '(' + PCT + ')' +
  '(?!' + WS + '*(?:больше|меньше|выше|ниже|п\\.\\s*п\\.|пункт))',
  'giu'
);

// Complement to 100%: "68 % пришлось на ..., а оставшиеся 22 % — на ..."
const COMPLEMENT_100 = new RegExp(
  '(?<![\\d.,])(' + PCT + ')(?:' + WS + '+[^.!?;\\n%]{3,70})' +
  '(?:,' + WS + '*(?:а|и)' + WS + '+)?(?:оставш(?:иеся|аяся|ееся)|остальн(?:ые|ая|ое))' + WS + '+' +
  '(' + PCT + ')' +
  '(?!' + WS + '*(?:больше|меньше|выше|ниже|п\\.\\s*п\\.|пункт))',
  'giu'
);

// Remainder subtraction: "поступило 240 тикетов: 185 закрыла первая линия, а остальные 45 переданы..."
const REMAINDER_SUBTRACTION = new RegExp(
  '(?:поступило|было|получено|зарегистрировано|всего|проверено)' + WS + '+(' + COUNT + ')' +
  '(?:' + WS + '+[а-яё-]{2,24}){1,2}' + WS + '*[:—–,-]' + WS + '*(' + COUNT + ')' +
  '(?:' + WS + '+[^.!?;\\n\\d]{3,60})' +
  '(?:,' + WS + '*а' + WS + '+)?(?:остальн(?:ые|ая|ое)|оставш(?:иеся|аяся|ееся))' + WS + '+(' + COUNT + ')' +
  '(?!' + WS + '*(?:%|процент))',
  'giu'
);

// Explicit sum of 2-4 listed integers: "14, 19 и 22 минуты — в сумме 50 минут"
const EXPLICIT_SUM = new RegExp(
  '(\\d{1,6})' + WS + '*,' + WS + '*(\\d{1,6})(?:' + WS + '*,' + WS + '*(\\d{1,6}))?' +
  WS + '+и' + WS + '+(\\d{1,6})' +
  '(?:' + WS + '+[а-яё.]{1,20})?' + WS + '*[,—–-]' + WS + '*' +
  '(?:в' + WS + '+сумме|итого|всего)' + WS + '+(\\d{1,6})(?!' + WS + '*%)',
  'giu'
);

// Restrict optional shortening to a topic, not stages, duration or ownership.
const TOPIC = /(?<![а-яё])(?:вопрос(?:ы|ов)?|жалоб(?:а|ы)?|обращени[еяй]|запрос(?:ы|ов)?)[ \t]+касал(?:ся|ась|ись|ось)[ \t]+(процесса[ \t]+((?:доставки|обработки|оформления|возврата|оплаты|проверки|рассмотрения|согласования)(?:[ \t]+(?:заказов|заказа|заявок|заявки|обращений|документов|товаров|товара|платежей|платежа))?))(?=[.!]|$)/giu;

const RU_NUM_WORDS: Record<string, number> = {
  один: 1, одна: 1, одно: 1, одного: 1, одной: 1,
  два: 2, две: 2, двух: 2,
  три: 3, трёх: 3, трех: 3,
  четыре: 4, четырёх: 4, четырех: 4,
  пять: 5, пяти: 5,
  шесть: 6, шести: 6,
  семь: 7, семи: 7,
  восемь: 8, восьми: 8,
  девять: 9, девяти: 9,
  десять: 10, десяти: 10,
  одиннадцать: 11, одиннадцати: 11,
  двенадцать: 12, двенадцати: 12,
  тринадцать: 13, тринадцати: 13,
  четырнадцать: 14, четырнадцати: 14,
  пятнадцать: 15, пятнадцати: 15,
  шестнадцать: 16, шестнадцати: 16,
  семнадцать: 17, семнадцати: 17,
  восемнадцать: 18, восемнадцати: 18,
  девятнадцать: 19, девятнадцати: 19,
  двадцать: 20, двадцати: 20,
  тридцать: 30, тридцати: 30,
  сорок: 40, сорока: 40,
  пятьдесят: 50, пятидесяти: 50,
  шестьдесят: 60, шестидесяти: 60,
  семьдесят: 70, семидесяти: 70,
  восемьдесят: 80, восьмидесяти: 80,
  девяносто: 90, девяноста: 90,
  сто: 100, ста: 100,
  двести: 200, двухсот: 200,
  триста: 300, трёхсот: 300, трехсот: 300,
  четыреста: 400, четырёхсот: 400, четырехсот: 400,
  пятьсот: 500, пятисот: 500,
};

function parseRuNumber(raw: string): number {
  const trimmed = raw.trim();
  if (/^\d/.test(trimmed)) {
    return Number(trimmed.replace(/[ \u00a0\u202f]/g, '').replace(',', '.'));
  }
  const parts = trimmed.toLowerCase().split(/\s+/);
  let total = 0;
  for (const p of parts) {
    const val = RU_NUM_WORDS[p];
    if (val === undefined) return NaN;
    total += val;
  }
  return total > 0 ? total : NaN;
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
    // 1a. Month-to-month explicit two-sentence comparison
    for (const m of text.matchAll(MONTH_COMPARISON)) {
      const [, first, before, second, after, span, percent, direction, base] = m;
      if (first.toLowerCase() !== base.toLowerCase() || first.toLowerCase() === second.toLowerCase()) continue;
      evaluateDelta(m, parseRuNumber(before), parseRuNumber(after), span, undefined, percent, direction, undefined, undefined);
    }

    // 1b. Single-sentence month comparison ("В мае сеть оформила 80 заказов, а в июне — 100, так что рост составил 20 %")
    for (const m of text.matchAll(MONTH_INLINE_DELTA)) {
      const [, first, before, second, after, noun, span, percent] = m;
      if (first.toLowerCase() === second.toLowerCase()) continue;
      evaluateDelta(m, parseRuNumber(before), parseRuNumber(after), span, noun, percent, undefined, undefined, undefined);
    }

    // 2. Explicit "с A до B" change with stated percent (digits or Russian number words)
    for (const m of text.matchAll(FROM_TO_CHANGE)) {
      const [, leadWord, before, after, span, noun, pctNa, dirWord, sign, pctSign] = m;
      const a = parseRuNumber(before);
      const b = parseRuNumber(after);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      evaluateDelta(m, a, b, span, noun, pctNa, dirWord, sign, pctSign, leadWord);
    }

    // 3. Explicit "Было A, стало B" change with stated percent
    for (const m of text.matchAll(WAS_BECAME_CHANGE)) {
      const [, before, after, span, noun, pctNa, dirWord, sign, pctSign] = m;
      evaluateDelta(m, parseRuNumber(before), parseRuNumber(after), span, noun, pctNa, dirWord, sign, pctSign);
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
      suggest(
        m,
        'logic',
        span,
        span.replace(percentRaw, formatted.text),
        `${part} из ${total} составляет ${formatted.rounded === ratio ? '' : 'примерно '}${formatted.text} %. Сверьте долю с отчётом.`
      );
    }

    // 4b. Share: "Из/Среди Y ... X ... P %"
    for (const m of text.matchAll(SHARE_TOTAL_FIRST)) {
      const [, totalRaw, partRaw, span, percentRaw] = m;
      const total = parseRuNumber(totalRaw);
      const part = parseRuNumber(partRaw);
      if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0 || part <= 0 || part > total) continue;
      const ratio = (part * 100) / total;
      if (isWithinRounding(percentRaw, ratio)) continue;
      const formatted = formatRatio(ratio, percentRaw);
      if (!formatted) continue;
      suggest(
        m,
        'logic',
        span,
        span.replace(percentRaw, formatted.text),
        `${part} из ${total} составляет ${formatted.rounded === ratio ? '' : 'примерно '}${formatted.text} %. Сверьте долю с отчётом.`
      );
    }

    // 5. Complement to 100% ("68 % пришлось на ..., а оставшиеся 22 %")
    for (const m of text.matchAll(COMPLEMENT_100)) {
      const [, , firstPctRaw, secondSpan, secondPctRaw] = m;
      const first = parseRuNumber(firstPctRaw);
      const second = parseRuNumber(secondPctRaw);
      if (!Number.isFinite(first) || !Number.isFinite(second) || first <= 0 || first >= 100 || second <= 0) continue;
      const expected = Math.round((100 - first) * 100) / 100;
      if (isWithinRounding(secondPctRaw, expected)) continue;
      const formatted = formatRatio(expected, secondPctRaw);
      if (!formatted) continue;
      suggest(
        m,
        'logic',
        secondSpan,
        secondSpan.replace(secondPctRaw, formatted.text),
        `Остаток от 100 % после ${firstPctRaw} % составляет ${formatted.text} %. Сверьте сумму долей.`
      );
    }
  }

  if (logic && /\d/.test(text)) {
    // 6. Explicit remainder subtraction ("поступило 240 тикетов: 185 закрыла ..., а остальные 45")
    for (const m of text.matchAll(REMAINDER_SUBTRACTION)) {
      const [, totalRaw, partRaw, remRaw] = m;
      const total = parseRuNumber(totalRaw);
      const part = parseRuNumber(partRaw);
      const rem = parseRuNumber(remRaw);
      if (!Number.isFinite(total) || !Number.isFinite(part) || !Number.isFinite(rem)) continue;
      if (total <= 0 || part <= 0 || part >= total || rem === total - part) continue;
      suggest(
        m,
        'logic',
        remRaw,
        String(total - part),
        `Разница ${total} − ${part} равна ${total - part}, а не ${rem}. Сверьте арифметику.`
      );
    }

    // 7. Explicit sum of 2–4 listed numbers ("14, 19 и 22 минуты — в сумме 50 минут")
    for (const m of text.matchAll(EXPLICIT_SUM)) {
      const [, n1, n2, n3, n4, sumRaw] = m;
      const nums = [n1, n2, n3, n4].filter(Boolean).map(Number);
      const expected = nums.reduce((a, b) => a + b, 0);
      const stated = Number(sumRaw);
      if (!Number.isFinite(expected) || stated === expected) continue;
      suggest(
        m,
        'logic',
        sumRaw,
        String(expected),
        `Сумма ${nums.join(' + ')} равна ${expected}, а не ${stated}. Сверьте расчёт.`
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
