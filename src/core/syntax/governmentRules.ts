import type { MorphParse, RuCase } from '../russianMorphAnalyzer';
import {
  agreeingModifier,
  CASE_LABELS_RU,
  inflectSafe,
  isMidSentenceCapitalized,
  isPureAdj,
  isPureNoun,
  matchInitialCase,
  normalizeCase,
  pairAgrees,
  type PushSyntaxIssue,
  type SynToken,
} from './syntaxHelpers';

const QUANTITY_HEADS = new Set([
  'часть', 'доля', 'большинство', 'меньшинство', 'половина', 'треть', 'четверть',
  'ряд', 'множество', 'масса', 'пара', 'группа', 'десяток', 'сотня', 'тысяча', 'миллион',
]);
const TIME_MEASURES = new Set([
  'секунда', 'минута', 'час', 'день', 'ночь', 'сутки', 'неделя', 'месяц', 'год',
  'век', 'утро', 'вечер', 'зима', 'весна', 'лето', 'осень', 'время', 'жизнь',
]);

// Strictly single-case verb government table. Only include verbs with a single
// bare nominal complement whose case frame does not depend on polysemy.
const OBJECT_CASE = new Map<string, RuCase>();
for (const [gram, lemmas] of [
  ['datv', [
    'соответствовать', 'противоречить', 'содействовать', 'способствовать',
    'препятствовать', 'противостоять', 'подчиняться', 'подчиниться',
    'угрожать', 'завидовать', 'противиться', 'благоприятствовать',
    'аплодировать', 'подражать', 'потворствовать', 'симпатизировать',
    'вредить', 'навредить', 'сопутствовать', 'предшествовать',
    'сочувствовать', 'покровительствовать', 'импонировать', 'внимать',
    'соболезновать', 'потакать', 'претить', 'льстить',
    'ассистировать', 'оппонировать',
  ]],
  ['gent', [
    'избегать', 'избежать', 'касаться', 'коснуться',
    'добиваться', 'добиться', 'достигать', 'достигнуть', 'достичь', 'придерживаться',
    'лишаться', 'лишиться', 'опасаться', 'удостаиваться', 'удостоиться',
    'сторониться', 'чуждаться', 'стесняться',
    'заслуживать', 'остерегаться', 'остеречься', 'стыдиться', 'постыдиться',
    'гнушаться', 'домогаться', 'пугаться', 'испугаться', 'бояться', 'побояться',
  ]],
  ['ablt', [
    'управлять', 'руководить', 'распоряжаться', 'распорядиться', 'гордиться', 'возгордиться',
    'воспользоваться', 'пользоваться', 'интересоваться', 'обладать', 'руководствоваться',
    'владеть', 'завладеть', 'дорожить', 'пренебрегать', 'пренебречь',
    'злоупотреблять', 'злоупотребить', 'оперировать', 'увлекаться', 'увлечься',
    'любоваться', 'полюбоваться', 'восхищаться', 'восхититься',
    'заведовать', 'командовать', 'верховодить', 'заниматься', 'заняться',
    'наслаждаться', 'насладиться', 'тяготиться', 'рисковать', 'рискнуть',
    'довольствоваться', 'брезговать', 'побрезговать', 'хвастаться', 'похвастаться',
    'кичиться', 'козырять', 'проникнуться', 'обзаводиться', 'обзавестись',
  ]],
] as const) {
  for (const lemma of lemmas) OBJECT_CASE.set(lemma, gram);
}

interface RedundantPrepSpec {
  lemmas: Set<string>;
  badPreps: Set<string>;
  expectedPrepCase: RuCase;
  targetCase: RuCase;
  explanation: (verb: string, prep: string, targetCase: RuCase) => string;
}

const VERB_REDUNDANT_PREPS: RedundantPrepSpec[] = [
  {
    lemmas: new Set([
      'обсудить', 'обсуждать',
      'описать', 'описывать',
      'прокомментировать', 'комментировать',
      'рассмотреть', 'рассматривать',
      'осветить', 'освещать',
      'проанализировать', 'анализировать',
      'затронуть', 'затрагивать',
      'разъяснить', 'разъяснять',
      'подчеркнуть', 'подчёркивать',
    ]),
    badPreps: new Set(['о', 'об', 'обо']),
    expectedPrepCase: 'loct',
    targetCase: 'accs',
    explanation: (verb, prep) =>
      `Глагол «${verb}» употребляется без предлога «${prep}» (винительный падеж).`,
  },
  {
    lemmas: new Set(['поделиться', 'делиться']),
    badPreps: new Set(['о', 'об', 'обо']),
    expectedPrepCase: 'loct',
    targetCase: 'ablt',
    explanation: (verb, prep) =>
      `Глагол «${verb}» требует творительного падежа без предлога «${prep}».`,
  },
  {
    lemmas: new Set(['предотвратить', 'предотвращать']),
    badPreps: new Set(['от', 'ото']),
    expectedPrepCase: 'gent',
    targetCase: 'accs',
    explanation: (verb, prep) =>
      `Глагол «${verb}» употребляется без предлога «${prep}» (винительный падеж).`,
  },
  {
    lemmas: new Set(['игнорировать', 'проигнорировать']),
    badPreps: new Set(['на']),
    expectedPrepCase: 'accs',
    targetCase: 'accs',
    explanation: (verb, prep) =>
      `Глагол «${verb}» употребляется без предлога «${prep}».`,
  },
  {
    lemmas: new Set(['контролировать', 'проконтролировать']),
    badPreps: new Set(['за']),
    expectedPrepCase: 'ablt',
    targetCase: 'accs',
    explanation: (verb, prep) =>
      `Глагол «${verb}» употребляется без предлога «${prep}» (винительный падеж).`,
  },
  {
    lemmas: new Set(['противоречить', 'соответствовать']),
    badPreps: new Set(['с', 'со']),
    expectedPrepCase: 'ablt',
    targetCase: 'datv',
    explanation: (verb, prep) =>
      `Глагол «${verb}» требует дательного падежа без предлога «${prep}».`,
  },
  {
    lemmas: new Set(['способствовать', 'содействовать', 'препятствовать']),
    badPreps: new Set(['для']),
    expectedPrepCase: 'gent',
    targetCase: 'datv',
    explanation: (verb, prep) =>
      `Глагол «${verb}» требует дательного падежа без предлога «${prep}».`,
  },
  {
    lemmas: new Set(['превосходить', 'превзойти']),
    badPreps: new Set(['над', 'надо']),
    expectedPrepCase: 'ablt',
    targetCase: 'accs',
    explanation: (verb, prep) =>
      `Глагол «${verb}» употребляется без предлога «${prep}» (винительный падеж).`,
  },
];

interface WrongPrepSpec {
  id: string;
  headPos: ReadonlyArray<'VERB' | 'INFN' | 'NOUN' | 'ADJF' | 'ADJS'>;
  lemmas: Set<string>;
  badPreps: Set<string>;
  expectedSourceCases: RuCase[];
  targetPrep: (nextLower: string) => string;
  targetCase: RuCase;
  explanation: (head: string, goodPrep: string) => string;
}

const WRONG_PREP_SPECS: WrongPrepSpec[] = [
  {
    id: 'skuchat',
    headPos: ['VERB', 'INFN'],
    lemmas: new Set(['скучать', 'поскучать', 'тосковать']),
    badPreps: new Set(['за']),
    expectedSourceCases: ['ablt'],
    targetPrep: () => 'по',
    targetCase: 'datv',
    explanation: (head) =>
      `После «${head}» используется предлог «по» с дательным падежом («скучать по кому-либо / чему-либо»).`,
  },
  {
    id: 'char',
    headPos: ['ADJF', 'ADJS'],
    lemmas: new Set(['характерный', 'типичный']),
    badPreps: new Set(['к', 'ко']),
    expectedSourceCases: ['datv'],
    targetPrep: () => 'для',
    targetCase: 'gent',
    explanation: (head) =>
      `После «${head}» используется предлог «для» с родительным падежом.`,
  },
  {
    id: 'dep',
    headPos: ['NOUN'],
    lemmas: new Set(['зависимость']),
    badPreps: new Set(['к', 'ко']),
    expectedSourceCases: ['datv'],
    targetPrep: () => 'от',
    targetCase: 'gent',
    explanation: (head) =>
      `Слово «${head}» требует предлога «от» с родительным падежом.`,
  },
  {
    id: 'accent',
    headPos: ['NOUN'],
    lemmas: new Set(['акцент', 'упор']),
    badPreps: new Set(['о', 'об', 'обо']),
    expectedSourceCases: ['loct'],
    targetPrep: () => 'на',
    targetCase: 'loct',
    explanation: (head) =>
      `Слово «${head}» требует предлога «на» («${head} на чём-либо»).`,
  },
  {
    id: 'accuse',
    headPos: ['VERB', 'INFN'],
    lemmas: new Set(['подозревать', 'обвинять', 'обвинить', 'упрекать', 'упрекнуть']),
    badPreps: new Set(['о', 'об', 'обо']),
    expectedSourceCases: ['loct'],
    targetPrep: (nextLower) => (/^в[бвгджзклмнпрстфхцчшщ]/i.test(nextLower) ? 'во' : 'в'),
    targetCase: 'loct',
    explanation: (head) =>
      `Глагол «${head}» требует предлога «в» («${head} в чём-либо»).`,
  },
  {
    id: 'pristupit',
    headPos: ['VERB', 'INFN'],
    lemmas: new Set(['приступить', 'приступать']),
    badPreps: new Set(['за']),
    expectedSourceCases: ['accs'],
    targetPrep: () => 'к',
    targetCase: 'datv',
    explanation: (head) =>
      `Глагол «${head}» требует предлога «к» с дательным падежом («${head} к чему-либо»).`,
  },
];

const ZAVEDUYUSHCHIY_NOUNS = new Set([
  'отделение', 'отдел', 'склад', 'кафедра', 'магазин', 'лаборатория',
  'филиал', 'производство', 'хозяйство', 'архив', 'сектор', 'библиотека',
  'канцелярия', 'часть', 'группа', 'поликлиника', 'аптека', 'столовая',
]);

function inflectNp(
  tokens: SynToken[],
  startIndex: number,
  text: string,
  expectedSourceCases: RuCase[],
  targetCase: RuCase
): { end: number; replacements: string[] } | null {
  const first = tokens[startIndex];
  if (!first || first.kind !== 'word' || isMidSentenceCapitalized(tokens, startIndex)) return null;
  if (first.lower === 'том' || first.lower === 'этом' || first.lower === 'чём' || first.lower === 'чем') return null;

  const hasAdj =
    isPureAdj(first.parses) ||
    (first.parses.some((p) => p.tag.POS === 'ADJF') &&
      first.parses.every((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'NPRO'));
  const nextTok = tokens[startIndex + 1];
  const useModifier =
    hasAdj &&
    nextTok?.kind === 'word' &&
    !isMidSentenceCapitalized(tokens, startIndex + 1) &&
    nextTok.parses.some((p) => p.tag.POS === 'NOUN' && expectedSourceCases.includes(normalizeCase(p.tag.CAse)!));

  const modifier = useModifier ? first : null;
  const nounIdx = startIndex + (modifier ? 1 : 0);
  const noun = tokens[nounIdx];
  if (!noun || noun.kind !== 'word' || isMidSentenceCapitalized(tokens, nounIdx)) return null;

  const nounParses = noun.parses.filter(
    (p) =>
      p.tag.POS === 'NOUN' &&
      !p.tag.Fixd &&
      !p.tag.Abbr &&
      expectedSourceCases.includes(normalizeCase(p.tag.CAse)!)
  );
  if (!nounParses.length) return null;

  const adjParses = modifier?.parses.filter((p) => p.tag.POS === 'ADJF');
  const targets = new Set<string>();
  const nounTargets = new Set<string>();

  for (const p of nounParses) {
    const readings: Array<MorphParse | null> = adjParses
      ? adjParses.filter((a) => pairAgrees(a, p, expectedSourceCases))
      : [null];
    if (!readings.length) continue;
    const { NMbr, GNdr } = p.tag;
    if (!NMbr) continue;
    if (TIME_MEASURES.has(p.normalize().word) || QUANTITY_HEADS.has(p.normalize().word)) return null;
    const grams = [targetCase, NMbr];
    const fixedNoun = inflectSafe(p, grams);
    if (!fixedNoun) return null;
    nounTargets.add(fixedNoun);
    for (const a of readings) {
      let rep = matchInitialCase(noun.text, fixedNoun);
      if (a) {
        const adjGrams = NMbr === 'sing' && GNdr ? [...grams, GNdr] : grams;
        const fixedAdj = agreeingModifier(a, p, adjGrams);
        if (!fixedAdj) return null;
        rep = matchInitialCase(first.text, fixedAdj) + text.slice(first.end, noun.start) + rep;
      }
      targets.add(rep);
    }
  }

  if (nounTargets.size !== 1 || !targets.size || targets.size > 2) return null;
  return { end: noun.end, replacements: [...targets] };
}

function getVerbLemmas(tokens: SynToken[], index: number): { lemmas: string[]; lemma: string } | null {
  const head = tokens[index];
  // «Мы управляем» disambiguates a verb that can also be a short adjective.
  const personal =
    tokens[index - 1]?.lower === 'мы' &&
    head.parses.some((p) => p.tag.PErs === '1per' && p.tag.NMbr === 'plur');
  const verbs = personal
    ? head.parses.filter((p) => p.tag.POS === 'VERB' && p.tag.PErs === '1per')
    : head.parses;
  if (!verbs.length || verbs.some((p) => p.tag.POS !== 'VERB' && p.tag.POS !== 'INFN')) return null;
  const lemmas = [...new Set(verbs.map((p) => p.normalize().word))];
  if (lemmas.length !== 1) return null;
  return { lemmas, lemma: lemmas[0] };
}

/**
 * Checks bare-object case government after single-case verbs and "уделить [особое] внимание".
 */
export function governedObject(tokens: SynToken[], index: number, text: string) {
  const head = tokens[index];
  const info = getVerbLemmas(tokens, index);
  if (!info) return;
  const { lemma } = info;
  let required = OBJECT_CASE.get(lemma);
  let startIndex = index + 1;

  if (lemma === 'уделять' || lemma === 'уделить') {
    // Allow optional adjective before "внимание" ("уделили особое внимание деталей")
    let attIdx = startIndex;
    if (
      tokens[attIdx]?.kind === 'word' &&
      isPureAdj(tokens[attIdx].parses) &&
      tokens[attIdx + 1]?.lower === 'внимание'
    ) {
      attIdx++;
    }
    if (tokens[attIdx]?.lower === 'внимание') {
      required = 'datv';
      startIndex = attIdx + 1;
    }
  }

  if (!required) return;
  const first = tokens[startIndex];
  if (first?.kind !== 'word' || isMidSentenceCapitalized(tokens, startIndex)) return;
  // Use only full adjectives that agree in the original phrase. Otherwise
  // the source of the mismatch is ambiguous, e.g. «старой договор».
  const modifier = isPureAdj(first.parses) ? first : null;
  const nounIndex = startIndex + Number(Boolean(modifier));
  const noun = tokens[nounIndex];
  if (!noun || !isPureNoun(noun.parses) || isMidSentenceCapitalized(tokens, nounIndex)) return;
  const targets = new Set<string>();
  const nounTargets = new Set<string>();
  const adjectives = modifier?.parses.filter((p) => p.tag.POS === 'ADJF');
  for (const p of noun.parses) {
    const readings = adjectives ? adjectives.filter((a) => pairAgrees(a, p)) : [null];
    if (!readings.length) continue;
    const { NMbr, GNdr } = p.tag;
    const source = normalizeCase(p.tag.CAse);
    // A following nominative can be an inverted subject. Instrumentals can
    // denote time or means and datives can be recipients or logical subjects.
    if (!source || !NMbr || source === required || !['gent', 'accs'].includes(source)) return;
    if (TIME_MEASURES.has(p.normalize().word) || QUANTITY_HEADS.has(p.normalize().word)) return;
    const grams = [required, NMbr];
    const fixedNoun = inflectSafe(p, grams);
    if (!fixedNoun) return;
    nounTargets.add(fixedNoun);
    for (const a of readings) {
      let replacement = matchInitialCase(noun.text, fixedNoun);
      if (a) {
        const fixedAdj = inflectSafe(a, NMbr === 'sing' && GNdr ? [...grams, GNdr] : grams);
        if (!fixedAdj) return;
        replacement = matchInitialCase(first.text, fixedAdj) + text.slice(first.end, noun.start) + replacement;
      }
      targets.add(replacement);
    }
  }
  if (
    nounTargets.size !== 1 ||
    !targets.size ||
    targets.size > 2 ||
    targets.has(text.slice(first.start, noun.end))
  ) {
    return;
  }
  const governor = text.slice(head.start, first.start).trim();
  return {
    start: first.start,
    end: noun.end,
    replacements: [...targets],
    reason: `После «${governor}» дополнение ставится в ${CASE_LABELS_RU[required]} падеже.`,
  };
}

/**
 * Checks declarative verb/noun preposition government errors:
 * - redundant prepositions ("обсудить о проекте" -> "обсудить проект", "поделиться о впечатлениях" -> "поделиться впечатлениями")
 * - "уделять [особое] внимание на <accs>" -> "уделять [особое] внимание <datv>"
 * - "уверенность о <loct>" -> "уверенность в <loct>"
 * - "заведующий отделения" -> "заведующий отделением"
 */
export function checkDeclarativeGovernment(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];
  if (!t1 || t1.kind !== 'word') return;

  // A. "уверенность / уверен(а/ы) о/об/обо <loct>" -> "... в/во <loct>"
  if (
    t0.parses.some(
      (p) =>
        (p.tag.POS === 'NOUN' && p.normalize().word === 'уверенность') ||
        (p.tag.POS === 'ADJS' && p.normalize().word === 'уверенный')
    ) &&
    (t1.lower === 'о' || t1.lower === 'об' || t1.lower === 'обо') &&
    tokens[i + 2]?.kind === 'word' &&
    tokens[i + 2].lower !== 'том' &&
    tokens[i + 2].parses.some((p) => (p.tag.POS === 'NOUN' || p.tag.POS === 'ADJF') && normalizeCase(p.tag.CAse) === 'loct')
  ) {
    const nextLower = tokens[i + 2].lower;
    const prep = /^в[бвгджзклмнпрстфхцчшщ]/i.test(nextLower) ? 'во' : 'в';
    pushIssue(
      `msc-local-syn-prep-conf-${t1.start}`,
      'spelling',
      t0.start,
      t1.end,
      text.slice(t0.start, t1.end),
      [`${t0.text}${text.slice(t0.end, t1.start)}${prep}`],
      `Слово «${t0.lower}» требует предлога «в» («${t0.lower} в чём-либо»).`
    );
    return;
  }

  // B. Declarative wrong-preposition government table (verbs, nouns, adjectives)
  for (const spec of WRONG_PREP_SPECS) {
    if (!spec.badPreps.has(t1.lower)) continue;
    const headMatches = t0.parses.some(
      (p) =>
        spec.headPos.includes(p.tag.POS as 'VERB' | 'INFN' | 'NOUN' | 'ADJF' | 'ADJS') &&
        spec.lemmas.has(p.normalize().word)
    );
    if (!headMatches) continue;
    const np = inflectNp(tokens, i + 2, text, spec.expectedSourceCases, spec.targetCase);
    if (!np) continue;
    const goodPrep = spec.targetPrep(tokens[i + 2].lower);
    pushIssue(
      `msc-local-syn-wprep-${spec.id}-${t1.start}`,
      'spelling',
      t1.start,
      np.end,
      text.slice(t1.start, np.end),
      np.replacements.map((r) => `${goodPrep} ${r}`),
      spec.explanation(t0.lower, goodPrep)
    );
    return;
  }

  // C. "заведующий / управляющий <gent>" -> "... <ablt>" (e.g. "заведующий отделения" -> "заведующий отделением")
  if (
    /^(?:заведу|управля)ющ(?:ий|ая|его|ему|им|ем|ей|ую|ие|их|ими)$/.test(t0.lower) &&
    !isMidSentenceCapitalized(tokens, i + 1) &&
    t1.parses.some((p) => p.tag.POS === 'NOUN' && ZAVEDUYUSHCHIY_NOUNS.has(p.normalize().word) && normalizeCase(p.tag.CAse) === 'gent') &&
    !t1.parses.some((p) => p.tag.POS === 'NOUN' && normalizeCase(p.tag.CAse) === 'ablt')
  ) {
    const nounParses = t1.parses.filter(
      (p) => p.tag.POS === 'NOUN' && ZAVEDUYUSHCHIY_NOUNS.has(p.normalize().word) && normalizeCase(p.tag.CAse) === 'gent'
    );
    const forms = new Set(
      nounParses
        .filter((p) => p.tag.NMbr === 'sing')
        .map((p) => inflectSafe(p, ['NOUN', 'ablt', 'sing']))
        .filter((f): f is string => Boolean(f))
    );
    if (forms.size === 1) {
      const [fixed] = forms;
      if (fixed !== t1.lower) {
        pushIssue(
          `msc-local-syn-zav-${t1.start}`,
          'spelling',
          t1.start,
          t1.end,
          t1.text,
          [matchInitialCase(t1.text, fixed)],
          `Слово «${t0.lower}» требует творительного падежа: «${t0.lower} ${fixed}».`
        );
        return;
      }
    }
  }

  // C2. Collective numerals ("двое/трое/четверо") + feminine noun ("трое сотрудниц" -> "три сотрудницы")
  const COLLECTIVE_FEM: Record<string, string> = {
    двое: 'две',
    трое: 'три',
    четверо: 'четыре',
  };
  const femNum = COLLECTIVE_FEM[t0.lower];
  if (
    femNum &&
    !isMidSentenceCapitalized(tokens, i + 1) &&
    t1.parses.length > 0 &&
    t1.parses.every((p) => p.tag.POS === 'NOUN' && p.tag.GNdr === 'femn') &&
    t1.parses.some((p) => p.tag.CAse === 'gent' && p.tag.NMbr === 'plur')
  ) {
    const nounParse = t1.parses.find((p) => p.tag.CAse === 'gent' && p.tag.NMbr === 'plur');
    const fixedNoun = nounParse && inflectSafe(nounParse, ['NOUN', 'gent', 'sing']);
    if (fixedNoun && fixedNoun !== t1.lower) {
      pushIssue(
        `msc-local-syn-collfem-${t0.start}`,
        'spelling',
        t0.start,
        t1.end,
        text.slice(t0.start, t1.end),
        [`${matchInitialCase(t0.text, femNum)}${text.slice(t0.end, t1.start)}${matchInitialCase(t1.text, fixedNoun)}`],
        `Собирательные числительные не сочетаются с существительными женского рода: «${femNum} ${fixedNoun}».`
      );
      return;
    }
  }

  const info = getVerbLemmas(tokens, i);
  if (!info) return;
  const { lemma } = info;

  // D. "уделять / уделить [особое] внимание на <accs>" -> "уделять [особое] внимание <datv>"
  if (lemma === 'уделять' || lemma === 'уделить') {
    let attIdx = i + 1;
    if (
      tokens[attIdx]?.kind === 'word' &&
      isPureAdj(tokens[attIdx].parses) &&
      tokens[attIdx + 1]?.lower === 'внимание'
    ) {
      attIdx++;
    }
    if (tokens[attIdx]?.lower === 'внимание' && tokens[attIdx + 1]?.lower === 'на') {
      const prepTok = tokens[attIdx + 1];
      const np = inflectNp(tokens, attIdx + 2, text, ['accs'], 'datv');
      if (np) {
        pushIssue(
          `msc-local-syn-att-na-${prepTok.start}`,
          'spelling',
          prepTok.start,
          np.end,
          text.slice(prepTok.start, np.end),
          np.replacements,
          '«Уделять внимание чему-либо» употребляется в дательном падеже без предлога «на».'
        );
        return;
      }
    }
  }

  // E. Redundant prepositions after transitive/instrumental verbs
  for (const spec of VERB_REDUNDANT_PREPS) {
    if (!spec.lemmas.has(lemma) || !spec.badPreps.has(t1.lower)) continue;
    const np = inflectNp(tokens, i + 2, text, [spec.expectedPrepCase], spec.targetCase);
    if (!np) continue;
    pushIssue(
      `msc-local-syn-rprep-${t1.start}`,
      'spelling',
      t1.start,
      np.end,
      text.slice(t1.start, np.end),
      np.replacements,
      spec.explanation(t0.lower, t1.lower, spec.targetCase)
    );
    return;
  }
}
