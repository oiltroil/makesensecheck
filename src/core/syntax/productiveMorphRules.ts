import type { MorphParse, RussianMorphAnalyzer } from '../russianMorphAnalyzer';
import {
  anyPairAgrees,
  matchInitialCase,
  normalizeCase,
  type PushSyntaxIssue,
  type RussianSyntaxOptions,
  type SynToken,
} from './syntaxHelpers';

const NONSTANDARD_TAGS = new Set(['Arch', 'Infr', 'Dist', 'Erro', 'Slng']);

function standardParses(parses: MorphParse[]): MorphParse[] {
  if (parses.length === 0) return [];
  const clean = parses.filter(
    (p) =>
      !p.tag.stat.some((t) => NONSTANDARD_TAGS.has(t)) &&
      !p.tag.flex.some((t) => NONSTANDARD_TAGS.has(t))
  );
  return clean.length > 0 ? clean : parses;
}

function normYo(s: string): string {
  return s.toLowerCase().replace(/ё/g, 'е');
}

function isSentenceBreak(tok: SynToken | undefined): boolean {
  return Boolean(tok && tok.kind === 'punct' && /^[.!?;…\n]$/.test(tok.text));
}

function isClauseBreak(tok: SynToken | undefined): boolean {
  return Boolean(tok && tok.kind === 'punct' && /^[,:;—–.!?\n…()]$/.test(tok.text));
}

// ============================================================================
// 1. Comparative degree: «более + COMP» and comma before «чем» after COMP
// ============================================================================

const QUANTITATIVE_COMP_WORDS = new Set([
  'больше', 'меньше', 'раньше', 'позже', 'дороже', 'дешевле',
  'выше', 'ниже', 'дальше', 'ближе', 'дольше', 'старше', 'моложе',
]);

const QUANTITATIVE_CHEM_NEXT = new Set([
  'через', 'в', 'за', 'на', 'к', 'до', 'завтра', 'сегодня', 'вчера',
  'вдвое', 'втрое', 'вчетверо', 'впятеро', 'вдесятеро', 'наполовину',
  'час', 'часа', 'часов', 'день', 'дня', 'дней', 'месяц', 'месяца', 'месяцев',
  'год', 'года', 'лет', 'неделю', 'недели', 'недель', 'сутки', 'суток',
  'полчаса', 'полгода', 'полдня', 'минуту', 'минуты', 'минут', 'секунду', 'секунды', 'секунд',
  'раз', 'раза', 'тысячу', 'тысячи', 'тысяч', 'миллион', 'миллиона', 'миллионов',
  'процент', 'процента', 'процентов', 'метр', 'метра', 'метров', 'километр', 'километра', 'километров',
  'рубль', 'рубля', 'рублей', 'литр', 'литра', 'литров', 'килограмм', 'килограмма', 'килограммов',
]);

const UZHE_COMP_TRIGGERS = new Set([
  'стал', 'стала', 'стало', 'стали', 'станет', 'станут',
  'был', 'была', 'было', 'были', 'будет', 'будут',
  'гораздо', 'намного', 'значительно', 'заметно', 'чуть', 'немного', 'сильно', 'вдвое', 'втрое',
]);

function isComparativeToken(tokens: SynToken[], idx: number): boolean {
  const tok = tokens[idx];
  if (!tok || tok.kind !== 'word') return false;
  const ps = standardParses(tok.parses);
  if (!ps.some((p) => p.tag.POS === 'COMP')) return false;
  const prev = tokens[idx - 1];
  // Protect noun «чаща» in «в чаще» / «по чаще» / «к чаще»
  if (tok.lower === 'чаще' && prev?.kind === 'word' && ['в', 'во', 'по', 'к', 'о'].includes(prev.lower)) {
    return false;
  }
  // Protect adverb «уже» ("already") unless clearly preceded by a comparative/linking trigger
  if (tok.lower === 'уже') {
    return Boolean(prev?.kind === 'word' && UZHE_COMP_TRIGGERS.has(prev.lower));
  }
  return true;
}

function checkComparativeRules(
  tokens: SynToken[],
  i: number,
  text: string,
  options: RussianSyntaxOptions,
  pushIssue: PushSyntaxIssue
): boolean {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];

  // 1a. Double comparative: «более + COMP» (replaces hardcoded «более лучше/проще/...»)
  if (options.enableLogic && t0.lower === 'более' && t1?.kind === 'word') {
    const prev = tokens[i - 1];
    // Protect compound conjunction/particle «тем более» («тем более раньше он соглашался»)
    if (prev?.kind === 'word' && prev.lower === 'тем') return false;
    // Never treat «более уже» as double comparative («более уже не могу»)
    if (t1.lower === 'уже') return false;
    if (isComparativeToken(tokens, i + 1)) {
      const orig = text.slice(t0.start, t1.end);
      const fixed = matchInitialCase(orig, t1.lower);
      pushIssue(
        `msc-local-syn-comp-double-${t0.start}`,
        'logic',
        t0.start,
        t1.end,
        orig,
        [fixed],
        `Двойная сравнительная степень: слово «более» лишнее перед формой «${t1.lower}».`
      );
      return true;
    }
  }

  // 1b. Missing comma before comparative conjunction «чем» after any morphological COMP
  if (options.enablePunctuation && t1?.kind === 'word' && t1.lower === 'чем' && isComparativeToken(tokens, i)) {
    const prev = tokens[i - 1];
    // Skip «не более/меньше/раньше/позже/лучше/хуже чем»
    if (prev?.kind === 'word' && prev.lower === 'не') return false;
    const afterChem = tokens[i + 2];
    if (!afterChem) return false;
    // Skip when «чем» ends a sentence/clause or precedes a particle («чем бы», «чем то»)
    if (afterChem.kind === 'punct' && !/^\d/.test(afterChem.text)) return false;
    if (afterChem.kind === 'word' && ['бы', 'то', 'нибудь', 'либо', 'ли'].includes(afterChem.lower)) return false;
    // Protect quantitative/temporal constructions: «больше чем два дня», «раньше чем через неделю», «выше чем 100»
    if (QUANTITATIVE_COMP_WORDS.has(t0.lower)) {
      if (afterChem.kind === 'punct' && /^\d/.test(afterChem.text)) return false;
      if (afterChem.kind === 'word') {
        if (QUANTITATIVE_CHEM_NEXT.has(afterChem.lower)) return false;
        const nextPs = standardParses(afterChem.parses);
        if (nextPs.some((p) => p.tag.POS === 'NUMR' || Boolean(p.tag.Anum))) return false;
      }
    }
    const orig = text.slice(t0.start, t1.end);
    pushIssue(
      `msc-local-p2-chem-${t0.start}`,
      'punctuation',
      t0.start,
      t1.end,
      orig,
      [`${t0.text}, ${t1.text}`],
      'Перед сравнительным союзом «чем» ставится запятая.'
    );
    return true;
  }

  return false;
}

// ============================================================================
// 2. Particle «-таки»: POS-based hyphenation vs separation (both directions)
// ============================================================================

const TAKI_HYPHEN_PARTICLES = new Set(['всё', 'все', 'так', 'неужели', 'уж', 'ну', 'да']);

function checkTakiParticle(
  tokens: SynToken[],
  i: number,
  text: string,
  morph: RussianMorphAnalyzer,
  options: RussianSyntaxOptions,
  pushIssue: PushSyntaxIssue
): boolean {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];

  // Direction A: «<word> таки» → «<word>-таки» after verbs, adverbs, and qualifying particles
  if (t1?.kind === 'word' && t1.lower === 'таки') {
    // Only single horizontal space between words
    if (!/^[ \t]+$/.test(text.slice(t0.end, t1.start))) return false;
    const lower = t0.lower;

    // 1. Particles («всё таки», «все таки», «так таки», «неужели таки»)
    if (lower === 'всё') {
      const orig = text.slice(t0.start, t1.end);
      pushIssue(
        `msc-local-syn-prod-taki-${t0.start}`,
        'spelling',
        t0.start,
        t1.end,
        orig,
        [matchInitialCase(orig, 'всё-таки')],
        'Частица «всё-таки» пишется через дефис.'
      );
      return true;
    }
    if (lower === 'все') {
      // Guard «Все таки пришли на встречу» (plural pronoun «все» + separate «таки» + plural predicate)
      const prev = tokens[i - 1];
      const atStart = i === 0 || isClauseBreak(prev);
      const next = tokens[i + 2];
      const nextIsPluralPred = Boolean(
        next?.kind === 'word' &&
          standardParses(next.parses).some(
            (p) =>
              (p.tag.POS === 'VERB' || p.tag.POS === 'ADJS' || p.tag.POS === 'PRTS') &&
              p.tag.NMbr === 'plur'
          )
      );
      if (atStart && nextIsPluralPred) return false;
      const orig = text.slice(t0.start, t1.end);
      pushIssue(
        `msc-local-syn-prod-taki-${t0.start}`,
        'spelling',
        t0.start,
        t1.end,
        orig,
        [matchInitialCase(orig, 'всё-таки')],
        'Частица «всё-таки» пишется через дефис.'
      );
      return true;
    }
    if (lower === 'так' || lower === 'неужели' || lower === 'уж') {
      const orig = text.slice(t0.start, t1.end);
      pushIssue(
        `msc-local-syn-prod-taki-${t0.start}`,
        'spelling',
        t0.start,
        t1.end,
        orig,
        [matchInitialCase(orig, `${lower}-таки`)],
        `Частица «-таки» после «${lower}» пишется через дефис: «${lower}-таки».`
      );
      return true;
    }

    const ps = standardParses(t0.parses);
    if (ps.length === 0) return false;

    // 2. Pure verb (any tense, mood, person, infinitive: «пришёл таки», «успела таки», «добрались таки»)
    const isPureVerb = ps.every((p) => p.tag.POS === 'VERB' || p.tag.POS === 'INFN');
    if (isPureVerb) {
      const orig = text.slice(t0.start, t1.end);
      const fixed = `${t0.text}-таки`;
      pushIssue(
        `msc-local-syn-prod-taki-${t0.start}`,
        'spelling',
        t0.start,
        t1.end,
        orig,
        [fixed],
        `Частица «-таки» после глаголов пишется через дефис: «${fixed}».`
      );
      return true;
    }

    // 3. Adverb («опять таки», «довольно таки», «прямо таки», «действительно таки», «изрядно таки», «крепко таки», «наконец таки»)
    // Exclude homographs that can be NOUN / NPRO / ADJF / PREP / non-parenthetical CONJ
    const isAdverbForTaki =
      ps.some((p) => p.tag.POS === 'ADVB') &&
      !ps.some(
        (p) =>
          ['NOUN', 'NPRO', 'ADJF', 'PREP', 'NUMR'].includes(p.tag.POS ?? '') ||
          (p.tag.POS === 'CONJ' && !p.tag.Prnt)
      );
    if (isAdverbForTaki) {
      const orig = text.slice(t0.start, t1.end);
      const fixed = `${t0.text}-таки`;
      pushIssue(
        `msc-local-syn-prod-taki-${t0.start}`,
        'spelling',
        t0.start,
        t1.end,
        orig,
        [fixed],
        `Частица «-таки» после наречий пишется через дефис: «${fixed}».`
      );
      return true;
    }

    return false;
  }

  // Direction B: «<word>-таки» → «<word> таки» after nouns, pronouns, full adjectives, or conjunctions
  if (t0.lower.endsWith('-таки') && t0.lower.length > 5) {
    const baseRaw = t0.text.slice(0, -5);
    const baseLower = baseRaw.toLowerCase();
    if (TAKI_HYPHEN_PARTICLES.has(baseLower) || baseLower.includes('-')) return false;
    const baseParses = standardParses(morph.parse(baseLower).filter((p) => p.parser === 'Dictionary'));
    if (baseParses.length === 0) return false;

    const hasHyphenPOS = baseParses.some((p) =>
      ['VERB', 'INFN', 'ADVB', 'PRCL', 'PRED'].includes(p.tag.POS ?? '')
    );
    const isSeparatePOS = baseParses.some((p) =>
      ['NOUN', 'NPRO', 'ADJF', 'CONJ', 'PREP'].includes(p.tag.POS ?? '')
    );
    if (!hasHyphenPOS && isSeparatePOS) {
      const fixed = `${baseRaw} таки`;
      pushIssue(
        `msc-local-syn-prod-taki-split-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [fixed],
        `После существительных, местоимений и других неглагольных частей речи частица «таки» пишется раздельно: «${fixed}».`
      );
      return true;
    }
  }

  // Direction C: Solid unknown «<word>таки» → «<word>-таки» or «<word> таки» by POS of <word>
  if (
    t0.lower.endsWith('таки') &&
    t0.lower.length >= 6 &&
    !t0.lower.includes('-') &&
    t0.parses.length === 0 &&
    !options.isValidWord?.(t0.lower)
  ) {
    const baseRaw = t0.text.slice(0, -4);
    const baseLower = baseRaw.toLowerCase();
    if (baseLower === 'всё' || baseLower === 'все') {
      const fixed = matchInitialCase(t0.text, 'всё-таки');
      pushIssue(
        `msc-local-syn-prod-taki-solid-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [fixed],
        'Частица «всё-таки» пишется через дефис.'
      );
      return true;
    }
    if (baseLower === 'так' || baseLower === 'неужели' || baseLower === 'уж') {
      const fixed = `${baseRaw}-таки`;
      pushIssue(
        `msc-local-syn-prod-taki-solid-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [fixed],
        `Частица «-таки» после «${baseLower}» пишется через дефис: «${fixed}».`
      );
      return true;
    }
    const baseParses = standardParses(morph.parse(baseLower).filter((p) => p.parser === 'Dictionary'));
    if (baseParses.length === 0) return false;
    const isVerbOrAdv =
      baseParses.every((p) => p.tag.POS === 'VERB' || p.tag.POS === 'INFN') ||
      (baseParses.some((p) => p.tag.POS === 'ADVB') &&
        !baseParses.some(
          (p) =>
            ['NOUN', 'NPRO', 'ADJF', 'PREP', 'NUMR'].includes(p.tag.POS ?? '') ||
            (p.tag.POS === 'CONJ' && !p.tag.Prnt)
        ));
    if (isVerbOrAdv) {
      const fixed = `${baseRaw}-таки`;
      pushIssue(
        `msc-local-syn-prod-taki-solid-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [fixed],
        `Частица «-таки» после глаголов и наречий пишется через дефис: «${fixed}».`
      );
      return true;
    }
    const isSeparatePOS =
      !baseParses.some((p) => ['VERB', 'INFN', 'ADVB', 'PRCL', 'PRED'].includes(p.tag.POS ?? '')) &&
      baseParses.some((p) => ['NOUN', 'NPRO', 'ADJF', 'CONJ', 'PREP'].includes(p.tag.POS ?? ''));
    if (isSeparatePOS) {
      const fixed = `${baseRaw} таки`;
      pushIssue(
        `msc-local-syn-prod-taki-solid-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [fixed],
        `После существительных и местоимений частица «таки» пишется раздельно: «${fixed}».`
      );
      return true;
    }
  }

  return false;
}

// ============================================================================
// 3. Numeral prefix «пол-»: morphological genitive + initial-sound rule
//    Handles: «пол X» → «пол-X / полX», «пол-X» → «полX», «пол-ADJF NOUN» → «пол ADJF NOUN»,
//    and solid unknown «полX» → «пол-X», with animacy & literal-floor protection!
// ============================================================================

const POL_HYPHEN_INITIAL_RE = /^[аеёиоуыэюялА-ЯЁ]/;
const POL_LITERAL_PREV_LEMMAS = new Set([
  'мыть', 'помыть', 'вымыть', 'протереть', 'протирать', 'подмести', 'подметать',
  'покрасить', 'красить', 'стелить', 'постелить', 'выровнять', 'выравнивать',
  'залить', 'заливать', 'уложить', 'укладывать', 'чистить', 'почистить', 'пылесосить',
  'указать', 'указывать', 'выбрать', 'выбирать', 'изменить', 'менять', 'определить',
  'определять', 'узнать', 'узнавать', 'скрипеть', 'блестеть', 'прогнить', 'просесть',
  'чистый', 'грязный', 'мокрый', 'тёплый', 'теплый', 'холодный', 'ровный', 'скользкий',
  'деревянный', 'бетонный', 'плиточный', 'каменный', 'мраморный', 'паркетный',
  'мужской', 'женский', 'средний', 'слабый', 'сильный', 'прекрасный',
]);

// Physical structures/spaces/vehicles that literally have a floor («пол дома», «пол комнаты», «пол автобуса»)
const FLOOR_SPACE_LEMMAS = new Set([
  'дом', 'квартира', 'комната', 'кухня', 'зал', 'ванная', 'коридор', 'прихожая',
  'подъезд', 'балкон', 'терраса', 'веранда', 'беседка', 'гараж', 'подвал', 'чердак',
  'кабинет', 'офис', 'магазин', 'цех', 'склад', 'ангар', 'сарай', 'изба', 'дача',
  'здание', 'помещение', 'палата', 'аудитория', 'класс', 'вагон', 'автобус', 'машина',
  'салон', 'кузов', 'кабина', 'палуба', 'сцена', 'арена', 'церковь', 'храм', 'дворец',
  'замок', 'отель', 'гостиница', 'лифт', 'туалет', 'санузел', 'баня', 'сауна',
  'теплица', 'палатка', 'клетка', 'вольер', 'этаж', 'холл', 'вестибюль', 'тамбур',
  'купе', 'трамвай', 'троллейбус', 'поезд', 'самолёт', 'самолет', 'корабль', 'лодка',
]);

// Verbs/predicates that take «пол-» (= half of a building/room) rather than a literal floor
const HALF_SPACE_VERBS = new Set([
  'обойти', 'обходить', 'объехать', 'объезжать', 'занять', 'занимать', 'затопить',
  'сгореть', 'разрушить', 'снести', 'разбудить', 'собрать', 'выкупить', 'пройти',
  'пробежать', 'перекрыть', 'заставить', 'осветить', 'обежать', 'осмотреть',
]);

function needsPolHyphen(rawSecond: string): boolean {
  return POL_HYPHEN_INITIAL_RE.test(rawSecond);
}

interface PolStemAnalysis {
  valid: boolean;
  isFloorSpace: boolean;
}

function analyzePolGenitiveNoun(rawWord: string, morph: RussianMorphAnalyzer): PolStemAnalysis {
  const no: PolStemAnalysis = { valid: false, isFloorSpace: false };
  if (!rawWord || rawWord.length < 3 || rawWord.includes('-')) return no;
  const lower = rawWord.toLowerCase();
  const isCapital = rawWord[0] !== lower[0] && rawWord[0] === rawWord[0].toUpperCase();

  // For capitalized proper names (e.g. «Москвы», «Сибири», «Европы»), check capitalized parse first
  const rawParses = morph.parse(isCapital ? rawWord : lower).filter((p) => p.parser === 'Dictionary');
  const lowerParses = isCapital
    ? morph.parse(lower).filter((p) => p.parser === 'Dictionary')
    : rawParses;
  const ps = standardParses(rawParses.length > 0 ? rawParses : lowerParses);

  if (ps.length === 0) {
    // Allow unknown capitalized proper geonyms in genitive ending (-ы/-и/-а/-я, length >= 4)
    if (isCapital && /^[А-ЯЁ][а-яё]{3,}(?:ы|и|а|я)$/.test(rawWord)) {
      return { valid: true, isFloorSpace: false };
    }
    return no;
  }

  // Exclude people's names («пол Ивана», «пол Анны» = gender!)
  if (isCapital && ps.some((p) => p.tag.stat.some((t) => t === 'Name' || t === 'Surn' || t === 'Patr'))) {
    return no;
  }

  const gentNouns = ps.filter(
    (p) =>
      p.tag.POS === 'NOUN' &&
      normalizeCase(p.tag.CAse) === 'gent' &&
      (p.tag.NMbr === 'sing' || p.tag.stat.includes('Pltm'))
  );
  if (gentNouns.length === 0) return no;

  // CRITICAL: Purely animate nouns («пол ребёнка», «пол котёнка», «пол участника», «пол собаки») = biological gender!
  // Using `every` still permits inanimate units with a rare animate homograph (e.g. «метр» / «мэтр»).
  if (gentNouns.every((p) => p.tag.stat.includes('anim'))) return no;

  // Exclude words that are primarily non-nouns (verbs, adverbs, prepositions, pronouns) unless purely noun/advb like «года/дня/утра/лета/века/часа/дома»
  const hasConflictingVerbAdj = ps.some((p) =>
    ['VERB', 'INFN', 'ADJF', 'ADJS', 'PRTF', 'PRTS', 'PREP', 'CONJ', 'PRCL', 'NPRO'].includes(p.tag.POS ?? '') &&
    p.score >= 0.4
  );
  if (hasConflictingVerbAdj && !['лета', 'утра', 'дня', 'часа', 'года', 'века', 'пути', 'мира', 'дела', 'слова', 'лица', 'места'].includes(lower)) {
    return no;
  }

  const isFloorSpace = gentNouns.some((p) => FLOOR_SPACE_LEMMAS.has(normYo(p.normalize().word)));
  return { valid: true, isFloorSpace };
}

function hasLiteralFloorContext(tokens: SynToken[], polIdx: number, nounIdx: number, isFloorSpace: boolean): boolean {
  let sentStart = polIdx;
  while (sentStart > 0 && !isSentenceBreak(tokens[sentStart - 1])) sentStart--;
  let sentEnd = nounIdx;
  while (sentEnd + 1 < tokens.length && !isSentenceBreak(tokens[sentEnd + 1])) sentEnd++;

  const prev = tokens[polIdx - 1];
  if (prev?.kind === 'word') {
    // Surface prepositions: «на пол кухни», «об пол», «о пол», «под пол»
    if (['на', 'об', 'о', 'под'].includes(prev.lower)) return true;
    // Preceded by agreeing masculine adjective/pronoun («чистый пол комнаты», «тёплый пол ванной», «этот пол»)
    if (
      standardParses(prev.parses).some(
        (p) =>
          (p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF') &&
          p.tag.GNdr === 'masc' &&
          p.tag.NMbr === 'sing' &&
          (normalizeCase(p.tag.CAse) === 'nomn' || normalizeCase(p.tag.CAse) === 'accs')
      )
    ) {
      return true;
    }
    // Preceded by literal floor/gender verb or adjective
    if (standardParses(prev.parses).some((p) => POL_LITERAL_PREV_LEMMAS.has(normYo(p.normalize().word)))) {
      return true;
    }
  }

  // Check whole clause for literal floor/gender predicates or masculine singular predicate agreeing with «пол»
  let clauseStart = polIdx;
  while (clauseStart > sentStart && !isClauseBreak(tokens[clauseStart - 1])) clauseStart--;
  let clauseEnd = nounIdx;
  while (clauseEnd + 1 <= sentEnd && !isClauseBreak(tokens[clauseEnd + 1])) clauseEnd++;

  let hasHalfVerb = false;
  let hasNeutOrPlurPast = false;
  for (let k = clauseStart; k <= clauseEnd; k++) {
    if (k === polIdx || k === nounIdx) continue;
    const t = tokens[k];
    if (t.kind !== 'word') continue;
    const ps = standardParses(t.parses);
    if (ps.some((p) => POL_LITERAL_PREV_LEMMAS.has(normYo(p.normalize().word)))) return true;
    if (ps.some((p) => HALF_SPACE_VERBS.has(normYo(p.normalize().word)))) hasHalfVerb = true;
    // Masculine singular predicate after «пол <noun>» proves subject is literal masculine noun «пол» («Пол дома был деревянным», «Пол кухни просел»)
    if (
      k > nounIdx &&
      ps.some(
        (p) =>
          ((p.tag.POS === 'VERB' && p.tag.TEns === 'past') ||
            p.tag.POS === 'ADJS' ||
            p.tag.POS === 'PRTS' ||
            p.tag.POS === 'ADJF') &&
          p.tag.GNdr === 'masc' &&
          p.tag.NMbr === 'sing'
      )
    ) {
      return true;
    }
    if (
      k > nounIdx &&
      ps.some(
        (p) =>
          p.tag.POS === 'VERB' &&
          p.tag.TEns === 'past' &&
          (p.tag.GNdr === 'neut' || p.tag.NMbr === 'plur')
      )
    ) {
      hasNeutOrPlurPast = true;
    }
  }

  // For rooms/buildings/vehicles («пол комнаты», «пол дома», «пол автобуса»), require positive evidence
  // of numeral «пол-» («обошёл полдома», «полдома сгорело»), otherwise protect literal floor («пол комнаты скрипит»)!
  if (isFloorSpace && !hasHalfVerb && !hasNeutOrPlurPast) {
    return true;
  }

  return false;
}

function checkPolNumeral(
  tokens: SynToken[],
  i: number,
  text: string,
  morph: RussianMorphAnalyzer,
  options: RussianSyntaxOptions,
  pushIssue: PushSyntaxIssue
): boolean {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];

  // Case 1: Separate «пол <genitive noun>» → «пол-X» or «полX»
  if (t0.lower === 'пол' && t1?.kind === 'word') {
    if (!/^[ \t]+$/.test(text.slice(t0.end, t1.start))) return false;
    // If t1 is a modifier (ADJF/PRTF in gent) followed by an agreeing gent noun («пол чайной ложки»), separate is CORRECT!
    const t2 = tokens[i + 2];
    if (
      t2?.kind === 'word' &&
      standardParses(t1.parses).some(
        (p) => (p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF') && normalizeCase(p.tag.CAse) === 'gent'
      ) &&
      standardParses(t2.parses).some((p) => p.tag.POS === 'NOUN' && normalizeCase(p.tag.CAse) === 'gent')
    ) {
      return false;
    }

    const analysis = analyzePolGenitiveNoun(t1.text, morph);
    if (!analysis.valid) return false;
    if (hasLiteralFloorContext(tokens, i, i + 1, analysis.isFloorSpace)) return false;

    const orig = text.slice(t0.start, t1.end);
    const hyphen = needsPolHyphen(t1.text);
    const secondOut = t1.text[0] !== t1.text[0].toLowerCase() ? t1.text : t1.lower;
    const rawTarget = hyphen ? `пол-${secondOut}` : `пол${secondOut}`;
    const fixed = matchInitialCase(orig, rawTarget);
    pushIssue(
      `msc-local-syn-prod-pol-${t0.start}`,
      'spelling',
      t0.start,
      t1.end,
      orig,
      [fixed],
      hyphen
        ? `Слова с «пол-» перед гласной, буквой «л» или заглавной пишутся через дефис: «${fixed}».`
        : `Слова с «пол-» перед согласной (кроме «л») пишутся слитно: «${fixed}».`
    );
    return true;
  }

  // Case 2 & 3: Hyphenated «пол-<second>»
  if (t0.lower.startsWith('пол-') && t0.lower.length > 6) {
    const secondRaw = t0.text.slice(4);
    const secondLower = secondRaw.toLowerCase();
    if (secondLower.includes('-')) return false;

    // Case 2: «пол-<ADJF.gent> <NOUN.gent>» → separate «пол <ADJF> <NOUN>» («пол-чайной ложки» → «пол чайной ложки»)
    if (t1?.kind === 'word') {
      const modParses = standardParses(morph.parse(secondLower).filter((p) => p.parser === 'Dictionary'));
      const modGentAdjs = modParses.filter(
        (p) => (p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF') && normalizeCase(p.tag.CAse) === 'gent'
      );
      const nextGentNouns = standardParses(t1.parses).filter(
        (p) => p.tag.POS === 'NOUN' && normalizeCase(p.tag.CAse) === 'gent'
      );
      if (modGentAdjs.length > 0 && nextGentNouns.length > 0 && anyPairAgrees(modGentAdjs, nextGentNouns, ['gent'])) {
        const fixed = matchInitialCase(t0.text, `пол ${secondRaw}`);
        pushIssue(
          `msc-local-syn-prod-pol-split-${t0.start}`,
          'spelling',
          t0.start,
          t0.end,
          t0.text,
          [fixed],
          `Если между «пол» и существительным стоит определение, «пол» пишется раздельно: «${fixed} ${t1.text}».`
        );
        return true;
      }
    }

    // Case 3: Erroneous hyphen before lowercase consonant other than «л» («пол-часа» → «полчаса», «пол-стакана» → «полстакана»)
    if (!needsPolHyphen(secondRaw)) {
      const analysis = analyzePolGenitiveNoun(secondRaw, morph);
      if (analysis.valid) {
        const fixed = matchInitialCase(t0.text, `пол${secondLower}`);
        pushIssue(
          `msc-local-syn-prod-pol-solid-${t0.start}`,
          'spelling',
          t0.start,
          t0.end,
          t0.text,
          [fixed],
          `Перед согласной (кроме «л») часть «пол-» пишется слитно: «${fixed}».`
        );
        return true;
      }
    }
    return false;
  }

  // Case 4: Solid unknown «пол<vowel/л/Capital>» → «пол-<second>» («поларбуза» → «пол-арбуза», «поллеса» → «пол-леса», «полМосквы» → «пол-Москвы»)
  if (t0.lower.startsWith('пол') && t0.lower.length >= 6 && !t0.lower.includes('-')) {
    const restRaw = t0.text.slice(3);
    if (!needsPolHyphen(restRaw)) return false;
    // Protect «поллитровка», «поллитровый», «поллитраж» and any valid dictionary word
    if (/^поллитр(?:ов|аж)/i.test(t0.lower)) return false;
    if (t0.parses.length > 0 || options.isValidWord?.(t0.lower)) return false;

    const analysis = analyzePolGenitiveNoun(restRaw, morph);
    if (analysis.valid) {
      const secondOut = restRaw[0] !== restRaw[0].toLowerCase() ? restRaw : restRaw.toLowerCase();
      const fixed = matchInitialCase(t0.text, `пол-${secondOut}`);
      pushIssue(
        `msc-local-syn-prod-pol-hyphen-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [fixed],
        `Слова с «пол-» перед гласной, буквой «л» или заглавной пишутся через дефис: «${fixed}».`
      );
      return true;
    }
  }

  return false;
}

// ============================================================================
// 4. Hyphen in numeric compound equivalents («5 миллионный» → «5-миллионный»)
// ============================================================================

const NUM_COMPOUND_ADJ_STEM_RE =
  /^(?:миллионн|тысячн|миллиардн|этажн|комнатн|летн|дневн|часов|минутн|секундн|месячн|недельн|веков|процентн|метров|сантиметров|миллиметров|километров|граммов|килограммов|тонн|литров|градусн|рубл[её]в|долларов|копеечн|местн|дверн|сторонн|кратн|балльн|ядерн|битн|битов|дюймов|вольтов|ваттн|амперн|герц[ое]в|мегапиксельн|гигабайтн|ступенчат|уровнев|кол[её]сн|моторн|цилиндров|серийн|фазн|сменн|полосн|рядн|слойн|значн|гранн|угольн|ствольн|палубн|мачтов|годичн|классн|курсн|актн|частн)/i;

const NUM_COMPOUND_NOUN_RE =
  /^(?:лети[еяюи]|дневк[аиеуо]й?|классник(?:а|у|е|ом)?|классниц[аыеуо]й?|борь[еяюи]|томник(?:а|у|е|ом)?|метровк[аиеуо]й?|этажк[аиеуо]й?|комнатк[аиеуо]й?|тысячник(?:а|у|е|ом)?)$/i;

export function isNumericCompoundNounPart(wordLower: string): boolean {
  return NUM_COMPOUND_NOUN_RE.test(wordLower);
}

const NUM_LABEL_PREV = new Set([
  '№', '#', 'дом', 'д', 'кв', 'стр', 'рис', 'табл', 'пункт', 'раздел', 'глава',
  'статья', 'этап', 'шаг', 'версия', 'размер', 'номер', 'вариант', 'корпус', 'офис',
]);

function checkNumericHyphenCompound(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): boolean {
  const numTok = tokens[i - 1];
  const wordTok = tokens[i];
  if (!numTok || numTok.kind !== 'punct' || !/^\d{1,6}$/.test(numTok.text)) return false;
  // Single space only between digits and Cyrillic word
  if (!/^[ \t]+$/.test(text.slice(numTok.end, wordTok.start))) return false;
  // Require integer >= 2 (protects «1 летний день», «0 ...»)
  const value = Number(numTok.text);
  if (!Number.isFinite(value) || value < 2) return false;
  // Never join decimals («1.5 литровый» / «1,5»), ranges («3–5 летний»), dates («05.05»), or labeled numbers («№ 5 ...»)
  const beforeNum = tokens[i - 2];
  if (beforeNum) {
    if (beforeNum.kind === 'punct' && /^[.,:/\-–—№#]$/.test(beforeNum.text)) return false;
    if (beforeNum.kind === 'word' && NUM_LABEL_PREV.has(beforeNum.lower)) return false;
  }

  const lower = wordTok.lower;
  if (lower.includes('-') || wordTok.text[0] !== lower[0]) return false;

  // Branch A: Bound compound noun («25 летие» → «25-летие», «9 этажка» → «9-этажка», «7 классник» → «7-классник»)
  if (NUM_COMPOUND_NOUN_RE.test(lower)) {
    const orig = text.slice(numTok.start, wordTok.end);
    const fixed = `${numTok.text}-${wordTok.text}`;
    pushIssue(
      `msc-local-syn-prod-numhyphen-${numTok.start}`,
      'spelling',
      numTok.start,
      wordTok.end,
      orig,
      [fixed],
      `Сложные слова с первой цифровой частью пишутся через дефис: «${fixed}».`
    );
    return true;
  }

  // Branch B: Singular quantitative-compound adjective («5 миллионный» → «5-миллионный», «3 этажный» → «3-этажный»)
  // Plural forms («5 летних месяцев», «3 комнатных растения», «5 процентных пунктов») are strictly PROTECTED!
  if (!NUM_COMPOUND_ADJ_STEM_RE.test(lower)) return false;
  const ps = standardParses(wordTok.parses);
  if (ps.length === 0) return false;
  const isSingularAdj =
    ps.some((p) => p.tag.POS === 'ADJF' && p.tag.NMbr === 'sing') &&
    !ps.some((p) => p.tag.NMbr === 'plur') &&
    !ps.some((p) => p.tag.POS === 'NOUN');
  if (!isSingularAdj) return false;

  const orig = text.slice(numTok.start, wordTok.end);
  const fixed = `${numTok.text}-${wordTok.text}`;
  pushIssue(
    `msc-local-syn-prod-numhyphen-${numTok.start}`,
    'spelling',
    numTok.start,
    wordTok.end,
    orig,
    [fixed],
    `Сложные прилагательные с первой цифровой частью пишутся через дефис: «${fixed}».`
  );
  return true;
}

// ============================================================================
// 5. Productive hyphenated adverbs («по-...», «в-/во-...-ых/-их», «кое-...»)
//    and productive compound adjectives (hyphenated vs fused)
// ============================================================================

const PO_OMU_BLOCK_STEMS = new Set([
  'одному', 'самому', 'такому', 'какому', 'этому', 'тому', 'всему', 'любому',
  'каждому', 'другому', // checked separately below only when no noun follows? Wait: «по-другому» IS valid!
]);
PO_OMU_BLOCK_STEMS.delete('другому');

const INDECLINABLE_NEUTER_NOUNS = new Set([
  'фото', 'видео', 'метро', 'кино', 'кафе', 'меню', 'такси', 'бюро', 'шоссе',
  'резюме', 'интервью', 'портфолио', 'радио', 'пианино', 'пальто', 'депо', 'табло',
]);

const KOE_PRONOUNS_ADVS = new Set([
  'кто', 'кого', 'кому', 'кем', 'ком',
  'что', 'чего', 'чему', 'чем', 'чём',
  'где', 'куда', 'откуда', 'когда', 'как',
  'какой', 'какая', 'какое', 'какие', 'какого', 'какому', 'каким', 'каком', 'какую', 'каких', 'какими',
  'чей', 'чья', 'чьё', 'чье', 'чьи', 'чьего', 'чьей', 'чьему', 'чьим', 'чьём', 'чьем', 'чью', 'чьих', 'чьими',
]);

const HYPHEN_COMPOUND_ADJ_PREFIXES: Record<string, string> = {
  темно: 'тёмно',
  тёмно: 'тёмно',
  светло: 'светло',
  ярко: 'ярко',
  бледно: 'бледно',
  нежно: 'нежно',
  густо: 'густо',
  тускло: 'тускло',
  северо: 'северо',
  юго: 'юго',
  научно: 'научно',
  социально: 'социально',
  общественно: 'общественно',
  политико: 'политико',
  историко: 'историко',
  культурно: 'культурно',
  торгово: 'торгово',
  финансово: 'финансово',
  промышленно: 'промышленно',
  жилищно: 'жилищно',
  учебно: 'учебно',
  военно: 'военно',
  инженерно: 'инженерно',
  литературно: 'литературно',
  музыкально: 'музыкально',
  спортивно: 'спортивно',
  санитарно: 'санитарно',
  административно: 'административно',
  организационно: 'организационно',
  информационно: 'информационно',
  материально: 'материально',
  морально: 'морально',
  физико: 'физико',
  химико: 'химико',
  медико: 'медико',
  массово: 'массово',
  кисло: 'кисло',
  сладко: 'сладко',
  горько: 'горько',
  русско: 'русско',
  англо: 'англо',
  немецко: 'немецко',
  французско: 'французско',
  российско: 'российско',
};

const ORDINAL_YO_MAP: Record<string, string> = {
  четвертых: 'четвёртых',
};

function checkProductiveAdverbs(
  tokens: SynToken[],
  i: number,
  text: string,
  morph: RussianMorphAnalyzer,
  pushIssue: PushSyntaxIssue
): boolean {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];
  if (!t1 || t1.kind !== 'word') return false;
  if (t1.text[0] !== t1.lower[0]) return false; // skip proper names

  const w0 = t0.lower;
  const w1 = t1.lower;

  // 5a. «по + <stem на -ски/-цки/-ьи>» («по русски», «по турецки», «по волчьи», «по братски»)
  if (w0 === 'по' && w1.length >= 4 && !w1.includes('-') && /(?:ски|цки|ьи)$/.test(w1)) {
    const hyp = `по-${w1}`;
    const dictHyp = morph.parse(hyp).filter((p) => p.parser === 'Dictionary');
    const isAdvbHyp = dictHyp.some((p) => p.tag.POS === 'ADVB');
    const isValidSkiStem =
      /(?:ски|цки)$/.test(w1) &&
      (morph.parse(`${w1}й`).some((p) => p.parser === 'Dictionary' && p.tag.POS === 'ADJF') ||
        morph.parse(`${w1.slice(0, -1)}ой`).some((p) => p.parser === 'Dictionary' && p.tag.POS === 'ADJF'));
    if (isAdvbHyp || isValidSkiStem) {
      const orig = text.slice(t0.start, t1.end);
      const fixed = matchInitialCase(orig, hyp);
      pushIssue(
        `msc-local-syn-prod-adv-${t0.start}`,
        'spelling',
        t0.start,
        t1.end,
        orig,
        [fixed],
        `Наречие с приставкой «по-» и суффиксом на -ски/-цки/-ьи пишется через дефис: «${fixed}».`
      );
      return true;
    }
  }

  // 5b. «по + <ADJF на -ому/-ему>» («по новому», «по хорошему», «по другому», «по моему», «по летнему»)
  if (w0 === 'по' && w1.length >= 5 && !w1.includes('-') && /(?:ому|ему)$/.test(w1) && !PO_OMU_BLOCK_STEMS.has(w1)) {
    const hyp = `по-${w1}`;
    const dictHyp = morph.parse(hyp).filter((p) => p.parser === 'Dictionary');
    if (dictHyp.some((p) => p.tag.POS === 'ADVB')) {
      const t2 = tokens[i + 2];
      // Protect «по новому мосту», «по летнему расписанию», «по моему мнению», «по хорошему фото»
      if (t2?.kind === 'word') {
        if (INDECLINABLE_NEUTER_NOUNS.has(t2.lower)) return false;
        const t2Ps = standardParses(t2.parses);
        // Any dative reading on the following word (noun or adjective modifying a dative noun) keeps it separate!
        if (t2Ps.some((p) => normalizeCase(p.tag.CAse) === 'datv')) return false;
        // Possessive «по моему/твоему/нашему/вашему» before a word that is NOT punctuation/clause boundary is risky
        if (['моему', 'твоему', 'нашему', 'вашему'].includes(w1)) {
          // Only hyphenate before punctuation or clear predicate/pronoun/adverb («По моему это верно», «По моему, ...»)
          const clearIntroNext =
            ['это', 'он', 'она', 'они', 'мы', 'вы', 'ты', 'я', 'всё', 'все', 'тут', 'здесь', 'там', 'уже', 'не'].includes(t2.lower) ||
            t2Ps.some((p) => ['VERB', 'INFN', 'ADVB', 'PRED', 'ADJS', 'PRTS'].includes(p.tag.POS ?? ''));
          if (!clearIntroNext) return false;
        } else {
          // Skip unknown noun ending in dative -у/-ю/-ому/-ему (unless clearly a verb)
          if (/(?:у|ю|ому|ему)$/.test(t2.lower) && !t2Ps.some((p) => p.tag.POS === 'VERB')) {
            return false;
          }
          const validNext =
            t2Ps.some((p) => ['VERB', 'INFN', 'ADVB', 'ADJS', 'PRTS', 'PRED', 'CONJ', 'PREP', 'PRCL', 'NPRO'].includes(p.tag.POS ?? '')) ||
            (w1 === 'настоящему' && t2Ps.some((p) => p.tag.POS === 'ADJF')) ||
            (t2Ps.some((p) => p.tag.POS === 'ADJF') && !t2Ps.some((p) => normalizeCase(p.tag.CAse) === 'datv'));
          if (!validNext) return false;
        }
      }
      const orig = text.slice(t0.start, t1.end);
      const fixed = matchInitialCase(orig, hyp);
      pushIssue(
        `msc-local-syn-prod-adv-${t0.start}`,
        'spelling',
        t0.start,
        t1.end,
        orig,
        [fixed],
        `Наречие «${fixed}» пишется через дефис.`
      );
      return true;
    }
  }

  // 5c. «в / во + <ordinal на -ых/-их>» («во первых», «во вторых», «в третьих», «в четвёртых», «в пятых»...)
  if ((w0 === 'в' || w0 === 'во') && /(?:ых|их)$/.test(w1) && !w1.includes('-')) {
    const t1Ps = standardParses(t1.parses);
    if (t1Ps.some((p) => p.tag.stat.includes('Anum'))) {
      const normW1 = ORDINAL_YO_MAP[w1] ?? w1;
      const hyp = `${w0}-${normW1}`;
      const dictHyp = morph.parse(hyp.replace(/ё/g, 'е')).filter((p) => p.parser === 'Dictionary');
      const isValidOrdIntro =
        dictHyp.length > 0 ||
        ['четвертых', 'четвёртых', 'пятых', 'шестых', 'седьмых', 'восьмых', 'девятых', 'десятых'].includes(w1);
      if (isValidOrdIntro) {
        // Protect «в первых рядах», «в четвёртых классах», «в третьих странах»!
        const t2 = tokens[i + 2];
        if (
          t2?.kind === 'word' &&
          standardParses(t2.parses).some(
            (p) =>
              (p.tag.POS === 'NOUN' || p.tag.POS === 'ADJF') &&
              p.tag.NMbr === 'plur' &&
              (normalizeCase(p.tag.CAse) === 'loct' || normalizeCase(p.tag.CAse) === 'gent')
          )
        ) {
          return false;
        }
        const orig = text.slice(t0.start, t1.end);
        const fixed = matchInitialCase(orig, hyp);
        pushIssue(
          `msc-local-syn-prod-adv-${t0.start}`,
          'spelling',
          t0.start,
          t1.end,
          orig,
          [fixed],
          `Вводное наречие «${fixed}» пишется через дефис.`
        );
        return true;
      }
    }
  }

  // 5d. «кое + <pronoun/adverb>» without intervening preposition («кое кто», «кое какой», «кое откуда»)
  if (w0 === 'кое' && KOE_PRONOUNS_ADVS.has(w1)) {
    const orig = text.slice(t0.start, t1.end);
    const fixed = matchInitialCase(orig, `кое-${w1}`);
    pushIssue(
      `msc-local-syn-prod-adv-${t0.start}`,
      'spelling',
      t0.start,
      t1.end,
      orig,
      [fixed],
      `Приставка «кое-» без предлога пишется через дефис: «${fixed}».`
    );
    return true;
  }

  return false;
}

function checkProductiveCompoundAdjectives(
  tokens: SynToken[],
  i: number,
  text: string,
  morph: RussianMorphAnalyzer,
  options: RussianSyntaxOptions,
  pushIssue: PushSyntaxIssue
): boolean {
  const t0 = tokens[i];

  // 6a. Erroneously hyphenated compound adjective that exists FUSED in dictionary
  // («высоко-качественный» -> «высококачественный», «обще-доступный» -> «общедоступный», «древне-русский» -> «древнерусский»)
  if (t0.lower.includes('-')) {
    const parts = t0.lower.split('-');
    if (parts.length === 2) {
      const [left, right] = parts;
      if (
        left.length >= 3 &&
        right.length >= 4 &&
        left !== right &&
        !['по', 'в', 'во', 'кое', 'пол', 'из', 'экс', 'вице', 'веб', 'топ'].includes(left) &&
        !['то', 'либо', 'нибудь', 'таки', 'ка'].includes(right)
      ) {
        const dictHyp = morph.parse(t0.lower).filter((p) => p.parser === 'Dictionary');
        if (dictHyp.length === 0) {
          const fused = left + right;
          const dictFused = morph.parse(fused).filter((p) => p.parser === 'Dictionary');
          const isFusedAdj = dictFused.some((p) => p.tag.POS === 'ADJF');
          if (isFusedAdj && (!options.isValidWord || options.isValidWord(fused))) {
            const fixed = matchInitialCase(t0.text, fused);
            pushIssue(
              `msc-local-syn-prod-compadj-${t0.start}`,
              'spelling',
              t0.start,
              t0.end,
              t0.text,
              [fixed],
              `Сложное прилагательное «${fixed}» пишется слитно.`
            );
            return true;
          }
        }
      }
    }
    return false;
  }

  // 6a2. Fused compound adjective missing its hyphen («темносиним» -> «тёмно-синим», «юговосточный» -> «юго-восточный»)
  if (t0.parses.length === 0 && t0.lower.length >= 8) {
    for (const [rawPref, normPref] of Object.entries(HYPHEN_COMPOUND_ADJ_PREFIXES)) {
      if (t0.lower.startsWith(rawPref) && t0.lower.length >= rawPref.length + 4) {
        const rest = t0.lower.slice(rawPref.length);
        const hyp = `${normPref}-${rest}`;
        const dictHyp = morph.parse(hyp).filter((p) => p.parser === 'Dictionary');
        if (dictHyp.some((p) => p.tag.POS === 'ADJF')) {
          const fixed = matchInitialCase(t0.text, hyp);
          pushIssue(
            `msc-local-syn-prod-compadj-${t0.start}`,
            'spelling',
            t0.start,
            t0.end,
            t0.text,
            [fixed],
            `Сложное прилагательное «${fixed}» пишется через дефис.`
          );
          return true;
        }
      }
    }
    // Foreign/меж-/сверх- prefix + erroneous «ы» -> «и» («межынститутский» -> «межинститутский»)
    const foreignY = /^(меж|сверх|дез|супер|пост|контр|транс|пан|суб)ы([а-яё]{3,})$/.exec(t0.lower);
    if (foreignY) {
      const cand = `${foreignY[1]}и${foreignY[2]}`;
      if (morph.parse(cand).some((p) => p.parser === 'Dictionary')) {
        const fixed = matchInitialCase(t0.text, cand);
        pushIssue(
          `msc-local-syn-prod-prefy-${t0.start}`,
          'spelling',
          t0.start,
          t0.end,
          t0.text,
          [fixed],
          `После приставки «${foreignY[1]}-» буква «и» не переходит в «ы»: «${fixed}».`
        );
        return true;
      }
    }
  }

  // 6b. Two-word compound adjective missing its hyphen
  // («темно синий» -> «тёмно-синий», «юго восточный» -> «юго-восточный», «научно технический» -> «научно-технический»)
  const normLeft = HYPHEN_COMPOUND_ADJ_PREFIXES[t0.lower];
  const t1 = tokens[i + 1];
  if (!normLeft || !t1 || t1.kind !== 'word' || t1.lower.includes('-') || t1.text[0] !== t1.lower[0]) {
    return false;
  }

  const t1Ps = standardParses(t1.parses);
  // Strictly ADJF only — NEVER PRTF («ярко выраженный», «ярко освещённый», «светло окрашенный» stay separate!)
  if (!t1Ps.some((p) => p.tag.POS === 'ADJF') || t1Ps.some((p) => p.tag.POS === 'PRTF' || p.tag.POS === 'VERB')) {
    return false;
  }

  const hyp = `${normLeft}-${t1.lower}`;
  const dictHyp = morph.parse(hyp).filter((p) => p.parser === 'Dictionary');
  if (!dictHyp.some((p) => p.tag.POS === 'ADJF')) return false;

  const orig = text.slice(t0.start, t1.end);
  const fixed = matchInitialCase(orig, hyp);
  pushIssue(
    `msc-local-syn-prod-compadj-${t0.start}`,
    'spelling',
    t0.start,
    t1.end,
    orig,
    [fixed],
    `Сложное прилагательное «${fixed}» пишется через дефис.`
  );
  return true;
}

/**
 * Runs productive morphological rules backed by OpenCorpora:
 * - Double comparatives («более + COMP») and comparative comma before «чем»
 * - Particle «-таки» by POS of preceding word (hyphen vs separate)
 * - Numeral prefix «пол-» by genitive morphology and initial sound (with animacy/floor guards)
 * - Hyphen in numeric compound equivalents («5-миллионный», «3-этажный», «25-летие»)
 * - Productive hyphenated adverbs («по-...», «в-/во-...-ых/-их», «кое-...»)
 * - Productive compound adjectives (hyphenated vs fused)
 */
export function checkProductiveMorphology(
  tokens: SynToken[],
  i: number,
  text: string,
  morph: RussianMorphAnalyzer,
  options: RussianSyntaxOptions,
  pushIssue: PushSyntaxIssue
): boolean {
  if (checkComparativeRules(tokens, i, text, options, pushIssue)) return true;
  if (!options.enableSpelling) return false;
  if (checkTakiParticle(tokens, i, text, morph, options, pushIssue)) return true;
  if (checkPolNumeral(tokens, i, text, morph, options, pushIssue)) return true;
  if (checkNumericHyphenCompound(tokens, i, text, pushIssue)) return true;
  if (checkProductiveAdverbs(tokens, i, text, morph, pushIssue)) return true;
  if (checkProductiveCompoundAdjectives(tokens, i, text, morph, options, pushIssue)) return true;
  return false;
}
