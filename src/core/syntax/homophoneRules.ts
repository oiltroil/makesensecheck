import type { MorphParse, RuCase, RuGender } from '../russianMorphAnalyzer';
import {
  matchInitialCase,
  normalizeCase,
  type PushSyntaxIssue,
  type SynToken,
} from './syntaxHelpers';

const NONSTANDARD_TAGS = new Set(['Arch', 'Infr', 'Dist', 'Erro', 'Slng']);

function normYo(word: string): string {
  return word.toLowerCase().replace(/ё/g, 'е');
}

function standardParses(tok: SynToken | undefined): MorphParse[] {
  if (!tok || tok.kind !== 'word' || tok.parses.length === 0) return [];
  const clean = tok.parses.filter(
    (p) =>
      !p.tag.stat.some((t) => NONSTANDARD_TAGS.has(t)) &&
      !p.tag.flex.some((t) => NONSTANDARD_TAGS.has(t))
  );
  return clean.length > 0 ? clean : tok.parses;
}

function tokenLemmas(tok: SynToken | undefined): string[] {
  const ps = standardParses(tok);
  const out = new Set<string>();
  for (const p of ps) {
    out.add(normYo(p.normalize().word));
  }
  return [...out];
}

function spanLemmas(tokens: SynToken[], from: number, to: number): Set<string> {
  const out = new Set<string>();
  for (let k = Math.max(0, from); k <= Math.min(tokens.length - 1, to); k++) {
    const t = tokens[k];
    if (t.kind !== 'word') continue;
    for (const lemma of tokenLemmas(t)) out.add(lemma);
  }
  return out;
}

function isSentenceBreak(tok: SynToken | undefined): boolean {
  return Boolean(tok && tok.kind === 'punct' && /^[.!?;…\n]$/.test(tok.text));
}

function isClauseBreak(tok: SynToken | undefined): boolean {
  return Boolean(tok && tok.kind === 'punct' && /^[,:;—–.!?\n…()]$/.test(tok.text));
}

function isOpeningWrapper(tok: SynToken | undefined): boolean {
  return Boolean(tok && tok.kind === 'punct' && /^[«"„(\[]$/.test(tok.text));
}

function isCoordConjWord(lower: string): boolean {
  return lower === 'и' || lower === 'а' || lower === 'но' || lower === 'да' || lower === 'однако' || lower === 'или';
}

interface SpanContext {
  sentStart: number;
  sentEnd: number;
  sentEndPunct: string;
  clauseStart: number;
  clauseEnd: number;
  isSentenceStart: boolean;
  isClauseStart: boolean;
  prev: SynToken | undefined;
  next: SynToken | undefined;
}

function buildContext(tokens: SynToken[], startIdx: number, endIdx: number): SpanContext {
  let sentStart = startIdx;
  while (sentStart > 0 && !isSentenceBreak(tokens[sentStart - 1])) sentStart--;

  let sentEnd = endIdx;
  while (sentEnd + 1 < tokens.length && !isSentenceBreak(tokens[sentEnd + 1])) sentEnd++;
  const sentEndPunct = tokens[sentEnd + 1]?.kind === 'punct' ? tokens[sentEnd + 1].text : '';

  let clauseStart = startIdx;
  while (clauseStart > sentStart && !isClauseBreak(tokens[clauseStart - 1])) clauseStart--;

  let clauseEnd = endIdx;
  while (clauseEnd + 1 <= sentEnd && !isClauseBreak(tokens[clauseEnd + 1])) clauseEnd++;

  let effSentStart = sentStart;
  while (effSentStart < startIdx && isOpeningWrapper(tokens[effSentStart])) effSentStart++;
  const isSentenceStart = startIdx === effSentStart;

  let effClauseStart = clauseStart;
  while (effClauseStart < startIdx && isOpeningWrapper(tokens[effClauseStart])) effClauseStart++;
  const isClauseStart = startIdx === effClauseStart;

  return {
    sentStart,
    sentEnd,
    sentEndPunct,
    clauseStart,
    clauseEnd,
    isSentenceStart,
    isClauseStart,
    prev: tokens[startIdx - 1],
    next: tokens[endIdx + 1],
  };
}

function hasPOS(tok: SynToken | undefined, pos: string): boolean {
  return standardParses(tok).some((p) => p.tag.POS === pos);
}

function isInfinitiveToken(tok: SynToken | undefined): boolean {
  const ps = standardParses(tok);
  if (ps.length === 0) return false;
  if (!ps.some((p) => p.tag.POS === 'INFN')) return false;
  // Exclude frequent non-infinitive homographs when they could be a finite verb ("есть")
  if (tok && tok.lower === 'есть') return false;
  return true;
}

function isPastVerbToken(tok: SynToken | undefined): boolean {
  return standardParses(tok).some(
    (p) => p.tag.POS === 'VERB' && p.tag.TEns === 'past' && p.tag.MOod === 'indc'
  );
}

function isFiniteVerbToken(tok: SynToken | undefined): boolean {
  return standardParses(tok).some((p) => p.tag.POS === 'VERB');
}

function isPredicateToken(tok: SynToken | undefined): boolean {
  return standardParses(tok).some((p) => {
    const pos = p.tag.POS ?? '';
    return pos === 'VERB' || pos === 'INFN' || pos === 'ADJS' || pos === 'PRTS' || pos === 'PRED';
  });
}

function isTransitiveReading(p: MorphParse): boolean {
  return (p.tag.POS === 'VERB' || p.tag.POS === 'INFN') && p.tag.stat.includes('tran');
}

function isPurelyIntransitive(tok: SynToken | undefined): boolean {
  const ps = standardParses(tok).filter((p) => p.tag.POS === 'VERB' || p.tag.POS === 'INFN');
  return ps.length > 0 && ps.every((p) => p.tag.stat.includes('intr') && !p.tag.stat.includes('tran'));
}

// Modifiers/particles that can sit between a demonstrative pronoun and a noun or adjective
const NP_INTENSIFIERS = new Set([
  'очень', 'весьма', 'слишком', 'столь', 'настолько', 'совершенно', 'абсолютно',
  'довольно', 'крайне', 'чрезвычайно', 'уже', 'давно', 'ещё', 'еще', 'более', 'менее',
  'самом', 'самого', 'самое', 'же', 'почти', 'едва', 'совсем', 'прямо', 'просто',
]);

// Pronouns/adjectives that agree with a singular noun in a given case and gender
function matchesCaseGenderSing(
  p: MorphParse,
  reqCase: RuCase,
  reqGenders: readonly RuGender[],
  allowedPos: readonly string[]
): boolean {
  const pos = p.tag.POS ?? '';
  if (!allowedPos.includes(pos)) return false;
  const c = normalizeCase(p.tag.CAse);
  if (c !== reqCase) return false;
  if (p.tag.NMbr !== 'sing') return false;
  if (p.tag.GNdr && !reqGenders.includes(p.tag.GNdr)) return false;
  return true;
}

function hasOnlyCase(tok: SynToken, reqCase: RuCase): boolean {
  const ps = standardParses(tok);
  if (ps.length === 0) return false;
  return ps.every((p) => {
    const c = normalizeCase(p.tag.CAse);
    return c === reqCase && (p.tag.POS === 'NOUN' || p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF');
  });
}

interface DemonstrativeNPMatch {
  matched: boolean;
  headIdx: number;
  hasModifier: boolean;
  pureCase: boolean;
}

/**
 * Checks whether tokens starting at `startIdx` form a noun phrase agreeing with a
 * demonstrative pronoun (`то` = neut accs, `том` = masc/neut loct, `того` = masc/neut gent).
 */
function matchesDemonstrativeNP(
  tokens: SynToken[],
  startIdx: number,
  reqCase: RuCase,
  reqGenders: readonly RuGender[]
): DemonstrativeNPMatch {
  const noMatch: DemonstrativeNPMatch = { matched: false, headIdx: -1, hasModifier: false, pureCase: false };
  let k = startIdx;
  let modifiers = 0;
  let sawPureCaseModifier = false;
  let steps = 0;

  while (k < tokens.length && steps < 5) {
    const tok = tokens[k];
    if (tok.kind !== 'word' || tok.lower.length < 2) break;
    const ps = standardParses(tok);
    if (ps.length === 0) break;

    // Head noun check
    const isMatchingNoun = ps.some((p) => matchesCaseGenderSing(p, reqCase, reqGenders, ['NOUN']));
    if (isMatchingNoun) {
      // If followed by another agreeing noun/modifier, prefer the noun if no agreeing adj follows;
      // otherwise this noun itself is a valid NP head.
      const pure = sawPureCaseModifier || hasOnlyCase(tok, reqCase);
      return { matched: true, headIdx: k, hasModifier: modifiers > 0, pureCase: pure };
    }

    // Agreeing modifier (ADJF / PRTF / Anum / possessive NPRO / "же" / "самое" / "самом" / "самого")
    const isMatchingMod =
      tok.lower === 'же' ||
      ps.some((p) => matchesCaseGenderSing(p, reqCase, reqGenders, ['ADJF', 'PRTF', 'NUMR']));
    if (isMatchingMod) {
      if (tok.lower !== 'же' && hasOnlyCase(tok, reqCase)) {
        sawPureCaseModifier = true;
      }
      modifiers++;
      k++;
      steps++;
      continue;
    }

    // Adverb intensifier before an agreeing modifier ("за то очень высокое дерево")
    if (NP_INTENSIFIERS.has(tok.lower) && k + 1 < tokens.length && tokens[k + 1].kind === 'word') {
      k++;
      steps++;
      continue;
    }

    break;
  }

  return noMatch;
}

function isPrepToken(tok: SynToken | undefined): boolean {
  if (!tok || tok.kind !== 'word') return false;
  const ps = standardParses(tok);
  return ps.some((p) => p.tag.POS === 'PREP') && !ps.some((p) => p.tag.POS === 'VERB' || p.tag.POS === 'INFN');
}

/**
 * Checks whether tokens starting at `fromIdx` up to `toIdx` contain an overt direct accusative
 * object (noun/pronoun in `accs` not governed by a preposition).
 */
function hasOvertAccusativeObject(tokens: SynToken[], fromIdx: number, toIdx: number): boolean {
  const bound = Math.min(tokens.length - 1, toIdx);
  for (let k = fromIdx; k <= bound; k++) {
    const tok = tokens[k];
    if (tok.kind !== 'word') {
      if (isClauseBreak(tok)) break;
      continue;
    }
    if (tok.lower.length < 2) continue;
    // Skip prepositions and their entire prepositional phrase (also prevents single-letter
    // prepositions like «в», «с», «о» from matching OpenCorpora letter-noun readings).
    if (isPrepToken(tok)) {
      let m = k + 1;
      while (
        m <= bound &&
        tokens[m].kind === 'word' &&
        (hasPOS(tokens[m], 'ADJF') || hasPOS(tokens[m], 'PRTF') || hasPOS(tokens[m], 'NUMR')) &&
        !hasPOS(tokens[m], 'NOUN')
      ) {
        m++;
      }
      if (m <= bound && tokens[m].kind === 'word') k = m;
      continue;
    }
    const ps = standardParses(tok);
    if (
      ps.some(
        (p) =>
          (p.tag.POS === 'NOUN' ||
            (p.tag.POS === 'NPRO' &&
              !['мне', 'тебе', 'ему', 'ей', 'нам', 'вам', 'им', 'я', 'ты', 'он', 'она', 'оно', 'мы', 'вы', 'они'].includes(
                tok.lower
              )) ||
            (p.tag.POS === 'ADJF' && Boolean(p.tag.Subx))) &&
          normalizeCase(p.tag.CAse) === 'accs'
      )
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether tokens in [fromIdx..toIdx] contain an overt nominative subject.
 */
function hasOvertNominativeSubject(tokens: SynToken[], fromIdx: number, toIdx: number): boolean {
  const bound = Math.min(tokens.length - 1, toIdx);
  for (let k = fromIdx; k <= bound; k++) {
    const tok = tokens[k];
    if (tok.kind !== 'word') {
      if (isClauseBreak(tok)) break;
      continue;
    }
    if (tok.lower.length < 2 && tok.lower !== 'я') continue;
    if (isPrepToken(tok)) {
      let m = k + 1;
      while (
        m <= bound &&
        tokens[m].kind === 'word' &&
        (hasPOS(tokens[m], 'ADJF') || hasPOS(tokens[m], 'PRTF') || hasPOS(tokens[m], 'NUMR')) &&
        !hasPOS(tokens[m], 'NOUN')
      ) {
        m++;
      }
      if (m <= bound && tokens[m].kind === 'word') k = m;
      continue;
    }
    const ps = standardParses(tok);
    if (
      ps.some(
        (p) =>
          (p.tag.POS === 'NOUN' || p.tag.POS === 'NPRO') &&
          normalizeCase(p.tag.CAse) === 'nomn'
      )
    ) {
      return true;
    }
  }
  return false;
}

// ============================================================================
// PAIR 1: «чтобы» ↔ «что бы»
// ============================================================================

// Predicates (lemmas, ё→е) that govern an indirect question / deliberation with «что бы»
const DELIBERATIVE_LEMMAS = new Set([
  'знать', 'понимать', 'понять', 'думать', 'подумать', 'раздумывать', 'размышлять',
  'поразмышлять', 'обдумывать', 'обдумать', 'продумать', 'задуматься', 'задумываться',
  'гадать', 'погадать', 'угадать', 'решать', 'решить', 'выбирать', 'выбрать',
  'подобрать', 'подбирать', 'искать', 'поискать', 'придумывать', 'придумать',
  'выдумывать', 'выдумать', 'соображать', 'сообразить', 'представлять', 'представить',
  'воображать', 'вообразить', 'спрашивать', 'спросить', 'расспрашивать', 'узнавать',
  'узнать', 'выяснять', 'выяснить', 'уточнять', 'уточнить', 'интересоваться',
  'поинтересоваться', 'подсказать', 'подсказывать', 'посоветовать', 'советовать',
  'посоветоваться', 'советоваться', 'предложить', 'предлагать', 'рекомендовать',
  'порекомендовать', 'обсуждать', 'обсудить', 'прикидывать', 'прикинуть',
  'вспоминать', 'вспомнить', 'сомневаться', 'колебаться', 'метаться', 'недоумевать',
  'интересно', 'любопытно', 'непонятно', 'неясно', 'неизвестно', 'вопрос', 'мысль',
  'загадка', 'дилемма', 'интересный', 'любопытный', 'непонятный', 'неясный',
]);

// Stronger subset of deliberative lemmas where «чтобы» + valency gap is reliably an error («что бы»)
const STRONG_QUESTION_LEMMAS = new Set([
  'знать', 'понимать', 'понять', 'думать', 'подумать', 'раздумывать', 'размышлять',
  'поразмышлять', 'задуматься', 'задумываться', 'гадать', 'погадать', 'выбирать', 'выбрать',
  'придумывать', 'придумать', 'представлять', 'представить', 'воображать', 'вообразить',
  'спрашивать', 'спросить', 'расспрашивать', 'интересоваться', 'поинтересоваться',
  'подсказать', 'подсказывать', 'посоветовать', 'советовать', 'недоумевать',
  'интересно', 'любопытно', 'непонятно', 'неясно', 'неизвестно', 'вопрос', 'дилемма',
]);

// Predicates that strongly take a purpose / complement conjunction «чтобы»
const PURPOSE_COMPLEMENT_LEMMAS = new Set([
  'хотеть', 'желать', 'просить', 'попросить', 'требовать', 'потребовать', 'велеть',
  'настаивать', 'добиваться', 'добиться', 'стараться', 'постараться', 'пытаться',
  'попытаться', 'мечтать', 'надеяться', 'ждать', 'подождать', 'нужно', 'нужный',
  'надо', 'важно', 'важный', 'необходимо', 'необходимый', 'достаточно', 'достаточный',
  'слишком', 'рад', 'радый', 'бояться', 'следить', 'проследить', 'проверить',
  'убедиться', 'приказать', 'поручить', 'разрешить', 'позволить', 'запретить',
  'мешать', 'помешать', 'спешить', 'поспешить', 'торопиться', 'поторопиться',
]);

const DATIVE_PRONOUNS = new Set(['мне', 'тебе', 'ему', 'ей', 'нам', 'вам', 'им', 'себе']);
const NOM_PRONOUNS = new Set(['я', 'ты', 'он', 'она', 'оно', 'мы', 'вы', 'они']);
const PRE_INF_PARTICLES = new Set([
  'не', 'ещё', 'еще', 'уже', 'снова', 'опять', 'сразу', 'быстро', 'лучше', 'точнее',
  'подробнее', 'вообще', 'просто', 'лишь', 'только', 'хоть', 'как-то', 'поскорее',
  'побыстрее', 'пораньше', 'получше', 'поточнее', 'заранее', 'наконец', 'вновь',
  'полностью', 'окончательно', 'точно', 'легко', 'свободно', 'спокойно', 'уверенно',
]);
const CONCESSIVE_NI_NOUN_BLOCK = new Set([
  'один', 'одна', 'одно', 'одни', 'одного', 'одной', 'одним', 'одних',
  'единого', 'единой', 'единый', 'разу', 'раза', 'слова', 'шага', 'шагу',
  'капли', 'минуты', 'секунды', 'рубля', 'копейки', 'души', 'тени', 'звука',
  'грамма', 'крошки', 'следа', 'места', 'дня', 'часа', 'раза', 'разу',
]);
const NEUTER_EVENT_VERBS = new Set([
  'случилось', 'произошло', 'вышло', 'получилось', 'стало', 'было', 'могло', 'выходило',
]);
// Speech/content verbs that take «что» as a content complement even when OpenCorpora marks them `intr`
const CHTO_COMPLEMENT_VERBS = new Set([
  'ответить', 'отвечать', 'возразить', 'возражать', 'сказать', 'подумать', 'думать',
  'посоветовать', 'советовать', 'предложить', 'предлагать', 'пожелать', 'написать', 'сообщить',
]);
const PREP_BEFORE_CHTO_BY = new Set(['во', 'на', 'за', 'про', 'через', 'под', 'над']);

/**
 * Checks whether tokens after `afterIdx` contain a genuine concessive particle `ни`
 * (e.g. «что бы ни случилось», «что бы он ни делал», «что бы то ни стало»),
 * while excluding negative-polarity «ни один», «ни у кого», «ни ..., ни ...».
 */
function hasConcessiveNi(tokens: SynToken[], afterIdx: number, clauseEnd: number): boolean {
  const limit = Math.min(clauseEnd, afterIdx + 6);
  let niIdx = -1;
  let niCount = 0;
  for (let k = afterIdx; k <= limit; k++) {
    const t = tokens[k];
    if (t.kind !== 'word') break;
    if (t.lower === 'ни') {
      niCount++;
      if (niIdx === -1) niIdx = k;
    }
  }
  if (niIdx === -1 || niCount > 1) return false;
  const afterNi = tokens[niIdx + 1];
  if (!afterNi || afterNi.kind !== 'word') return false;
  if (CONCESSIVE_NI_NOUN_BLOCK.has(afterNi.lower)) return false;
  if (hasPOS(afterNi, 'PREP')) return false;
  // Require a verb/predicate within 1..2 words after "ни"
  for (let m = niIdx + 1; m <= Math.min(clauseEnd, niIdx + 3); m++) {
    if (tokens[m].kind !== 'word') break;
    if (isPredicateToken(tokens[m])) return true;
  }
  return false;
}

/**
 * Checks if `что бы` / `чтобы` is directly preceded by a correlative conjunction frame:
 * «для того (,)», «ради того (,)», «с тем (,)», «вместо того (,)», «без того (,)»,
 * «до того (,)», «помимо того (,)», «так,», «нет», «не то».
 */
function hasChtobyCorrelativeLeft(tokens: SynToken[], startIdx: number): boolean {
  const p1 = tokens[startIdx - 1];
  if (!p1) return false;
  if (p1.kind === 'word') {
    const p2 = tokens[startIdx - 2];
    if (p1.lower === 'нет') return true;
    if (p1.lower === 'то' && p2?.kind === 'word' && p2.lower === 'не') return true;
    if (
      p1.lower === 'того' &&
      p2?.kind === 'word' &&
      ['для', 'ради', 'вместо', 'без', 'до', 'помимо', 'из-за', 'кроме'].includes(p2.lower)
    ) {
      return true;
    }
    if (p1.lower === 'тем' && p2?.kind === 'word' && p2.lower === 'с') return true;
  }
  if (p1.kind === 'punct' && p1.text === ',') {
    const w1 = tokens[startIdx - 2];
    const w2 = tokens[startIdx - 3];
    if (w1?.kind === 'word') {
      if (w1.lower === 'так' || w1.lower === 'достаточно' || w1.lower === 'слишком') return true;
      if (
        w1.lower === 'того' &&
        w2?.kind === 'word' &&
        ['для', 'ради', 'вместо', 'без', 'до', 'помимо', 'из-за'].includes(w2.lower)
      ) {
        return true;
      }
      if (w1.lower === 'тем' && w2?.kind === 'word' && w2.lower === 'с') return true;
    }
  }
  return false;
}

function getLeftClauseBounds(tokens: SynToken[], startIdx: number, sentStart: number): [number, number] | null {
  let end = startIdx - 1;
  if (end < sentStart) return null;
  if (tokens[end].kind === 'punct' && tokens[end].text === ',') end--;
  if (end < sentStart) return null;
  let start = end;
  while (start > sentStart && !isClauseBreak(tokens[start - 1])) start--;
  return [start, end];
}

function isDeliberativeLeft(tokens: SynToken[], startIdx: number, sentStart: number, strongOnly: boolean): boolean {
  const bounds = getLeftClauseBounds(tokens, startIdx, sentStart);
  if (!bounds) return false;
  const [lStart, lEnd] = bounds;
  const dict = strongOnly ? STRONG_QUESTION_LEMMAS : DELIBERATIVE_LEMMAS;
  const lemmas = spanLemmas(tokens, lStart, lEnd);
  // "знать" / "понимать" / "представлять" are deliberative mainly with "не" or in questions/imperatives
  let hasNe = false;
  let hasImperativeOrQuestion = false;
  for (let k = lStart; k <= lEnd; k++) {
    const t = tokens[k];
    if (t.kind !== 'word') continue;
    if (t.lower === 'не') hasNe = true;
    if (standardParses(t).some((p) => p.tag.MOod === 'impr')) hasImperativeOrQuestion = true;
  }
  for (const lemma of lemmas) {
    if (!dict.has(lemma)) continue;
    if (lemma === 'знать' || lemma === 'понимать' || lemma === 'понять') {
      if (hasNe || hasImperativeOrQuestion) return true;
      continue;
    }
    if (lemma === 'представлять' || lemma === 'представить') {
      if (hasNe || hasImperativeOrQuestion) return true;
      continue;
    }
    // Avoid "думать" + purpose like "думал, чтобы..." if strongOnly and "долго" precedes? No, check valency gap separately!
    return true;
  }
  // Idiom "ломать голову"
  if (lemmas.has('ломать') && lemmas.has('голова')) return true;
  return false;
}

function hasPurposeLeft(tokens: SynToken[], startIdx: number, sentStart: number): boolean {
  const bounds = getLeftClauseBounds(tokens, startIdx, sentStart);
  if (!bounds) return false;
  const lemmas = spanLemmas(tokens, bounds[0], bounds[1]);
  for (const lemma of lemmas) {
    if (PURPOSE_COMPLEMENT_LEMMAS.has(lemma)) return true;
  }
  return false;
}

/**
 * Inspects the clause immediately after `что бы` / `чтобы` and classifies its verb structure.
 */
function analyzeChtoClauseRight(tokens: SynToken[], afterIdx: number, clauseEnd: number) {
  let k = afterIdx;
  let hasDativeSubject = false;
  let hasNomSubject = false;
  let hasTakogo = false;
  let hasNe = false;
  let infIdx = -1;
  let pastVerbIdx = -1;
  let firstVerbIdx = -1;

  for (; k <= Math.min(clauseEnd, afterIdx + 7); k++) {
    const t = tokens[k];
    if (t.kind !== 'word') break;
    if (t.lower === 'такого') hasTakogo = true;
    if (t.lower === 'не') hasNe = true;
    if (k <= afterIdx + 2 && DATIVE_PRONOUNS.has(t.lower)) hasDativeSubject = true;
    if (k <= afterIdx + 2 && NOM_PRONOUNS.has(t.lower)) hasNomSubject = true;
    if (infIdx === -1 && isInfinitiveToken(t)) {
      infIdx = k;
      if (firstVerbIdx === -1) firstVerbIdx = k;
      break;
    }
    if (pastVerbIdx === -1 && isPastVerbToken(t)) {
      pastVerbIdx = k;
      if (firstVerbIdx === -1) firstVerbIdx = k;
      break;
    }
  }

  const verbTok = firstVerbIdx !== -1 ? tokens[firstVerbIdx] : undefined;
  const verbCanBeTransitive = Boolean(
    verbTok &&
      (standardParses(verbTok).some(isTransitiveReading) ||
        tokenLemmas(verbTok).some((l) => CHTO_COMPLEMENT_VERBS.has(l)))
  );
  const verbPureIntransitive = Boolean(verbTok && isPurelyIntransitive(verbTok) && !verbCanBeTransitive);
  const hasOvertObj =
    firstVerbIdx !== -1 && hasOvertAccusativeObject(tokens, firstVerbIdx + 1, clauseEnd);
  const hasOvertSubj =
    hasNomSubject || (firstVerbIdx > afterIdx && hasOvertNominativeSubject(tokens, afterIdx, firstVerbIdx - 1));
  const isNeuterEventWithoutSubj =
    pastVerbIdx !== -1 &&
    !hasOvertSubj &&
    NEUTER_EVENT_VERBS.has(tokens[pastVerbIdx].lower) &&
    !hasNe;

  // Immediate infinitive (only optional adverbs/particles like "не", "лучше", "сразу" before INFN)
  let immediateInf = false;
  if (infIdx !== -1) {
    immediateInf = true;
    for (let m = afterIdx; m < infIdx; m++) {
      if (!PRE_INF_PARTICLES.has(tokens[m].lower)) {
        immediateInf = false;
        break;
      }
    }
  }

  return {
    infIdx,
    pastVerbIdx,
    firstVerbIdx,
    immediateInf,
    hasDativeSubject,
    hasNomSubject,
    hasTakogo,
    hasNe,
    verbCanBeTransitive,
    verbPureIntransitive,
    hasOvertObj,
    hasOvertSubj,
    isNeuterEventWithoutSubj,
  };
}

function hasMainClauseAfterComma(tokens: SynToken[], clauseEnd: number, sentEnd: number): boolean {
  const commaTok = tokens[clauseEnd + 1];
  if (!commaTok || commaTok.kind !== 'punct' || commaTok.text !== ',') return false;
  const afterComma = tokens[clauseEnd + 2];
  if (!afterComma || afterComma.kind !== 'word') return false;
  // Conditional/temporal subordinate after comma is NOT a main clause ("Что бы ты сделал, если бы...")
  if (['если', 'когда', 'хотя', 'раз', 'будь', 'пока', 'ежели', 'коль'].includes(afterComma.lower)) {
    return false;
  }
  for (let k = clauseEnd + 2; k <= sentEnd; k++) {
    if (tokens[k].kind === 'word' && isPredicateToken(tokens[k])) return true;
  }
  return false;
}

function checkChtoby(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): boolean {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];

  // --- Direction A: «что бы» → «чтобы» ---
  if (t0.lower === 'что' && t1?.kind === 'word' && t1.lower === 'бы') {
    const ctx = buildContext(tokens, i, i + 1);
    const afterIdx = i + 2;
    if (afterIdx > ctx.clauseEnd || tokens[afterIdx]?.kind !== 'word') return false;

    // Hard guards: NEVER merge when separate «что бы» is valid
    if (ctx.prev?.kind === 'word' && PREP_BEFORE_CHTO_BY.has(ctx.prev.lower)) return false;
    if (hasConcessiveNi(tokens, afterIdx, ctx.clauseEnd)) return false;

    const right = analyzeChtoClauseRight(tokens, afterIdx, ctx.clauseEnd);
    if (right.hasTakogo) return false;

    // 1. Correlative conjunction frame ("для того, что бы", "так, что бы", "нет что бы", ...)
    if (hasChtobyCorrelativeLeft(tokens, i)) {
      if (right.infIdx !== -1 || right.pastVerbIdx !== -1) {
        const orig = text.slice(t0.start, t1.end);
        pushIssue(
          `msc-local-syn-homophone-chtoby-${t0.start}`,
          'spelling',
          t0.start,
          t1.end,
          orig,
          [matchInitialCase(orig, 'чтобы')],
          'Союз «чтобы» пишется слитно.'
        );
        return true;
      }
      return false;
    }

    // 2. Direct question guard at sentence start ("Что бы ты выбрал?", "Что бы мне почитать?")
    const afterCoordAtStart =
      i === ctx.sentStart + 1 &&
      tokens[ctx.sentStart].kind === 'word' &&
      isCoordConjWord(tokens[ctx.sentStart].lower);
    const atSentenceHead = ctx.isSentenceStart || afterCoordAtStart;
    if (atSentenceHead) {
      if (ctx.sentEndPunct === '?' && !hasMainClauseAfterComma(tokens, ctx.clauseEnd, ctx.sentEnd)) {
        return false;
      }
      // Rhetorical dative + infinitive ("Что бы мне сделать.") without a following main clause
      if (right.hasDativeSubject && !hasMainClauseAfterComma(tokens, ctx.clauseEnd, ctx.sentEnd)) {
        return false;
      }
      // Sentence-initial purpose clause: «Что бы понять причину, мы ...» or «Что бы прийти к решению ...»
      if (right.immediateInf) {
        const orig = text.slice(t0.start, t1.end);
        pushIssue(
          `msc-local-syn-homophone-chtoby-${t0.start}`,
          'spelling',
          t0.start,
          t1.end,
          orig,
          [matchInitialCase(orig, 'чтобы')],
          'Союз цели «чтобы» пишется слитно.'
        );
        return true;
      }
      if (
        right.pastVerbIdx !== -1 &&
        right.hasOvertSubj &&
        hasMainClauseAfterComma(tokens, ctx.clauseEnd, ctx.sentEnd) &&
        (!right.verbCanBeTransitive || right.hasOvertObj)
      ) {
        const orig = text.slice(t0.start, t1.end);
        pushIssue(
          `msc-local-syn-homophone-chtoby-${t0.start}`,
          'spelling',
          t0.start,
          t1.end,
          orig,
          [matchInitialCase(orig, 'чтобы')],
          'Союз цели «чтобы» пишется слитно.'
        );
        return true;
      }
      return false;
    }

    // 3. Mid-sentence: guard against indirect questions / deliberation
    // Only keep «что бы» separate when «что» actually has a syntactic slot (missing object or subject)
    // in the right clause — otherwise «что» cannot be a pronoun and must be conjunction «чтобы».
    const deliberativeLeft = isDeliberativeLeft(tokens, i, ctx.sentStart, false);
    if (deliberativeLeft) {
      if (right.hasDativeSubject || right.isNeuterEventWithoutSubj) return false;
      if (right.verbCanBeTransitive && !right.hasOvertObj) return false;
      if (right.pastVerbIdx !== -1 && !right.hasOvertSubj && !right.hasNe) return false;
    }

    // Also guard mid-sentence dative pronoun + transitive infinitive without object ("... что бы мне почитать")
    if (right.hasDativeSubject && right.infIdx !== -1 && right.verbCanBeTransitive && !right.hasOvertObj) {
      return false;
    }

    // Positive triggers mid-sentence:
    // (a) Infinitive purpose clause ("Мы остановились, что бы пройти к реке", "Мы сделали это что бы успеть")
    if (right.immediateInf) {
      // In a question sentence, allow merging when verb is intransitive OR already has an overt object
      // ("Ты приехал, что бы отдохнуть?", "Что нужно сделать, что бы получить доступ?")
      if (ctx.sentEndPunct === '?' && right.verbCanBeTransitive && !right.hasOvertObj) {
        return false;
      }
      const orig = text.slice(t0.start, t1.end);
      pushIssue(
        `msc-local-syn-homophone-chtoby-${t0.start}`,
        'spelling',
        t0.start,
        t1.end,
        orig,
        [matchInitialCase(orig, 'чтобы')],
        'Союз цели «чтобы» пишется слитно.'
      );
      return true;
    }

    // (b) Subjunctive / negative impersonal clause after comma ("Я хочу, что бы ты пришёл", "Попроси, что бы не было ошибок")
    const hasCommaBefore = ctx.prev?.kind === 'punct' && ctx.prev.text === ',';
    const hasNegImpersonal =
      right.hasNe &&
      right.pastVerbIdx !== -1 &&
      [
        'было', 'стало', 'вышло', 'получилось', 'пропало', 'сломалось',
        'случилось', 'потерялись', 'терялись', 'пришлось', 'осталось', 'возникло',
      ].includes(tokens[right.pastVerbIdx].lower);
    const hasFullSubjunctive =
      hasCommaBefore &&
      right.pastVerbIdx !== -1 &&
      (right.hasOvertSubj || hasNegImpersonal) &&
      (ctx.sentEndPunct !== '?' || hasPurposeLeft(tokens, i, ctx.sentStart)) &&
      (!right.verbCanBeTransitive || right.hasOvertObj || hasPurposeLeft(tokens, i, ctx.sentStart));

    if (hasNegImpersonal || hasFullSubjunctive) {
      const orig = text.slice(t0.start, t1.end);
      pushIssue(
        `msc-local-syn-homophone-chtoby-${t0.start}`,
        'spelling',
        t0.start,
        t1.end,
        orig,
        [matchInitialCase(orig, 'чтобы')],
        'Союз «чтобы» пишется слитно.'
      );
      return true;
    }

    return false;
  }

  // --- Direction B: «чтобы» → «что бы» ---
  if (t0.lower === 'чтобы') {
    const ctx = buildContext(tokens, i, i);
    const afterIdx = i + 1;
    if (afterIdx > ctx.clauseEnd || tokens[afterIdx]?.kind !== 'word') return false;

    // Never split correlative conjunction frames
    if (hasChtobyCorrelativeLeft(tokens, i)) return false;

    // 1. Directly preceded by a preposition ("во чтобы то ни стало", "за чтобы он ни взялся", "на чтобы ты потратил?")
    if (ctx.prev?.kind === 'word' && PREP_BEFORE_CHTO_BY.has(ctx.prev.lower)) {
      pushIssue(
        `msc-local-syn-homophone-chtoby-split-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [matchInitialCase(t0.text, 'что бы')],
        'После предлога местоимение «что» с частицей «бы» пишется раздельно: «что бы».'
      );
      return true;
    }

    // 2. Concessive «чтобы ... ни + verb» ("Чтобы ни случилось...", "Чтобы он ни говорил...")
    if (hasConcessiveNi(tokens, afterIdx, ctx.clauseEnd)) {
      pushIssue(
        `msc-local-syn-homophone-chtoby-split-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [matchInitialCase(t0.text, 'что бы')],
        'В уступительной конструкции «что бы ... ни» местоимение «что» с частицей «бы» пишется раздельно.'
      );
      return true;
    }

    const right = analyzeChtoClauseRight(tokens, afterIdx, ctx.clauseEnd);

    // 3. Direct question starting with «Чтобы ...?» (with NO main clause after comma)
    const afterCoordAtStart =
      i === ctx.sentStart + 1 &&
      tokens[ctx.sentStart].kind === 'word' &&
      isCoordConjWord(tokens[ctx.sentStart].lower);
    const atSentenceHead = ctx.isSentenceStart || afterCoordAtStart;

    if (atSentenceHead && ctx.sentEndPunct === '?' && !hasMainClauseAfterComma(tokens, ctx.clauseEnd, ctx.sentEnd)) {
      const qDativeInf =
        right.hasDativeSubject && right.infIdx !== -1 && (!right.verbPureIntransitive || right.hasTakogo);
      const qSubjPast =
        right.hasNomSubject &&
        right.pastVerbIdx !== -1 &&
        right.verbCanBeTransitive &&
        !right.hasOvertObj;
      const qTakogo = right.hasTakogo && (right.infIdx !== -1 || right.pastVerbIdx !== -1);
      const qNeuterEvent = right.isNeuterEventWithoutSubj;
      const qBareTransInf =
        right.infIdx !== -1 &&
        right.verbCanBeTransitive &&
        !right.hasOvertObj &&
        !right.hasNe &&
        (right.immediateInf || right.hasDativeSubject);

      if (qDativeInf || qSubjPast || qTakogo || qNeuterEvent || qBareTransInf) {
        pushIssue(
          `msc-local-syn-homophone-chtoby-split-${t0.start}`,
          'spelling',
          t0.start,
          t0.end,
          t0.text,
          [matchInitialCase(t0.text, 'что бы')],
          'В вопросе местоимение «что» с частицей «бы» пишется раздельно: «что бы».'
        );
        return true;
      }
    }

    // 4. Indirect question after a strong deliberative/interrogative predicate + valency gap
    if (
      ctx.prev?.kind === 'punct' &&
      ctx.prev.text === ',' &&
      isDeliberativeLeft(tokens, i, ctx.sentStart, true) &&
      !hasPurposeLeft(tokens, i, ctx.sentStart)
    ) {
      const hasValencyGapForChto =
        right.hasTakogo ||
        right.isNeuterEventWithoutSubj ||
        (right.infIdx !== -1 &&
          right.verbCanBeTransitive &&
          !right.hasOvertObj &&
          (right.immediateInf || right.hasDativeSubject)) ||
        (right.pastVerbIdx !== -1 &&
          right.hasOvertSubj &&
          right.verbCanBeTransitive &&
          !right.hasOvertObj);

      if (hasValencyGapForChto) {
        pushIssue(
          `msc-local-syn-homophone-chtoby-split-${t0.start}`,
          'spelling',
          t0.start,
          t0.end,
          t0.text,
          [matchInitialCase(t0.text, 'что бы')],
          'В косвенном вопросе местоимение «что» с частицей «бы» пишется раздельно: «что бы».'
        );
        return true;
      }
    }
  }

  return false;
}

// ============================================================================
// PAIR 2: «также» ↔ «так же»
// ============================================================================

const KAK_PARENTHETICAL_NEXT = new Set([
  'правило', 'известно', 'минимум', 'максимум', 'обычно', 'всегда', 'выяснилось',
  'оказалось', 'отмечалось', 'сообщается', 'говорится', 'видно', 'положено', 'следует',
  'только', 'бы', 'будто', 'словно', 'раз', 'правило', 'видим', 'показывает', 'показало',
  'утверждается', 'предполагается', 'ожидалось', 'планировалось',
]);

const SPEECH_INFO_LEMMAS = new Set([
  'сообщить', 'сообщать', 'сказать', 'говорить', 'написать', 'писать', 'уточнить',
  'уточнять', 'рассказать', 'рассказывать', 'узнать', 'узнавать', 'проверить',
  'проверять', 'показать', 'показывать', 'объяснить', 'объяснять', 'указать',
  'указывать', 'спросить', 'спрашивать', 'выяснить', 'выяснять', 'знать', 'помнить',
  'понимать', 'понять', 'обсудить', 'обсуждать', 'описать', 'описывать', 'увидеть',
  'смотреть', 'посмотреть', 'прочитать', 'изучить', 'решить', 'проверить', 'интересно',
  'видно', 'известно', 'понятно', 'непонятно',
]);

// Degree/precision adverbs that can ONLY modify the adverb «так (же)», never the conjunction «также»
const PRECISION_ADV_BEFORE_TAK = new Set([
  'точно', 'ровно', 'совершенно', 'абсолютно', 'почти', 'приблизительно',
  'примерно', 'буквально', 'точь-в-точь', 'практически',
]);

// Impersonal/modal/discourse predicates after sentence-initial «Так же» that prove conjunction «Также»
const TAKZHE_MODAL_NEXT = new Set([
  'необходимо', 'нужно', 'надо', 'важно', 'следует', 'стоит', 'можно', 'нельзя',
  'рекомендуется', 'требуется', 'планируется', 'предполагается', 'предусмотрено',
  'отметим', 'добавим', 'напомним', 'уточним', 'подчеркнём', 'подчеркнем', 'укажем',
]);

function hasComparisonKakRight(tokens: SynToken[], startAfter: number, sentEnd: number): boolean {
  for (let k = startAfter; k <= Math.min(sentEnd, startAfter + 6); k++) {
    const t = tokens[k];
    if (t.kind === 'word' && t.lower === 'как') {
      const nextAfterKak = tokens[k + 1];
      if (nextAfterKak?.kind === 'word' && KAK_PARENTHETICAL_NEXT.has(nextAfterKak.lower)) {
        return false;
      }
      return true;
    }
  }
  return false;
}

function checkTakzhe(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): boolean {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];

  // --- Direction A: «также» → «так же» ---
  if (t0.lower === 'также') {
    const ctx = buildContext(tokens, i, i);
    const prev = ctx.prev;

    // 1. Direct negation «не также» → «не так же» (conjunction «также» cannot be directly negated)
    if (prev?.kind === 'word' && prev.lower === 'не') {
      pushIssue(
        `msc-local-syn-homophone-takzhe-split-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [matchInitialCase(t0.text, 'так же')],
        'С отрицанием «не» наречие «так» и частица «же» пишутся раздельно: «не так же».'
      );
      return true;
    }

    // 2. Degree/precision adverb directly before «также»: «точно также», «ровно также», «совершенно также»
    if (prev?.kind === 'word' && PRECISION_ADV_BEFORE_TAK.has(prev.lower)) {
      pushIssue(
        `msc-local-syn-homophone-takzhe-split-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [matchInitialCase(t0.text, 'так же')],
        `После «${prev.lower}» наречие «так» с частицей «же» пишется раздельно: «${prev.lower} так же».`
      );
      return true;
    }

    // 3. «всё также» (= still, as before) when «всё» cannot be subject/direct object
    if (prev?.kind === 'word' && prev.lower === 'всё') {
      const next = ctx.next;
      if (next?.kind === 'word') {
        const nextPs = standardParses(next);
        const nextIsAdjAdvPred = nextPs.some((p) =>
          ['ADVB', 'ADJS', 'PRED', 'PRTS'].includes(p.tag.POS ?? '')
        );
        const nextIsPureIntrans = isPurelyIntransitive(next);
        const hasOtherSubjectBefore =
          i - 2 >= ctx.clauseStart && hasOvertNominativeSubject(tokens, ctx.clauseStart, i - 2);
        const prevBeforeVse = tokens[i - 2];
        const afterPredOrLocation =
          prevBeforeVse?.kind === 'word' &&
          (isFiniteVerbToken(prevBeforeVse) || hasPOS(prevBeforeVse, 'NOUN'));
        if (
          (nextIsAdjAdvPred && (hasOtherSubjectBefore || afterPredOrLocation)) ||
          (nextIsPureIntrans && hasOtherSubjectBefore)
        ) {
          pushIssue(
            `msc-local-syn-homophone-takzhe-split-${t0.start}`,
            'spelling',
            t0.start,
            t0.end,
            t0.text,
            [matchInitialCase(t0.text, 'так же')],
            'В сочетании «всё так же» (= по-прежнему) наречие «так» с частицей «же» пишется раздельно.'
          );
          return true;
        }
      }
    }

    // 4. Comparative «также, как» / «также как и» / «также + ADVB/ADJS/PRED/PRTS + , как»
    const afterIdx = i + 1;
    if (afterIdx <= ctx.sentEnd) {
      // 4a. Adjacent «также, как» or «также как и»
      const isCommaKak =
        tokens[afterIdx]?.kind === 'punct' &&
        tokens[afterIdx].text === ',' &&
        tokens[afterIdx + 1]?.kind === 'word' &&
        tokens[afterIdx + 1].lower === 'как';
      const isBareKakI =
        tokens[afterIdx]?.kind === 'word' &&
        tokens[afterIdx].lower === 'как' &&
        tokens[afterIdx + 1]?.kind === 'word' &&
        tokens[afterIdx + 1].lower === 'и';

      if (isCommaKak || isBareKakI) {
        const kakIdx = isCommaKak ? afterIdx + 1 : afterIdx;
        const afterKak = tokens[kakIdx + 1];
        const isParenthetical =
          afterKak?.kind === 'word' && KAK_PARENTHETICAL_NEXT.has(afterKak.lower);
        if (!isParenthetical) {
          // Guard against indirect question after speech/info verbs ("Сообщите также, как прошёл визит.")
          const leftLemmas = spanLemmas(tokens, ctx.clauseStart, i - 1);
          let speechLeft = false;
          for (const l of leftLemmas) {
            if (SPEECH_INFO_LEMMAS.has(l)) {
              speechLeft = true;
              break;
            }
          }
          const hasKakI = afterKak?.kind === 'word' && afterKak.lower === 'и';
          // Check if clause after «как» contains a finite verb (indirect question) vs comparison target
          let rightHasVerb = false;
          for (let k = kakIdx + 1; k <= Math.min(ctx.sentEnd, kakIdx + 5); k++) {
            if (tokens[k].kind === 'punct' && isClauseBreak(tokens[k])) break;
            if (tokens[k].kind === 'word' && isFiniteVerbToken(tokens[k])) {
              rightHasVerb = true;
              break;
            }
          }
          if (hasKakI || !(speechLeft && rightHasVerb)) {
            pushIssue(
              `msc-local-syn-homophone-takzhe-split-${t0.start}`,
              'spelling',
              t0.start,
              t0.end,
              t0.text,
              [matchInitialCase(t0.text, 'так же')],
              'В сравнительной конструкции «так же, как» наречие «так» с частицей «же» пишется раздельно.'
            );
            return true;
          }
        }
      }

      // 4b. Distant comparative: «также + [ADVB/ADJS/PRED/PRTS (and optional «и» + second, or non-speech verb)] + , как»
      // Strictly protects «Мы также обсудили, как...» and «Он также быстро понял, как...»!
      let k = afterIdx;
      let hasMannerWord = false;
      let sawNonSpeechVerb = false;
      let blocked = false;
      while (k <= Math.min(ctx.sentEnd, afterIdx + 4)) {
        const tok = tokens[k];
        if (tok.kind === 'punct') {
          if (tok.text === ',' && tokens[k + 1]?.kind === 'word' && tokens[k + 1].lower === 'как') {
            const afterKak = tokens[k + 2];
            if (hasMannerWord && !(afterKak?.kind === 'word' && KAK_PARENTHETICAL_NEXT.has(afterKak.lower))) {
              pushIssue(
                `msc-local-syn-homophone-takzhe-split-${t0.start}`,
                'spelling',
                t0.start,
                t0.end,
                t0.text,
                [matchInitialCase(t0.text, 'так же')],
                'В сравнительной конструкции «так же ..., как» наречие «так» с частицей «же» пишется раздельно.'
              );
              return true;
            }
          }
          break;
        }
        // Bare «также быстро как и»
        if (
          tok.lower === 'как' &&
          hasMannerWord &&
          tokens[k + 1]?.kind === 'word' &&
          tokens[k + 1].lower === 'и'
        ) {
          pushIssue(
            `msc-local-syn-homophone-takzhe-split-${t0.start}`,
            'spelling',
            t0.start,
            t0.end,
            t0.text,
            [matchInitialCase(t0.text, 'так же')],
            'В сравнительной конструкции «так же ..., как и» наречие «так» с частицей «же» пишется раздельно.'
          );
          return true;
        }
        const ps = standardParses(tok);
        if (ps.some((p) => p.tag.POS === 'VERB' || p.tag.POS === 'INFN')) {
          const isSpeechVerb = tokenLemmas(tok).some((l) => SPEECH_INFO_LEMMAS.has(l));
          if (hasMannerWord && !sawNonSpeechVerb && !isSpeechVerb) {
            sawNonSpeechVerb = true;
            k++;
            continue;
          }
          blocked = true;
          break;
        }
        if (ps.some((p) => ['ADVB', 'ADJS', 'PRED', 'PRTS'].includes(p.tag.POS ?? ''))) {
          hasMannerWord = true;
        } else if (tok.lower !== 'и' && tok.lower !== 'не' && tok.lower !== 'очень') {
          blocked = true;
          break;
        }
        k++;
      }
      if (blocked) return false;
    }

    return false;
  }

  // --- Direction B: «так же» → «также» ---
  if (t0.lower === 'так' && t1?.kind === 'word' && t1.lower === 'же') {
    const ctx = buildContext(tokens, i, i + 1);
    const prev = ctx.prev;
    const afterIdx = i + 2;

    // Hard guards: NEVER merge when separate «так же» is valid
    if (prev?.kind === 'word' && (prev.lower === 'не' || prev.lower === 'всё' || PRECISION_ADV_BEFORE_TAK.has(prev.lower))) {
      return false;
    }
    if (hasComparisonKakRight(tokens, afterIdx, ctx.sentEnd)) return false;

    // 1. «а так же» → «а также» (preserving existing fragment span 'а так же')
    if (prev?.kind === 'word' && prev.lower === 'а') {
      // Guard «не так, а так же ...» / «а так же и ...»
      const nextW = tokens[afterIdx];
      if (nextW?.kind === 'word' && (nextW.lower === 'и' || nextW.lower === 'точно')) return false;
      // Guard «не иначе, а так же» / «не так, а так же»
      const leftText = tokens.slice(ctx.sentStart, i - 1).map((t) => t.lower).join(' ');
      if (/\bне\s+(?:так|иначе)\b/.test(leftText)) return false;
      const orig = text.slice(prev.start, t1.end);
      pushIssue(
        `msc-local-syn-homophone-takzhe-${prev.start}`,
        'spelling',
        prev.start,
        t1.end,
        orig,
        [matchInitialCase(orig, 'а также')],
        'Союз «а также» в значении «и» пишется слитно.'
      );
      return true;
    }

    // 2. Paired conjunction «не только ..., но так же» / «не просто ..., но так же»
    if (prev?.kind === 'word' && prev.lower === 'но') {
      let hasNeTolko = false;
      for (let k = ctx.sentStart; k < i - 1; k++) {
        if (
          tokens[k].kind === 'word' &&
          tokens[k].lower === 'не' &&
          tokens[k + 1]?.kind === 'word' &&
          (tokens[k + 1].lower === 'только' || tokens[k + 1].lower === 'просто')
        ) {
          hasNeTolko = true;
          break;
        }
      }
      if (hasNeTolko) {
        const orig = text.slice(t0.start, t1.end);
        pushIssue(
          `msc-local-syn-homophone-takzhe-${t0.start}`,
          'spelling',
          t0.start,
          t1.end,
          orig,
          [matchInitialCase(orig, 'также')],
          'В союзе «не только ..., но также» слово «также» пишется слитно.'
        );
        return true;
      }
    }

    // 3. Sentence-initial «Так же» + impersonal/modal discourse predicate («Так же необходимо...», «Так же стоит отметить...»)
    if (ctx.isSentenceStart && tokens[afterIdx]?.kind === 'word' && TAKZHE_MODAL_NEXT.has(tokens[afterIdx].lower)) {
      const orig = text.slice(t0.start, t1.end);
      pushIssue(
        `msc-local-syn-homophone-takzhe-${t0.start}`,
        'spelling',
        t0.start,
        t1.end,
        orig,
        [matchInitialCase(orig, 'также')],
        'В значении «кроме того, ещё» союз «также» пишется слитно.'
      );
      return true;
    }

    // 4. Coordinated noun list: «X, Y и так же Z» (where Z is a noun/NP agreeing in case with Y, no verb/adverb)
    if (prev?.kind === 'word' && prev.lower === 'и' && i - 2 >= ctx.sentStart) {
      const prevNoun = tokens[i - 2];
      const nextTok = tokens[afterIdx];
      if (
        prevNoun.kind === 'word' &&
        nextTok?.kind === 'word' &&
        hasPOS(prevNoun, 'NOUN') &&
        hasPOS(nextTok, 'NOUN') &&
        !hasPOS(nextTok, 'ADVB') &&
        !hasPOS(nextTok, 'VERB') &&
        !hasPOS(nextTok, 'ADJS')
      ) {
        // Check that no finite verb follows right after nextTok in the same clause (so it's a noun list, not a manner adverb)
        const afterNext = tokens[afterIdx + 1];
        const endsPhrase = !afterNext || afterNext.kind === 'punct';
        const prevCases = new Set(standardParses(prevNoun).map((p) => normalizeCase(p.tag.CAse)).filter(Boolean));
        const sharesCase = standardParses(nextTok).some(
          (p) => p.tag.POS === 'NOUN' && prevCases.has(normalizeCase(p.tag.CAse))
        );
        if (endsPhrase && sharesCase) {
          const orig = text.slice(t0.start, t1.end);
          pushIssue(
            `msc-local-syn-homophone-takzhe-${t0.start}`,
            'spelling',
            t0.start,
            t1.end,
            orig,
            [matchInitialCase(orig, 'также')],
            'Присоединительный союз «также» (= и, к тому же) пишется слитно.'
          );
          return true;
        }
      }
    }
  }

  return false;
}

// ============================================================================
// PAIR 3: «зато» ↔ «за то»
// ============================================================================

const ZA_TO_RELATIVES = new Set([
  'что', 'чтобы', 'чего', 'чему', 'чем', 'чём', 'кто', 'кого', 'кому',
  'как', 'куда', 'откуда', 'где', 'какой', 'какая', 'какое', 'какие',
]);

// Parentheticals after «зато, что ...» ("Он опоздал, зато, что важно, предупредил")
const CHTO_PARENTHETICAL_WORDS = new Set([
  'интересно', 'важно', 'главное', 'характерно', 'удивительно', 'странно',
  'правда', 'особенно', 'приятно', 'любопытно', 'немаловажно', 'примечательно',
]);

// Predicates/verbs governing «за + accs»
const ZA_ACCS_GOVERNORS = new Set([
  'благодарить', 'поблагодарить', 'благодарный', 'благодарен', 'спасибо', 'признательный',
  'хвалить', 'похвалить', 'ругать', 'поругать', 'наказать', 'наказывать', 'платить',
  'заплатить', 'оплатить', 'расплатиться', 'отвечать', 'ответить', 'ответственный',
  'бороться', 'побороться', 'держаться', 'удержаться', 'взяться', 'браться', 'приняться',
  'ухватиться', 'схватиться', 'спрятаться', 'прятаться', 'зайти', 'заходить', 'уйти',
  'пойти', 'сходить', 'повернуть', 'свернуть', 'заглянуть', 'выглянуть', 'положить',
  'поставить', 'убрать', 'сесть', 'встать', 'смотреть', 'следить', 'наблюдать',
  'голосовать', 'проголосовать', 'выступать', 'выступить', 'переживать', 'болеть',
  'любить', 'полюбить', 'уважать', 'ценить', 'извиниться', 'извиняться', 'простить',
  'прощать', 'осудить', 'осуждать', 'критиковать', 'наградить', 'награждать', 'поощрить',
  'отдать', 'отдавать', 'купить', 'покупать', 'продать', 'продавать', 'выдать', 'принять',
  'считать', 'обидеться', 'обижаться', 'сердиться', 'рассердиться', 'злиться',
  'волноваться', 'стыдиться', 'краснеть', 'драться', 'спорить', 'ручаться', 'поручиться',
  'заступаться', 'заступиться', 'вступиться', 'виноватый', 'виновный', 'стыдно', 'обидно',
]);

function hasZatoRelativeRight(tokens: SynToken[], afterIdx: number, sentEnd: number): boolean {
  const t = tokens[afterIdx];
  if (!t) return false;
  // Direct ", что / чтобы / как ..."
  if (t.kind === 'punct' && t.text === ',' && tokens[afterIdx + 1]?.kind === 'word' && ZA_TO_RELATIVES.has(tokens[afterIdx + 1].lower)) {
    return true;
  }
  // Bare "за то что / чтобы" (even if comma is omitted)
  if (t.kind === 'word' && (t.lower === 'что' || t.lower === 'чтобы')) return true;
  // "за то хорошее, что ..." (substantivized neuter ADJF + ", что")
  if (
    t.kind === 'word' &&
    standardParses(t).some((p) => matchesCaseGenderSing(p, 'accs', ['neut'], ['ADJF', 'PRTF'])) &&
    tokens[afterIdx + 1]?.kind === 'punct' &&
    tokens[afterIdx + 1].text === ',' &&
    tokens[afterIdx + 2]?.kind === 'word' &&
    ZA_TO_RELATIVES.has(tokens[afterIdx + 2].lower) &&
    afterIdx + 2 <= sentEnd
  ) {
    return true;
  }
  return false;
}

function hasGovernorInSpan(tokens: SynToken[], from: number, to: number, govSet: Set<string>): boolean {
  const lemmas = spanLemmas(tokens, from, to);
  for (const l of lemmas) {
    if (govSet.has(l)) return true;
  }
  return false;
}

/**
 * Checks whether a neuter singular noun at `headIdx` has a matching neuter singular predicate
 * in the rest of the clause (e.g. «зато море было тёплым», «зато окно большое», «зато солнце вышло»).
 */
function hasNeuterSubjectPredicate(tokens: SynToken[], headIdx: number, clauseEnd: number): boolean {
  for (let k = headIdx + 1; k <= Math.min(clauseEnd, headIdx + 5); k++) {
    const tok = tokens[k];
    if (tok.kind !== 'word') break;
    const ps = standardParses(tok);
    // Neuter singular verb/short-adj/short-participle/full-adj predicate, or present/future 3sg verb, or adverb predicate ("рядом", "чистое")
    if (
      ps.some(
        (p) =>
          (p.tag.POS === 'VERB' &&
            ((p.tag.TEns === 'past' && p.tag.GNdr === 'neut' && p.tag.NMbr === 'sing') ||
              (p.tag.PErs === '3per' && p.tag.NMbr === 'sing'))) ||
          ((p.tag.POS === 'ADJS' || p.tag.POS === 'PRTS' || p.tag.POS === 'ADJF') &&
            p.tag.GNdr === 'neut' &&
            p.tag.NMbr === 'sing') ||
          p.tag.POS === 'PRED' ||
          p.tag.POS === 'ADVB'
      )
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether a clause after `headIdx` has a CLEARLY incompatible subject/predicate
 * proving the neuter noun at `headIdx` is NOT the clause subject (e.g., «Зато время он успел...», «Зато дерево спрятался кот»).
 */
function hasIncompatibleSubjectOrVerb(tokens: SynToken[], headIdx: number, clauseEnd: number): boolean {
  for (let k = headIdx + 1; k <= Math.min(clauseEnd, headIdx + 5); k++) {
    const tok = tokens[k];
    if (tok.kind !== 'word') break;
    if (NOM_PRONOUNS.has(tok.lower) && tok.lower !== 'оно') return true;
    const ps = standardParses(tok);
    if (
      ps.length > 0 &&
      ps.every(
        (p) =>
          p.tag.POS === 'VERB' &&
          ((p.tag.TEns === 'past' && (p.tag.GNdr === 'masc' || p.tag.GNdr === 'femn' || p.tag.NMbr === 'plur')) ||
            (p.tag.PErs === '1per' || p.tag.PErs === '2per' || p.tag.NMbr === 'plur'))
      )
    ) {
      return true;
    }
  }
  return false;
}

function checkZato(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): boolean {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];

  // --- Direction A: «за то» → «зато» ---
  if (t0.lower === 'за' && t1?.kind === 'word' && t1.lower === 'то') {
    const ctx = buildContext(tokens, i, i + 1);
    const afterIdx = i + 2;
    const next = tokens[afterIdx];
    if (!next || next.kind !== 'word') return false;

    // Must be at clause start, sentence start, or after ", но" / ", а"
    const afterCommaCoord =
      ctx.prev?.kind === 'word' &&
      (ctx.prev.lower === 'но' || ctx.prev.lower === 'а') &&
      (i - 2 < ctx.sentStart || (tokens[i - 2]?.kind === 'punct' && isClauseBreak(tokens[i - 2])));
    if (!ctx.isClauseStart && !ctx.isSentenceStart && !afterCommaCoord) return false;

    // Hard guards: NEVER merge when «за то» is preposition + pronoun
    if (next.lower === 'же' || next.lower === 'самое') return false;
    if (hasZatoRelativeRight(tokens, afterIdx, ctx.sentEnd)) return false;
    if (next.parses.length === 0) return false; // unknown word could be a neuter noun
    if (matchesDemonstrativeNP(tokens, afterIdx, 'accs', ['neut']).matched) return false;
    // Guard "за то и за другое" / "за то и это"
    if (next.lower === 'и' && tokens[afterIdx + 1]?.kind === 'word' && ['за', 'это', 'другое'].includes(tokens[afterIdx + 1].lower)) {
      return false;
    }
    // Guard substantivized neuter ADJF at sentence start ("За то хорошее, ...") — already caught if ", что" follows,
    // also guard bare neuter ADJF followed by non-end unless after comma with contrasting adj/predicate
    const nextOnlyNeutAdjf = standardParses(next).some((p) =>
      matchesCaseGenderSing(p, 'accs', ['neut'], ['ADJF', 'PRTF'])
    );
    if (nextOnlyNeutAdjf && ctx.isSentenceStart) return false;

    const orig = text.slice(t0.start, t1.end);
    pushIssue(
      `msc-local-syn-homophone-zato-${t0.start}`,
      'spelling',
      t0.start,
      t1.end,
      orig,
      [matchInitialCase(orig, 'зато')],
      'Союз «зато» (в значении «но, однако») пишется слитно.'
    );
    return true;
  }

  // --- Direction B: «зато» → «за то» ---
  if (t0.lower === 'зато') {
    const ctx = buildContext(tokens, i, i);
    const afterIdx = i + 1;
    const next = tokens[afterIdx];
    if (!next) return false;

    // 1. «зато же» / «зато самое» → «за то»
    if (next.kind === 'word' && (next.lower === 'же' || next.lower === 'самое')) {
      pushIssue(
        `msc-local-syn-homophone-zato-split-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [matchInitialCase(t0.text, 'за то')],
        'Предлог «за» с местоимением «то» пишется раздельно: «за то».'
      );
      return true;
    }

    // 2. «зато, что / чтобы / как / кто ...» mid-clause (NO comma before «зато»)
    if (!ctx.isClauseStart && !ctx.isSentenceStart && hasZatoRelativeRight(tokens, afterIdx, ctx.sentEnd)) {
      // Exclude parenthetical ", что важно," (never mid-clause without comma before зато, but double check)
      const relWord = next.kind === 'punct' ? tokens[afterIdx + 1] : next;
      const afterRel = next.kind === 'punct' ? tokens[afterIdx + 2] : tokens[afterIdx + 1];
      if (!(relWord?.lower === 'что' && afterRel?.kind === 'word' && CHTO_PARENTHETICAL_WORDS.has(afterRel.lower))) {
        pushIssue(
          `msc-local-syn-homophone-zato-split-${t0.start}`,
          'spelling',
          t0.start,
          t0.end,
          t0.text,
          [matchInitialCase(t0.text, 'за то')],
          'Предлог «за» с указательным местоимением «то» пишется раздельно: «за то».'
        );
        return true;
      }
    }

    // 3. «зато» + neuter singular accusative NP
    const np = matchesDemonstrativeNP(tokens, afterIdx, 'accs', ['neut']);
    if (np.matched) {
      // 3a. Mid-clause (no comma before «зато»): «Он спрятался зато дерево», «Он заплатил зато пальто»
      if (!ctx.isClauseStart && !ctx.isSentenceStart) {
        const hasGovLeft = hasGovernorInSpan(tokens, ctx.clauseStart, i - 1, ZA_ACCS_GOVERNORS);
        if (hasGovLeft || !hasNeuterSubjectPredicate(tokens, np.headIdx, ctx.clauseEnd)) {
          pushIssue(
            `msc-local-syn-homophone-zato-split-${t0.start}`,
            'spelling',
            t0.start,
            t0.end,
            t0.text,
            [matchInitialCase(t0.text, 'за то')],
            'Предлог «за» с указательным местоимением «то» перед существительным пишется раздельно: «за то».'
          );
          return true;
        }
      }
      // 3b. Sentence/clause start («Зато время он успел...», «Зато дерево спрятался кот»)
      // Only split when the neuter noun clearly CANNOT be the clause subject!
      if (
        (ctx.isSentenceStart || ctx.isClauseStart) &&
        hasIncompatibleSubjectOrVerb(tokens, np.headIdx, ctx.clauseEnd) &&
        !hasNeuterSubjectPredicate(tokens, np.headIdx, ctx.clauseEnd)
      ) {
        pushIssue(
          `msc-local-syn-homophone-zato-split-${t0.start}`,
          'spelling',
          t0.start,
          t0.end,
          t0.text,
          [matchInitialCase(t0.text, 'за то')],
          'Предлог «за» с указательным местоимением «то» перед существительным пишется раздельно: «за то».'
        );
        return true;
      }
    }
  }

  return false;
}

// ============================================================================
// PAIR 4: «причём» / «причем» ↔ «при чём» / «при чем»
// ============================================================================

const PRICHEM_Q_LEFT_LEMMAS = new Set([
  'понимать', 'понять', 'знать', 'сказать', 'спросить', 'объяснить', 'объяснять',
  'узнать', 'выяснить', 'уточнить', 'интересно', 'непонятно', 'неясно', 'вопрос',
]);

function checkPrichem(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): boolean {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];

  // --- Direction A: «причём» / «причем» → «при чём» ---
  if (t0.lower === 'причём' || t0.lower === 'причем') {
    const ctx = buildContext(tokens, i, i);
    const prev = ctx.prev;

    // 1. «ни причём» / «не причём» → «при чём»
    if (prev?.kind === 'word' && (prev.lower === 'ни' || prev.lower === 'не')) {
      pushIssue(
        `msc-local-syn-homophone-prichem-split-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [matchInitialCase(t0.text, 'при чём')],
        'В сочетании «ни при чём» предлог «при» с местоимением «чём» пишется раздельно.'
      );
      return true;
    }

    // 2. End of interrogative clause («А я причём?», «Он тут причем?»)
    // Conjunction «причём» can NEVER end a clause before «?».
    const atClauseEnd = i === ctx.clauseEnd;
    if (atClauseEnd && ctx.sentEndPunct === '?') {
      pushIssue(
        `msc-local-syn-homophone-prichem-split-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [matchInitialCase(t0.text, 'при чём')],
        'В вопросе предлог «при» с местоимением «чём» пишется раздельно: «при чём».'
      );
      return true;
    }

    // 3. «причём (же/вообще/тогда)? (тут|здесь) + NP» in a direct question or after a question/confusion predicate
    // Strictly guard against affirmative «..., причём здесь использованы новые шрифты.» (contains a predicate!)
    let tutZdesIdx = -1;
    for (let k = i + 1; k <= Math.min(ctx.clauseEnd, i + 3); k++) {
      if (tokens[k].kind !== 'word') break;
      if (tokens[k].lower === 'тут' || tokens[k].lower === 'здесь') {
        tutZdesIdx = k;
        break;
      }
      if (!['же', 'вообще', 'тогда', 'уж', 'собственно'].includes(tokens[k].lower)) break;
    }
    if (tutZdesIdx !== -1) {
      let hasRightPredicate = false;
      for (let k = tutZdesIdx + 1; k <= ctx.clauseEnd; k++) {
        if (tokens[k].kind === 'word' && isPredicateToken(tokens[k])) {
          hasRightPredicate = true;
          break;
        }
      }
      // Exclude "тут же" (= immediately)
      const isTutZhe =
        tokens[tutZdesIdx].lower === 'тут' &&
        tokens[tutZdesIdx + 1]?.kind === 'word' &&
        tokens[tutZdesIdx + 1].lower === 'же';

      if (!isTutZhe && !hasRightPredicate) {
        const isDirectQ = ctx.sentEndPunct === '?';
        const leftBounds = getLeftClauseBounds(tokens, i, ctx.sentStart);
        const isIndirectQ =
          Boolean(leftBounds) &&
          hasGovernorInSpan(tokens, leftBounds![0], leftBounds![1], PRICHEM_Q_LEFT_LEMMAS);
        if (isDirectQ || isIndirectQ) {
          pushIssue(
            `msc-local-syn-homophone-prichem-split-${t0.start}`,
            'spelling',
            t0.start,
            t0.end,
            t0.text,
            [matchInitialCase(t0.text, 'при чём')],
            'В вопросительной конструкции «при чём тут/здесь» предлог «при» с местоимением «чём» пишется раздельно.'
          );
          return true;
        }
      }
    }

    return false;
  }

  // --- Direction B: «при чём» / «при чем» → «причём» ---
  if (t0.lower === 'при' && t1?.kind === 'word' && (t1.lower === 'чём' || t1.lower === 'чем')) {
    const ctx = buildContext(tokens, i, i + 1);
    const prev = ctx.prev;
    const afterIdx = i + 2;
    const next = tokens[afterIdx];

    // Hard guards: NEVER merge when separate «при чём» is valid
    if (!next || next.kind !== 'word') return false;
    if (prev?.kind === 'word' && (prev.lower === 'ни' || prev.lower === 'не')) return false;
    if (ctx.sentEndPunct === '?') return false;
    if (prev?.kind === 'word' && hasGovernorInSpan(tokens, ctx.clauseStart, i - 1, new Set(['остаться', 'оставаться', 'оказаться']))) {
      return false;
    }

    // Must start a clause / sentence (or follow «и»)
    const afterCoord =
      prev?.kind === 'word' &&
      (prev.lower === 'и' || prev.lower === 'а' || prev.lower === 'но') &&
      (i - 1 === ctx.clauseStart || (tokens[i - 2]?.kind === 'punct' && isClauseBreak(tokens[i - 2])));
    if (!ctx.isClauseStart && !ctx.isSentenceStart && !afterCoord) return false;

    // Guard against indirect question «Не понимаю, при чём тут я.»
    const leftBounds = getLeftClauseBounds(tokens, i, ctx.sentStart);
    const isQuestionLeft =
      Boolean(leftBounds) &&
      hasGovernorInSpan(tokens, leftBounds![0], leftBounds![1], PRICHEM_Q_LEFT_LEMMAS);

    // Guard «при чём тут/здесь ...» unless clearly «тут же + verb» or affirmative clause with predicate and non-question left
    let hasTutZdes = false;
    for (let k = afterIdx; k <= Math.min(ctx.clauseEnd, afterIdx + 2); k++) {
      if (tokens[k].kind !== 'word') break;
      if (tokens[k].lower === 'тут' || tokens[k].lower === 'здесь') {
        hasTutZdes = true;
        break;
      }
    }
    if (hasTutZdes) {
      if (isQuestionLeft) return false;
      let hasPred = false;
      for (let k = afterIdx; k <= ctx.clauseEnd; k++) {
        if (tokens[k].kind === 'word' && isPredicateToken(tokens[k])) {
          hasPred = true;
          break;
        }
      }
      if (!hasPred) return false;
    } else if (isQuestionLeft) {
      // Even without тут/здесь, skip right after «не понимаю, при чём ...» if ambiguous
      return false;
    }

    const orig = text.slice(t0.start, t1.end);
    pushIssue(
      `msc-local-syn-homophone-prichem-${t0.start}`,
      'spelling',
      t0.start,
      t1.end,
      orig,
      [matchInitialCase(orig, 'причём')],
      'Присоединительный союз «причём» (= к тому же, вдобавок) пишется слитно.'
    );
    return true;
  }

  return false;
}

// ============================================================================
// PAIR 5: «притом» ↔ «при том»
// ============================================================================

const PRI_LOCT_GOVERNORS = new Set([
  'остаться', 'оставаться', 'присутствовать', 'состоять', 'находиться',
]);

function checkPritom(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): boolean {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];

  // --- Direction A: «притом» → «при том» ---
  if (t0.lower === 'притом') {
    const ctx = buildContext(tokens, i, i);
    const afterIdx = i + 1;
    const next = tokens[afterIdx];
    if (!next) return false;

    // NEVER touch variant «притом что» / «притом, что»
    if (next.kind === 'word' && next.lower === 'что') return false;
    if (next.kind === 'punct' && next.text === ',' && tokens[afterIdx + 1]?.lower === 'что') {
      // Only split after explicit «остался притом, что...» without comma before «притом»
      if (!ctx.isClauseStart && !ctx.isSentenceStart && hasGovernorInSpan(tokens, ctx.clauseStart, i - 1, PRI_LOCT_GOVERNORS)) {
        pushIssue(
          `msc-local-syn-homophone-pritom-split-${t0.start}`,
          'spelling',
          t0.start,
          t0.end,
          t0.text,
          [matchInitialCase(t0.text, 'при том')],
          'Предлог «при» с местоимением «том» пишется раздельно: «при том».'
        );
        return true;
      }
      return false;
    }

    // 1. «притом самом» or governed «остался притом же» → «при том»
    if (
      next.kind === 'word' &&
      (next.lower === 'самом' ||
        (next.lower === 'же' &&
          !ctx.isClauseStart &&
          !ctx.isSentenceStart &&
          hasGovernorInSpan(tokens, ctx.clauseStart, i - 1, PRI_LOCT_GOVERNORS)))
    ) {
      pushIssue(
        `msc-local-syn-homophone-pritom-split-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [matchInitialCase(t0.text, 'при том')],
        'Предлог «при» с местоимением «том» пишется раздельно: «при том».'
      );
      return true;
    }

    // 2. «притом» + agreeing masculine/neuter prepositional NP («притом условии», «притом сильном ветре», «притом же мнении»)
    // Requires `pureCase` (head noun OR agreeing modifier has ONLY `loct`, protecting «притом времени не было» & «притом море было спокойным»!)
    // OR mid-clause after a «при + loct» governor («остался притом мнении»).
    const np = matchesDemonstrativeNP(tokens, afterIdx, 'loct', ['masc', 'neut']);
    if (np.matched) {
      const hasGovLeft =
        !ctx.isClauseStart &&
        !ctx.isSentenceStart &&
        hasGovernorInSpan(tokens, ctx.clauseStart, i - 1, PRI_LOCT_GOVERNORS);
      if (np.pureCase || hasGovLeft) {
        pushIssue(
          `msc-local-syn-homophone-pritom-split-${t0.start}`,
          'spelling',
          t0.start,
          t0.end,
          t0.text,
          [matchInitialCase(t0.text, 'при том')],
          'Предлог «при» с указательным местоимением «том» перед существительным пишется раздельно: «при том».'
        );
        return true;
      }
    }

    return false;
  }

  // --- Direction B: «при том» → «притом» ---
  if (t0.lower === 'при' && t1?.kind === 'word' && t1.lower === 'том') {
    const ctx = buildContext(tokens, i, i + 1);
    const prev = ctx.prev;
    const afterIdx = i + 2;
    const next = tokens[afterIdx];
    if (!next || next.kind !== 'word') return false;

    // Hard guards: NEVER touch variant «при том что» / «при том, что» or demonstrative «при том же / самом»
    if (next.lower === 'что' || next.lower === 'же' || next.lower === 'самом') return false;
    if (next.parses.length === 0) return false;
    if (matchesDemonstrativeNP(tokens, afterIdx, 'loct', ['masc', 'neut']).matched) return false;
    // Also skip if immediate next word has ANY masculine/neuter singular loct reading (substantivized adj/pronoun)
    if (
      standardParses(next).some((p) =>
        matchesCaseGenderSing(p, 'loct', ['masc', 'neut'], ['NOUN', 'ADJF', 'PRTF', 'NPRO', 'NUMR'])
      )
    ) {
      return false;
    }

    // Must start a clause / sentence or follow coordinating conjunction («и при том», «а при том», «но при том»)
    const afterCoord =
      prev?.kind === 'word' &&
      (prev.lower === 'и' || prev.lower === 'а' || prev.lower === 'но');
    if (!ctx.isClauseStart && !ctx.isSentenceStart && !afterCoord) return false;

    // Guard against mid-clause «при + loct» governor without comma
    if (!ctx.isClauseStart && !ctx.isSentenceStart && !afterCoord && hasGovernorInSpan(tokens, ctx.clauseStart, i - 1, PRI_LOCT_GOVERNORS)) {
      return false;
    }

    // Positive check: next word clearly starts an additive/conjoining continuation that cannot be governed by «при том»
    const nextPs = standardParses(next);
    const isClearAdditiveNext =
      next.lower === 'не' ||
      next.lower === 'ни' ||
      NOM_PRONOUNS.has(next.lower) ||
      next.lower === 'все' ||
      next.lower === 'всё' ||
      next.lower === 'это' ||
      nextPs.some((p) =>
        ['ADVB', 'VERB', 'INFN', 'ADJS', 'PRTS', 'PRED', 'PREP', 'CONJ', 'PRCL'].includes(p.tag.POS ?? '')
      ) ||
      nextPs.some((p) => p.tag.POS === 'ADJF' && normalizeCase(p.tag.CAse) !== 'loct') ||
      nextPs.some((p) => p.tag.POS === 'NOUN' && normalizeCase(p.tag.CAse) === 'nomn');

    if (isClearAdditiveNext) {
      const orig = text.slice(t0.start, t1.end);
      pushIssue(
        `msc-local-syn-homophone-pritom-${t0.start}`,
        'spelling',
        t0.start,
        t1.end,
        orig,
        [matchInitialCase(orig, 'притом')],
        'Присоединительный союз «притом» (= к тому же, вдобавок) пишется слитно.'
      );
      return true;
    }
  }

  return false;
}

// ============================================================================
// PAIR 6: «оттого» ↔ «от того»
// ============================================================================

// Non-«что» relative/interrogative words that NEVER combine with causal «оттого» (only «от того, ...»)
const OT_TOGO_NON_CHTO_RELATIVES = new Set([
  'кто', 'кого', 'кому', 'кем', 'ком', 'как', 'где', 'куда', 'откуда', 'когда',
  'какой', 'какая', 'какое', 'какие', 'какого', 'какому', 'каким', 'каком', 'какую',
  'чей', 'чья', 'чьё', 'чье', 'чьи', 'сколько', 'насколько', 'почему', 'зачем',
]);

// Strict object/source governors of «от + gent» (NEVER causal «оттого, что» — always «от того, что»)
const STRICT_OT_GENT_GOVERNORS = new Set([
  'зависеть', 'зависимость', 'зависимый', 'независимо', 'независимый',
  'отличаться', 'отличать', 'отличие', 'отличный',
  'отказаться', 'отказываться', 'отказ',
  'отречься', 'отрекаться', 'избавиться', 'избавляться',
  'освободиться', 'освобождаться', 'отвыкнуть', 'отвыкать',
  'отвлечься', 'отвлекаться', 'отступить', 'отступать',
  'отклониться', 'отклоняться', 'отделиться', 'отделяться', 'отделить', 'отделять',
  'отвернуться', 'отворачиваться', 'отмахнуться', 'отмахиваться',
  'отгородиться', 'отгораживаться', 'отрешиться', 'отрешаться',
  'оторваться', 'отрываться', 'оторвать', 'отстать', 'отставать',
  'защитить', 'защититься', 'защищаться', 'защита',
  'спасти', 'спастись', 'спасаться', 'уберечь', 'уберечься',
  'скрыть', 'скрыться', 'скрываться', 'спрятать', 'спрятаться', 'прятаться',
  'уйти', 'уходить', 'отойти', 'отходить', 'отъехать', 'отбежать', 'отплыть',
  'далёкий', 'далекий', 'далеко', 'недалеко', 'вдали', 'близко',
  'ключ', 'лекарство', 'средство', 'след', 'тень', 'привет', 'письмо', 'звонок', 'ответ',
]);

// Broader set of predicates that CAN take «от + gent» (used as a guard against falsely merging «от того, что» → «оттого, что»)
const GUARD_OT_GENT_GOVERNORS = new Set([
  ...STRICT_OT_GENT_GOVERNORS,
  'устать', 'уставать', 'усталость', 'пострадать', 'страдать', 'болеть',
  'погибнуть', 'умереть', 'отдохнуть', 'оправиться', 'вылечиться', 'очистить',
  'получить', 'получать', 'узнать', 'узнавать', 'услышать', 'слышать',
  'ждать', 'ожидать', 'требовать', 'взять', 'брать', 'принять', 'произойти', 'исходить',
  'восторг', 'восторгаться', 'впечатление', 'ощущение', 'польза', 'вред',
  'бежать', 'убежать', 'уехать', 'улететь', 'отдалиться', 'удаляться',
  'слева', 'справа', 'рядом', 'направо', 'налево', 'сторона', 'помощь', 'поддержка', 'подарок',
]);

// Negative / quantitative predicates in a right clause that legitimately take a bare genitive noun
// (protects «Было темно, оттого дома не было видно», «Он устал, оттого времени не хватило»)
const GENITIVE_TAKING_PREDICATES = new Set([
  'нет', 'не', 'меньше', 'больше', 'много', 'мало', 'достаточно', 'недостаточно',
  'немало', 'хватило', 'хватает', 'осталось', 'остаётся', 'остается', 'видно', 'слышно',
]);

function hasGenitivePredicateRight(tokens: SynToken[], fromIdx: number, clauseEnd: number): boolean {
  for (let k = fromIdx; k <= Math.min(clauseEnd, fromIdx + 5); k++) {
    const t = tokens[k];
    if (t.kind !== 'word') break;
    if (GENITIVE_TAKING_PREDICATES.has(t.lower)) return true;
  }
  return false;
}

function hasLiClauseAfterComma(tokens: SynToken[], afterCommaIdx: number, sentEnd: number): boolean {
  for (let k = afterCommaIdx; k <= Math.min(sentEnd, afterCommaIdx + 4); k++) {
    const t = tokens[k];
    if (t.kind !== 'word') break;
    if (t.lower === 'ли') return true;
  }
  return false;
}

/**
 * Finds the main clause that follows a sentence-initial subordinate «Оттого, что ..., <main clause>».
 */
function findFollowingMainClauseBounds(tokens: SynToken[], subClauseStart: number, sentEnd: number): [number, number] | null {
  let k = subClauseStart;
  while (k <= sentEnd) {
    if (tokens[k].kind === 'punct' && tokens[k].text === ',') {
      if (k + 1 <= sentEnd) return [k + 1, sentEnd];
      return null;
    }
    k++;
  }
  return null;
}

function checkOttogo(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): boolean {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];

  // --- Direction A: «оттого» → «от того» ---
  if (t0.lower === 'оттого') {
    const ctx = buildContext(tokens, i, i);
    const afterIdx = i + 1;
    const next = tokens[afterIdx];
    if (!next) return false;

    // 1. «оттого самого» → «от того самого»
    if (next.kind === 'word' && next.lower === 'самого') {
      pushIssue(
        `msc-local-syn-homophone-ottogo-split-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [matchInitialCase(t0.text, 'от того')],
        'Предлог «от» с указательным местоимением «того» пишется раздельно: «от того самого».'
      );
      return true;
    }

    // 2. «оттого, кто / как / где / когда / какой / сколько / насколько ...» or «оттого, ... ли ...»
    // Causal «оттого» ONLY combines with «что», NEVER with other relative/interrogative words or «ли»!
    if (next.kind === 'punct' && next.text === ',' && tokens[afterIdx + 1]?.kind === 'word') {
      const relWord = tokens[afterIdx + 1];
      if (
        OT_TOGO_NON_CHTO_RELATIVES.has(relWord.lower) ||
        hasLiClauseAfterComma(tokens, afterIdx + 1, ctx.sentEnd)
      ) {
        pushIssue(
          `msc-local-syn-homophone-ottogo-split-${t0.start}`,
          'spelling',
          t0.start,
          t0.end,
          t0.text,
          [matchInitialCase(t0.text, 'от того')],
          'Перед придаточным предложением с предложным управлением пишется раздельно: «от того».'
        );
        return true;
      }

      // 3. «оттого, что» governed by a strict «от + gent» predicate («зависит оттого, что», «отказался оттого, что»,
      //    or initial «Оттого, что скажет жюри, зависит победа»)
      if (relWord.lower === 'что') {
        const leftStrictGov =
          !ctx.isSentenceStart && hasGovernorInSpan(tokens, ctx.clauseStart, i - 1, STRICT_OT_GENT_GOVERNORS);
        let rightMainStrictGov = false;
        if (ctx.isSentenceStart) {
          const mainBounds = findFollowingMainClauseBounds(tokens, afterIdx + 2, ctx.sentEnd);
          if (mainBounds) {
            rightMainStrictGov = hasGovernorInSpan(tokens, mainBounds[0], mainBounds[1], STRICT_OT_GENT_GOVERNORS);
          }
        }
        if (leftStrictGov || rightMainStrictGov) {
          pushIssue(
            `msc-local-syn-homophone-ottogo-split-${t0.start}`,
            'spelling',
            t0.start,
            t0.end,
            t0.text,
            [matchInitialCase(t0.text, 'от того')],
            'При глагольном или именном управлении предлог «от» с местоимением «того» пишется раздельно: «от того».'
          );
          return true;
        }
      }
    }

    // 4. «оттого» + masculine/neuter genitive NP («оттого дома», «оттого старого дерева», «оттого же автора»)
    const np = matchesDemonstrativeNP(tokens, afterIdx, 'gent', ['masc', 'neut']);
    if (np.matched) {
      // Protect «Было темно, оттого дома не было видно» / «Оттого дома стало тихо» / «Он устал, оттого времени не хватило»
      const nextIsAdvbHomograph = !np.hasModifier && hasPOS(next, 'ADVB');
      if (nextIsAdvbHomograph && (ctx.isClauseStart || ctx.isSentenceStart)) {
        return false;
      }
      if ((ctx.isClauseStart || ctx.isSentenceStart) && hasGenitivePredicateRight(tokens, np.headIdx + 1, ctx.clauseEnd)) {
        return false;
      }
      const hasGovLeft =
        !ctx.isClauseStart &&
        !ctx.isSentenceStart &&
        hasGovernorInSpan(tokens, ctx.clauseStart, i - 1, GUARD_OT_GENT_GOVERNORS);
      const hasRightMainStructure =
        (ctx.isSentenceStart || ctx.isClauseStart) &&
        (np.hasModifier ||
          np.headIdx + 1 <= ctx.clauseEnd &&
            (tokens[np.headIdx + 1]?.lower === 'до' ||
              hasGovernorInSpan(tokens, np.headIdx + 1, ctx.clauseEnd, GUARD_OT_GENT_GOVERNORS) ||
              hasPredicateInSpan(tokens, np.headIdx + 1, ctx.clauseEnd)));

      if (hasGovLeft || hasRightMainStructure) {
        pushIssue(
          `msc-local-syn-homophone-ottogo-split-${t0.start}`,
          'spelling',
          t0.start,
          t0.end,
          t0.text,
          [matchInitialCase(t0.text, 'от того')],
          'Предлог «от» с указательным местоимением «того» перед существительным пишется раздельно: «от того».'
        );
        return true;
      }
    }

    return false;
  }

  // --- Direction B: «от того» → «оттого» ---
  if (t0.lower === 'от' && t1?.kind === 'word' && t1.lower === 'того') {
    const ctx = buildContext(tokens, i, i + 1);
    const afterIdx = i + 2;
    const next = tokens[afterIdx];
    if (!next) return false;

    // Hard guards: NEVER merge before NP, «же/самого», or non-«что» relatives
    if (next.kind === 'word' && (next.lower === 'же' || next.lower === 'самого')) return false;
    if (next.kind === 'word' && matchesDemonstrativeNP(tokens, afterIdx, 'gent', ['masc', 'neut']).matched) {
      return false;
    }

    // 1. Bare «от того что» (without comma) when NOT governed by «от + gent»
    if (next.kind === 'word' && next.lower === 'что') {
      if (hasGovernorInSpan(tokens, ctx.clauseStart, i - 1, GUARD_OT_GENT_GOVERNORS)) return false;
      if (ctx.isSentenceStart) {
        const mainBounds = findFollowingMainClauseBounds(tokens, afterIdx + 1, ctx.sentEnd);
        if (mainBounds && hasGovernorInSpan(tokens, mainBounds[0], mainBounds[1], GUARD_OT_GENT_GOVERNORS)) {
          return false;
        }
      }
      const orig = text.slice(t0.start, t1.end);
      pushIssue(
        `msc-local-syn-homophone-ottogo-${t0.start}`,
        'spelling',
        t0.start,
        t1.end,
        orig,
        [matchInitialCase(orig, 'оттого')],
        'Причинный союз «оттого что» (= потому что) пишется слитно.'
      );
      return true;
    }

    // 2. «от того, что» (with comma) in a clearly causal construction (= «потому, что»)
    if (
      next.kind === 'punct' &&
      next.text === ',' &&
      tokens[afterIdx + 1]?.kind === 'word' &&
      tokens[afterIdx + 1].lower === 'что'
    ) {
      // Guard: NO «от + gent» governor in the main clause (either left or following main clause)
      if (!ctx.isSentenceStart && hasGovernorInSpan(tokens, ctx.clauseStart, i - 1, GUARD_OT_GENT_GOVERNORS)) {
        return false;
      }
      if (ctx.isSentenceStart) {
        const mainBounds = findFollowingMainClauseBounds(tokens, afterIdx + 2, ctx.sentEnd);
        if (!mainBounds) return false;
        if (hasGovernorInSpan(tokens, mainBounds[0], mainBounds[1], GUARD_OT_GENT_GOVERNORS)) {
          return false;
        }
      }

      // Guard: inside the «что» clause, «что» must be a conjunction, NOT an object/subject relative pronoun!
      const subStart = afterIdx + 2;
      let subEnd = subStart;
      while (subEnd < ctx.sentEnd && !isClauseBreak(tokens[subEnd + 1])) subEnd++;
      if (subStart > subEnd) return false;

      // Find main verb of the «что» clause
      let subVerbIdx = -1;
      for (let k = subStart; k <= subEnd; k++) {
        if (tokens[k].kind === 'word' && isPredicateToken(tokens[k])) {
          subVerbIdx = k;
          break;
        }
      }
      if (subVerbIdx === -1) return false;
      const subVerb = tokens[subVerbIdx];
      const subTransitive = standardParses(subVerb).some(isTransitiveReading);
      const subHasObj = hasOvertAccusativeObject(tokens, subStart, subEnd);
      const subHasSubj = hasOvertNominativeSubject(tokens, subStart, subEnd);
      // If the verb is transitive and has NO overt accusative object, «что» is a relative pronoun («от того, что он услышал»)!
      if (subTransitive && !subHasObj) return false;
      // If no overt subject and verb is a neuter singular past event («от того, что случилось»), «что» may be subject!
      if (!subHasSubj && NEUTER_EVENT_VERBS.has(subVerb.lower)) return false;

      const orig = text.slice(t0.start, t1.end);
      pushIssue(
        `msc-local-syn-homophone-ottogo-${t0.start}`,
        'spelling',
        t0.start,
        t1.end,
        orig,
        [matchInitialCase(orig, 'оттого')],
        'В причинном значении (= потому, что) союз «оттого, что» пишется слитно.'
      );
      return true;
    }

    // 3. Consequence adverb «от того (и / он / мне / стало ...)» at clause/sentence start
    // Guarded against inverted object «От того он отказался» / «От того всё зависит»!
    const afterCoord =
      ctx.prev?.kind === 'word' && (ctx.prev.lower === 'и' || ctx.prev.lower === 'а' || ctx.prev.lower === 'но');
    if (ctx.isClauseStart || ctx.isSentenceStart || afterCoord) {
      if (next.kind === 'punct') return false;
      if (next.parses.length === 0) return false;
      // Guard «от того и от другого» / «от того и этого»
      if (
        next.lower === 'и' &&
        tokens[afterIdx + 1]?.kind === 'word' &&
        ['от', 'другого', 'этого', 'сего'].includes(tokens[afterIdx + 1].lower)
      ) {
        return false;
      }
      // Inversion guard: if the SAME clause contains a strict «от + gent» governor («От того он отказался», «От того всё зависит»), DO NOT merge!
      if (hasGovernorInSpan(tokens, afterIdx, ctx.clauseEnd, STRICT_OT_GENT_GOVERNORS)) {
        return false;
      }
      // Require clear consequence continuation: particle «и» + predicate, OR pronoun/impersonal + predicate
      const isConsequenceI =
        next.lower === 'и' && hasPredicateInSpan(tokens, afterIdx + 1, ctx.clauseEnd);
      const isConsequenceClause =
        (NOM_PRONOUNS.has(next.lower) ||
          DATIVE_PRONOUNS.has(next.lower) ||
          next.lower === 'всё' ||
          next.lower === 'все' ||
          next.lower === 'тут' ||
          next.lower === 'там' ||
          next.lower === 'здесь' ||
          next.lower === 'так' ||
          isPredicateToken(next)) &&
        hasPredicateInSpan(tokens, afterIdx, ctx.clauseEnd);

      if (isConsequenceI || isConsequenceClause) {
        const orig = text.slice(t0.start, t1.end);
        pushIssue(
          `msc-local-syn-homophone-ottogo-${t0.start}`,
          'spelling',
          t0.start,
          t1.end,
          orig,
          [matchInitialCase(orig, 'оттого')],
          'Причинное наречие «оттого» (= поэтому, по этой причине) пишется слитно.'
        );
        return true;
      }
    }
  }

  return false;
}

function hasPredicateInSpan(tokens: SynToken[], from: number, to: number): boolean {
  for (let k = Math.max(0, from); k <= Math.min(tokens.length - 1, to); k++) {
    if (tokens[k].kind === 'word' && isPredicateToken(tokens[k])) return true;
  }
  return false;
}

/**
 * Unified morphological and syntactic context analyzer for Russian homonymous conjunctions
 * and preposition/pronoun/particle combinations:
 * «чтобы/что бы», «также/так же», «зато/за то», «причём/при чём», «притом/при том», «оттого/от того».
 */
export function checkHomophoneConjunctions(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): boolean {
  const lower = tokens[i].lower;
  if (lower === 'что' || lower === 'чтобы') {
    return checkChtoby(tokens, i, text, pushIssue);
  }
  if (lower === 'так' || lower === 'также') {
    return checkTakzhe(tokens, i, text, pushIssue);
  }
  if (lower === 'за' || lower === 'зато') {
    return checkZato(tokens, i, text, pushIssue);
  }
  if (lower === 'причём' || lower === 'причем') {
    return checkPrichem(tokens, i, text, pushIssue);
  }
  if (lower === 'притом') {
    return checkPritom(tokens, i, text, pushIssue);
  }
  if (lower === 'при') {
    const nextLower = tokens[i + 1]?.lower;
    if (nextLower === 'чём' || nextLower === 'чем') {
      return checkPrichem(tokens, i, text, pushIssue);
    }
    if (nextLower === 'том') {
      return checkPritom(tokens, i, text, pushIssue);
    }
    return false;
  }
  if (lower === 'от' || lower === 'оттого') {
    return checkOttogo(tokens, i, text, pushIssue);
  }
  return false;
}
