import type { IssueCategory, TextIssue, TextTone } from '../types';
import type { MaskMatcher } from './textMasking';
import { UNAMBIGUOUS_YO_MAP } from './yoDictionary';

function matchInitialCase(source: string, target: string): string {
  if (!source || !target) return target;
  const first = source[0];
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function ctx(text: string, start: number, end: number): string {
  return text.slice(Math.max(0, start - 20), Math.min(text.length, end + 20)).trim();
}

function findQuotedRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const quoteRe = /«[^»\n]{1,220}»|"[^"\n]{1,220}"/g;
  let m: RegExpExecArray | null;
  while ((m = quoteRe.exec(text)) !== null) {
    ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

// Additional bureaucracy clichés (complements glavredRules.ts)
const EXTRA_BUREAUCRACY_RULES = [
  { pattern: 'осуществлять деятельность', replacements: ['работать'], explanation: 'Канцеляризм: проще сказать «работать».' },
  { pattern: 'по данному вопросу', replacements: ['по этому вопросу'], explanation: 'Канцеляризм: в живой речи лучше «по этому вопросу».' },
  { pattern: 'согласно вышеизложенному', replacements: ['исходя из этого', 'поэтому'], explanation: 'Тяжёлый канцеляризм: проще сказать «поэтому» или «исходя из этого».' },
  { pattern: 'в соответствии с вышеуказанным', replacements: ['поэтому', 'с учётом этого'], explanation: 'Канцеляризм: замените на «поэтому» или «с учётом этого».' },
  { pattern: 'в установленном порядке', replacements: ['по правилам'], explanation: 'Канцеляризм: проще написать «по правилам» или назвать конкретный шаг.' },
  { pattern: 'надлежащим образом', replacements: ['как положено', 'правильно'], explanation: 'Канцеляризм: живой вариант «правильно» или «как положено».' },
  { pattern: 'имеется возможность', replacements: ['можно', 'есть возможность'], explanation: 'Канцеляризм: слово «можно» короче и яснее.' },
  { pattern: 'представляет собой', replacements: ['это'], explanation: 'Канцеляризм: чаще всего достаточно тире или слова «это».' },
  { pattern: 'является важным', replacements: [], explanation: 'Канцеляризм с «является»: проще написать «важен» или «важно».' },
  { pattern: 'является причиной', replacements: [], explanation: 'Канцеляризм с «является»: активный глагол звучит живее.' },
].map((rule, idx) => ({
  id: idx,
  rule,
  regex: new RegExp(
    `(?<![А-Яа-яЁёA-Za-z0-9])${escapeRegex(rule.pattern).replace(/ /g, '\\s+')}(?![А-Яа-яЁёA-Za-z0-9])`,
    'gi'
  ),
}));

// Filler / hedging / parasite words (auto-softened in friendly tone!)
const FILLER_RULES = [
  { pattern: 'как бы', replacements: [], explanation: 'Слово-паразит «как бы»: создаёт неуверенность, обычно лучше убрать.' },
  { pattern: 'собственно говоря', replacements: [], explanation: 'Вводный словесный мусор: фраза звучит сильнее без него.' },
  { pattern: 'так сказать', replacements: [], explanation: 'Слово-паразит неуверенности: уберите или назовите вещь прямо.' },
  { pattern: 'в принципе', replacements: [], explanation: 'Маркер неуверенности «в принципе»: проверьте, нужен ли он здесь.' },
  { pattern: 'на самом деле', replacements: [], explanation: 'Частый словесный штамп: обычно факт звучит убедительнее без вводного «на самом деле».' },
  { pattern: 'грубо говоря', replacements: ['проще говоря'], explanation: 'Разговорная вводная связка: в деловом тексте лучше убрать или заменить на «проще говоря».' },
  { pattern: 'по идее', replacements: ['по плану', 'обычно'], explanation: 'Разговорная оговорка неуверенности: уточните конкретнее.' },
  { pattern: 'как говорится', replacements: [], explanation: 'Пустая вводная связка: уберите для лаконичности.' },
].map((rule, idx) => ({
  id: idx,
  rule,
  regex: new RegExp(
    `(?<![А-Яа-яЁёA-Za-z0-9])${escapeRegex(rule.pattern).replace(/ /g, '\\s+')}(?![А-Яа-яЁёA-Za-z0-9])`,
    'gi'
  ),
}));

// Euphony / phonetics: Russian prepositions в/во, с/со, к/ко before consonant clusters (100% deterministic!)
const EUPHONY_RULES: Array<{ regex: RegExp; repl: (m: RegExpExecArray) => string; explanation: string }> = [
  {
    regex: /(?<![А-Яа-яЁё])(в)\s+(вторник[а-яё]*|всех|вс[ёе]м|всей|всю|все|вс[ёе]|время|власт[иью]|втор[а-яё]{2,})(?![А-Яа-яЁё])/gi,
    repl: (m) => `${matchInitialCase(m[1], 'во')} ${m[2]}`,
    explanation: 'Для благозвучия перед стечением согласных используется предлог «во».',
  },
  {
    regex: /(?<![А-Яа-яЁё])(с)\s+(мной|сво[иеяю][а-яё]*|всеми|всем|вс[ёе]м|всех|стороны|среды|страху|сч[ёе]та)(?![А-Яа-яЁё])/gi,
    repl: (m) => `${matchInitialCase(m[1], 'со')} ${m[2]}`,
    explanation: 'Для благозвучия перед стечением согласных используется предлог «со».',
  },
  {
    regex: /(?<![А-Яа-яЁё])(к)\s+(мне|всем|всему|всей|всех)(?![А-Яа-яЁё])/gi,
    repl: (m) => `${matchInitialCase(m[1], 'ко')} ${m[2]}`,
    explanation: 'Для благозвучия перед стечением согласных используется предлог «ко».',
  },
];

// Passive reflexive verb + instrumental case agent ("задача выполняется сотрудником")
// Restricted to bureaucratic passive verbs OR explicit human/org agents so active reflexive verbs
// ("расплатился картой", "ошиблась номером", "поделились опытом", "закончилась успехом") never false-positive.
const PASSIVE_AGENT_RE =
  /(?<![А-Яа-яЁё])([а-яё]{4,}(?:ется|ются|ится|ятся|лся|лась|лось|лись))\s+([а-яё]{4,}(?:ом|ем|ём|ой|ей|ами|ями)|нами|вами|ими|мной)(?![А-Яа-яЁё])/gi;

const PASSIVE_BUREAUCRATIC_VERB_RE =
  /^(?:выполня|рассматрива|обрабатыва|проверя|утвержда|подписыва|согласовыва|осуществля|провод|производ|реализу|обеспечива|оформля|доставля|отправля|формиру|созда[её]|разрабатыва|поддержива|контролиру|регулиру|оплачива|возвраща|принима|предоставля|начисля|выда[её]|реша|рассыла|использу|применя|определя|устанавлива|учитыва)/;

const PASSIVE_HUMAN_ORG_AGENT_RE =
  /^(?:сотрудник|менеджер|специалист|оператор|клиент|пользовател|автор|директор|руководител|руководств|отдел|команд|компани|служб|поддержк|банк|систем|сервис|программ|курьер|подрядчик|исполнител|администратор|модератор|редактор|бухгалтери|юрист|разработчик|аналитик|коллег|партн[ёе]р|заказчик|поставщик|врач|учител|преподавател|комисси|организаци|администраци|нами|вами|ими|мной)/;

const INSTRUMENTAL_NON_AGENT_STOP = new Set([
  'образом', 'случаем', 'временем', 'утром', 'вечером', 'днём', 'днем', 'ночью',
  'летом', 'зимой', 'весной', 'осенью', 'рядом', 'кругом', 'целиком', 'бегом',
  'пешком', 'тайком', 'случайно', 'местом', 'результатом', 'итогом', 'фактом',
  'способом', 'методом', 'путём', 'путем', 'ходом', 'темпом', 'сроком', 'боком',
]);

// Genitive noun chain detector (3+ consecutive genitive nouns: "обеспечения повышения уровня качества")
const GENITIVE_NOUN_SUFFIX_RE = /^[а-яё]{4,}(?:ения|ания|ония|ния|тия|сия|зия|ции|ства|ости|ести)$/;
const GENITIVE_NOUN_EXACT = new Set([
  'уровня', 'качества', 'вопроса', 'процесса', 'контроля', 'анализа', 'развития',
  'обслуживания', 'выполнения', 'достижения', 'улучшения', 'повышения', 'снижения',
  'обеспечения', 'решения', 'использования', 'управления', 'организации', 'реализации',
  'осуществления', 'проведения', 'предоставления', 'оформления', 'доставки', 'проверки',
  'работы', 'системы', 'службы', 'отдела', 'клиента', 'заказа', 'договора', 'товара',
  'сервиса', 'проекта', 'рынка', 'бизнеса', 'компании', 'команды', 'персонала',
  'сотрудников', 'клиентов', 'пользователей', 'документов', 'услуг', 'задач', 'проблем',
  'мер', 'норм', 'правил', 'условий', 'объёма', 'объема', 'срока', 'плана',
]);
const ADJECTIVE_GEN_END_RE = /(?:ого|его|ой|ей|ых|их)$/;

// Offline harsh / passive-aggressive tone markers (triggers "Смягчить тон" action!)
const HARSH_TONE_PATTERNS = [
  /сколько\s+раз\s+(?:можно\s+)?повторять/i,
  /вы\s+вообще\s+(?:читаете|понимаете|слушаете|думаете|видите)/i,
  /я\s+же\s+уже\s+(?:писал[аи]?|говорил[аи]?|объяснял[аи]?)/i,
  /вы\s+издеваетесь/i,
  /полный\s+бред|что\s+за\s+бред/i,
  /ужасный\s+сервис|отвратительн\w+\s+сервис/i,
  /опять\s+вы\s+/i,
  /неужели\s+(?:так\s+)?сложно/i,
  /вы\s+не\s+умеете/i,
  /[А-ЯЁ]{5,}\s+[А-ЯЁ]{4,}.*!{2,}/,
];

export interface HarshToneSignal {
  detected: boolean;
  reason: string;
}

export function detectHarshToneOffline(text: string): HarshToneSignal {
  if (!text || text.length < 10) return { detected: false, reason: '' };
  for (const rx of HARSH_TONE_PATTERNS) {
    if (rx.test(text)) {
      return {
        detected: true,
        reason: 'Текст может звучать резко или конфликтно. Попробуйте смягчить тон в 1 клик.',
      };
    }
  }
  return { detected: false, reason: '' };
}

export interface EditorialOptions {
  enableGlavred: boolean;
  enableFillerWords: boolean;
  enableEuphony: boolean;
  enablePassiveAgent: boolean;
  enableConsistency: boolean;
  tone?: TextTone;
  teamStopWords?: Array<{ word: string; replacement?: string }>;
}

/**
 * Runs extended offline editorial, filler-word, genitive-chain, euphony,
 * passive-agent, team stop-words, and вы/Вы + ё/е consistency checks (0 ms).
 */
export function runEditorialCheck(
  text: string,
  mask: MaskMatcher,
  options: EditorialOptions
): TextIssue[] {
  if (!text || text.length < 4 || !/[А-Яа-яЁё]/.test(text)) return [];

  const issues: TextIssue[] = [];
  const quoteRanges = findQuotedRanges(text);

  const isIgnored = (start: number, end: number): boolean => {
    if (mask.isMasked(start, end)) return true;
    if (quoteRanges.some(([qs, qe]) => start >= qs && end <= qe)) return true;
    return issues.some((ex) => start < ex.endOffset && ex.startOffset < end);
  };

  const pushIssue = (
    id: string,
    category: IssueCategory,
    start: number,
    end: number,
    original: string,
    replacements: string[],
    explanation: string
  ) => {
    if (isIgnored(start, end)) return;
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

  // 1. Extra bureaucracy clichés
  if (options.enableGlavred) {
    for (const item of EXTRA_BUREAUCRACY_RULES) {
      item.regex.lastIndex = 0;
      while ((m = item.regex.exec(text)) !== null) {
        const orig = m[0];
        pushIssue(
          `msc-local-glav-ext-${item.id}-${m.index}`,
          'logic',
          m.index,
          m.index + orig.length,
          orig,
          item.rule.replacements.map((r) => matchInitialCase(orig, r)),
          item.rule.explanation
        );
      }
    }

    // 2. Genitive noun chains (3+ consecutive genitive nouns)
    const wordMatches = Array.from(text.matchAll(/[А-Яа-яЁё]+/g));
    let runStart = -1;
    let runCount = 0;
    let prevEnd = -1;

    const flushChain = (endIdx: number) => {
      if (runCount >= 3 && runStart >= 0) {
        const start = wordMatches[runStart].index ?? 0;
        const last = wordMatches[endIdx];
        const end = (last.index ?? 0) + last[0].length;
        const frag = text.slice(start, end);
        pushIssue(
          `msc-local-edit-genchain-${start}`,
          'logic',
          start,
          end,
          frag,
          [],
          'Нанизывание родительного падежа (3+ существительных подряд): замените часть существительных глаголами, чтобы фразу стало легче читать.'
        );
      }
      runStart = -1;
      runCount = 0;
    };

    for (let i = 0; i < wordMatches.length; i++) {
      const w = wordMatches[i][0];
      const wStart = wordMatches[i].index ?? 0;
      const wEnd = wStart + w.length;
      const gap = prevEnd >= 0 ? text.slice(prevEnd, wStart) : ' ';
      const isContiguous = prevEnd < 0 || /^[ \t]+$/.test(gap);
      const isCapitalizedMid = w[0] !== w[0].toLowerCase() && wStart > 0;
      const lowerW = w.toLowerCase();
      const isGenitiveNoun =
        !isCapitalizedMid &&
        !ADJECTIVE_GEN_END_RE.test(lowerW) &&
        (GENITIVE_NOUN_EXACT.has(lowerW) || GENITIVE_NOUN_SUFFIX_RE.test(lowerW));

      if (isGenitiveNoun && isContiguous) {
        if (runStart === -1) runStart = i;
        runCount++;
      } else {
        if (runCount >= 3) flushChain(i - 1);
        runStart = isGenitiveNoun ? i : -1;
        runCount = isGenitiveNoun ? 1 : 0;
      }
      prevEnd = wEnd;
    }
    if (runCount >= 3) flushChain(wordMatches.length - 1);
  }

  // 3. Filler / parasite words (muted in friendly tone so chat doesn't feel nagging)
  if (options.enableFillerWords && options.tone !== 'friendly') {
    for (const item of FILLER_RULES) {
      item.regex.lastIndex = 0;
      while ((m = item.regex.exec(text)) !== null) {
        const orig = m[0];
        // «Как бы поступить?», «Как бы он ни старался» and «по идее автора»
        // are syntactic constructions. Only suggest isolated parentheticals.
        if (item.rule.pattern === 'как бы' || item.rule.pattern === 'по идее') {
          if (!/^[ \t]*,/.test(text.slice(m.index + orig.length))) continue;
        }
        pushIssue(
          `msc-local-edit-filler-${item.id}-${m.index}`,
          'style',
          m.index,
          m.index + orig.length,
          orig,
          item.rule.replacements.map((r) => matchInitialCase(orig, r)),
          item.rule.explanation
        );
      }
    }
  }

  // 4. Euphony / phonetics (в/во, с/со, к/ко)
  if (options.enableEuphony) {
    for (let i = 0; i < EUPHONY_RULES.length; i++) {
      const rule = EUPHONY_RULES[i];
      rule.regex.lastIndex = 0;
      while ((m = rule.regex.exec(text)) !== null) {
        pushIssue(
          `msc-local-edit-euph-${i}-${m.index}`,
          'style',
          m.index,
          m.index + m[0].length,
          m[0],
          [rule.repl(m)],
          rule.explanation
        );
      }
    }
  }

  // 5. Passive reflexive + instrumental agent ("выполняется сотрудником")
  if (options.enablePassiveAgent) {
    PASSIVE_AGENT_RE.lastIndex = 0;
    while ((m = PASSIVE_AGENT_RE.exec(text)) !== null) {
      const agentLower = m[2].toLowerCase();
      if (INSTRUMENTAL_NON_AGENT_STOP.has(agentLower)) continue;
      const verbLower = m[1].toLowerCase();
      // Only flag bureaucratic passive verbs paired with an agent/instrument OR any passive verb with a human/org agent
      const isBureaucraticVerb = PASSIVE_BUREAUCRATIC_VERB_RE.test(verbLower);
      const isHumanOrgAgent = PASSIVE_HUMAN_ORG_AGENT_RE.test(agentLower);
      if (!isBureaucraticVerb && !isHumanOrgAgent) continue;
      if (
        /^(?:занима|позанима|интересу|поинтересу|горди|любу|пользу|воспольз|увлека|наслажда|восхища|восхити|обща|пообща|встреча|дели|подели|меня|обменя|боит|стара|расплати|ошиб|закончи|пита|лечи|вдохнови|верну|добра|начина)/.test(
          verbLower
        )
      ) {
        continue;
      }
      pushIssue(
        `msc-local-hum-passive-agent-${m.index}`,
        'style',
        m.index,
        m.index + m[0].length,
        m[0],
        [],
        'Страдательный залог с исполнителем в творительном падеже: перестройте активно (кто делает + что делает).'
      );
    }
  }

  // 6. Team custom stop-words (B2B / support glossaries)
  if (options.teamStopWords && options.teamStopWords.length > 0) {
    for (let i = 0; i < options.teamStopWords.length; i++) {
      const entry = options.teamStopWords[i];
      const phrase = entry.word?.trim();
      if (!phrase || phrase.length < 2) continue;
      const rx = new RegExp(
        `(?<![А-Яа-яЁёA-Za-z0-9])${escapeRegex(phrase).replace(/\s+/g, '\\s+')}(?![А-Яа-яЁёA-Za-z0-9])`,
        'gi'
      );
      while ((m = rx.exec(text)) !== null) {
        const orig = m[0];
        const rep = entry.replacement?.trim();
        const isAllCapsAcronym =
          orig.length >= 2 && orig === orig.toUpperCase() && orig !== orig.toLowerCase();
        const beforeText = text.slice(0, m.index).trimEnd();
        const isAtSentenceStart =
          beforeText.length === 0 || /[.!?\n\r…—–]$/.test(beforeText);
        const formattedRep = rep
          ? isAllCapsAcronym && !isAtSentenceStart
            ? rep
            : matchInitialCase(orig, rep)
          : '';
        pushIssue(
          `msc-local-team-stop-${i}-${m.index}`,
          'style',
          m.index,
          m.index + orig.length,
          orig,
          formattedRep ? [formattedRep] : [],
          rep
            ? `Командное стоп-слово «${phrase}»: рекомендуется заменить на «${rep}».`
            : `Командное стоп-слово «${phrase}»: постарайтесь избегать его по правилам команды.`
        );
      }
    }
  }

  // 7. Consistency checks across the same message: вы/Вы AND ё/е
  if (options.enableConsistency && text.length >= 25) {
    // 7a. Mixed "Вы/Вам/Вас/Ваш*" (mid-sentence) vs "вы/вам/вас/ваш*"
    const vyMatches = Array.from(
      text.matchAll(/(?<![А-Яа-яЁё])(Вы|Вам|Вас|Вами|Ваш(?:его|ему|им|ем|ей|ую|их|ими|а|е|и)?|вы|вам|вас|вами|ваш(?:его|ему|им|ем|ей|ую|их|ими|а|е|и)?)(?![А-Яа-яЁё])/g)
    );
    const upperMid: Array<{ start: number; end: number; word: string }> = [];
    const lowerMid: Array<{ start: number; end: number; word: string }> = [];
    for (const vm of vyMatches) {
      const idx = vm.index ?? 0;
      const w = vm[0];
      // Skip sentence-initial "Вы..." since start of sentence is always capitalized
      const before = text.slice(Math.max(0, idx - 6), idx);
      const isSentenceStart = idx === 0 || /[.!?…\n\r][\s«"„(\[—–-]*$/.test(before);
      if (isSentenceStart) continue;
      if (w[0] === 'В') {
        upperMid.push({ start: idx, end: idx + w.length, word: w });
      } else {
        lowerMid.push({ start: idx, end: idx + w.length, word: w });
      }
    }
    if (upperMid.length > 0 && lowerMid.length > 0) {
      // Flag the minority form so the user can unify the letter cleanly in 1 click
      const minority = upperMid.length <= lowerMid.length ? upperMid : lowerMid;
      const toLower = upperMid.length <= lowerMid.length;
      for (const item of minority.slice(0, 4)) {
        const fixed = toLower
          ? item.word.toLowerCase()
          : item.word[0].toUpperCase() + item.word.slice(1);
        pushIssue(
          `msc-local-edit-vy-${item.start}`,
          'style',
          item.start,
          item.end,
          item.word,
          [fixed],
          toLower
            ? 'В тексте смешаны «Вы» и «вы»: для единого стиля лучше везде писать со строчной буквы.'
            : 'В тексте смешаны «Вы» и «вы»: для единого стиля приведите обращение к одному регистру.'
        );
      }
    }

    // 7b. Mixed ё and е consistency (only if author deliberately uses 2+ distinct ё-words elsewhere in the text!)
    const distinctYoWords = new Set(
      (text.match(/[А-Яа-яЁё]*[ёЁ][А-Яа-яЁё]*/g) ?? []).map((w) => w.toLowerCase())
    );
    if (distinctYoWords.size >= 2) {
      const wordRe = /[А-Яа-яЁё]{3,}/g;
      let wm: RegExpExecArray | null;
      let yoInconsistencyCount = 0;
      while ((wm = wordRe.exec(text)) !== null && yoInconsistencyCount < 4) {
        const w = wm[0];
        const lower = w.toLowerCase();
        const yoTarget = UNAMBIGUOUS_YO_MAP[lower];
        if (yoTarget && yoTarget !== lower) {
          yoInconsistencyCount++;
          const fixed = matchInitialCase(w, yoTarget);
          pushIssue(
            `msc-local-edit-yoconsist-${wm.index}`,
            'style',
            wm.index,
            wm.index + w.length,
            w,
            [fixed],
            `В тексте уже используется буква «ё»: для единообразия можно написать «${fixed}».`
          );
        }
      }
    }
  }

  return issues;
}
