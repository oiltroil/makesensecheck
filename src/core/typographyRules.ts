import type { TextIssue } from '../types';
import { buildNonProseMask, type MaskMatcher } from './textMasking';

function ctx(text: string, start: number, end: number): string {
  return text.slice(Math.max(0, start - 20), Math.min(text.length, end + 20)).trim();
}

function matchInitialCase(source: string, target: string): string {
  if (!source || !target) return target;
  const first = source[0];
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

// Contextual ё-homographs (where the neighbor unambiguously determines ё vs е)
const YO_HOMOGRAPH_RULES: Array<{ regex: RegExp; replacement: string; explanation: string }> = [
  {
    regex: /(?<![А-Яа-яЁё])все(?=[ \t]+(?:равно|готово|работает|получилось|получится|прошло|пройд[ёе]т|будет|было)(?![А-Яа-яЁё]))/gi,
    replacement: 'всё',
    explanation: 'Если речь о целом, можно уточнить произношение и написать «всё».',
  },
  {
    regex: /(?<![А-Яа-яЁё])(совершенн(?:ый|ая|ое|ые))(?=\s+(?:поступок|ошибк|плат[ёе]ж|преступлени|действи|сделк|перевод|покупк|заказ))/gi,
    replacement: 'совершённ',
    explanation: 'Причастие от глагола «совершить» пишется через «ё» («совершённый платёж / поступок»).',
  },
];

// Double accidental Shift-key capital: "ПРивет" -> "Привет", "СПасибо" -> "Спасибо"
const DOUBLE_CAP_RE = /(?<![А-Яа-яЁёA-Za-z])([А-ЯЁ])([А-ЯЁ])([а-яё]{2,})(?![А-Яа-яЁё])/g;

// Special symbols: (c)/(с) -> ©, (r)/(р) -> ®, (tm)/(тм) -> ™, +- -> ±
const SPECIAL_SYMBOL_RULES: Array<{ regex: RegExp; replacement: string; explanation: string }> = [
  { regex: /\([cс]\)/gi, replacement: '©', explanation: 'Типографский знак охраны авторского права: «©».' },
  { regex: /\([rр]\)/gi, replacement: '®', explanation: 'Типографский знак зарегистрированного товарного знака: «®».' },
  { regex: /\((?:tm|тм)\)/gi, replacement: '™', explanation: 'Типографский знак торговой марки: «™».' },
  { regex: /(?<=\s|^)\+-(?=\s*\d)/g, replacement: '±', explanation: 'Математический знак плюс-минус: «±».' },
];

// Missing space after № before standalone digits: "№12" -> "№ 12" (skips SKU codes like "№482-КБ")
const NUMERO_NOSPACE_RE = /№(\d+)(?![0-9A-Za-zА-Яа-яЁё-])/g;

// Numeric range with hyphen: "15-20 дней" -> "15–20" (en-dash), avoiding ISO dates (2026-12-11) & phone numbers
const NUMERIC_RANGE_RE = /(?<![\d.-])(\d{1,4})-(\d{1,4})(?=\s+(?:дн|час|мин|сек|лет|год|месяц|недел|руб|₽|%|кг|г\b|м\b|см|мм|км|шт|чел|раз|стр|тыс|млн))/gi;

// Nested straight quotes inside Russian guillemets: «Компания "Ромашка" работает» -> «Компания „Ромашка“ работает»
const NESTED_QUOTE_RE = /«([^»\n]*?)"([^"\n]{1,80})"([^»\n]*?)»/g;

export interface TypographyCheckOptions {
  enableLocalPunctuation: boolean;
  enableYoification: boolean;
  enableStrictNumeroSpace?: boolean;
  isValidWord?: (word: string) => boolean;
}

/**
 * Runs offline Russian typography hints (double Shift caps, nested quotes, symbols,
 * numeric en-dash ranges, contextual ё-homographs) at 0 ms.
 */
export function runTypographyHints(
  text: string,
  mask: MaskMatcher,
  options: TypographyCheckOptions
): TextIssue[] {
  if (!text || text.length < 3) return [];
  const issues: TextIssue[] = [];
  const overlapsExisting = (start: number, end: number) =>
    issues.some((ex) => start < ex.endOffset && ex.startOffset < end);

  const pushIssue = (
    id: string,
    category: TextIssue['category'],
    start: number,
    end: number,
    original: string,
    replacements: string[],
    explanation: string
  ) => {
    if (mask.isMasked(start, end) || overlapsExisting(start, end)) return;
    issues.push({
      id,
      category,
      originalFragment: original,
      contextSnippet: ctx(text, start, end),
      replacements,
      explanation,
      startOffset: start,
      endOffset: end,
      source: 'local',
    });
  };

  let m: RegExpExecArray | null;

  // 1. Accidental double Shift capital ("ПРивет" -> "Привет")
  DOUBLE_CAP_RE.lastIndex = 0;
  while ((m = DOUBLE_CAP_RE.exec(text)) !== null) {
    const fixed = `${m[1]}${m[2].toLowerCase()}${m[3]}`;
    // Only flag if the fixed word is a known dictionary word (protects unusual abbreviations/brands!)
    if (options.isValidWord && !options.isValidWord(fixed.toLowerCase())) {
      continue;
    }
    pushIssue(
      `msc-local-typo-dblcap-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      `Случайная двойная заглавная буква (залип Shift): «${fixed}».`
    );
  }

  if (options.enableLocalPunctuation) {
    // 2. Special symbols (c) / (r) / (tm) / +-
    for (let i = 0; i < SPECIAL_SYMBOL_RULES.length; i++) {
      const rule = SPECIAL_SYMBOL_RULES[i];
      rule.regex.lastIndex = 0;
      while ((m = rule.regex.exec(text)) !== null) {
        pushIssue(
          `msc-local-typo-sym-${i}-${m.index}`,
          'punctuation',
          m.index,
          m.index + m[0].length,
          m[0],
          [rule.replacement],
          rule.explanation
        );
      }
    }

    // 3. Missing space after № ("№12" -> "№ 12") — opt-in only, because "№48291" is standard in tickets/support
    if (options.enableStrictNumeroSpace) {
      NUMERO_NOSPACE_RE.lastIndex = 0;
      while ((m = NUMERO_NOSPACE_RE.exec(text)) !== null) {
        const orig = m[0];
        const fixed = `№ ${m[1]}`;
        if (mask.ranges.some(([s, e]) => s < m!.index && m!.index < e)) continue;
        if (overlapsExisting(m.index, m.index + orig.length)) continue;
        issues.push({
          id: `msc-local-typo-num-${m.index}`,
          category: 'punctuation',
          originalFragment: orig,
          contextSnippet: ctx(text, m.index, m.index + orig.length),
          replacements: [fixed],
          explanation: 'После знака номера «№» перед числом ставится пробел.',
          startOffset: m.index,
          endOffset: m.index + orig.length,
          source: 'local',
        });
      }
    }

    // 4. Numeric ranges ("15-20 дней" -> "15–20")
    NUMERIC_RANGE_RE.lastIndex = 0;
    while ((m = NUMERIC_RANGE_RE.exec(text)) !== null) {
      const n1 = Number(m[1]);
      const n2 = Number(m[2]);
      if (n2 <= n1) continue;
      pushIssue(
        `msc-local-typo-range-${m.index}`,
        'punctuation',
        m.index,
        m.index + m[0].length,
        m[0],
        [`${m[1]}–${m[2]}`],
        'В числовых диапазонах вместо дефиса используется короткое тире без пробелов (–).'
      );
    }

    // 5. Nested straight quotes inside guillemets
    NESTED_QUOTE_RE.lastIndex = 0;
    while ((m = NESTED_QUOTE_RE.exec(text)) !== null) {
      const innerQuoteStart = m.index + 1 + m[1].length;
      const innerOrig = `"${m[2]}"`;
      pushIssue(
        `msc-local-typo-nestedq-${innerQuoteStart}`,
        'punctuation',
        innerQuoteStart,
        innerQuoteStart + innerOrig.length,
        innerOrig,
        [`„${m[2]}“`],
        'Внутри кавычек-«ёлочек» для вложенных цитат используются русские «лапки» („...“).'
      );
    }
  }

  // 6. Contextual ё-homographs (when yoification is enabled)
  if (options.enableYoification) {
    for (let i = 0; i < YO_HOMOGRAPH_RULES.length; i++) {
      const rule = YO_HOMOGRAPH_RULES[i];
      rule.regex.lastIndex = 0;
      while ((m = rule.regex.exec(text)) !== null) {
        const orig = m[0];
        const fixed =
          rule.replacement === 'совершённ'
            ? matchInitialCase(orig, `совершённ${orig.slice(9)}`)
            : matchInitialCase(orig, rule.replacement);
        pushIssue(
          `msc-local-yo-homo-${i}-${m.index}`,
          'spelling',
          m.index,
          m.index + orig.length,
          orig,
          [fixed],
          rule.explanation
        );
      }
    }
  }

  return issues;
}

/**
 * One-click Russian Typograf (Muravyov / Lebedev / Milchin standards):
 * Applies guillemets, nested quotes, em-dash, non-breaking spaces (\u00A0) after short
 * prepositions/conjunctions, before dashes, between numbers and units, and around initials,
 * strictly preserving URLs, emails, and code spans.
 */
export function applyRussianTypograf(
  text: string,
  options: { enableAutoDash?: boolean; addNbsp?: boolean } = {}
): string {
  if (!text) return text;
  const addNbsp = options.addNbsp ?? true;
  const enableAutoDash = options.enableAutoDash ?? true;

  // Mask URLs, emails, code blocks so Typograf never corrupts them
  const mask = buildNonProseMask(text);
  // Escape existing private-use delimiters along with protected spans.
  for (const match of text.matchAll(/\uE000/g)) mask.ranges.push([match.index, match.index + 1]);
  const placeholders: string[] = [];
  let working = '';
  let cursor = 0;

  const sortedRanges = [...mask.ranges].sort((a, b) => a[0] - b[0]);
  for (const [rs, re] of sortedRanges) {
    if (rs < cursor) continue;
    working += text.slice(cursor, rs);
    const tokenIdx = placeholders.length;
    placeholders.push(text.slice(rs, re));
    working += `\uE000${tokenIdx}\uE001`;
    cursor = re;
  }
  working += text.slice(cursor);

  // 1. Clean double spaces (preserve newlines) and stray spaces before punctuation
  working = working.replace(/(?<=\S) {2,}(?=\S)/g, ' ');
  working = working.replace(/[ \t]+([.,!?;:])(?=\s|$|[»")\]])/g, '$1');
  working = working.replace(/\([ \t]+/g, '(').replace(/[ \t]+\)/g, ')');

  // 2. Special symbols
  working = working.replace(/\([cс]\)/gi, '©');
  working = working.replace(/\([rр]\)/gi, '®');
  working = working.replace(/\((?:tm|тм)\)/gi, '™');
  working = working.replace(/(?<=\s|^)\+-(?=\s*\d)/g, '±');

  // 3. Straight quotes -> Russian guillemets «...», nested -> „...“
  working = working.replace(/"([^"\n]+)"/g, '«$1»');
  working = working.replace(/«([^»\n]*?)«([^»\n]+?)»([^»\n]*?)»/g, '«$1„$2“$3»');

  // 4. Hyphen with spaces -> em dash (respecting enableAutoDash; also handles @mentions/placeholders & Latin brands)
  if (enableAutoDash) {
    working = working.replace(
      /([А-Яа-яЁёA-Za-z0-9»)"\uE001\uFFFC])[ \t]+-{1,2}[ \t]+([А-Яа-яЁёA-Za-z0-9«("\uE000\uFFFC])/g,
      (full, left, right) => (/\d/.test(left) && /\d/.test(right) ? full : `${left} — ${right}`)
    );
  }

  // 5. Numeric ranges -> en-dash
  working = working.replace(
    /(?<![\d.-])(\d{1,4})-(\d{1,4})(?=\s+(?:дн|час|мин|сек|лет|год|месяц|недел|руб|₽|%|кг|г\b|м\b|см|мм|км|шт|чел|раз|стр|тыс|млн))/gi,
    '$1–$2'
  );

  // 6. Non-breaking spaces (\u00A0)
  if (addNbsp) {
    const NBSP = '\u00A0';
    // Before em-dash
    working = working.replace(/[ \t]+— /g, `${NBSP}— `);
    // After №
    working = working.replace(/№[ \t]*(\d)/g, `№${NBSP}$1`);
    // Between number and unit / currency / year
    working = working.replace(
      /(\d)[ \t]+(₽|руб\.?|тыс\.?|млн\.?|млрд\.?|%|кг|г\.|гг\.|м\b|см|мм|км|л\b|мл|шт\.?|чел\.?|дн\.?|ч\b|мин\.?|сек\.?|стр\.?)(?![А-Яа-яЁё])/gi,
      `$1${NBSP}$2`
    );
    // Initials + Surname ("А. С. Пушкин")
    working = working.replace(/(?<![А-Яа-яЁё])([А-ЯЁ]\.)[ \t]+([А-ЯЁ]\.)[ \t]+([А-ЯЁ][а-яё]+)/g, `$1${NBSP}$2${NBSP}$3`);
    // Common abbreviations ("г. Москва", "ул. Арбат", "т. е.", "т. д.")
    working = working.replace(/(?<![А-Яа-яЁё])(г|ул|д|кв|оф|стр|рис|табл|им|проф)\.[ \t]+([А-ЯЁ0-9])/g, `$1.${NBSP}$2`);
    working = working.replace(/(?<![А-Яа-яЁё])(т)\.[ \t]+([едп])\./gi, `$1.${NBSP}$2.`);
    // Particles "же / ли / бы" bind to the PRECEDING word (never orphan at start of next line!)
    working = working.replace(/[ \t]+(же|ли|бы)(?![А-Яа-яЁё])/gi, `${NBSP}$1`);
    // Short 1-2 letter Russian prepositions & conjunctions (avoid hanging at line ends, supports consecutive "и в дом")
    working = working.replace(
      /(?<![А-Яа-яЁё])(в|во|на|по|из|от|до|за|к|ко|с|со|у|о|об|и|а|но|да|не|ни)[ \t]+(?=[А-Яа-яЁё0-9«(])/gi,
      `$1${NBSP}`
    );
  }

  // Restore masked URLs / code spans verbatim
  working = working.replace(/\uE000(\d+)\uE001/g, (_, idxStr) => placeholders[Number(idxStr)] ?? '');
  return working;
}
