import type { MorphParse, RussianMorphAnalyzer } from '../russianMorphAnalyzer';
import {
  anyPairAgrees,
  isMidSentenceCapitalized,
  matchInitialCase,
  normalizeCase,
  PREP_ALLOWED_CASES,
  type PushSyntaxIssue,
  type RussianSyntaxOptions,
  type SynToken,
} from './syntaxHelpers';

// Words that are ALWAYS fused with «не-» (cannot exist independently or lexicalized with «не-»)
export const INSEPARABLE_NE_STEMS = [
  'необход', 'независ', 'нелеп', 'небреж', 'ненаст', 'неизбеж', 'невозм', 'недост',
  'недоум', 'негодов', 'ненавид', 'невзлюб', 'нездоров', 'недооцен', 'недосып',
  'непремен', 'непосред', 'немедлен', 'непрерыв', 'невероят', 'необыч', 'неотъемл',
  'неповтор', 'несомнен', 'неустан', 'нещад', 'неуклюж', 'неряш', 'невежд', 'недосказ',
  'негод', 'непогод', 'невзгод', 'неуряд', 'неустой', 'неполад', 'недочёт', 'недочет',
  'недоразум', 'недомоган', 'недосмотр', 'недобор', 'недострой', 'неуклон', 'неумолим',
  'нестерпим', 'невыносим', 'невесом', 'неуязвим', 'непобедим', 'непримирим', 'непромокаем',
  'неподражаем', 'невозмутим', 'неприкасаем', 'необитаем', 'неугасим', 'незаменим',
  'неприкоснов', 'непревзойд', 'незабвен', 'необыкновен', 'недостой', 'неспособ',
  'неожидан', 'негадан', 'неждан', 'нечаян', 'невидан', 'неслыхан', 'неотлож', 'непредвид',
];

export function isInseparableNeWord(wordLower: string): boolean {
  return INSEPARABLE_NE_STEMS.some((stem) => wordLower.startsWith(stem));
}

// Negative intensifiers that always force separate «не»
const SIMPLE_INTENSIFIERS = new Set(['далеко', 'вовсе', 'отнюдь']);

const NEG_NI_LEMMAS = new Set([
  'никто', 'ничто', 'никакой', 'ничей', 'никогда', 'нигде', 'никуда', 'ниоткуда',
  'никак', 'ничуть', 'нисколько', 'нисколечко', 'нимало', 'ничуточку', 'нипочём', 'нипочем',
]);

// Clause starters after «, а» that indicate a new clause rather than an antonymic contrast
const CONTRAST_CLAUSE_STARTERS = new Set([
  'не', 'я', 'мы', 'ты', 'вы', 'он', 'она', 'оно', 'они', 'это', 'там', 'тут', 'здесь',
  'потом', 'сейчас', 'вдруг', 'рядом', 'уже', 'ещё', 'еще', 'даже', 'ведь', 'потому',
  'поэтому', 'зато', 'просто', 'только', 'всё', 'все', 'так', 'вот', 'затем', 'после',
  'внутри', 'снаружи', 'вокруг', 'сверху', 'снизу', 'вкус', 'цена', 'вид', 'цвет', 'срок',
  'если', 'когда', 'хотя', 'чтобы', 'пока', 'что', 'где', 'куда', 'как', 'кто',
]);

// Degree adverbs do NOT trigger separation of «не» with full participles (Розенталь § 57)
const DEGREE_ADVERBS = new Set([
  'очень', 'весьма', 'крайне', 'совершенно', 'абсолютно', 'почти', 'слишком', 'предельно',
  'чрезвычайно', 'удивительно', 'необычайно', 'исключительно', 'достаточно', 'вполне',
  'довольно', 'совсем', 'более', 'менее', 'наиболее', 'наименее', 'столь', 'так',
  'настолько', 'максимально', 'минимально', 'отчасти', 'слегка', 'немного', 'чуть',
  'абсолютнейше', 'глубоко', 'сильно', 'слабо', 'крайне', 'чрезмерно',
]);

// Genuine circumstantial adverbs that act as verbal dependents of participles
const CIRCUMSTANTIAL_PRTF_ADVS = new Set([
  'ещё', 'еще', 'давно', 'вовремя', 'вчера', 'сегодня', 'завтра', 'уже', 'здесь', 'там',
  'раньше', 'ранее', 'доселе', 'пока', 'недавно', 'долго', 'полностью', 'окончательно',
  'лично', 'самостоятельно', 'вручную', 'заранее', 'повторно', 'фактически', 'официально',
  'формально', 'впервые', 'случайно', 'намеренно', 'специально', 'напрасно', 'тщательно',
  'плотно', 'крепко', 'правильно', 'верно', 'точно', 'вовсе', 'отнюдь', 'далеко',
  'никем', 'ничем', 'никогда', 'нигде', 'никуда', 'нисколько', 'ничуть', 'никак',
]);

// Lexicalized adjectival participles whose «не-» remains fused with prepositional/adverbial dependents
const LEXICALIZED_PRTF_ADJS = new Set([
  'незнакомый', 'неуверенный', 'неорганизованный', 'необразованный', 'невоспитанный',
  'несдержанный', 'незаинтересованный', 'неосведомлённый', 'неосведомленный',
  'непринуждённый', 'непринужденный', 'неожиданный', 'непривычный', 'непригодный',
  'неповинный', 'неподвижный', 'недоступный', 'недопустимый', 'неразлучный',
  'непонятный', 'неизвестный', 'незаметный', 'неудобный', 'неприятный', 'неприемлемый',
  'неуместный', 'невидимый', 'независимый', 'несовместимый', 'неуравновешенный',
  'неисчерпаемый', 'неискушённый', 'неискушенный', 'необъяснимый', 'непостижимый',
  'неисправимый', 'непреодолимый', 'неуловимый', 'незабываемый', 'неразличимый',
  'неотделимый', 'несокрушимый', 'необозримый', 'неутомимый', 'непроницаемый',
  'непривязанный', 'несклонный', 'неготовый', 'несогласный', 'недовольный',
]);

// Copula / demonstrative triggers where separate «не <PRTF> <NOUN>» can express logical negation
const LOGICAL_NEG_TRIGGERS = new Set([
  'это', 'вот', 'есть', 'был', 'была', 'было', 'были', 'будет', 'будут',
  'стал', 'стала', 'стало', 'стали', 'станет', 'станут',
  'является', 'являются', 'оказался', 'оказалась', 'оказалось', 'оказались',
  'считается', 'считаются', 'называется', 'называются', 'значит',
  'я', 'ты', 'он', 'она', 'оно', 'мы', 'вы', 'они',
]);

const PRESENT_PASSIVE_MY_RE = /[еио]м(?:ый|ая|ое|ые|ого|ой|ому|ым|ых|ыми|ую|ом)$/;
const AGENT_PRONOUNS_ABLT = new Set(['мной', 'мною', 'тобой', 'тобою', 'им', 'ей', 'ею', 'нами', 'вами', 'ими', 'кем', 'никем']);

function cleanParses(parses: MorphParse[]): MorphParse[] {
  const nonAbbr = parses.filter((p) => !p.tag.stat.includes('Abbr'));
  return nonAbbr.length > 0 ? nonAbbr : parses;
}

function isPurePreposition(t: SynToken | undefined): boolean {
  if (!t || t.kind !== 'word') return false;
  if (PREP_ALLOWED_CASES[t.lower]) {
    if (t.lower.length === 1) return true;
    const ps = cleanParses(t.parses);
    return ps.some((p) => p.tag.POS === 'PREP') && !ps.some((p) => p.tag.POS === 'VERB');
  }
  return false;
}

function isContentNoun(t: SynToken | undefined): boolean {
  if (!t || t.kind !== 'word' || t.lower.length < 2) return false;
  if (isPurePreposition(t)) return false;
  const ps = cleanParses(t.parses);
  return ps.length > 0 && ps.some((p) => p.tag.POS === 'NOUN');
}

function isPredicateToken(t: SynToken | undefined): boolean {
  if (!t || t.kind !== 'word') return false;
  const ps = cleanParses(t.parses);
  if (ps.length === 0) return false;
  return ps.some(
    (p) =>
      p.score >= 0.1 &&
      ((p.tag.POS === 'VERB' && p.tag.MOod === 'indc') ||
        p.tag.POS === 'PRTS' ||
        p.tag.POS === 'ADJS' ||
        p.tag.POS === 'PRED')
  );
}

function isFiniteIndicativeVerb(t: SynToken | undefined): boolean {
  if (!t || t.kind !== 'word') return false;
  const ps = cleanParses(t.parses);
  return ps.length > 0 && ps.some((p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc' && p.score >= 0.1);
}

function isLexicalizedAdj(neWord: string, parses: MorphParse[]): boolean {
  if (LEXICALIZED_PRTF_ADJS.has(neWord)) return true;
  return parses.some((p) => LEXICALIZED_PRTF_ADJS.has(p.normalize().word));
}

function isNiIntensifier(t: SynToken | undefined): boolean {
  if (!t || t.kind !== 'word' || !t.lower.startsWith('ни')) return false;
  if (NEG_NI_LEMMAS.has(t.lower)) return true;
  return cleanParses(t.parses).some((p) => NEG_NI_LEMMAS.has(p.normalize().word));
}

/**
 * Checks if tokens[i - 1] (or multi-word span ending at i - 1) is an unambiguous negative intensifier:
 * «далеко», «вовсе», «отнюдь», any «ни-» pronoun/adverb («никому», «ничем», «нисколько»),
 * «никоим образом», or prepositional negative pronoun («ни в чём», «ни к чему», «ни с кем»).
 */
function findLeftIntensifier(tokens: SynToken[], i: number): { startIdx: number; label: string } | null {
  const prev1 = tokens[i - 1];
  if (!prev1 || prev1.kind !== 'word') return null;

  if (SIMPLE_INTENSIFIERS.has(prev1.lower) || isNiIntensifier(prev1)) {
    return { startIdx: i - 1, label: prev1.lower };
  }

  const prev2 = tokens[i - 2];
  if (prev2?.kind === 'word' && prev2.lower === 'никоим' && prev1.lower === 'образом') {
    return { startIdx: i - 2, label: 'никоим образом' };
  }

  const prev3 = tokens[i - 3];
  if (
    prev3?.kind === 'word' &&
    prev3.lower === 'ни' &&
    prev2?.kind === 'word' &&
    isPurePreposition(prev2) &&
    cleanParses(prev1.parses).some((p) => p.tag.POS === 'NPRO' || p.tag.POS === 'ADJF')
  ) {
    return { startIdx: i - 3, label: `${prev3.lower} ${prev2.lower} ${prev1.lower}` };
  }

  return null;
}

function isMultiWordAdverbialBefore(tokens: SynToken[], i: number): boolean {
  const p1 = tokens[i - 1]?.lower;
  const p2 = tokens[i - 2]?.lower;
  const p3 = tokens[i - 3]?.lower;
  if (p3 === 'до' && p2 === 'сих' && p1 === 'пор') return true;
  if (p2 === 'до' && p1 === 'конца') return true;
  if (p2 === 'в' && (p1 === 'срок' || p1 === 'время')) return true;
  if (p2 === 'к' && (p1 === 'утру' || p1 === 'вечеру' || p1 === 'сроку')) return true;
  if (p2 === 'на' && p1 === 'ночь') return true;
  return false;
}

function isVerbalNedoPrefix(lower: string, stemReads: MorphParse[]): boolean {
  if (!lower.startsWith('недо')) return false;
  return stemReads.some((p) => p.tag.POS === 'PRTF' || p.tag.POS === 'PRTS' || p.tag.POS === 'VERB' || p.tag.POS === 'INFN');
}

function casesOverlap(a: MorphParse[], b: MorphParse[]): boolean {
  for (const pa of a) {
    const ca = normalizeCase(pa.tag.CAse);
    if (!ca) continue;
    for (const pb of b) {
      if (normalizeCase(pb.tag.CAse) === ca) return true;
    }
  }
  return false;
}

/**
 * Systemic analyzer for particle «не» (fused vs separate) with nouns, adjectives,
 * adverbs, full participles, and short participles using OpenCorpora morphology.
 */
export function checkNegationRules(
  tokens: SynToken[],
  i: number,
  text: string,
  morph: RussianMorphAnalyzer,
  options: RussianSyntaxOptions,
  pushIssue: PushSyntaxIssue
): void {
  const t0 = tokens[i];
  if (t0.kind !== 'word') return;

  // =========================================================================
  // Direction A: Separate «не <PRTF>» without dependents -> fused «не<PRTF>»
  // =========================================================================
  if (t0.lower === 'не') {
    checkSeparateParticipleShouldFuse(tokens, i, text, morph, options, pushIssue);
    return;
  }

  // =========================================================================
  // Direction B: Fused «не<stem>» that must be written separately
  // =========================================================================
  if (!t0.lower.startsWith('не') || t0.lower.length < 6) return;
  if (isMidSentenceCapitalized(tokens, i)) return;
  if (isInseparableNeWord(t0.lower)) return;

  const stem = t0.lower.slice(2);
  const stemReads = cleanParses(morph.parse(stem).filter((p) => p.parser === 'Dictionary'));
  if (stemReads.length === 0) return;

  // Protect verbal prefix «недо-» (недописанный, недосоленный, недовыполненный)
  // while keeping «недорогой», «недолгий», «недобрый», «недовольный» eligible!
  if (isVerbalNedoPrefix(t0.lower, stemReads)) return;

  const t0Reads = cleanParses(t0.parses);
  const validPosForNe = stemReads.some((p) =>
    ['NOUN', 'ADJF', 'ADJS', 'ADVB', 'PRTF', 'PRTS', 'PRED'].includes(p.tag.POS ?? '')
  );
  if (!validPosForNe) return;

  // Rule 1: Negative intensifier immediately before «не<stem>»
  if (checkIntensifierNegation(tokens, i, text, stem, stemReads, t0Reads, pushIssue)) return;

  // Rule 2: Explicit contrast «не<X> [0..2 deps], а [adj] <Y>» (nouns, adjectives, adverbs, participles)
  if (checkContrastNegation(tokens, i, stem, stemReads, t0Reads, pushIssue)) return;

  // Rule 3: Full participle «не<PRTF>» with a verbal/circumstantial dependent
  if (checkParticipleDependentNegation(tokens, i, stem, stemReads, t0Reads, pushIssue)) return;

  // Rule 4: Short passive participle «не<PRTS>» (either unknown with PRTS+ADJS stem like «непринят»,
  // or dictionary ADJS like «незакончен»/«несделан» with a verbal dependent)
  checkShortParticipleNegation(tokens, i, stem, stemReads, t0Reads, options, pushIssue);
}

function checkIntensifierNegation(
  tokens: SynToken[],
  i: number,
  text: string,
  stem: string,
  stemReads: MorphParse[],
  t0Reads: MorphParse[],
  pushIssue: PushSyntaxIssue
): boolean {
  const intensifier = findLeftIntensifier(tokens, i);
  if (!intensifier) return false;

  const t0 = tokens[i];
  const isNounPair =
    t0Reads.some((p) => p.tag.POS === 'NOUN') &&
    stemReads.some((p) => p.tag.POS === 'NOUN') &&
    casesOverlap(
      t0Reads.filter((p) => p.tag.POS === 'NOUN'),
      stemReads.filter((p) => p.tag.POS === 'NOUN')
    );
  const isModPair = stemReads.some((p) =>
    ['ADJF', 'ADJS', 'ADVB', 'PRTF', 'PRTS', 'PRED'].includes(p.tag.POS ?? '')
  );
  if (!isNounPair && !isModPair) return false;

  const startTok = tokens[intensifier.startIdx];
  const prefixText = text.slice(startTok.start, t0.start);
  const fixed = `${prefixText}${matchInitialCase(t0.text, `не ${stem}`)}`;
  pushIssue(
    `msc-local-syn-neg-int-${startTok.start}`,
    'spelling',
    startTok.start,
    t0.end,
    text.slice(startTok.start, t0.end),
    [fixed],
    `Со словами-усилителями отрицания («${intensifier.label}») частица «не» пишется раздельно.`
  );
  return true;
}

function checkContrastNegation(
  tokens: SynToken[],
  i: number,
  stem: string,
  stemReads: MorphParse[],
  t0Reads: MorphParse[],
  pushIssue: PushSyntaxIssue
): boolean {
  const t0 = tokens[i];

  // Scan 0..2 non-verb words to find «, а»
  let commaIdx = -1;
  for (let k = i + 1; k <= Math.min(tokens.length - 3, i + 3); k++) {
    const tok = tokens[k];
    if (tok.kind === 'punct') {
      if (tok.text === ',') commaIdx = k;
      break;
    }
    if (isFiniteIndicativeVerb(tok)) return false;
    if (['и', 'или', 'но', 'а', 'что', 'чтобы', 'если', 'когда', 'хотя'].includes(tok.lower)) return false;
  }
  if (commaIdx < 0) return false;

  const conjTok = tokens[commaIdx + 1];
  const rightTok = tokens[commaIdx + 2];
  if (!conjTok || conjTok.kind !== 'word' || conjTok.lower !== 'а') return false;
  if (!rightTok || rightTok.kind !== 'word') return false;
  if (CONTRAST_CLAUSE_STARTERS.has(rightTok.lower)) return false;

  const intervening = commaIdx - i - 1;
  const rightReads = cleanParses(rightTok.parses);
  if (rightReads.length === 0) return false;

  // Scan the `, а`-clause for any finite predicate (which signals a new clause, not a parallel contrast)
  const clauseHasPredicate = (fromIdx: number): boolean => {
    for (let m = fromIdx; m < Math.min(tokens.length, fromIdx + 7); m++) {
      const tk = tokens[m];
      if (tk.kind === 'punct') break;
      if (['и', 'но', 'а', 'что', 'чтобы', 'если', 'когда', 'хотя', 'который', 'которая', 'которое', 'которые'].includes(tk.lower)) {
        break;
      }
      if (isPredicateToken(tk)) return true;
    }
    return false;
  };

  // Case 1: Noun contrast («Это неправда, а чистая ложь», «Это незрелость ума, а наивность»)
  const t0Nouns = t0Reads.filter((p) => p.tag.POS === 'NOUN');
  const stemNouns = stemReads.filter((p) => p.tag.POS === 'NOUN');
  if (t0Nouns.length > 0 && stemNouns.length > 0 && casesOverlap(t0Nouns, stemNouns)) {
    // Allow optional intervening genitive modifier(s) between `t0` and `, а`
    let rightNounIdx = -1;
    if (rightReads.some((p) => p.tag.POS === 'NOUN') && casesOverlap(stemNouns, rightReads.filter((p) => p.tag.POS === 'NOUN'))) {
      rightNounIdx = commaIdx + 2;
    } else if (
      rightReads.some((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF') &&
      tokens[commaIdx + 3]?.kind === 'word'
    ) {
      const afterAdj = cleanParses(tokens[commaIdx + 3].parses).filter((p) => p.tag.POS === 'NOUN');
      if (afterAdj.length > 0 && casesOverlap(stemNouns, afterAdj) && anyPairAgrees(rightReads, afterAdj)) {
        rightNounIdx = commaIdx + 3;
      }
    }
    if (rightNounIdx >= 0 && !clauseHasPredicate(rightNounIdx + 1)) {
      const fixed = matchInitialCase(t0.text, `не ${stem}`);
      pushIssue(
        `msc-local-syn-neg-contrast-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [fixed],
        `При противопоставлении с союзом «а» частица «не» пишется раздельно: «${fixed}».`
      );
      return true;
    }
    return false;
  }

  // Case 2: Full adjective / participle contrast («недорогой, а дешёвый», «небольшой дом, а маленький сарай»)
  const t0Mods = t0Reads.filter((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF');
  const stemMods = stemReads.filter((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF');
  if (t0Mods.length > 0 && stemMods.length > 0) {
    const rightMods = rightReads.filter((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF');
    if (rightMods.length > 0 && casesOverlap(t0Mods, rightMods)) {
      // If no noun stood between `t0` and `, а`, reject «Новый дом небольшой, а старый просторный» (two ADJFs after `, а`)
      const afterRight = tokens[commaIdx + 3];
      if (intervening === 0) {
        if (afterRight?.kind === 'word' && cleanParses(afterRight.parses).some((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'ADJS' || p.tag.POS === 'VERB')) {
          return false;
        }
      } else {
        // Intervening noun(s) must not include a predicate, and `, а` side must not open a new finite clause
        if (clauseHasPredicate(commaIdx + 3)) return false;
      }
      const fixed = matchInitialCase(t0.text, `не ${stem}`);
      pushIssue(
        `msc-local-syn-neg-contrast-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [fixed],
        `При противопоставлении с союзом «а» частица «не» пишется раздельно: «${fixed}».`
      );
      return true;
    }
  }

  // Case 3: Short adjective / adverb / predicative contrast («На улице нежарко, а прохладно», «Отчёт неготов, а брошен»)
  const isShortOrAdv =
    intervening === 0 &&
    stemReads.some((p) => p.tag.POS === 'ADJS' || p.tag.POS === 'ADVB' || p.tag.POS === 'PRED' || p.tag.POS === 'PRTS');
  if (isShortOrAdv) {
    const rightParallel = rightReads.some((p) =>
      ['ADJS', 'ADVB', 'PRED', 'PRTS'].includes(p.tag.POS ?? '')
    );
    if (rightParallel && !clauseHasPredicate(commaIdx + 3)) {
      const fixed = matchInitialCase(t0.text, `не ${stem}`);
      pushIssue(
        `msc-local-syn-neg-contrast-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [fixed],
        `При противопоставлении с союзом «а» частица «не» пишется раздельно: «${fixed}».`
      );
      return true;
    }
  }

  return false;
}

function checkParticipleDependentNegation(
  tokens: SynToken[],
  i: number,
  stem: string,
  stemReads: MorphParse[],
  t0Reads: MorphParse[],
  pushIssue: PushSyntaxIssue
): boolean {
  const t0 = tokens[i];
  const stemPrtf = stemReads.filter((p) => p.tag.POS === 'PRTF');
  if (stemPrtf.length === 0) return false;
  if (isLexicalizedAdj(t0.lower, t0Reads)) return false;

  // Present passive participles on -мый (видимый, зависимый, допустимый) stay fused unless
  // accompanied by an intensifier (handled above) or an explicit instrumental pronoun agent.
  const isPresentPassiveMy = PRESENT_PASSIVE_MY_RE.test(stem);
  const isPassive = stemPrtf.some((p) => Boolean(p.tag.pssv));
  const isActive = stemPrtf.some((p) => Boolean(p.tag.actv));

  const prev = tokens[i - 1];
  const next = tokens[i + 1];

  // Degree adverbs NEVER trigger separation!
  if (prev?.kind === 'word' && DEGREE_ADVERBS.has(prev.lower)) return false;

  const emit = (reason: string) => {
    const fixed = matchInitialCase(t0.text, `не ${stem}`);
    pushIssue(
      `msc-local-syn-neg-prtf-${t0.start}`,
      'spelling',
      t0.start,
      t0.end,
      t0.text,
      [fixed],
      reason
    );
  };

  // --- Left-side dependents ---
  if (!isPresentPassiveMy) {
    // L1: Circumstantial adverb immediately before «не<PRTF>» («ещё невыполненная», «давно неполитые», «вовремя несданный»)
    if (prev?.kind === 'word' && CIRCUMSTANTIAL_PRTF_ADVS.has(prev.lower)) {
      emit('Причастие с зависимым словом пишется с «не» раздельно.');
      return true;
    }

    // L2: Multi-word circumstantial PP immediately before «не<PRTF>» («до сих пор нерешённая», «в срок несданный»)
    if (isMultiWordAdverbialBefore(tokens, i)) {
      emit('Причастие с зависимым словом пишется с «не» раздельно.');
      return true;
    }

    // L3: Pure instrumental agent immediately before passive «не<PRTF>» («ветром несломанная ветка», «клиентом неподписанный договор»)
    if (
      isPassive &&
      prev?.kind === 'word' &&
      (AGENT_PRONOUNS_ABLT.has(prev.lower) ||
        (isContentNoun(prev) && cleanParses(prev.parses).every((p) => normalizeCase(p.tag.CAse) === 'ablt'))) &&
      !stemPrtf.some((p) => normalizeCase(p.tag.CAse) === 'ablt')
    ) {
      emit('Причастие с зависимым словом в творительном падеже пишется с «не» раздельно.');
      return true;
    }
  } else {
    // For -мый forms: only explicit instrumental pronoun agent forces separation («нами невидимый» / «невидимый нами»)
    if (
      (prev?.kind === 'word' && AGENT_PRONOUNS_ABLT.has(prev.lower)) ||
      (next?.kind === 'word' && AGENT_PRONOUNS_ABLT.has(next.lower))
    ) {
      emit('Причастие на -мый с зависимым словом в творительном падеже пишется с «не» раздельно.');
      return true;
    }
    return false;
  }

  // --- Right-side dependents ---
  if (!next || next.kind !== 'word') return false;

  // Determine if `t0` is post-nominal (preceded by `,` or an agreeing head noun)
  const isPostNominal =
    (prev?.kind === 'punct' && prev.text === ',') ||
    (isContentNoun(prev) && anyPairAgrees(stemPrtf, cleanParses(prev!.parses)));

  // Helper: is there an agreeing head noun to the right after dependent ending at `afterIdx`?
  const hasHeadNounAt = (idx: number): boolean => {
    const tok = tokens[idx];
    return isContentNoun(tok) && anyPairAgrees(stemPrtf, cleanParses(tok!.parses));
  };

  // R1: Instrumental agent after passive «не<PRTF>» («неподписанный директором договор», «договор, неподписанный директором»)
  if (
    isPassive &&
    (AGENT_PRONOUNS_ABLT.has(next.lower) ||
      (isContentNoun(next) && cleanParses(next.parses).every((p) => normalizeCase(p.tag.CAse) === 'ablt'))) &&
    !anyPairAgrees(stemPrtf, cleanParses(next.parses)) &&
    (isPostNominal || hasHeadNounAt(i + 2))
  ) {
    emit('Причастие с зависимым словом пишется с «не» раздельно.');
    return true;
  }

  // R2: Prepositional phrase dependent after «не<PRTF>» («невысохшие после дождя дороги», «вопрос, нерешённый до конца»)
  if (isPurePreposition(next)) {
    let m = i + 2;
    while (
      m < tokens.length &&
      m - i <= 4 &&
      tokens[m].kind === 'word' &&
      cleanParses(tokens[m].parses).some((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'NUMR') &&
      !isContentNoun(tokens[m])
    ) {
      m++;
    }
    if (m < tokens.length && tokens[m].kind === 'word' && isContentNoun(tokens[m])) {
      // Allow optional genitive chain inside PP («после сильного дождя» / «в списке участников»)
      let endPP = m;
      if (
        tokens[endPP + 1]?.kind === 'word' &&
        isContentNoun(tokens[endPP + 1]) &&
        cleanParses(tokens[endPP + 1].parses).some((p) => normalizeCase(p.tag.CAse) === 'gent') &&
        !hasHeadNounAt(endPP + 1)
      ) {
        endPP++;
      }
      if (isPostNominal || hasHeadNounAt(endPP + 1)) {
        emit('Причастие с зависимым словом пишется с «не» раздельно.');
        return true;
      }
    }
  }

  // R3: Circumstantial adverb immediately after «не<PRTF>» («непроверенный вовремя отчёт», «работа, невыполненная вовремя»)
  if (
    CIRCUMSTANTIAL_PRTF_ADVS.has(next.lower) &&
    !DEGREE_ADVERBS.has(next.lower) &&
    (isPostNominal || hasHeadNounAt(i + 2))
  ) {
    emit('Причастие с зависимым словом пишется с «не» раздельно.');
    return true;
  }

  // R4: Direct/oblique noun object immediately after ACTIVE «не<PRTF>» («незнающий правил водитель», «файл, непрошедший проверку»)
  if (
    isActive &&
    isContentNoun(next) &&
    !anyPairAgrees(stemPrtf, cleanParses(next.parses)) &&
    cleanParses(next.parses).some((p) => {
      const c = normalizeCase(p.tag.CAse);
      return c === 'accs' || c === 'gent' || c === 'datv' || c === 'ablt';
    }) &&
    (isPostNominal || hasHeadNounAt(i + 2))
  ) {
    emit('Причастие с зависимым словом пишется с «не» раздельно.');
    return true;
  }

  return false;
}

function checkShortParticipleNegation(
  tokens: SynToken[],
  i: number,
  stem: string,
  stemReads: MorphParse[],
  t0Reads: MorphParse[],
  options: RussianSyntaxOptions,
  pushIssue: PushSyntaxIssue
): void {
  const t0 = tokens[i];
  const hasPrts = stemReads.some((p) => p.tag.POS === 'PRTS');
  if (!hasPrts) return;
  if (isLexicalizedAdj(t0.lower, t0Reads)) return;

  // Case 1: Unknown fused short passive participle whose stem has PRTS (even if stem also has ADJS, e.g. «непринят», «незакрыта»)
  const isUnknownWord = t0Reads.length === 0 && !options.isValidWord?.(t0.lower);
  const stemOnlyPrtsOrAdjs = stemReads.every((p) => p.tag.POS === 'PRTS' || p.tag.POS === 'ADJS');
  if (isUnknownWord && stemOnlyPrtsOrAdjs) {
    const fixed = matchInitialCase(t0.text, `не ${stem}`);
    pushIssue(
      `msc-local-syn-neg-prts-${t0.start}`,
      'spelling',
      t0.start,
      t0.end,
      t0.text,
      [fixed],
      'Частица «не» с краткими причастиями пишется раздельно.'
    );
    return;
  }

  // Case 2: Dictionary ADJS like «незакончен»/«несделан»/«неотправлен» whose stem is pure PRTS
  // and which stands with an explicit verbal dependent («ещё незакончен», «до сих пор несделан», «незакончен автором»)
  const stemIsPurePrts = stemReads.every((p) => p.tag.POS === 'PRTS');
  if (!stemIsPurePrts) return;

  const prev = tokens[i - 1];
  const next = tokens[i + 1];
  const hasVerbalDep =
    (prev?.kind === 'word' && CIRCUMSTANTIAL_PRTF_ADVS.has(prev.lower)) ||
    isMultiWordAdverbialBefore(tokens, i) ||
    (next?.kind === 'word' &&
      (AGENT_PRONOUNS_ABLT.has(next.lower) ||
        (isContentNoun(next) && cleanParses(next.parses).every((p) => normalizeCase(p.tag.CAse) === 'ablt'))));

  if (hasVerbalDep) {
    const fixed = matchInitialCase(t0.text, `не ${stem}`);
    pushIssue(
      `msc-local-syn-neg-prts-${t0.start}`,
      'spelling',
      t0.start,
      t0.end,
      t0.text,
      [fixed],
      'Частица «не» с краткими причастиями пишется раздельно.'
    );
  }
}

/**
 * Direction A: Separate «не <PRTF> <Agreeing Head Noun>» with NO dependent words,
 * NO contrast, NO intensifier, and NO logical negation trigger -> fused «не<PRTF>».
 */
function checkSeparateParticipleShouldFuse(
  tokens: SynToken[],
  i: number,
  text: string,
  morph: RussianMorphAnalyzer,
  options: RussianSyntaxOptions,
  pushIssue: PushSyntaxIssue
): void {
  const t0 = tokens[i];
  const prtf = tokens[i + 1];
  const head = tokens[i + 2];
  if (!prtf || prtf.kind !== 'word' || !head || head.kind !== 'word') return;
  if (isMidSentenceCapitalized(tokens, i + 1) || isMidSentenceCapitalized(tokens, i + 2)) return;

  // Must be a full participle (PRTF), not a short participle or verb
  const prtfReads = cleanParses(prtf.parses);
  const purePrtf = prtfReads.filter((p) => p.tag.POS === 'PRTF');
  if (purePrtf.length === 0) return;
  if (prtfReads.some((p) => ['VERB', 'INFN', 'GRND', 'PRTS', 'ADJS', 'NOUN'].includes(p.tag.POS ?? ''))) {
    return;
  }
  // Never fuse verbal «недо-»
  if (prtf.lower.startsWith('до')) return;

  // Require fused form to be a standard dictionary word in both OpenCorpora and Hunspell
  const fused = `не${prtf.lower}`;
  const fusedDict = morph.parse(fused).filter((p) => p.parser === 'Dictionary');
  if (fusedDict.length === 0) return;
  if (options.isValidWord && !options.isValidWord(fused)) return;

  // Must immediately precede its agreeing pure head noun
  if (!isContentNoun(head) || !anyPairAgrees(purePrtf, cleanParses(head.parses))) return;

  // Guard 1: No right-side instrumental agent after the head noun («не подписанный договор директором»)
  const afterHead = tokens[i + 3];
  if (
    afterHead?.kind === 'word' &&
    (AGENT_PRONOUNS_ABLT.has(afterHead.lower) ||
      (isContentNoun(afterHead) && cleanParses(afterHead.parses).every((p) => normalizeCase(p.tag.CAse) === 'ablt')))
  ) {
    return;
  }

  // Guard 2: No left-side intensifier, circumstantial adverb, instrumental agent, or logical-negation copula
  const prev = tokens[i - 1];
  if (findLeftIntensifier(tokens, i)) return;
  if (isMultiWordAdverbialBefore(tokens, i)) return;
  if (prev?.kind === 'word') {
    if (LOGICAL_NEG_TRIGGERS.has(prev.lower)) return;
    if (CIRCUMSTANTIAL_PRTF_ADVS.has(prev.lower)) return;
    if (AGENT_PRONOUNS_ABLT.has(prev.lower)) return;
    if (prev.lower === 'ни' || prev.lower === 'не') return;
    if (isContentNoun(prev) && cleanParses(prev.parses).every((p) => normalizeCase(p.tag.CAse) === 'ablt')) return;
  }

  // Guard 3: Scan sentence for «, а» contrast, «ни-» intensifier nearby, or question mark «?»
  let sentStart = i;
  while (sentStart > 0 && !(tokens[sentStart - 1].kind === 'punct' && /^[.!?\n]$/.test(tokens[sentStart - 1].text))) {
    sentStart--;
  }
  for (let k = Math.max(sentStart, i - 4); k < i; k++) {
    if (isNiIntensifier(tokens[k]) || tokens[k].lower === 'ни') return;
  }
  for (let k = i + 2; k < Math.min(tokens.length, i + 16); k++) {
    const tk = tokens[k];
    if (tk.kind === 'punct') {
      if (tk.text === '?') return;
      if (tk.text === ',' && tokens[k + 1]?.kind === 'word' && tokens[k + 1].lower === 'а') return;
      if (/^[.!\n]$/.test(tk.text)) break;
    }
  }

  const fixed = matchInitialCase(t0.text, fused);
  pushIssue(
    `msc-local-syn-neg-fuse-${t0.start}`,
    'spelling',
    t0.start,
    prtf.end,
    text.slice(t0.start, prtf.end),
    [fixed],
    `Одиночное полное причастие без зависимых слов и противопоставления пишется с «не» слитно: «${fixed}».`
  );
}
