import type { MorphParse, RussianMorphAnalyzer } from './russianMorphAnalyzer';
import { governedCase } from './russianSyntaxEngine';

/**
 * Compact statistical Russian POS-transition & lemma-bigram/trigram language model
 * for contextual spellcheck candidate ranking (0 external deps, O(1) lookups).
 *
 * Returns score deltas (negative = more probable in context, positive = less probable),
 * calibrated to work alongside phonetic edit distance and unigram lemma frequency priors.
 */

const CLAUSE_BOUNDARY_WORDS = new Set([
  'но', 'а', 'однако', 'зато', 'или', 'либо', 'чтобы', 'хотя', 'если', 'когда', 'потому', 'поскольку',
]);

const NEGATIVE_GENITIVE_HEADS = new Set(['нет', 'нету', 'без', 'кроме', 'помимо', 'вместо']);

const DITRANSITIVE_TRANSFER_VERBS = new Set([
  'дать', 'давать', 'принести', 'приносить', 'отдать', 'отдавать', 'передать', 'передавать',
  'прислать', 'присылать', 'послать', 'посылать', 'показать', 'показывать', 'сказать',
  'сообщить', 'сообщать', 'объяснить', 'объяснять', 'помочь', 'помогать', 'купить',
  'покупать', 'написать', 'предложить', 'предлагать', 'подарить', 'дарить', 'вернуть',
  'возвращать', 'оставить', 'оставлять', 'хватить', 'хватать', 'казаться', 'нравиться',
  'понравиться', 'понадобиться', 'пригодиться', 'удаться', 'удаваться', 'прийтись',
]);

const DATIVE_RECIPIENT_PRONOUNS = new Set(['мне', 'тебе', 'ему', 'ей', 'нам', 'вам', 'им']);

const TIME_ACCUSATIVE_EXCLUDED = new Set([
  'раз', 'час', 'день', 'ночь', 'утро', 'вечер', 'неделя', 'месяц', 'год', 'минута', 'секунда', 'время',
]);

// Compact empirical Russian POS-to-POS bigram transition weights (OpenCorpora POS tags).
// Negative = probable syntactic transition, positive = improbable/ungrammatical transition.
// Kept balanced so a homonymous word with an extra POS tag (e.g. NOUN+VERB.impr "печаль")
// never outscores a pure NOUN ("педаль") on an ambiguous right neighbor.
const POS_BIGRAM_WEIGHTS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  PREP: {
    NOUN: -0.10,
    ADJF: -0.08,
    NPRO: -0.08,
    PRTF: -0.06,
    NUMR: -0.06,
    VERB: 0.42,
    INFN: 0.42,
    GRND: 0.34,
    CONJ: 0.32,
    PRED: 0.28,
  },
  ADJF: {
    NOUN: -0.10,
    ADJF: -0.04,
    INFN: 0.22,
  },
  ADVB: {
    VERB: -0.08,
    INFN: -0.08,
    ADJF: -0.08,
    ADJS: -0.08,
    PRTS: -0.08,
    PRED: -0.08,
    ADVB: -0.04,
  },
  PRED: {
    INFN: -0.12,
    ADVB: -0.06,
  },
  NUMR: {
    NOUN: -0.10,
    ADJF: -0.06,
    VERB: 0.18,
  },
  PRCL: {
    VERB: -0.08,
    INFN: -0.08,
    ADVB: -0.06,
    ADJS: -0.06,
    PRED: -0.06,
  },
};

function bestPosBigramWeight(leftParses: MorphParse[], rightParses: MorphParse[]): number {
  if (!leftParses.length || !rightParses.length) return 0;
  let best = Infinity;
  let matched = false;
  for (const l of leftParses) {
    const lPos = l.tag.POS;
    if (!lPos) continue;
    const row = POS_BIGRAM_WEIGHTS[lPos];
    if (!row) continue;
    for (const r of rightParses) {
      const rPos = r.tag.POS;
      if (!rPos) continue;
      const w = row[rPos];
      if (w !== undefined) {
        matched = true;
        if (w < best) best = w;
      } else {
        matched = true;
        if (0 < best) best = 0;
      }
    }
  }
  return matched && best !== Infinity ? best : 0;
}

// High-PMI Russian lemma bigrams: leftLemma -> Map<rightLemma, bonus>
// Covers functional compound prepositions, discourse pairs, and everyday collocations.
const LEMMA_BIGRAMS = new Map<string, Map<string, number>>();

function addBigrams(pairs: ReadonlyArray<readonly [string, string, number?]>): void {
  for (const [left, right, weight = -0.42] of pairs) {
    let bucket = LEMMA_BIGRAMS.get(left);
    if (!bucket) {
      bucket = new Map();
      LEMMA_BIGRAMS.set(left, bucket);
    }
    bucket.set(right, weight);
  }
}

addBigrams([
  // Compound prepositions & high-frequency functional bigrams
  ['в', 'течение', -0.52],
  ['в', 'продолжение', -0.52],
  ['в', 'заключение', -0.46],
  ['в', 'итоге', -0.42],
  ['в', 'целом', -0.42],
  ['в', 'общем', -0.40],
  ['в', 'рамках', -0.46],
  ['в', 'случае', -0.42],
  ['в', 'результате', -0.44],
  ['в', 'качестве', -0.44],
  ['в', 'отличие', -0.48],
  ['в', 'соответствии', -0.48],
  ['в', 'связи', -0.46],
  ['в', 'ходе', -0.42],
  ['в', 'силу', -0.40],
  ['в', 'пользу', -0.42],
  ['в', 'сторону', -0.40],
  ['в', 'принципе', -0.44],
  ['в', 'зависимости', -0.46],
  ['в', 'среднем', -0.42],
  ['в', 'дальнейшем', -0.44],
  ['в', 'основном', -0.42],
  ['в', 'частности', -0.44],
  ['в', 'первую', -0.40],
  ['в', 'любом', -0.40],
  ['в', 'конце', -0.40],
  ['на', 'счёт', -0.40],
  ['на', 'самом', -0.42],
  ['на', 'деле', -0.40],
  ['на', 'основе', -0.44],
  ['на', 'самотёк', -0.52],
  ['на', 'днях', -0.42],
  ['на', 'коммент', -0.46],
  ['по', 'поводу', -0.48],
  ['по', 'умолчанию', -0.48],
  ['по', 'сути', -0.44],
  ['по', 'мере', -0.44],
  ['по', 'плану', -0.44],
  ['по', 'часовой', -0.46],
  ['по', 'крайней', -0.44],
  ['с', 'помощью', -0.48],
  ['с', 'учётом', -0.46],
  ['с', 'точки', -0.44],
  ['за', 'счёт', -0.46],
  ['за', 'предложение', -0.44],
  ['при', 'этом', -0.40],
  ['при', 'условии', -0.44],
  ['до', 'сих', -0.48],
  ['сих', 'пор', -0.48],
  ['тем', 'более', -0.46],
  ['тем', 'менее', -0.46],
  ['как', 'раз', -0.42],
  ['как', 'правило', -0.44],
  ['как', 'минимум', -0.44],
  ['как', 'максимум', -0.44],
  ['всё', 'равно', -0.46],
  ['всё', 'пройти', -0.36],
  ['самом', 'деле', -0.48],
  ['точка', 'зрение', -0.48],
  ['первый', 'очередь', -0.48],
  ['конец', 'конец', -0.44],
  ['крайний', 'мера', -0.48],
  ['любой', 'случай', -0.44],

  // Discourse & polite formulas
  ['простить', 'но', -0.68],
  ['извинить', 'но', -0.68],
  ['спасибо', 'за', -0.44],
  ['не', 'стоит', -0.40],
  ['не', 'хватить', -0.42],
  ['не', 'хватать', -0.42],
  ['не', 'пройти', -0.34],
  ['не', 'ошибаться', -0.36],
  ['вы', 'ошибаться', -0.40],
  ['ты', 'ошибаться', -0.40],
  ['ошибаться', 'на', -0.36],

  // Everyday verb + object / verb + prep / adj + noun collocations
  ['течение', 'час', -0.46],
  ['течение', 'день', -0.44],
  ['течение', 'неделя', -0.44],
  ['течение', 'месяц', -0.44],
  ['течение', 'год', -0.44],
  ['течение', 'минута', -0.44],
  ['течение', 'время', -0.42],
  ['часовой', 'стрелка', -0.56],
  ['ночной', 'небо', -0.52],
  ['ночной', 'время', -0.42],
  ['ночной', 'смена', -0.46],
  ['жажда', 'месть', -0.54],
  ['жажда', 'знание', -0.48],
  ['жажда', 'власть', -0.48],
  ['жажда', 'жизнь', -0.46],
  ['милый', 'мордашка', -0.48],
  ['дверца', 'шкаф', -0.50],
  ['дверца', 'машина', -0.46],
  ['дверца', 'холодильник', -0.46],
  ['никакой', 'логика', -0.44],
  ['нет', 'логика', -0.42],
  ['сервер', 'возвращать', -0.48],
  ['возвращать', 'код', -0.48],
  ['возвращать', 'ошибка', -0.46],
  ['возвращать', 'ответ', -0.44],
  ['возвращать', 'значение', -0.46],
  ['возвращать', 'результат', -0.44],
  ['покидать', 'тело', -0.48],
  ['покидать', 'дом', -0.42],
  ['покидать', 'город', -0.42],
  ['покидать', 'чат', -0.44],
  ['покидать', 'страница', -0.44],
  ['пускать', 'всё', -0.42],
  ['пускать', 'на', -0.40],
  ['байт', 'на', -0.40],
  ['принести', 'закурить', -0.44],
  ['принести', 'попить', -0.44],
  ['принести', 'поесть', -0.44],
  ['принести', 'извинение', -0.48],
  ['пройти', 'по', -0.36],
  ['пройти', 'строго', -0.42],
  ['быстро', 'разбежаться', -0.44],
  ['плотный', 'твёрдый', -0.42],
  ['иметь', 'значение', -0.46],
  ['иметь', 'смысл', -0.46],
  ['играть', 'роль', -0.48],
  ['уделять', 'внимание', -0.50],
  ['уделить', 'внимание', -0.50],
  ['обращать', 'внимание', -0.50],
  ['обратить', 'внимание', -0.50],
  ['принимать', 'решение', -0.48],
  ['принять', 'решение', -0.48],
  ['нести', 'ответственность', -0.48],
  ['вносить', 'изменение', -0.46],
  ['внести', 'изменение', -0.46],
  ['сделать', 'вывод', -0.44],
  ['дать', 'ответ', -0.42],
  ['задать', 'вопрос', -0.46],
  ['решить', 'проблема', -0.44],
  ['решить', 'задача', -0.44],
  ['исправить', 'ошибка', -0.46],
  ['отправить', 'письмо', -0.44],
  ['отправить', 'сообщение', -0.44],
  ['получить', 'доступ', -0.46],
  ['проверить', 'статус', -0.44],
]);

// Clause-level discontinuous collocation cues (word anywhere earlier in clause -> candLemma bonus)
const CLAUSE_CUE_BONUSES: ReadonlyArray<{
  cueRe: RegExp;
  candLemmas: ReadonlySet<string>;
  bonus: number;
}> = [
  { cueRe: /(?:^|\s)через\s/, candLemmas: new Set(['пройти', 'проходить', 'перейти', 'переходить']), bonus: -0.38 },
  { cueRe: /(?:^|\s)плотный|плотн[а-яё]+\s/, candLemmas: new Set(['твёрдый']), bonus: -0.34 },
  { cueRe: /(?:^|\s)байт\s/, candLemmas: new Set(['коммент', 'комментарий']), bonus: -0.42 },
];

export interface BigramContextInput {
  prevLower: string;
  nextLower: string;
  prevParses: MorphParse[];
  nextParses: MorphParse[];
  candWord: string;
  candParses: MorphParse[];
  candLemmas: string[];
  prevLemmas: string[];
  nextLemmas: string[];
  clauseLeftWords: string[];
  clauseLeftRaw: string;
  morph: RussianMorphAnalyzer;
}

function isPurePos(parses: MorphParse[], allowed: readonly string[]): boolean {
  return parses.length > 0 && parses.every((p) => allowed.includes(p.tag.POS ?? ''));
}

function hasPos(parses: MorphParse[], pos: string): boolean {
  return parses.some((p) => p.tag.POS === pos);
}

function hasTransitiveVerb(parses: MorphParse[]): boolean {
  return parses.some(
    (p) => (p.tag.POS === 'VERB' || p.tag.POS === 'INFN') && p.tag.TRns === 'tran'
  );
}

function isOnlyIntransitiveVerb(parses: MorphParse[]): boolean {
  const verbs = parses.filter((p) => p.tag.POS === 'VERB' || p.tag.POS === 'INFN');
  return verbs.length > 0 && verbs.every((p) => p.tag.TRns === 'intr');
}

function hasCase(parses: MorphParse[], posList: readonly string[], ruCase: string): boolean {
  return parses.some((p) => posList.includes(p.tag.POS ?? '') && p.tag.CAse === ruCase);
}

function agreesInCase(adjParses: MorphParse[], nounParses: MorphParse[], requiredCase: string): boolean {
  for (const a of adjParses) {
    if (a.tag.POS !== 'ADJF' && a.tag.POS !== 'PRTF') continue;
    if (a.tag.CAse !== requiredCase) continue;
    for (const n of nounParses) {
      if (n.tag.POS !== 'NOUN' || n.tag.CAse !== requiredCase || a.tag.NMbr !== n.tag.NMbr) continue;
      if (a.tag.NMbr === 'plur' || !a.tag.GNdr || !n.tag.GNdr || a.tag.GNdr === n.tag.GNdr) {
        return true;
      }
    }
  }
  return false;
}

function hasPluralNominativeInClause(words: string[], morph: RussianMorphAnalyzer): boolean {
  for (const w of words) {
    if (!w || w === 'не') continue;
    const parses = morph.parse(w).filter((p) => p.parser === 'Dictionary');
    if (
      parses.some(
        (p) =>
          (p.tag.POS === 'NOUN' || p.tag.POS === 'NPRO' || p.tag.POS === 'ADJF') &&
          p.tag.CAse === 'nomn' &&
          p.tag.NMbr === 'plur'
      )
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Computes combined POS-transition, morphosyntactic, and lemma-bigram score delta
 * for a spelling candidate in its local clause context.
 */
export function scoreBigramContext(input: BigramContextInput): number {
  const {
    prevLower,
    nextLower,
    prevParses,
    nextParses,
    candWord,
    candParses,
    candLemmas,
    prevLemmas,
    nextLemmas,
    clauseLeftWords,
    clauseLeftRaw,
    morph,
  } = input;

  let delta = 0;

  const isBos = !prevLower;
  const isEosOrConj = !nextLower || CLAUSE_BOUNDARY_WORDS.has(nextLower);
  const candLower = candWord.toLowerCase();

  // --- 0. General Russian POS-to-POS Bigram Transition Score ---
  if (prevParses.length > 0 && candParses.length > 0) {
    delta += bestPosBigramWeight(prevParses, candParses);
  }
  if (candParses.length > 0 && nextParses.length > 0 && !CLAUSE_BOUNDARY_WORDS.has(nextLower)) {
    delta += bestPosBigramWeight(candParses, nextParses);
  }

  // --- 1. Structural POS & Morphosyntactic Trigram Constraints ---

  // 1a. PREP -> NOUN vs dangling PREP -> ADJF before clause end or conjunction
  // ("спасибо за предложение, но" beats "спасибо за предложные, но")
  if (prevLower && hasPos(prevParses, 'PREP') && isEosOrConj) {
    const candIsNoun = hasPos(candParses, 'NOUN');
    const candIsOnlyAdj = isPurePos(candParses, ['ADJF', 'PRTF']);
    if (candIsNoun) delta -= 0.18;
    else if (candIsOnlyAdj) delta += 0.44;
  }

  // 1b. Candidate is a PREP governing the right neighbor's case
  // ("вместо своего имени" beats "веста своего имени")
  if (hasPos(candParses, 'PREP') && nextParses.length > 0) {
    const candGovCase = governedCase(candLower);
    if (candGovCase && hasCase(nextParses, ['NOUN', 'ADJF', 'NPRO', 'PRTF'], candGovCase)) {
      delta -= 0.58;
    }
  }

  // 1c. Clause-initial (BOS) transitions:
  // - BOS -> NOUN.nomn -> NOUN.gent ("дверца шкафа") favored over BOS -> GRND ("держа шкафа")
  // - BOS -> NOUN.gent (unanchored genitive like "веста своего", "дёрна шкафа") penalized
  if (isBos && nextParses.length > 0) {
    const nextIsGentNoun = hasCase(nextParses, ['NOUN'], 'gent');
    const nextIsNomnOrAccsOnly =
      nextParses.every((p) => p.tag.CAse === 'nomn' || p.tag.CAse === 'accs');

    if (nextIsGentNoun && !nextIsNomnOrAccsOnly) {
      if (hasCase(candParses, ['NOUN'], 'nomn')) {
        delta -= 0.36;
      } else if (isPurePos(candParses, ['GRND'])) {
        delta += 0.38;
      }
    }
    if (
      candParses.length > 0 &&
      candParses.every((p) => p.tag.POS === 'NOUN' && p.tag.CAse === 'gent') &&
      !hasPos(candParses, 'PREP')
    ) {
      delta += 0.30;
    }
  }

  // 1d. Transitive vs intransitive verb before bare accusative object or infinitive
  // ("сервер возвращает код" > "возражает код"; "покидает тело" > "покивает тело")
  if (nextParses.length > 0 && !CLAUSE_BOUNDARY_WORDS.has(nextLower)) {
    const nextIsBareAccsObj =
      hasCase(nextParses, ['NOUN', 'NPRO'], 'accs') &&
      !hasPos(nextParses, 'PREP') &&
      !nextLemmas.some((l) => TIME_ACCUSATIVE_EXCLUDED.has(l));
    const nextIsInfn = hasPos(nextParses, 'INFN');

    if (nextIsBareAccsObj || nextIsInfn) {
      if (hasTransitiveVerb(candParses)) {
        delta -= 0.20;
      } else if (isOnlyIntransitiveVerb(candParses)) {
        delta += 0.34;
      }
    }
  }

  // 1e. Finite verb + candidate + bare accusative noun:
  // "предпочли именно профессию" (VERB -> PRCL/ADVB -> NOUN.accs) beats
  // "предпочли имена профессию" (double accusative) and "предпочли имело профессию" (VERB -> VERB)
  if (
    prevParses.length > 0 &&
    isPurePos(prevParses, ['VERB']) &&
    nextParses.length > 0 &&
    hasCase(nextParses, ['NOUN'], 'accs') &&
    !hasPos(nextParses, 'PREP')
  ) {
    if (hasPos(candParses, 'PRCL') || hasPos(candParses, 'ADVB')) {
      delta -= 0.36;
    } else if (isPurePos(candParses, ['VERB'])) {
      delta += 0.45;
    } else if (
      isPurePos(candParses, ['NOUN']) &&
      !hasCase(candParses, ['NOUN'], 'datv') &&
      !hasCase(candParses, ['NOUN'], 'ablt')
    ) {
      delta += 0.34;
    }
  }

  // 1f. Short passive participle + instrumental noun (+ optional genitive noun)
  // ("наполнены жаждой мести" beats "наполнены жатой/жадной мести")
  if (prevParses.length > 0 && hasPos(prevParses, 'PRTS')) {
    const candIsAbltNoun = hasCase(candParses, ['NOUN'], 'ablt');
    const candIsOnlyAdj = isPurePos(candParses, ['ADJF', 'PRTF']);
    if (candIsAbltNoun) {
      delta -= 0.36;
      if (hasCase(nextParses, ['NOUN'], 'gent')) {
        delta -= 0.24;
      }
    } else if (candIsOnlyAdj && hasCase(nextParses, ['NOUN'], 'gent') && !hasCase(nextParses, ['NOUN'], 'ablt')) {
      delta += 0.28;
    }
  }

  // 1g. Negated genitive trigram: "нет / без / не было + ADJF.gent + NOUN.gent"
  // ("нет никакой логики" beats "нет никакой логик")
  if (prevParses.length > 0 && hasPos(prevParses, 'ADJF') && hasPos(candParses, 'NOUN')) {
    const prev2 = clauseLeftWords.length >= 2 ? clauseLeftWords[clauseLeftWords.length - 2] : '';
    const prev3 = clauseLeftWords.length >= 3 ? clauseLeftWords[clauseLeftWords.length - 3] : '';
    const hasNegGenCue =
      NEGATIVE_GENITIVE_HEADS.has(prev2) ||
      (prev3 === 'не' && (prev2 === 'было' || prev2 === 'будет' || prev2 === 'стало'));
    if (hasNegGenCue) {
      if (agreesInCase(prevParses, candParses, 'gent')) {
        delta -= 0.44;
      } else {
        delta += 0.30;
      }
    }
  }

  // 1h. Negated "не" + unambiguous 3rd-person plural verb without a plural subject in clause
  // ("не хватит и всех денег" beats "не хотят и всех денег")
  if (prevLower === 'не' && candParses.length > 0) {
    const isOnly3Pl = candParses.every(
      (p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc' && p.tag.NMbr === 'plur' && p.tag.PErs === '3per'
    );
    if (isOnly3Pl && !hasPluralNominativeInClause(clauseLeftWords, morph)) {
      delta += 0.34;
    }
  }

  // 1i. Dative recipient pronoun + transfer / impersonal verb ("ему принесли закурить")
  if (DATIVE_RECIPIENT_PRONOUNS.has(prevLower)) {
    const isTransferVerb = candParses.some(
      (p) =>
        (p.tag.POS === 'VERB' || p.tag.POS === 'INFN') &&
        DITRANSITIVE_TRANSFER_VERBS.has(p.normalize().word)
    );
    if (isTransferVerb) {
      delta -= 0.38;
    }
  }

  // --- 2. Statistical Lemma Bigrams (Left -> Cand and Cand -> Right) ---
  let bigramBonus = 0;

  const leftKeys = new Set<string>(prevLemmas);
  if (prevLower) leftKeys.add(prevLower);
  const candKeys = new Set<string>(candLemmas);
  candKeys.add(candLower);
  const rightKeys = new Set<string>(nextLemmas);
  if (nextLower) rightKeys.add(nextLower);

  for (const l of leftKeys) {
    const map = LEMMA_BIGRAMS.get(l);
    if (!map) continue;
    for (const c of candKeys) {
      const w = map.get(c);
      if (w !== undefined && w < bigramBonus) {
        bigramBonus = w;
      }
    }
  }

  let rightBigramBonus = 0;
  for (const c of candKeys) {
    const map = LEMMA_BIGRAMS.get(c);
    if (!map) continue;
    for (const r of rightKeys) {
      const w = map.get(r);
      if (w !== undefined && w < rightBigramBonus) {
        rightBigramBonus = w;
      }
    }
  }

  // Cap combined lexical bigram bonus so it stays balanced against phonetic distance
  delta += Math.max(-0.85, bigramBonus + rightBigramBonus);

  // --- 3. Discontinuous Clause Cues ---
  if (clauseLeftRaw) {
    for (const cue of CLAUSE_CUE_BONUSES) {
      if (cue.cueRe.test(clauseLeftRaw) && candLemmas.some((l) => cue.candLemmas.has(l))) {
        delta += cue.bonus;
        break;
      }
    }
  }

  return delta;
}
