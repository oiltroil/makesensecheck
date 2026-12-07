import type { TextIssue } from '../types';
import type { MaskMatcher } from './textMasking';

interface HumanizerPhraseRule {
  pattern: string;
  replacements: string[];
  explanation: string;
}

interface HumanizerRegexRule {
  id: string;
  regex: RegExp;
  replacements: string[];
  explanation: string;
}

/**
 * High-precision offline AI-writing tells based on blader/humanizer (v4.0.0),
 * adapted for Russian (and common English chatbot residue).
 * Runs locally in < 1 ms (0 API tokens), ignores code/URLs and quoted text.
 */
const HUMANIZER_PHRASE_RULES: HumanizerPhraseRule[] = [
  // §22 Остатки чат-бота (RU)
  {
    pattern: 'отличный вопрос!',
    replacements: [],
    explanation: 'Остаток ответа чат-бота: эту фразу лучше удалить.',
  },
  {
    pattern: 'прекрасный вопрос!',
    replacements: [],
    explanation: 'Остаток ответа чат-бота: эту фразу лучше удалить.',
  },
  {
    pattern: 'надеюсь, это поможет!',
    replacements: [],
    explanation: 'Остаток ответа чат-бота: дежурное завершение лучше убрать.',
  },
  {
    pattern: 'надеюсь, это поможет.',
    replacements: [],
    explanation: 'Остаток ответа чат-бота: дежурное завершение лучше убрать.',
  },
  {
    pattern: 'надеюсь, это было полезно!',
    replacements: [],
    explanation: 'Остаток ответа чат-бота: дежурное завершение лучше убрать.',
  },
  {
    pattern: 'дайте знать, если вам понадобится дополнительная помощь',
    replacements: [],
    explanation: 'Остаток ответа чат-бота: уберите лишнюю дежурную фразу.',
  },
  {
    pattern: 'если у вас есть ещё вопросы, просто спросите',
    replacements: [],
    explanation: 'Остаток ответа чат-бота: уберите лишнюю дежурную фразу.',
  },
  {
    pattern: 'если у вас есть еще вопросы, просто спросите',
    replacements: [],
    explanation: 'Остаток ответа чат-бота: уберите лишнюю дежурную фразу.',
  },
  {
    pattern: 'конечно! вот',
    replacements: [],
    explanation: 'Остаток ответа чат-бота: начинайте сразу с сути, без вступления.',
  },
  {
    pattern: 'безусловно! вот',
    replacements: [],
    explanation: 'Остаток ответа чат-бота: начинайте сразу с сути, без вступления.',
  },
  {
    pattern: 'вы абсолютно правы!',
    replacements: [],
    explanation: 'Шаблонная похвала чат-бота: уберите или ответьте по делу.',
  },

  // §22 Остатки чат-бота (EN)
  {
    pattern: 'great question!',
    replacements: [],
    explanation: 'Остаток ответа чат-бота: удалите шаблонное вступление.',
  },
  {
    pattern: 'i hope this helps!',
    replacements: [],
    explanation: 'Остаток ответа чат-бота: удалите шаблонное завершение.',
  },
  {
    pattern: 'certainly! here is',
    replacements: [],
    explanation: 'Остаток ответа чат-бота: начинайте сразу с сути.',
  },

  // §4 Вводные разогревы (Staged run-up)
  {
    pattern: 'давайте погрузимся в',
    replacements: ['разберём', 'посмотрим на'],
    explanation: 'ИИ-шаблон вводного разогрева: перейдите сразу к теме.',
  },
  {
    pattern: 'давайте глубже погрузимся в',
    replacements: ['разберём', 'посмотрим на'],
    explanation: 'ИИ-шаблон вводного разогрева: перейдите сразу к теме.',
  },
  {
    pattern: 'давайте разберёмся,',
    replacements: [],
    explanation: 'Вводный разогрев: чаще всего эту фразу можно убрать и начать сразу с факта.',
  },
  {
    pattern: 'давайте разберемся,',
    replacements: [],
    explanation: 'Вводный разогрев: чаще всего эту фразу можно убрать и начать сразу с факта.',
  },
  {
    pattern: 'вот что вам нужно знать',
    replacements: [],
    explanation: 'Вводный разогрев: назовите суть сразу, без анонса.',
  },
  {
    pattern: 'вот что нужно знать',
    replacements: [],
    explanation: 'Вводный разогрев: назовите суть сразу, без анонса.',
  },
  {
    pattern: 'без лишних слов',
    replacements: [],
    explanation: 'Вводный разогрев: лишняя преамбула перед основной мыслью.',
  },
  {
    pattern: "let's dive into",
    replacements: [],
    explanation: 'ИИ-шаблон вводного разогрева: перейдите сразу к сути.',
  },
  {
    pattern: 'without further ado',
    replacements: [],
    explanation: 'Вводный разогрев: удалите лишнюю преамбулу.',
  },

  // §2–§3 Пафосные концовки и «глубокие» формулы
  {
    pattern: 'подумайте об этом.',
    replacements: [],
    explanation: 'Пафосная концовка ИИ: не добавляет новой информации, лучше удалить.',
  },
  {
    pattern: 'вдумайтесь в это.',
    replacements: [],
    explanation: 'Пафосная концовка ИИ: не добавляет новой информации, лучше удалить.',
  },
  {
    pattern: 'прочитайте это ещё раз.',
    replacements: [],
    explanation: 'Пафосная концовка ИИ: лучше убрать и оставить сам факт.',
  },
  {
    pattern: 'прочитайте это еще раз.',
    replacements: [],
    explanation: 'Пафосная концовка ИИ: лучше убрать и оставить сам факт.',
  },
  {
    pattern: 'настоящий вопрос заключается в том',
    replacements: ['вопрос в том'],
    explanation: 'Искусственная «глубина»: проще написать «вопрос в том».',
  },
  {
    pattern: 'по своей сути',
    replacements: ['фактически', 'на деле'],
    explanation: 'Шаблонная связка ИИ: замените на конкретное слово или уберите.',
  },
  {
    pattern: 'что действительно имеет значение',
    replacements: ['главное'],
    explanation: 'Шаблонное нагнетание важности: проще сказать «главное».',
  },
  {
    pattern: 'будущее выглядит светлым',
    replacements: [],
    explanation: 'Пустая пафосная концовка ИИ: закончите текст конкретным фактом.',
  },
  {
    pattern: 'впереди захватывающие времена',
    replacements: [],
    explanation: 'Пустая пафосная концовка ИИ: закончите текст конкретным фактом.',
  },

  // §12–§13, §16 Инфляция значимости и рекламные ИИ-штампы
  {
    pattern: 'играет ключевую роль',
    replacements: ['сильно влияет', 'очень важен'],
    explanation: 'Частый ИИ-штамп: назовите влияние конкретнее и проще.',
  },
  {
    pattern: 'играет решающую роль',
    replacements: ['многое определяет', 'сильно влияет'],
    explanation: 'Частый ИИ-штамп: назовите роль конкретнее.',
  },
  {
    pattern: 'является свидетельством',
    replacements: ['показывает', 'подтверждает'],
    explanation: 'ИИ-штамп: простой глагол «показывает» или «подтверждает» звучит живее.',
  },
  {
    pattern: 'служит свидетельством',
    replacements: ['показывает', 'подтверждает'],
    explanation: 'ИИ-штамп: простой глагол звучит естественнее.',
  },
  {
    pattern: 'подчёркивает важность',
    replacements: ['показывает, почему важно'],
    explanation: 'Частый ИИ-штамп: лучше прямо объяснить, в чём польза или эффект.',
  },
  {
    pattern: 'подчеркивает важность',
    replacements: ['показывает, почему важно'],
    explanation: 'Частый ИИ-штамп: лучше прямо объяснить, в чём польза или эффект.',
  },
  {
    pattern: 'оставляет неизгладимый след',
    replacements: ['заметно влияет', 'хорошо запоминается'],
    explanation: 'Напыщенный ИИ-штамп: опишите результат проще.',
  },
  {
    pattern: 'в постоянно меняющемся мире',
    replacements: ['сейчас', 'сегодня'],
    explanation: 'Заезженное ИИ-вступление: сократите до «сейчас» или уберите.',
  },
  {
    pattern: 'в быстро меняющемся мире',
    replacements: ['сейчас', 'сегодня'],
    explanation: 'Заезженное ИИ-вступление: сократите до «сейчас» или уберите.',
  },
  {
    pattern: 'открывает новые горизонты',
    replacements: ['даёт новые возможности'],
    explanation: 'Рекламный ИИ-штамп: укажите конкретную возможность.',
  },
  {
    pattern: 'бесшовная интеграция',
    replacements: ['простая интеграция', 'прямая интеграция'],
    explanation: 'Переводной ИИ-штамп («seamless»): лучше описать, как именно работает связка.',
  },
  {
    pattern: 'бесшовную интеграцию',
    replacements: ['простую интеграцию', 'прямую интеграцию'],
    explanation: 'Переводной ИИ-штамп («seamless»): лучше описать, как именно работает связка.',
  },
  {
    pattern: 'бесшовный опыт',
    replacements: ['удобную работу'],
    explanation: 'Переводной ИИ-штамп («seamless experience»): опишите удобство конкретнее.',
  },
  {
    pattern: 'поворотный момент',
    replacements: ['переломный момент', 'важный этап'],
    explanation: 'Частый ИИ-штамп («pivotal moment»): проверьте, нужен ли здесь такой пафос.',
  },
];

// §1 Контрасты «это не просто X, а Y» (high-precision structural pattern)
const HUMANIZER_REGEX_RULES: HumanizerRegexRule[] = [
  {
    id: 'not-x-but-y-ru',
    regex:
      /(?<![А-Яа-яЁё])это\s+не\s+(?:просто|только|лишь)\s+[^.!?\n]{2,55},\s*(?:а|это)\s+[^.!?\n]{2,55}/gi,
    replacements: [],
    explanation:
      'ИИ-шаблон «это не просто X, а Y»: попробуйте сформулировать главную мысль прямо, без искусственного противопоставления (или нажмите «Очеловечить»).',
  },
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchInitialCase(source: string, target: string): string {
  if (!source || !target) return target;
  const first = source[0];
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

const COMPILED_PHRASE_RULES = HUMANIZER_PHRASE_RULES.map((rule, idx) => {
  const hasTrailingPunct = /[.!?,]$/.test(rule.pattern);
  const body = escapeRegex(rule.pattern).replace(/ /g, '\\s+');
  const suffix = hasTrailingPunct ? '(?=$|\\s|[»"\\)])' : '(?![А-Яа-яЁёA-Za-z0-9])';
  return {
    id: idx,
    rule,
    regex: new RegExp(`(?<![А-Яа-яЁёA-Za-z0-9])${body}${suffix}`, 'gi'),
  };
});

/**
 * Finds quoted spans («...» and "...") so humanizer rules never flag direct quotes.
 */
function findQuotedRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const quoteRe = /«[^»\n]{1,200}»|"[^"\n]{1,200}"/g;
  let m: RegExpExecArray | null;
  while ((m = quoteRe.exec(text)) !== null) {
    ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

/**
 * Runs offline Humanizer AI-tell detector (0 ms, 0 API tokens).
 * Complements Glavred without conflicting with typography rules.
 */
export function runHumanizerCheck(text: string, mask: MaskMatcher): TextIssue[] {
  if (!text || text.length < 10) return [];
  const issues: TextIssue[] = [];
  const quoteRanges = findQuotedRanges(text);

  const isIgnored = (start: number, end: number): boolean => {
    if (mask.isMasked(start, end)) return true;
    if (quoteRanges.some(([qs, qe]) => start >= qs && end <= qe)) return true;
    return issues.some((ex) => start < ex.endOffset && ex.startOffset < end);
  };

  for (const item of COMPILED_PHRASE_RULES) {
    item.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = item.regex.exec(text)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (isIgnored(start, end)) continue;

      const original = m[0];
      const replacements = item.rule.replacements.map((r) => matchInitialCase(original, r));

      issues.push({
        id: `msc-local-hum-${item.id}-${start}`,
        category: 'style',
        originalFragment: original,
        contextSnippet: text
          .slice(Math.max(0, start - 20), Math.min(text.length, end + 20))
          .trim(),
        replacements,
        explanation: item.rule.explanation,
        startOffset: start,
        endOffset: end,
        source: 'local',
      });
    }
  }

  for (const rx of HUMANIZER_REGEX_RULES) {
    rx.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rx.regex.exec(text)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (isIgnored(start, end)) continue;

      issues.push({
        id: `msc-local-hum-${rx.id}-${start}`,
        category: 'style',
        originalFragment: m[0],
        contextSnippet: text
          .slice(Math.max(0, start - 15), Math.min(text.length, end + 15))
          .trim(),
        replacements: rx.replacements,
        explanation: rx.explanation,
        startOffset: start,
        endOffset: end,
        source: 'local',
      });
    }
  }

  return issues;
}
