import { clauseCommas } from './clauseBoundaries';
import type { IssueCategory, TextIssue } from '../types';
import type { MaskMatcher } from './textMasking';
import type { MorphParse, RuCase, RussianMorphAnalyzer } from './russianMorphAnalyzer';

interface SynToken {
  kind: 'word' | 'punct';
  text: string;
  lower: string;
  start: number;
  end: number;
  parses: MorphParse[];
}

export interface RussianSyntaxOptions {
  enableSpelling: boolean;
  enablePunctuation: boolean;
  enableLogic: boolean;
}

// Numbers, emoji, other scripts and masked fragments interrupt syntactic adjacency.
// In particular, "к 12 часам" must never be treated as "к часам".
const TOKEN_RE = /([\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)|([^\s]|\n)/gu;
const RUSSIAN_WORD = /^[а-яё]+(?:-[а-яё]+)*$/i;

function normalizeCase(c?: RuCase): RuCase | undefined {
  if (!c) return undefined;
  if (c === 'loc2') return 'loct';
  if (c === 'gen2') return 'gent';
  return c;
}

function matchInitialCase(source: string, target: string): string {
  if (!source || !target) return target;
  if (source === source.toUpperCase() && source.length > 1) {
    return target.toUpperCase();
  }
  const first = source[0];
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

function ctx(text: string, start: number, end: number): string {
  return text.slice(Math.max(0, start - 24), Math.min(text.length, end + 24)).trim();
}

function isMidSentenceCapitalized(tokens: SynToken[], idx: number): boolean {
  const t = tokens[idx];
  if (!t || t.kind !== 'word') return false;
  const first = t.text[0];
  if (first !== first.toUpperCase() || first === first.toLowerCase()) return false;
  if (idx === 0) return false;
  const prev = tokens[idx - 1];
  if (prev.kind === 'punct' && /[.!?\n]/.test(prev.text)) return false;
  return true;
}

// Preposition -> allowed Russian grammatical cases
const PREP_ALLOWED_CASES: Record<string, RuCase[]> = {
  // Strictly single-case prepositions
  без: ['gent'],
  безо: ['gent'],
  для: ['gent'],
  из: ['gent'],
  изо: ['gent'],
  от: ['gent'],
  ото: ['gent'],
  до: ['gent'],
  у: ['gent'],
  около: ['gent'],
  вокруг: ['gent'],
  после: ['gent'],
  кроме: ['gent'],
  вместо: ['gent'],
  ради: ['gent'],
  вследствие: ['gent'],
  ввиду: ['gent'],
  насчёт: ['gent'],
  напротив: ['gent'],
  к: ['datv'],
  ко: ['datv'],
  благодаря: ['datv'],
  согласно: ['datv'],
  вопреки: ['datv'],
  наперекор: ['datv'],
  навстречу: ['datv'],
  при: ['loct'],
  над: ['ablt'],
  перед: ['ablt'],
  передо: ['ablt'],
  через: ['accs'],
  сквозь: ['accs'],
  про: ['accs'],
  // Multi-case prepositions (used to constrain ADJF+NOUN agreement)
  в: ['accs', 'loct'],
  во: ['accs', 'loct'],
  на: ['accs', 'loct'],
  о: ['loct', 'accs'],
  об: ['loct', 'accs'],
  обо: ['loct', 'accs'],
  с: ['ablt', 'gent', 'accs'],
  со: ['ablt', 'gent', 'accs'],
  за: ['accs', 'ablt'],
  под: ['accs', 'ablt'],
  подо: ['accs', 'ablt'],
  по: ['datv', 'accs', 'loct'],
  между: ['ablt', 'gent'],
};

const STRICT_GOV_PREPS = new Set([
  'без', 'безо', 'для', 'из', 'изо', 'от', 'ото', 'до', 'у', 'около', 'вокруг',
  'после', 'кроме', 'вместо', 'ради', 'вследствие', 'ввиду', 'насчёт',
  'к', 'ко', 'благодаря', 'согласно', 'вопреки', 'наперекор',
  'при', 'над', 'перед', 'передо',
]);

export function allowsObjectCase(preposition: string, value?: RuCase): boolean {
  const c = normalizeCase(value);
  return !!c && !!PREP_ALLOWED_CASES[preposition]?.includes(c);
}

export function governedCase(preposition: string): RuCase | undefined {
  if (!STRICT_GOV_PREPS.has(preposition) || preposition === 'благодаря') return;
  return PREP_ALLOWED_CASES[preposition]?.[0];
}

const VERB_PARTICLES = new Set(['не', 'уже', 'ещё', 'еще', 'бы', 'же', 'тоже', 'сегодня', 'вчера', 'сейчас']);
const QUESTION_MARKERS = new Set(['когда', 'где', 'куда', 'откуда', 'зачем', 'почему', 'сколько', 'как', 'кто', 'кому', 'что']);
const QUESTION_HEADS = new Set([
  'сказать', 'подсказать', 'уточнить', 'сообщить', 'написать', 'рассказать', 'объяснить',
  'показать', 'спросить', 'знать', 'узнать', 'выяснить', 'понять', 'понимать', 'помнить',
  'напомнить', 'проверить', 'решить', 'видеть', 'услышать', 'представлять',
]);
const NON_CLAUSAL_TAILS = new Set(['угодно', 'попало', 'ли', 'раз', 'обычно', 'всегда', 'надо', 'следует', 'минимум', 'максимум', 'можно', 'бы', 'будто', 'только']);

const CONTRAST_STOP = new Set(['ну', 'так', 'да', 'вот', 'уж', 'неужели', 'же', 'ли',
  'буква', 'букву', 'буквы', 'буквой', 'литера', 'литерой', 'звук', 'звука', 'пункт',
  'пункта', 'пункте', 'подпункт', 'вариант', 'класс', 'группа', 'типа', 'категории',
  'витамин', 'витамина', 'латинская', 'строчная', 'заглавная', 'переменная', 'переменной']);

function isAdversative(tokens: SynToken[], index: number): boolean {
  const left = tokens[index];
  const right = tokens[index + 2];
  if (tokens[index + 1].text !== 'а' || right?.kind !== 'word') return false;
  if (['а', 'и', 'но', 'или', 'же', 'не', 'ли', 'ни', 'что', 'то', 'если', 'как'].includes(left.lower)) return false;
  if (['именно', 'также', 'значит', 'впрочем', 'ля', 'капелла'].includes(right.lower)) return false;
  if (CONTRAST_STOP.has(left.lower) || PREP_ALLOWED_CASES[left.lower] ||
      left.lower.length === 1 || left.parses.some(p => p.tag.POS === 'PREP')) return false;
  // Parallel complements in "не договор а приложение" or "не большой а маленький".
  if (tokens[index - 1]?.lower === 'не' && left.parses.some(p =>
    ['NOUN', 'ADJF', 'INFN', 'ADVB'].includes(p.tag.POS ?? '') &&
    right.parses.some(q => q.tag.POS === p.tag.POS && q.tag.CAse === p.tag.CAse)
  )) return true;
  // Look for a finite predicate on either side without crossing punctuation,
  // labels or the end of another clause. A solitary letter А is not a conjunction.
  const hasPredicate = (start: number, step: number) => {
    for (let distance = 0; distance < 5; distance++) {
      const token = tokens[start + step * distance];
      if (token?.kind !== 'word' || ['и', 'или', 'но', 'а', 'что', 'если'].includes(token.lower)) break;
      if (token.parses.some(p => p.score >= 0.1 && ['VERB', 'PRTS', 'PRED'].includes(p.tag.POS ?? ''))) return true;
    }
    return false;
  };
  return ['не', 'вот', 'я', 'ты', 'мы', 'он', 'она', 'они', 'вы', 'оно'].includes(right.lower) ||
    hasPredicate(index, -1) || hasPredicate(index + 2, 1) ||
    (left.parses.some(p => p.tag.POS === 'ADJS') && right.parses.some(p => p.tag.POS === 'NOUN')) ||
    (left.parses.some(p => p.tag.POS === 'ADJF') && right.parses.some(p => p.tag.POS === 'PREP'));
}

const RELATIVE_HEADS = new Set(['тот', 'та', 'те', 'того', 'тому', 'тех', 'теми', 'тем', 'все', 'всем', 'всех', 'никто', 'никого']);
const OBJECT_HEADS = new Set(['то', 'том', 'тем', 'тому', 'того', 'всё', 'спасибо', 'жаль']);

function introducesClause(tokens: SynToken[], index: number): boolean {
  const head = tokens[index];
  const marker = tokens[index + 1];
  const first = tokens[index + 2];
  if (first?.kind !== 'word') return false;
  if (marker.lower === 'кто' && ['куда', 'как', 'угодно', 'попало'].includes(first.lower)) return false;
  if (marker.lower === 'что' && ['то', 'либо', 'нибудь'].includes(first.lower)) return false;
  const previous = tokens[index - 1]?.lower;
  // Avoid splitting compound conjunctions («для того чтобы», «после того как»).
  const correlative =
    (marker.lower === 'кто' && RELATIVE_HEADS.has(head.lower)) ||
    (marker.lower === 'что' && (OBJECT_HEADS.has(head.lower) || previous === 'настолько') &&
      !['от', 'вместо', 'из-за', 'ввиду', 'вследствие', 'потому', 'несмотря'].includes(previous)) ||
    (marker.lower === 'чтобы' && ['то', 'том', 'тем'].includes(head.lower) &&
      ['на', 'в', 'за', 'к'].includes(previous));
  if (correlative && NON_CLAUSAL_TAILS.has(first.lower)) return false;
  const relative = marker.lower.startsWith('котор') && isPureNoun(head.parses) &&
    marker.parses.some(p => p.tag.POS === 'ADJF' && p.normalize().word === 'который');
  if (!relative && !correlative) {
    if (marker.lower === 'если') {
      if (!head.parses.some(p => p.tag.MOod === 'impr' || p.tag.MOod === 'indc')) return false;
    } else {
      if (!QUESTION_MARKERS.has(marker.lower)) return false;
      if (NON_CLAUSAL_TAILS.has(first.lower) && !(first.lower === 'можно' && marker.lower !== 'как')) return false;
      if (!head.parses.some(p => (p.tag.POS === 'VERB' || p.tag.POS === 'INFN') && QUESTION_HEADS.has(p.normalize().word))) return false;
    }
  }
  // A single interrogative ("не знаю когда") and a comparison with a noun
  // ("написал как специалист") are insufficient evidence of a subordinate clause.
  for (let j = index + 2; j < Math.min(index + 9, tokens.length); j++) {
    const word = tokens[j];
    if (word.kind !== 'word') break;
    if (!relative && ['и', 'а', 'но', 'или'].includes(word.lower)) break;
    if (word.parses.some(p => ['VERB', 'INFN', 'PRTS', 'PRED'].includes(p.tag.POS ?? '') && p.score >= 0.1)) return true;
  }
  return false;
}

// Numerals that trigger genitive/nominative mismatch in Russian ("два новых дома", "три больших проекта")
const NUMERAL_SKIP_RE = /^(?:два|две|три|четыре|оба|обе|полтора|полторы|\d+)$/;

// Substantivized adjectives that act as nouns themselves
const SUBSTANTIVIZED_ADJ_STOP = new Set([
  'выходной', 'выходные', 'знакомый', 'знакомая', 'знакомые', 'военный', 'военные',
  'взрослый', 'взрослые', 'больной', 'больные', 'рабочий', 'рабочие', 'служащий',
  'дежурный', 'прохожий', 'учёный', 'ученый', 'ведущий', 'заведующий', 'управляющий',
  'пострадавший', 'обвиняемый', 'подозреваемый', 'животное', 'насекомое', 'мороженое',
  'пирожное', 'запятая', 'набережная', 'гостиная', 'ванная', 'столовая', 'прихожая',
  'наличные', 'чаевые', 'суточные', 'данные', 'главное', 'будущее', 'прошлое',
  'настоящее', 'первый', 'второй', 'третий', 'русский', 'английский',
]);

// Linking verbs where ADJF may be a predicate followed by an unrelated oblique complement ("кажется сложным читателю")
const LINKING_VERBS = new Set([
  'быть', 'был', 'была', 'было', 'были', 'будет', 'будут', 'буду', 'будем',
  'стать', 'стал', 'стала', 'стало', 'стали', 'станет', 'станут',
  'казаться', 'кажется', 'казался', 'казалась', 'казалось', 'казались',
  'оказаться', 'оказался', 'оказалась', 'оказалось', 'оказались',
  'оставаться', 'остаётся', 'остается', 'остался', 'осталась', 'остались',
  'являться', 'является', 'являются', 'выглядеть', 'выглядит', 'выглядят',
  'считаться', 'считается', 'считаются',
]);

// Idiomatic / adverbialized gerunds that are NOT set off by commas
const GERUND_IDIOM_STOP = new Set([
  'молча', 'стоя', 'сидя', 'лёжа', 'лежа', 'шутя', 'нехотя', 'глядя', 'спеша',
  'сломя', 'спустя', 'покладая', 'смыкая', 'затаив', 'положа', 'скрепя',
  'несмотря', 'благодаря', 'включая', 'исключая', 'начиная', 'кончая',
  'играючи', 'припеваючи', 'крадучись', 'очертя', 'разинув',
]);

const CASE_LABELS_RU: Record<string, string> = {
  nomn: 'именительном',
  gent: 'родительном',
  datv: 'дательном',
  accs: 'винительном',
  ablt: 'творительном',
  loct: 'предложном',
};

function isPureAdj(parses: MorphParse[]): boolean {
  if (parses.length === 0) return false;
  const hasAdj = parses.some((p) => p.tag.POS === 'ADJF' && p.score >= 0.05);
  if (!hasAdj) return false;
  const hasQualAdj = parses.some((p) => p.tag.POS === 'ADJF' && Boolean(p.tag.Qual));
  const hasConflictingPos = parses.some((p) => {
    const pos = p.tag.POS ?? '';
    if (pos === 'NOUN') return !hasQualAdj && p.score >= 0.15;
    return ['VERB', 'INFN', 'ADVB', 'PREP', 'CONJ', 'PRCL', 'NUMR', 'NPRO', 'PRED', 'INTJ'].includes(pos);
  });
  return !hasConflictingPos;
}

function isPureNoun(parses: MorphParse[]): boolean {
  if (parses.length === 0) return false;
  const hasNoun = parses.some((p) => p.tag.POS === 'NOUN');
  if (!hasNoun) return false;
  const hasDisqualifying = parses.some(
    (p) =>
      Boolean(p.tag.Fixd) ||
      Boolean(p.tag.Abbr) ||
      Boolean(p.tag.Name) ||
      Boolean(p.tag.Surn) ||
      Boolean(p.tag.Patr) ||
      Boolean(p.tag.Geox) ||
      Boolean(p.tag.Orgn) ||
      ['VERB', 'INFN', 'ADVB', 'PREP', 'CONJ', 'PRCL', 'ADJF', 'ADJS', 'PRTF', 'PRTS', 'GRND', 'NUMR', 'NPRO', 'PRED', 'INTJ'].includes(
        p.tag.POS ?? ''
      )
  );
  return !hasDisqualifying;
}

function isPureParticiple(parses: MorphParse[]): boolean {
  if (parses.length === 0) return false;
  const hasPrtf = parses.some((p) => p.tag.POS === 'PRTF');
  if (!hasPrtf) return false;
  // Exclude adjectivized participles (also tagged ADJF/NOUN) and verbs
  const hasConflict = parses.some((p) =>
    ['ADJF', 'NOUN', 'VERB', 'INFN', 'ADVB', 'PREP', 'CONJ', 'PRCL'].includes(p.tag.POS ?? '')
  );
  return !hasConflict;
}

function isPureGerund(parses: MorphParse[]): boolean {
  if (parses.length === 0) return false;
  const hasGrnd = parses.some((p) => p.tag.POS === 'GRND');
  if (!hasGrnd) return false;
  const hasConflict = parses.some((p) =>
    ['PREP', 'CONJ', 'ADVB', 'NOUN', 'ADJF', 'PRCL', 'VERB'].includes(p.tag.POS ?? '')
  );
  return !hasConflict;
}

function isPureIndicativeVerb(parses: MorphParse[]): boolean {
  if (parses.length === 0) return false;
  const hasVerb = parses.some((p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc');
  if (!hasVerb) return false;
  const hasConflict = parses.some((p) =>
    ['NOUN', 'ADJF', 'ADJS', 'ADVB', 'PREP', 'CONJ', 'PRCL', 'INFN', 'NUMR', 'NPRO'].includes(
      p.tag.POS ?? ''
    ) || p.tag.MOod === 'impr'
  );
  return !hasConflict;
}

function pairAgrees(a: MorphParse, b: MorphParse, allowedCases?: RuCase[]): boolean {
  const ca = normalizeCase(a.tag.CAse);
  const cb = normalizeCase(b.tag.CAse);
  if (!ca || !cb || ca !== cb) return false;
  if (allowedCases && !allowedCases.includes(ca)) return false;
  // In «ужас происходящего» the only accusative participle reading
  // requires an animate object. The inanimate noun takes a genitive instead.
  if (ca === 'accs') {
    const [noun, modifier] = a.tag.POS === 'NOUN' ? [a, b] : [b, a];
    if (noun.tag.POS === 'NOUN' && (modifier.tag.POS === 'ADJF' || modifier.tag.POS === 'PRTF')) {
      if (noun.tag.stat.includes('inan') && modifier.tag.flex.includes('anim')) return false;
      if (noun.tag.stat.includes('anim') && modifier.tag.flex.includes('inan')) return false;
    }
  }
  // Quantified time spans permit plural modifiers («за последние полгода»).
  if (b.word === 'полгода' && a.tag.NMbr === 'plur' && (ca === 'nomn' || ca === 'accs')) return true;
  if (a.tag.NMbr !== b.tag.NMbr) return false;
  if (a.tag.NMbr === 'sing') {
    // Common-gender nouns accept either agreement («этот судья»,
    // «эта судья»). Keep the case and number checks above.
    if (a.tag.POS === 'ADJF' && b.tag.POS === 'NOUN' &&
        (a.tag.GNdr === 'masc' || a.tag.GNdr === 'femn') &&
        (b.tag['Ms-f'] || ['бездарь', 'умница', 'молодчина', 'сирота', 'неряха', 'коллега'].includes(b.word))) return true;
    if (a.tag.GNdr && b.tag.GNdr && a.tag.GNdr !== b.tag.GNdr) return false;
  }
  return true;
}

function anyPairAgrees(
  parsesA: MorphParse[],
  parsesB: MorphParse[],
  allowedCases?: RuCase[]
): boolean {
  for (const a of parsesA) {
    for (const b of parsesB) {
      if (pairAgrees(a, b, allowedCases)) return true;
    }
  }
  return false;
}

function pickBestTargetNounParse(
  nounParses: MorphParse[],
  allowedCases?: RuCase[]
): MorphParse | null {
  const filtered = allowedCases
    ? nounParses.filter((p) => {
        const c = normalizeCase(p.tag.CAse);
        return Boolean(c && allowedCases.includes(c));
      })
    : nounParses;
  if (filtered.length === 0) return null;
  // Prefer higher-score parse; when tied, prefer loct over accs for "в/на/о"
  return [...filtered].sort((a, b) => b.score - a.score)[0];
}

function inflectSafe(parse: MorphParse, targetGrams: string[]): string | null {
  try {
    // Inflecting without Supr silently turns «важнейших» into «важным».
    const res = parse.inflect(parse.tag.Supr ? [...targetGrams, 'Supr'] : targetGrams);
    if (res && typeof res.word === 'string' && res.word.length > 0) {
      return res.word;
    }
  } catch {
    // Ignore inflection edge cases
  }
  return null;
}

// The accusative plural (and masculine singular) has two different forms.
// Without animacy Az may produce «новых письма» instead of «новые письма».
function agreeingModifier(parse: MorphParse, noun: MorphParse, grams: string[]) {
  if (grams.includes('accs') && (grams.includes('plur') || grams.includes('masc'))) {
    const animacy = noun.tag.stat.find(tag => tag === 'anim' || tag === 'inan');
    if (!animacy) return null;
    return inflectModifier(parse, [...grams, animacy]);
  }
  return inflectModifier(parse, grams);
}

function inflectModifier(parse: MorphParse, grams: string[]): string | null {
  if (parse.tag.POS !== 'PRTF') {
    const target = inflectSafe(parse, parse.tag.Anum ? [...grams, 'ADJF', 'Anum'] : grams);
    if (parse.tag.Anum && /^перв/.test(parse.word) && !target?.startsWith('перв')) return null;
    return target;
  }
  // Without voice and tense a participle may turn into a different form
  // of the verb («утверждённых» → «утвердившим»).
  const voice = parse.tag.pssv ? 'pssv' : parse.tag.actv ? 'actv' : null;
  if (!voice || !parse.tag.TEns) return null;
  return inflectSafe(parse, [...grams, 'PRTF', voice, parse.tag.TEns]);
}

// Allow a short, unambiguous noun phrase at the start of a clause. Never
// search through arbitrary words for the "nearest" possible subject.
const CLAUSE_HEADS = new Set(['если', 'когда', 'что', 'чтобы', 'поскольку', 'пока', 'хотя']);
const ADVERBIAL_HEADS = new Set(['сейчас', 'сегодня', 'вчера', 'завтра', 'недавно', 'теперь', 'здесь', 'снова']);
const QUANTITY_HEADS = new Set([
  'часть', 'доля', 'большинство', 'меньшинство', 'половина', 'треть', 'четверть',
  'ряд', 'множество', 'масса', 'пара', 'группа', 'десяток', 'сотня', 'тысяча', 'миллион',
]);
const TIME_MEASURES = new Set([
  'секунда', 'минута', 'час', 'день', 'ночь', 'сутки', 'неделя', 'месяц', 'год',
  'век', 'утро', 'вечер', 'зима', 'весна', 'лето', 'осень', 'время', 'жизнь',
]);

// Only verbs with a single bare nominal complement. In particular, do not
// generalise this to «удовлетворять» (запрос / требованиям), «ждать» or
// «помогать» whose case frames depend on sense and other arguments.
const OBJECT_CASE = new Map<string, RuCase>();
for (const [gram, lemmas] of [
  ['datv', ['соответствовать', 'противоречить', 'содействовать', 'способствовать',
    'препятствовать', 'противостоять', 'подчиняться', 'подчиниться']],
  ['gent', ['избегать', 'избежать', 'касаться', 'коснуться',
    'добиваться', 'добиться', 'достигать', 'достигнуть', 'придерживаться']],
  ['ablt', ['управлять', 'руководить', 'распоряжаться', 'распорядиться', 'гордиться',
    'воспользоваться', 'пользоваться', 'интересоваться', 'обладать', 'руководствоваться']],
] as const) {
  for (const lemma of lemmas) OBJECT_CASE.set(lemma, gram);
}

function governedObject(tokens: SynToken[], index: number, text: string) {
  const head = tokens[index];
  // «Мы управляем» disambiguates a verb that can also be a short adjective.
  const personal = tokens[index - 1]?.lower === 'мы' &&
    head.parses.some(p => p.tag.PErs === '1per' && p.tag.NMbr === 'plur');
  const verbs = personal ? head.parses.filter(p => p.tag.POS === 'VERB' && p.tag.PErs === '1per') : head.parses;
  if (!verbs.length || verbs.some(p => p.tag.POS !== 'VERB' && p.tag.POS !== 'INFN')) return;
  const lemma = verbs[0].normalize().word;
  let required = OBJECT_CASE.get(lemma);
  let startIndex = index + 1;
  if ((lemma === 'уделять' || lemma === 'уделить') && tokens[startIndex]?.lower === 'внимание') {
    required = 'datv';
    startIndex++;
  }
  if (!required || verbs.some(p => p.normalize().word !== lemma)) return;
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
  const adjectives = modifier?.parses.filter(p => p.tag.POS === 'ADJF');
  for (const p of noun.parses) {
    const readings = adjectives ? adjectives.filter(a => pairAgrees(a, p)) : [null];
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
  if (nounTargets.size !== 1 || !targets.size || targets.size > 2 ||
    targets.has(text.slice(first.start, noun.end))) return;
  const governor = text.slice(head.start, first.start).trim();
  return {
    start: first.start, end: noun.end, replacements: [...targets],
    reason: `После «${governor}» дополнение ставится в ${CASE_LABELS_RU[required]} падеже.`,
  };
}

const MODAL_INF_LEMMAS = new Set([
  'мочь', 'смочь', 'хотеть', 'захотеть', 'должный', 'стоить', 'остаться', 'оставаться',
  'успеть', 'успевать', 'помочь', 'помогать', 'решить', 'решать', 'предпочесть', 'предпочитать',
  'начать', 'начинать', 'стать', 'перестать', 'переставать', 'продолжить', 'продолжать',
  'пытаться', 'попытаться', 'стараться', 'постараться', 'собираться', 'готовый', 'рад',
  'любить', 'уметь', 'бояться', 'приходиться', 'прийтись', 'удаться', 'удаваться',
  'просить', 'попросить', 'предложить', 'предлагать', 'позволить', 'позволять',
  'разрешить', 'разрешать', 'запретить', 'запрещать', 'научиться', 'учиться',
  'привыкнуть', 'привыкать', 'забыть', 'забывать', 'обещать', 'планировать',
  'мечтать', 'надеяться', 'попробовать', 'пробовать', 'хватать', 'хватить', 'заставить', 'вынудить', 'вынуждать', 'уговорить', 'заставлять',
]);
const MODAL_INF_WORDS = new Set([
  'нужно', 'надо', 'можно', 'нельзя', 'стоит', 'пора', 'должен', 'должна', 'должно', 'должны',
  'невозможно', 'необходимо', 'желательно', 'бесполезно', 'важно', 'трудно', 'сложно', 'легко',
  'нечего', 'некому', 'некуда', 'незачем', 'хватало', 'хватит', 'осталось', 'остаётся', 'остается',
  'придётся', 'придется', 'пришлось', 'удастся', 'удалось', 'чтобы',
]);
const IMPERSONAL_REFLEXIVE_INF = new Set([
  'вериться', 'поздоровиться', 'нездоровиться', 'смеркаться', 'хотеться', 'думаться', 'казаться',
  'мерещиться', 'прийтись', 'удаться', 'нравиться', 'понадобиться', 'остаться',
]);
const CLAUSE_SPLIT_WORDS = new Set([
  'что', 'когда', 'если', 'хотя', 'потому', 'поскольку', 'но', 'а', 'зато', 'однако',
  'который', 'которая', 'которое', 'которые', 'где', 'пока', 'поэтому',
]);

function getClauseBounds(tokens: SynToken[], idx: number): [number, number] {
  let left = idx;
  while (left > 0) {
    const prev = tokens[left - 1];
    if (prev.kind === 'punct' && /^[.!?;:\n—–]$/.test(prev.text)) break;
    if (prev.kind === 'punct' && prev.text === ',') {
      // Allow short parenthetical like ", пожалуйста," inside the same clause
      const beforeComma = tokens[left - 2];
      const twoBefore = tokens[left - 3];
      if (
        beforeComma?.kind === 'word' &&
        ['пожалуйста', 'конечно', 'наверное', 'кажется', 'возможно', 'видимо', 'кстати'].includes(beforeComma.lower) &&
        twoBefore?.kind === 'punct' &&
        twoBefore.text === ','
      ) {
        left -= 3;
        continue;
      }
      break;
    }
    if (prev.kind === 'word' && CLAUSE_SPLIT_WORDS.has(prev.lower)) break;
    left--;
  }
  let right = idx;
  while (right + 1 < tokens.length) {
    const next = tokens[right + 1];
    if (next.kind === 'punct' && /^[.!?;:\n—–]$/.test(next.text)) break;
    if (next.kind === 'punct' && next.text === ',') {
      const afterComma = tokens[right + 2];
      const twoAfter = tokens[right + 3];
      if (
        afterComma?.kind === 'word' &&
        ['пожалуйста', 'конечно', 'наверное', 'кажется', 'возможно', 'видимо', 'кстати'].includes(afterComma.lower) &&
        twoAfter?.kind === 'punct' &&
        twoAfter.text === ','
      ) {
        right += 3;
        continue;
      }
      break;
    }
    if (next.kind === 'word' && CLAUSE_SPLIT_WORDS.has(next.lower)) break;
    right++;
  }
  return [left, right];
}

function tokenIsModalGovernor(tok: SynToken): boolean {
  if (tok.kind !== 'word') return false;
  if (MODAL_INF_WORDS.has(tok.lower)) return true;
  return tok.parses.some(
    (p) =>
      ['VERB', 'INFN', 'ADJS', 'PRED', 'PRTS'].includes(p.tag.POS ?? '') &&
      MODAL_INF_LEMMAS.has(p.normalize().word)
  );
}

function resolveTsyaClauseIssue(
  tokens: SynToken[],
  idx: number,
  morph: RussianMorphAnalyzer
): { replacements: string[]; explanation: string } | null {
  const tok = tokens[idx];
  const lower = tok.lower;
  if (lower.length < 5) return null;
  const isTsya = lower.endsWith('тся');
  const isTtsya = lower.endsWith('ться');
  if (!isTsya && !isTtsya) return null;

  const [cStart, cEnd] = getClauseBounds(tokens, idx);
  let hasModalBefore = false;
  let hasModalAfter = false;
  let hasClauseStartInterrogative = false;
  let hasOtherFiniteVerb = false;
  let hasDativeExperiencer = false;
  let nomSubject: { num: 'sing' | 'plur'; tok: SynToken } | null = null;

  for (let k = cStart; k <= cEnd; k++) {
    if (k === idx) continue;
    const tk = tokens[k];
    if (tk.kind !== 'word') continue;

    if (k === cStart && /^(?:зачем|куда|как|почему|чтобы)$/.test(tk.lower)) {
      hasClauseStartInterrogative = true;
    }
    // A missing comma before the second half of «если … то» must not let
    // an infinitive from the condition govern the predicate of the result.
    if (k < idx && tk.lower === 'то' && tokens[cStart - 1]?.lower === 'если') {
      hasModalBefore = false;
      nomSubject = null;
      continue;
    }
    if (tokenIsModalGovernor(tk)) {
      if (k < idx) hasModalBefore = true;
      else hasModalAfter = true;
    }
    if (
      tk.parses.some((p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc' && p.score >= 0.1) &&
      !tk.parses.some((p) => p.tag.POS === 'NOUN' && p.score >= 0.3)
    ) {
      hasOtherFiniteVerb = true;
    }
    if (
      ['мне', 'тебе', 'ему', 'ей', 'нам', 'вам', 'им', 'никому', 'тому'].includes(tk.lower) ||
      (isPureNoun(tk.parses) && tk.parses.some((p) => p.tag.CAse === 'datv' && p.tag.anim))
    ) {
      hasDativeExperiencer = true;
    }
    if (!nomSubject) {
      // Check nominative 3rd-person subject (pronoun or unambiguous noun)
      if (['он', 'она', 'оно', 'это', 'всё', 'все', 'никто', 'ничто'].includes(tk.lower)) {
        nomSubject = { num: tk.lower === 'все' ? 'plur' : 'sing', tok: tk };
      } else if (tk.lower === 'они') {
        nomSubject = { num: 'plur', tok: tk };
      } else if (
        isPureNoun(tk.parses) &&
        tk.parses.some((p) => p.tag.CAse === 'nomn') &&
        !(k > cStart && PREP_ALLOWED_CASES[tokens[k - 1]?.lower])
      ) {
        const nom = tk.parses.find((p) => p.tag.CAse === 'nomn');
        if (nom?.tag.NMbr) {
          nomSubject = { num: nom.tag.NMbr, tok: tk };
        }
      }
    }
  }

  // Case A: written "-тся", but clause governs an infinitive "-ться"
  if (isTsya) {
    const infCandidate = lower.endsWith('стся')
      ? `${lower.slice(0, -4)}сться`
      : `${lower.slice(0, -3)}ться`;
    const infParses = morph
      .parse(infCandidate)
      .filter((p) => p.parser === 'Dictionary' && p.tag.POS === 'INFN');
    if (infParses.length === 0) {
      // «Вернётся» → «вернуться» changes the stem too. Recover the
      // dictionary infinitive only next to a verb that governs one.
      const prev = tokens[idx - 1];
      if (!hasModalBefore || !prev || !tokenIsModalGovernor(prev) ||
          !prev.parses.some(p => p.tag.POS === 'VERB' && p.tag.TEns === 'past')) return null;
      const lemmas = new Set(tok.parses.filter(p => p.tag.POS === 'VERB' && p.tag.PErs === '3per' &&
        p.tag.NMbr === 'sing' && p.tag.TEns === 'futr').map(p => p.normalize().word));
      const [lemma] = lemmas;
      if (lemmas.size !== 1 || !lemma.endsWith('ться') ||
          !morph.parse(lemma).some(p => p.parser === 'Dictionary' && p.tag.POS === 'INFN')) return null;
      return { replacements: [matchInitialCase(tok.text, lemma)],
        explanation: 'После «' + prev.text + '» здесь нужен инфинитив. Проверьте, не пропущен ли союз.' };
    }

    // Require clear modal/auxiliary governor OR subjectless "Зачем ... заморачиватся?"
    const needsInf =
      (tokens[idx - 3]?.lower === 'не' &&
        /^(?:к|с|от|на|за|о|для|в)$/.test(tokens[idx - 2]?.lower) &&
        /^(?:кому|кем|кого|чему|чем|чего|что|ком)$/.test(tokens[idx - 1]?.lower)) ||
      hasModalBefore ||
      (hasModalAfter && tokens[cEnd]?.lower !== 'ли' && tokens.slice(idx + 1, cEnd + 1).some((t) =>
        ['должен', 'должна', 'должно', 'должны', 'хватало', 'стоит', 'нужно', 'надо', 'можно', 'нельзя'].includes(t.lower)
      )) ||
      (hasClauseStartInterrogative &&
        ['зачем', 'куда', 'чтобы'].includes(tokens[cStart]?.lower) &&
        !hasOtherFiniteVerb &&
        !nomSubject);

    if (!needsInf) return null;

    // Guard against "Он хочет, чтобы заказ доставился / закончится" or finite relative clause where a 3rd-person subject governs this verb
    if (
      nomSubject &&
      nomSubject.tok.start > (tokens[cStart]?.start ?? 0) &&
      !hasModalBefore &&
      !hasModalAfter
    ) {
      return null;
    }
    // Guard against "Я знаю, как он злится" (nominative 3sg subject right before -тся!)
    if (
      nomSubject &&
      !['я', 'мы', 'ты', 'вы'].includes(nomSubject.tok.lower) &&
      tokens[idx - 1]?.lower === nomSubject.tok.lower
    ) {
      return null;
    }

    const fixed = matchInitialCase(tok.text, infCandidate);
    return {
      replacements: [fixed],
      explanation: `Глагол стоит в неопределённой форме («что делать / что сделать?»), поэтому нужен мягкий знак: «${fixed}».`,
    };
  }

  // Case B: written "-ться", but clause has NO infinitive governor and has a clear 3rd-person subject or impersonal dative
  if (isTtsya) {
    if (hasModalBefore || hasModalAfter || hasOtherFiniteVerb) return null;
    // A neighbouring misspelling can conceal the governing verb.
    if (tokens[idx - 1]?.kind === 'word' && !tokens[idx - 1].parses.length) return null;
    if (['чтобы', 'зачем', 'куда', 'как'].includes(tokens[cStart]?.lower) ||
        tokens.slice(cStart, idx).some(t => t.parses.some(p => p.tag.POS === 'INFN') ||
          /^не(?:успел[аои]?|может|хочет|смог(?:л[аои])?|решил[аои]?)$/.test(t.lower))) {
      return null;
    }
    // Skip headline / bare infinitive questions like "Смириться или бороться?"
    const infParses = tok.parses.filter((p) => p.tag.POS === 'INFN');
    if (infParses.length === 0) return null;

    const targetNum: 'sing' | 'plur' | null =
      IMPERSONAL_REFLEXIVE_INF.has(lower) && !nomSubject &&
      (hasDativeExperiencer || (tokens[idx - 1]?.lower === 'не' &&
        ['вериться', 'поздоровиться'].includes(lower) &&
        (idx - 1 === cStart || tokens[idx + 1]?.lower === ',')))
        ? 'sing'
        : nomSubject
          ? nomSubject.num
          : null;

    if (!targetNum) return null;

    // Handle Russian 1st-conjugation exception: стелиться -> стелется (not colloquial стелится)
    let finiteForm =
      lower === 'стелиться' && targetNum === 'sing'
        ? 'стелется'
        : inflectSafe(infParses[0], ['VERB', 'indc', ...(infParses[0].tag.Impe ? [infParses[0].tag.perf ? 'futr' : 'pres'] : ['3per']), targetNum]);
    if (!finiteForm || !finiteForm.endsWith('тся') || finiteForm === lower) return null;

    const fixed = matchInitialCase(tok.text, finiteForm);
    return {
      replacements: [fixed],
      explanation: `Глагол стоит в 3-м лице («что делает / сделает?»), поэтому мягкий знак не нужен: «${fixed}».`,
    };
  }

  return null;
}

function atClauseStart(tokens: SynToken[], index: number, subjects: MorphParse[]): boolean {
  let prev = index - 1;
  for (let count = 0; count < 2 && prev >= 0; count++) {
    // Limit this to modifiers agreeing with the nominative reading.
    const modifier = tokens[prev].parses.filter(p => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF');
    if (!modifier.length || !anyPairAgrees(modifier, subjects)) break;
    prev--;
  }
  if (ADVERBIAL_HEADS.has(tokens[prev]?.lower)) prev--;
  if (prev > 0) {
    let first = prev;
    while (first > 0 && prev - first < 3 && tokens[first - 1].kind === 'word') first--;
    if ((first === 0 || /^[.!?\n]$/.test(tokens[first - 1].lower)) &&
        initialPrepositionalPhrase(tokens, first, prev + 1) &&
        !tokens[index].parses.some(p => p.tag.CAse === 'gent')) return true;
  }
  const boundary = tokens[prev];
  return !boundary || /^[.!?;:\n]$/.test(boundary.text) || CLAUSE_HEADS.has(boundary.lower);
}

function shortPredicate(parses: MorphParse[]): MorphParse[] {
  // "готов" also has a rare reading as the genitive plural of "гот".
  if (parses.some(p => p.tag.POS !== 'ADJS' && p.tag.POS !== 'PRTS' &&
    !(p.tag.POS === 'NOUN' && p.score < 0.05))) return [];
  return parses.filter(p => p.tag.POS === 'ADJS' || p.tag.POS === 'PRTS');
}

// A correctly inflected auxiliary supplies independent evidence for the
// subject and lets us check the second half of a compound predicate.
function compoundPredicate(tokens: SynToken[], index: number, number?: string, gender?: string) {
  const auxiliary = tokens[index];
  if (!auxiliary || !LINKING_VERBS.has(auxiliary.lower)) return index;
  const agrees = auxiliary.parses.some(p => p.tag.POS === 'VERB' && p.tag.NMbr === number &&
    (!gender || !p.tag.GNdr || p.tag.GNdr === gender));
  if (!agrees) return index;
  let k = index + 1;
  for (let skipped = 0; skipped < 2 && VERB_PARTICLES.has(tokens[k]?.lower); skipped++) k++;
  return tokens[k] && shortPredicate(tokens[k].parses).length ? k : index;
}

function nounPredicate(tokens: SynToken[], index: number): number {
  const noun = tokens[index];
  // Allow nouns like "гости" (which also have a rare imperative reading) when preceded by an agreeing modifier ("Наши гости")
  const hasAgreeingModBefore =
    index > 0 &&
    tokens[index - 1]?.kind === 'word' &&
    tokens[index - 1].parses.some((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF') &&
    anyPairAgrees(
      tokens[index - 1].parses.filter((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF'),
      noun.parses.filter((p) => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn')
    );
  const nounValid =
    isPureNoun(noun.parses) ||
    (hasAgreeingModBefore && noun.parses.some((p) => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn' && p.score >= 0.4));
  if (!nounValid) return -1;
  const subjects = noun.parses.filter(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn');
  if (!subjects.length || !atClauseStart(tokens, index, subjects)) return -1;
  let j = index + 1;
  // «Заявка клиента поступила» or «Показатели за март оказались».
  const complement = tokens[j]?.parses;
  if (complement && isPureNoun(complement) && complement.some(p => p.tag.CAse === 'gent')) {
    if (QUANTITY_HEADS.has(noun.lower) ||
      (noun.lower !== 'срок' && complement.some(p => p.tag.CAse === 'nomn') &&
        !complement.some(p => p.tag.CAse === 'gent' && p.score >= 0.8))) return -1;
    j++;
    // «Срок хранения моего заказа» contains a second dependent genitive.
    if (noun.lower === 'срок' && ['хранения', 'действия', 'доставки', 'возврата', 'выполнения'].includes(tokens[index + 1].lower)) {
      if (tokens[j]?.parses.some(p => p.tag.POS === 'ADJF' && p.tag.CAse === 'gent')) j++;
      if (tokens[j]?.parses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'gent')) j++;
    }
  } else if (
    tokens[j]?.kind === 'word' &&
    PREP_ALLOWED_CASES[tokens[j].lower] &&
    tokens[j + 1]?.kind === 'word' &&
    tokens[j + 1].parses.some((p) => p.tag.POS === 'NOUN' || p.tag.POS === 'ADJF')
  ) {
    // Allow one short prepositional modifier like "Показатели за март оказалась..."
    j += 2;
    if (
      tokens[j - 1].parses.some((p) => p.tag.POS === 'ADJF') &&
      tokens[j]?.kind === 'word' &&
      tokens[j].parses.some((p) => p.tag.POS === 'NOUN')
    ) {
      j++;
    }
  }
  for (let skipped = 0; skipped < 2 && VERB_PARTICLES.has(tokens[j]?.lower); skipped++) j++;
  return compoundPredicate(tokens, j, subjects[0].tag.NMbr, subjects[0].tag.GNdr);
}

// Agreement follows the head word of a familiar abbreviation.
const ABBREVIATION_AGREEMENT: Record<string, string[]> = {
  МЧС: ['sing', 'neut'], МВД: ['sing', 'neut'], МИД: ['sing', 'masc'],
  ГИБДД: ['sing', 'femn'], ООН: ['sing', 'femn'], ФНС: ['sing', 'femn'],
  ФАС: ['sing', 'femn'], РЖД: ['plur'], СМИ: ['plur'],
};

function nounPredicateFix(tokens: SynToken[], index: number, j: number): string | null {
  const noun = tokens[index];
  // Reciprocal constructions are adverbials even at the start of a clause.
  if (noun.lower === 'друг' && /^(?:за|с|перед|от|к|на|для|о|под|без)$/.test(tokens[index + 1]?.lower) &&
      /^друг(?:а|у|ом|е)$/.test(tokens[index + 2]?.lower)) return null;
  const predicate = tokens[j];
  if (!predicate?.parses.length || isMidSentenceCapitalized(tokens, j)) return null;
  const subjects = noun.parses.filter(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn');
  const { NMbr: number, GNdr: gender } = subjects[0].tag;
  if (!number || (number === 'sing' && !gender)) return null;
  if (subjects.some(({ tag }) => tag.NMbr !== number || (number === 'sing' && (tag.GNdr !== gender || tag['Ms-f'])))) return null;

  // Handle neuter short-adjective / adverb ambiguity ("Кнопка входа неактивно уже час" -> "неактивна")
  // Never fire when followed by another predicate/short-adj ("сервер временно недоступен").
  const adjsWithAdvb =
    !isPureIndicativeVerb(predicate.parses) &&
    predicate.parses.some((p) => p.tag.POS === 'ADJS' && p.tag.GNdr === 'neut') &&
    predicate.parses.every((p) => p.tag.POS === 'ADJS' || p.tag.POS === 'ADVB') &&
    (number === 'plur' || gender !== 'neut') &&
    !/^(?:временно|постоянно|обычно|часто|редко|быстро|медленно|долго|сразу|точно|полностью|частично|сильно|слабо|плохо|хорошо|отлично|нормально|правильно|неправильно)$/.test(predicate.lower) &&
    !tokens.slice(j + 1, j + 4).some((t) =>
      t.kind === 'word' &&
      t.parses.some((p) => ['VERB', 'INFN', 'PRTS', 'ADJS', 'PRED'].includes(p.tag.POS ?? ''))
    );

  const verbs = isPureIndicativeVerb(predicate.parses)
    ? predicate.parses
    : adjsWithAdvb
      ? predicate.parses.filter((p) => p.tag.POS === 'ADJS')
      : shortPredicate(predicate.parses);
  if (!verbs.length || QUANTITY_HEADS.has(noun.lower)) return null;
  // «Письма не было», «денег поступило мало», «Соли хватило».
  if (noun.parses.some(p => p.tag.CAse === 'gent') &&
    (tokens[j - 1]?.lower === 'не' || verbs.some(p => p.tag.GNdr === 'neut'))) return null;
  if (noun.parses.some(p => p.tag.CAse === 'accs')) {
    // An apparent subject may actually be an object ("Заказ отправили",
    // "Документы проверяет секретарь", "Деньги перевёл мой знакомый", "Зам. директора подписал").
    // Only allow plural inanimate subject + 3sg non-past transitive verb when no post-verbal animate/pronoun subject exists.
    const hasPostVerbalSingSubject = tokens.slice(j + 1, j + 6).some((t, offset) =>
      !PREP_ALLOWED_CASES[tokens[j + offset]?.lower] &&
      t.kind === 'word' &&
      t.parses.some(
        (p) =>
          (p.tag.POS === 'NOUN' && (p.tag.anim || !t.parses.some(q => q.tag.CAse === 'accs')) && p.tag.CAse === 'nomn' && p.tag.NMbr === 'sing') ||
          (p.tag.POS === 'NPRO' && p.tag.CAse === 'nomn' && p.tag.NMbr === 'sing')
      )
    );
    const isPluralSubjWithSingVerb =
      number === 'plur' &&
      !noun.parses.some((p) => p.tag.CAse === 'gent' && p.tag.NMbr === 'sing') &&
      verbs.every((p) => p.tag.POS === 'VERB' && p.tag.NMbr === 'sing' && p.tag.TEns !== 'past') &&
      tokens[j + 1]?.kind === 'word' &&
      !hasPostVerbalSingSubject;
    const department = ['отдел', 'отделение', 'магазин', 'филиал', 'офис', 'склад'].includes(noun.lower) &&
      verbs.every(p => p.tag.NMbr === 'plur' && p.tag.TEns !== 'past' &&
        ['получать', 'получить', 'принимать', 'предоставлять', 'обслуживать'].includes(p.normalize().word)) &&
      tokens[j + 1]?.parses.some(p => p.tag.CAse === 'accs' && !p.tag.anim);
    const moved = ['отдел', 'офис', 'магазин', 'склад'].includes(noun.lower) &&
      verbs.every(p => p.normalize().word === 'переехать') && ['на', 'в', 'из'].includes(tokens[j + 1]?.lower);
    if (!department && !moved && !isPluralSubjWithSingVerb && verbs.some(p => p.tag.POS === 'VERB' && !p.tag.intr)) return null;
    const isPluralWatch =
      noun.lower === 'часы' &&
      index > 0 &&
      ['эти', 'мои', 'твои', 'наши', 'ваши', 'новые', 'старые', 'наручные', 'настенные'].includes(tokens[index - 1]?.lower);
    if (!isPluralWatch && subjects.some(p => TIME_MEASURES.has(p.normalize().word))) return null;
    for (let k = j + 1; k < j + 6 && tokens[k]?.kind === 'word'; k++) {
      if (tokens[k].parses.some(p => p.tag.POS === 'INFN')) return null;
    }
  }
  if (verbs.some(({ tag }) => {
    if (tag.PErs && tag.PErs !== '3per') return true;
    if (number !== tag.NMbr) return false;
    // Allow Russian profession-noun agreement ("Наш врач согласна", "Старший бухгалтер сообщила"),
    // NEVER feminine subject + masculine predicate ("Стажёрка готов").
    const mascProfessionWithFemnPred =
      number === 'sing' && gender === 'masc' && subjects.some(p => p.tag.anim) && tag.GNdr === 'femn';
    return number === 'plur' || !tag.GNdr || tag.GNdr === gender || mascProfessionWithFemnPred;
  })) return null;
  const forms = new Set(verbs.map(p => {
    const grams = [p.tag.POS!, number];
    if (p.tag.TEns) grams.push(p.tag.TEns);
    if (p.tag.PErs) grams.push('3per');
    else if (number === 'sing' && gender) grams.push(gender);
    return inflectSafe(p, grams);
  }));
  return forms.size === 1 ? [...forms][0] : null;
}

/**
 * Runs offline OpenCorpora-powered Russian syntax, agreement, preposition government,
 * and participle/gerund punctuation checks (0 external calls, ~1-2 ms per paragraph).
 */
// Check agreement from right to left only when a transitive verb cannot
// turn the apparent subject into an object. A passive short participle
// and a preceding definite modifier are useful disambiguators.
const INVERTIBLE = new Set([
  'появиться', 'появляться', 'исчезнуть', 'исчезать', 'остаться', 'оставаться',
  'лежать', 'стоять', 'висеть', 'находиться', 'храниться', 'пропасть', 'располагаться',
  'сломаться', 'начаться', 'закончиться', 'открыться', 'закрыться', 'поступить',
  'приходить', 'прийти', 'потребоваться', 'понадобиться', 'поменяться', 'измениться',
  'отобразиться', 'отображаться', 'загрузиться', 'установиться', 'сохраниться',
]);

function invertedAgreement(ts: SynToken[], index: number) {
  const predicate = ts[index];
  // «Стояло» and «лежал» can also be short adjectives. Use the past
  // verb only with an initial prepositional group and a following noun.
  const locative = index > 1 && ts[index - 1].kind === 'word' &&
    predicate.parses.some(p => p.tag.POS === 'ADJS') &&
    predicate.parses.some(p => p.tag.POS === 'VERB' && p.tag.TEns === 'past' &&
      ['стоять', 'лежать'].includes(p.normalize().word));
  const parses = locative ? predicate.parses.filter(p => p.tag.POS !== 'ADJS') : predicate.parses;
  if (!parses.length || parses.some(p =>
      p.tag.POS !== 'PRTS' && !(p.tag.POS === 'VERB' && p.tag.TEns === 'past'))) return;
  const auxiliary = /^(?:перестал|начал|продолжил|стал)(?:а|о|и)?$/.test(predicate.lower);
  const objectBefore = /^(?:меня|тебя|его|её|ее|нас|вас|их)$/.test(ts[index - 1]?.lower);
  if (!parses.every(p => p.tag.POS === 'PRTS' || INVERTIBLE.has(p.normalize().word) ||
      (objectBefore && p.tag.stat.includes('tran')) || auxiliary)) return;
  let j = index + 1;
  if (auxiliary) {
    if (!ts[j]?.parses.some(p => p.tag.POS === 'INFN' && p.tag.stat.includes('intr'))) return;
    j++;
  }
  const modifier = ts[j]?.parses.filter(p => p.tag.POS === 'ADJF' && p.tag.CAse === 'nomn') ?? [];
  if (modifier.length) j++;
  const noun = ts[j];
  if (!noun || noun.kind !== 'word' || !isPureNoun(noun.parses) || isMidSentenceCapitalized(ts, j) ||
      QUANTITY_HEADS.has(noun.lower) || ['и', 'или', 'либо', 'да', 'с', 'со'].includes(ts[j + 1]?.lower) ||
      ts[j + 1]?.lower === ',' || ts[index - 1]?.lower === 'не') return;
  const subjects = noun.parses.filter(p => p.tag.CAse === 'nomn');
  if (!subjects.length || (modifier.length && !anyPairAgrees(modifier, subjects)) ||
      subjects.some(p => TIME_MEASURES.has(p.normalize().word))) return;
  // A preceding noun could already be the subject, e.g. «Магазин
  // закрылся год назад». Allow only an introductory prepositional group.
  let start = index - (objectBefore ? 1 : 0);
  while (start && index - start < 7 && ts[start - 1].kind === 'word') start--;
  if (start && !/^[.!?\n]$/.test(ts[start - 1].lower)) return;
  const end = index - (objectBefore ? 1 : 0);
  if (locative && !initialPrepositionalPhrase(ts, start, end)) return;
  if (!locative && end > start && !(end === start + 1 && ADVERBIAL_HEADS.has(ts[start].lower)) &&
      !initialPrepositionalPhrase(ts, start, end)) return;
  const { NMbr: num, GNdr: gender } = subjects[0].tag;
  if (!num || num === 'sing' && !gender ||
      subjects.some(p => p.tag.NMbr !== num || p.tag.GNdr !== gender || p.tag['Ms-f']) ||
      (num === 'sing' && gender === 'masc' && subjects.some(p => p.tag.anim) &&
        parses.some(p => p.tag.GNdr === 'femn'))) return;
  if (parses.some(p => p.tag.NMbr === num && (num === 'plur' || p.tag.GNdr === gender))) return;
  const forms = new Set(parses.map(p => inflectSafe(p,
    [p.tag.POS!, 'past', num, ...(num === 'sing' ? [gender!] : []), ...(p.tag.POS === 'PRTS' ? ['pssv'] : [])])));
  const [form] = forms;
  if (forms.size === 1 && form && form !== predicate.lower) return { form, noun };
}

function initialPrepositionalPhrase(ts: SynToken[], start: number, end: number) {
  if (ts[start]?.lower === 'ближе' && ts[start + 1]?.lower === 'к') start++;
  if (end - start < 2 || end - start > 4 || !/^(?:в|на|под|после|до|с|из|к|за|при|у|перед)$/.test(ts[start].lower)) return false;
  let j = start + 1;
  if (ts[j].parses.some(p => p.tag.POS === 'ADJF')) j++;
  if (j >= end || !ts[j].parses.some(p => p.tag.POS === 'NOUN' &&
      allowsObjectCase(ts[start].lower, p.tag.CAse))) return false;
  j++;
  return j === end || (j + 1 === end && ts[j].parses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'gent'));
}

// Preserve full participle tense/voice and ordinal readings (Az normalizes
// «первый» to «один» if asked for an unqualified adjective).
function modifierAgreement(ts: SynToken[], i: number) {
  const t = ts[i];
  const participle = isPureParticiple(t.parses);
  const superlative = /^(?:самый|самая|самое|самые)$/.test(t.lower);
  if (!participle && !superlative) return;
  const post = participle && ts[i - 1]?.lower === ',';
  const noun = ts[post ? i - 2 : superlative ? i + 2 : i + 1];
  if (!noun || !isPureNoun(noun.parses) || isMidSentenceCapitalized(ts, post ? i - 2 : superlative ? i + 2 : i + 1)) return;
  const nom = noun.parses.filter(p => p.tag.CAse === 'nomn');
  if (!nom.length || nom.some(p => p.tag.GNdr !== nom[0].tag.GNdr || p.tag.NMbr !== nom[0].tag.NMbr)) return;
  if (post) {
    if (i !== 2 && !/^[.?!\n]$/.test(ts[i - 3]?.lower)) return;
    if (!ts.slice(i + 1, i + 9).some(q => q.lower === ',')) return;
  } else if (PREP_ALLOWED_CASES[ts[i - 1]?.lower] || NUMERAL_SKIP_RE.test(ts[i - 1]?.lower)) return;
  if (superlative && !anyPairAgrees(ts[i + 1].parses.filter(p => p.tag.POS === 'ADJF'), nom)) return;
  const modifiers = t.parses.filter(p => p.tag.POS === (participle ? 'PRTF' : 'ADJF'));
  if (!modifiers.length || anyPairAgrees(modifiers, noun.parses) || !modifiers.some(p => p.tag.CAse === 'nomn')) return;
  const { NMbr: num, GNdr: gender } = nom[0].tag;
  if (!num || (num === 'sing' && !gender)) return;
  const forms = new Set(modifiers.map(p => inflectModifier(p, ['nomn', num, ...(num === 'sing' ? [gender!] : [])])));
  const [form] = forms;
  if (forms.size === 1 && form && form !== t.lower) return { form, noun };
}

const PERIOD_UNITS = new Set(['секунда', 'минута', 'час', 'день', 'сутки', 'неделя', 'месяц', 'год']);
const TRANSFER = new Set(['вернуть', 'возвратить', 'перевести', 'отправить', 'зачислить', 'перечислить', 'поступить']);
const REPORT_PARTICIPLES = new Set(['указано', 'отмечено', 'перечислено', 'описано', 'приведено', 'отражено', 'названо', 'выявлено']);

// Work with dictionary readings already collected by the syntax pass. Only
// propose a case when every viable noun interpretation yields the same form.
function contextualForm(ts: SynToken[], i: number, morph: RussianMorphAnalyzer) {
  const t = ts[i], prev = ts[i - 1], left = ts[i - 2], next = ts[i + 1], right = ts[i + 2];
  const fix = (word: string, reason: string, safe = false, end = t.end) => ({
    replacement: matchInitialCase(t.text, word), reason, safe, end,
  });
  const nounCase = (gram: RuCase, reason: string) => {
    if (!isPureNoun(t.parses) || isMidSentenceCapitalized(ts, i) ||
        t.parses.some(p => p.tag.CAse === gram || p.tag.NMbr !== 'sing')) return;
    const forms = new Set(t.parses.map(p => inflectSafe(p, ['NOUN', gram, 'sing'])));
    const [target] = forms;
    if (forms.size === 1 && target && target !== t.lower) return fix(target, reason, true);
  };
  if (left?.lower === 'в' && prev.lower === 'течение' &&
      t.parses.some(p => p.tag.POS === 'NOUN' && PERIOD_UNITS.has(p.normalize().word))) {
    return nounCase('gent', 'После «в течение» единицу времени ставят в родительный падеж.');
  }
  if (ts[i - 3]?.lower === 'в' && left.lower === 'связи' && /^(?:с|со)$/.test(prev.lower)) {
    return nounCase('ablt', 'После «в связи с» нужен творительный падеж.');
  }
  if (prev && /^(?:две|два|три|четыре)$/.test(prev.lower) &&
      !PREP_ALLOWED_CASES[left?.lower] && !/^(?:все|эти|те|ещё|еще)$/.test(left?.lower) &&
      t.parses.some(p => p.tag.CAse === 'nomn' &&
        (prev.lower === 'две' ? p.tag.GNdr === 'femn' : prev.lower !== 'два' || p.tag.GNdr !== 'femn'))) {
    return nounCase('gent', 'После «' + prev.lower + '» в этой позиции нужен родительный падеж единственного числа.');
  }
  // An inverted subject after an impersonal-looking participle. Limit this
  // to a sentence-initial location without a preceding neuter subject.
  if (REPORT_PARTICIPLES.has(t.lower) && next && isPureNoun(next.parses) &&
      next.parses.some(p => p.tag.NMbr === 'plur' && p.tag.CAse === 'nomn') &&
      !next.parses.some(p => p.tag.NMbr === 'sing' && p.tag.CAse === 'nomn') &&
      (i === 0 || /^[.!?\n]$/.test(prev.lower) ||
        (/^(?:в|на)$/.test(left?.lower) && prev.parses.some(p => p.tag.CAse === 'loct') &&
          (i === 2 || /^[.!?\n]$/.test(ts[i - 3].lower))))) {
    const form = t.parses.find(p => p.tag.POS === 'PRTS');
    const plural = form && inflectSafe(form, ['PRTS', 'plur', 'past', 'pssv']);
    if (plural && plural !== t.lower) return fix(plural, 'Согласуйте краткое причастие с подлежащим во множественном числе.');
  }
  if (t.lower === 'крату' && prev?.lower === 'на' && !isMidSentenceCapitalized(ts, i)) {
    for (let k = i - 2; k >= Math.max(0, i - 6) && ts[k].kind === 'word'; k--) {
      if (ts[k].parses.some(p => p.tag.POS === 'VERB' && TRANSFER.has(p.normalize().word))) {
        return fix('карту', 'В сообщении о переводе денег, вероятно, имеется в виду банковская карта.');
      }
    }
  }
  if (t.lower === 'средня' && next && isPureNoun(next.parses) &&
      next.parses.some(p => p.tag.CAse === 'nomn' && p.tag.GNdr === 'femn' && p.tag.NMbr === 'sing')) {
    return fix('средняя', 'Перед существительным нужна полная форма прилагательного.');
  }
  // «Давайте по смотрим» vs «по итогам» or a verb with no prefixed form.
  if (t.lower === 'по' && /^(?:давай|давайте)$/.test(prev?.lower) && next?.kind === 'word' &&
      next.parses.some(p => p.tag.POS === 'VERB' && p.tag.PErs === '1per' && p.tag.NMbr === 'plur')) {
    const joined = 'по' + next.lower;
    if (morph.parse(joined).some(p => p.parser === 'Dictionary' && p.tag.POS === 'VERB' &&
        p.tag.PErs === '1per' && p.tag.NMbr === 'plur')) {
      return fix(joined, 'Приставка «по-» с глаголом пишется слитно.', true, next.end);
    }
  }
  // Compare predicates, not just the two words. Transitive verbs can
  // legitimately take «то же» as an object («и я то же читаю»).
  if (t.lower === 'то' && next?.lower === 'же' && left?.lower === 'и' &&
      /^(?:я|мы|ты|он|она|они|вы)$/.test(prev.lower) && ts[i - 3]?.lower === ',') {
    const verb = right?.parses.find(p => p.tag.POS === 'VERB' && p.tag.stat.includes('intr'));
    if (verb) {
      const lemma = verb.normalize().word;
      for (let k = i - 4; k >= Math.max(0, i - 11) && ts[k].kind === 'word'; k--) {
        if (ts[k].parses.some(p => p.tag.POS === 'VERB' && p.normalize().word === lemma)) {
          return fix('тоже', 'Если оба человека делают одно и то же, в значении «также» пишется «тоже».', false, next.end);
        }
      }
    }
  }
}

export function runRussianSyntaxCheck(
  text: string,
  mask: MaskMatcher,
  morph: RussianMorphAnalyzer,
  options: RussianSyntaxOptions
): TextIssue[] {
  if (!text || text.length < 6 || !/[А-Яа-яЁё]/.test(text)) return [];
  if (!options.enableSpelling && !options.enablePunctuation && !options.enableLogic) return [];

  const tokens: SynToken[] = [];
  TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN_RE.exec(text)) !== null) {
    if (m[1] && RUSSIAN_WORD.test(m[1]) && !mask.isMasked(m.index, m.index + m[1].length)) {
      const raw = m[1];
      const lower = raw.toLowerCase();
      tokens.push({
        kind: 'word',
        text: raw,
        lower,
        start: m.index,
        end: m.index + raw.length,
        // A low-frequency dictionary reading can still license a valid construction.
        parses: morph.parse(lower).filter((p) => p.parser === 'Dictionary'),
      });
    } else {
      tokens.push({
        kind: 'punct',
        text: m[0],
        lower: m[0],
        start: m.index,
        end: m.index + m[0].length,
        parses: [],
      });
    }
  }

  if (tokens.length < 2) return [];

  const issues: TextIssue[] = [];
  const overlapsExisting = (start: number, end: number) =>
    issues.some((ex) => start < ex.endOffset && ex.startOffset < end);

  const pushIssue = (
    id: string,
    category: IssueCategory,
    start: number,
    end: number,
    original: string,
    replacements: string[],
    explanation: string
  ) => {
    if (category === 'spelling' && !options.enableSpelling) return;
    if (category === 'punctuation' && !options.enablePunctuation) return;
    if (category === 'logic' && !options.enableLogic) return;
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

  for (let i = 0; i < tokens.length; i++) {
    const t0 = tokens[i];
    if (t0.kind !== 'word') continue;

    const t1 = tokens[i + 1];
    const t2 = tokens[i + 2];

    if (options.enableSpelling) {
      const match = invertedAgreement(tokens, i) ?? modifierAgreement(tokens, i);
      if (match) {
        pushIssue('msc-local-syn-agreement-' + t0.start, 'spelling',
          t0.start, t0.end, t0.text, [matchInitialCase(t0.text, match.form)],
          'Проверьте согласование со словом «' + match.noun.text + '» по роду и числу.');
      }
      const form = contextualForm(tokens, i, morph);
      if (form) {
        const rule = form.safe ? 'form' : 'context';
        pushIssue('msc-local-syn-' + rule + '-' + t0.start, 'spelling',
          t0.start, form.end, text.slice(t0.start, form.end), [form.replacement], form.reason);
      }
    }

    // «Каждая из участниц …» agrees with the singular head, even when
    // the immediately preceding noun is plural. Skip coordinated subjects.
    if (options.enableSpelling && /^(?:каждый|каждая|каждое)$/.test(t0.lower) &&
        t1?.lower === 'из' && t2?.parses.some(p => p.tag.CAse === 'gent' && p.tag.NMbr === 'plur')) {
      let j = i + 3;
      if (tokens[j]?.parses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'gent')) j++;
      const verb = tokens[j];
      if (verb && isPureIndicativeVerb(verb.parses) && verb.parses.every(p => p.tag.NMbr === 'plur' && p.tag.TEns === 'past')) {
        const gender = t0.lower === 'каждая' ? 'femn' : t0.lower === 'каждое' ? 'neut' : 'masc';
        const fixed = inflectSafe(verb.parses[0], ['VERB', 'past', 'sing', gender]);
        if (fixed) pushIssue('msc-local-syn-each-' + verb.start, 'spelling',
          verb.start, verb.end, verb.text, [fixed], 'Согласуйте сказуемое со словом «' + t0.text + '» в единственном числе.');
      }
    }
    const agreement = ABBREVIATION_AGREEMENT[t0.text];
    if (options.enableSpelling && agreement && t1?.kind === 'word' &&
        (t0.text !== 'СМИ' || tokens[i - 1]?.lower === 'все') &&
        (i === 0 || /^[.!?…\n]$/.test(tokens[i - 1].text) || tokens[i - 1].lower === 'все') &&
        isPureIndicativeVerb(t1.parses) && t1.parses.every(p => p.tag.TEns === 'past') &&
        !tokens.slice(i + 2, i + 5).some(t => t.parses.some(p => p.tag.CAse === 'nomn' && p.tag.anim))) {
      const forms = new Set(t1.parses.map(p => inflectSafe(p, ['VERB', 'past', ...agreement])));
      const fixed = forms.size === 1 && [...forms][0];
      if (fixed && fixed !== t1.lower) pushIssue('msc-local-syn-abbr-' + t1.start, 'spelling',
        t1.start, t1.end, t1.text, [matchInitialCase(t1.text, fixed)],
        'Проверьте согласование сказуемого с аббревиатурой «' + t0.text + '».');
    }
    if (options.enablePunctuation && t1?.kind === 'word') {
      if (t1.lower === 'пожалуйста' && t0.parses.some(p => p.tag.MOod === 'impr')) {
        const closing = t2?.kind === 'word' ? ',' : '';
        pushIssue(
          `msc-local-syn-please-${t0.start}`, 'punctuation',
          t0.start, t1.end, text.slice(t0.start, t1.end), [t0.text + ',' + text.slice(t0.end, t1.end) + closing],
          'В просьбе слово «пожалуйста» выделяется запятыми.'
        );
      } else if (isAdversative(tokens, i)) {
        pushIssue(
          `msc-local-syn-adversative-${t0.start}`, 'punctuation',
          t0.start, t1.end, text.slice(t0.start, t1.end), [t0.text + ',' + text.slice(t0.end, t1.end)],
          'Перед противительным союзом «а» нужна запятая.'
        );
      } else if (introducesClause(tokens, i)) {
        pushIssue(
          `msc-local-syn-clause-${t0.start}`, 'punctuation',
          t0.start, t1.end, text.slice(t0.start, t1.end), [t0.text + ',' + text.slice(t0.end, t1.end)],
          'Перед придаточной частью сложного предложения нужна запятая.'
        );
      }
    }

    // ------------------------------------------------------------------
    // 1. Preposition case government. Temporal "по" is handled once in the phrase rules.
    // ------------------------------------------------------------------
    if (options.enableSpelling && t1 && t1.kind === 'word' && !isMidSentenceCapitalized(tokens, i + 1)) {
      const object = governedObject(tokens, i, text);
      if (object) {
        pushIssue(
          `msc-local-syn-object-${object.start}`, 'spelling',
          object.start, object.end, text.slice(object.start, object.end), object.replacements, object.reason
        );
      }
      if (STRICT_GOV_PREPS.has(t0.lower)) {
        const allowed = PREP_ALLOWED_CASES[t0.lower];
        const p1 = t1.parses;
        // "благодаря коллег за помощь" may contain a gerund with a direct object.
        const gerund = t0.lower === 'благодаря' && p1.some(p => p.tag.anim && p.tag.CAse === 'accs');
        if (allowed && !gerund && isPureNoun(p1)) {
          const nounParses = p1.filter((p) => p.tag.POS === 'NOUN');
          const matchesCase = nounParses.some((p) => {
            const c = normalizeCase(p.tag.CAse);
            return Boolean(c && allowed.includes(c));
          });
          if (!matchesCase && nounParses.length > 0) {
            const targetCase = allowed[0];
            const bestNoun = nounParses[0];
            const grams = bestNoun.tag.NMbr ? [targetCase, bestNoun.tag.NMbr] : [targetCase];
            const inflected = inflectSafe(bestNoun, grams);
            if (inflected && inflected.replace(/ё/g, 'е') !== t1.lower.replace(/ё/g, 'е')) {
              const fixedWord = matchInitialCase(t1.text, inflected);
              const caseLabel = CASE_LABELS_RU[targetCase] ?? targetCase;
              pushIssue(
                `msc-local-syn-gov-${t1.start}`,
                'spelling',
                t0.start,
                t1.end,
                text.slice(t0.start, t1.end),
                [text.slice(t0.start, t1.start) + fixedWord],
                `После предлога «${t0.lower}» существительное ставится в ${caseLabel} падеже: «${t0.lower} ${inflected}».`
              );
            }
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 2. Adjective + Noun agreement:
    //    2a) PREP + ADJF + NOUN ("в большой городе", "на следующий неделе", "с новый годом")
    //    2b) Direct ADJF + NOUN gender/number mismatch ("красный машина", "новые задача")
    // ------------------------------------------------------------------
    if (options.enableSpelling && t1 && t1.kind === 'word') {
      // 2a. Prepositional phrase: PREP + ADJF + NOUN
      if (
        PREP_ALLOWED_CASES[t0.lower] &&
        !(t0.lower === 'за' && tokens[i - 1]?.lower === 'из') &&
        !(t0.lower === 'ввиду' && tokens[i - 1]?.parses.some(p => p.tag.POS === 'VERB' || p.tag.POS === 'INFN') &&
          tokens[i - 1].parses.some(p => p.normalize().word === 'иметь')) &&
        !(t0.lower === 'за' && tokens[i - 1]?.lower === 'что') &&
        t2 &&
        t2.kind === 'word' &&
        !isMidSentenceCapitalized(tokens, i + 1) &&
        !isMidSentenceCapitalized(tokens, i + 2) &&
        !SUBSTANTIVIZED_ADJ_STOP.has(t1.lower)
      ) {
        const allowedCases = PREP_ALLOWED_CASES[t0.lower];
        const pAdj = t1.parses;
        // A modifier disambiguates a dominant noun reading in «действующих
        // правил», where «правил» is also a past tense verb.
        const strict = STRICT_GOV_PREPS.has(t0.lower);
        const pNoun = strict && t2.parses.some(p => p.tag.POS === 'NOUN' && p.score >= 0.95)
          ? t2.parses.filter(p => p.tag.POS === 'NOUN' || p.score >= 0.05)
          : t2.parses;
        if ((isPureAdj(pAdj) || (strict && isPureParticiple(pAdj))) && isPureNoun(pNoun)) {
          const adjParses = pAdj.filter((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF');
          const nounParses = pNoun.filter((p) => p.tag.POS === 'NOUN');
          const targetNoun = pickBestTargetNounParse(nounParses, allowedCases);
          // Both forms agree with each other, but not with the governing
          // preposition. Re-inflect *both* or abstain, never leave half a fix.
          if (!targetNoun && strict) {
            // In «согласно новому договора» the adjective already supplies
            // the target case. Retain its exact spelling, including е/ё.
            const caseAlreadyChosen = (adj: MorphParse, noun: MorphParse) =>
              adj.tag.POS === 'ADJF' && allowedCases[0] === 'datv' && noun.tag.CAse === 'gent' &&
              adj.tag.CAse === allowedCases[0] && adj.tag.NMbr === noun.tag.NMbr &&
              (noun.tag.NMbr === 'plur' || adj.tag.GNdr === noun.tag.GNdr);
            const pairs = nounParses.flatMap(noun =>
              adjParses.filter(adj => pairAgrees(adj, noun) || caseAlreadyChosen(adj, noun))
                .map(adj => ({ adj, noun }))
            );
            const targets = new Set<string>();
            for (const { adj, noun } of pairs) {
              const { NMbr, GNdr } = noun.tag;
              if (!NMbr || (NMbr === 'sing' && !GNdr)) continue;
              if (t0.lower === 'благодаря' && noun.tag.anim && noun.tag.CAse === 'accs') continue;
              const grams = [allowedCases[0], NMbr];
              const newNoun = inflectSafe(noun, grams);
              const newAdj = caseAlreadyChosen(adj, noun) ? t1.lower :
                inflectModifier(adj, NMbr === 'sing' ? [...grams, GNdr!] : grams);
              if (newNoun && newAdj) {
                targets.add(matchInitialCase(t1.text, newAdj) + text.slice(t1.end, t2.start) + matchInitialCase(t2.text, newNoun));
              }
            }
            if (targets.size === 1) {
              pushIssue(
                `msc-local-syn-group-${t1.start}`, 'spelling',
                t1.start, t2.end, text.slice(t1.start, t2.end), [...targets],
                `После предлога «${t0.lower}» сочетание должно стоять в ${CASE_LABELS_RU[allowedCases[0]]} падеже.`
              );
            }
          }
          // A dependent dative can interrupt a participial phrase:
          // «к отправленным клиенту документам».
          if (targetNoun && isPureAdj(pAdj) && !anyPairAgrees(adjParses, nounParses, allowedCases)) {
            // «в моих глаз» can be either a noun typo or an agreement
            // error. Do not silently replace the possessive with a singular.
            if (adjParses.some(p => p.tag.NMbr === 'plur' && p.tag.Apro && p.tag.CAse === 'loct') &&
                targetNoun.tag.NMbr === 'sing' && allowedCases.includes('loct')) {
              const plural = inflectSafe(targetNoun, ['NOUN', 'plur', 'loct']);
              if (plural && plural !== t2.lower) pushIssue('msc-local-syn-case-review-' + t2.start, 'spelling',
                t2.start, t2.end, t2.text, [plural], 'Проверьте число и падеж существительного после местоимения.');
              continue;
            }
            const targetCase = normalizeCase(targetNoun.tag.CAse);
            const targetNum = targetNoun.tag.NMbr;
            const targetGen = targetNoun.tag.GNdr;
            if (targetCase && targetNum) {
              const grams =
                targetNum === 'sing' && targetGen
                  ? [targetCase, targetNum, targetGen]
                  : [targetCase, targetNum];
              const fixedAdjRaw = agreeingModifier(adjParses[0], targetNoun, grams);
              if (fixedAdjRaw && fixedAdjRaw !== t1.lower) {
                const fixedAdj = matchInitialCase(t1.text, fixedAdjRaw);
                pushIssue(
                  `msc-local-syn-prep-agr-${t1.start}`,
                  'spelling',
                  t1.start,
                  t2.end,
                  text.slice(t1.start, t2.end),
                  [fixedAdj + text.slice(t1.end, t2.end)],
                  `Нарушено согласование прилагательного с существительным: правильно «${fixedAdjRaw} ${t2.lower}».`
                );
                continue;
              }
            }
          }
        }
      }

      // 2b. Direct ADJF + NOUN (no preposition before ADJF): catch nomn/accs gender & number mismatches
      const prev = tokens[i - 1];
      const hasPrepBefore = prev?.kind === 'word' && Boolean(PREP_ALLOWED_CASES[prev.lower]);
      const hasNumeralBefore = prev?.kind === 'word' && NUMERAL_SKIP_RE.test(prev.lower);
      const hasLinkingBefore = prev?.kind === 'word' && LINKING_VERBS.has(prev.lower);
      // In an interrogative predicate «такое» agrees with «что», not with
      // the noun being defined. The same applies in indirect questions.
      const definition = prev?.lower === 'что' && t0.lower === 'такое';
      if (
        !definition &&
        !hasPrepBefore &&
        !hasNumeralBefore &&
        !hasLinkingBefore &&
        !SUBSTANTIVIZED_ADJ_STOP.has(t0.lower) &&
        !isMidSentenceCapitalized(tokens, i) &&
        !isMidSentenceCapitalized(tokens, i + 1)
      ) {
        const pAdj = t0.parses;
        const pNoun = t1.parses;
        // «Выходные» also has an adjective reading («выходные данные»).
        // A following finite predicate supports the nominal reading.
        const weekend = t1.lower === 'выходные' && t2?.parses.some(p =>
          p.tag.POS === 'VERB' && p.tag.MOod === 'indc' && p.tag.NMbr === 'plur');
        if (isPureAdj(pAdj) && (isPureNoun(pNoun) || weekend)) {
          const adjParses = pAdj.filter((p) => p.tag.POS === 'ADJF');
          const nounParses = pNoun.filter((p) => p.tag.POS === 'NOUN');
          // Skip if ADJF agrees with the previous noun (postpositive modifier)
          const prevAgreesWithAdj =
            prev?.kind === 'word' &&
            anyPairAgrees(
              prev.parses.filter((p) => p.tag.POS === 'NOUN'),
              adjParses
            );
          if (!prevAgreesWithAdj && !anyPairAgrees(adjParses, nounParses)) {
            // Only flag direct ADJF+NOUN when both are in nomn/accs (avoids oblique complements like "нужный клиенту")
            const adjNomAcc = adjParses.some((p) => p.tag.CAse === 'nomn' || p.tag.CAse === 'accs');
            const nounNomAcc = nounParses.find((p) => p.tag.CAse === 'nomn' || p.tag.CAse === 'accs');
            if (adjNomAcc && nounNomAcc && nounNomAcc.tag.CAse && nounNomAcc.tag.NMbr) {
              // A matching plural predicate can support the modifier
              // instead of the noun («большие окно открыты»).
              const finite = t2?.parses.filter(p => p.tag.POS === 'PRTS' || p.tag.POS === 'ADJS' ||
                (p.tag.POS === 'VERB' && p.tag.intr && p.tag.MOod === 'indc')) ?? [];
              if (nounNomAcc.tag.NMbr === 'sing' && nounNomAcc.tag.CAse === 'nomn' &&
                  finite.length && finite.every(p => p.tag.NMbr === 'plur') &&
                  !nounParses.some(p => p.tag.NMbr === 'plur' && p.tag.CAse === 'nomn') &&
                  adjParses.some(p => p.tag.NMbr === 'plur' && p.tag.CAse === 'nomn')) {
                const plural = inflectSafe(nounNomAcc, ['NOUN', 'plur', 'nomn']);
                if (plural && plural !== t1.lower) {
                  pushIssue('msc-local-syn-noun-number-' + t1.start, 'spelling',
                    t1.start, t1.end, t1.text, [plural],
                    'Прилагательное и сказуемое стоят во множественном числе. Проверьте число существительного.');
                  continue;
                }
              }
              const grams =
                nounNomAcc.tag.NMbr === 'sing' && nounNomAcc.tag.GNdr
                  ? [nounNomAcc.tag.CAse, nounNomAcc.tag.NMbr, nounNomAcc.tag.GNdr]
                  : [nounNomAcc.tag.CAse, nounNomAcc.tag.NMbr];
              const fixedAdjRaw = agreeingModifier(adjParses[0], nounNomAcc, grams);
              if (fixedAdjRaw && fixedAdjRaw !== t0.lower) {
                const fixedAdj = matchInitialCase(t0.text, fixedAdjRaw);
                pushIssue(
                  `msc-local-syn-agr-${t0.start}`,
                  'spelling',
                  t0.start,
                  t1.end,
                  text.slice(t0.start, t1.end),
                  [fixedAdj + text.slice(t0.end, t1.end)],
                  `Нарушено согласование в роде или числе: правильно «${fixedAdjRaw} ${t1.lower}».`
                );
              }
            }
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 3. Personal Pronoun + Verb Agreement ("Мы сделал", "Они пошёл", "Он работают")
    // ------------------------------------------------------------------
    if (options.enableSpelling && t1 && t1.kind === 'word') {
      const pronounSpec: Record<
        string,
        { num: 'sing' | 'plur'; pers: '1per' | '2per' | '3per'; gender?: 'masc' | 'femn' | 'neut' }
      > = {
        я: { num: 'sing', pers: '1per' },
        ты: { num: 'sing', pers: '2per' },
        он: { num: 'sing', pers: '3per', gender: 'masc' },
        она: { num: 'sing', pers: '3per', gender: 'femn' },
        оно: { num: 'sing', pers: '3per', gender: 'neut' },
        мы: { num: 'plur', pers: '1per' },
        вы: { num: 'plur', pers: '2per' },
        они: { num: 'plur', pers: '3per' },
      };
      const spec = pronounSpec[t0.lower];
      let verbIndex = i + 1;
      while (verbIndex <= i + 2 && VERB_PARTICLES.has(tokens[verbIndex]?.lower)) verbIndex++;
      if (!spec) {
        // Coordinated plural subjects at clause start: "Яблоки и груши лежит в корзине" -> "лежат"
        if (
          isPureNoun(t0.parses) &&
          t0.parses.some((p) => p.tag.CAse === 'nomn') &&
          atClauseStart(tokens, i, t0.parses.filter((p) => p.tag.CAse === 'nomn')) &&
          t1?.lower === 'и' &&
          t2?.kind === 'word' &&
          isPureNoun(t2.parses) &&
          t2.parses.some((p) => p.tag.CAse === 'nomn')
        ) {
          let vIdx = i + 3;
          while (vIdx <= i + 4 && VERB_PARTICLES.has(tokens[vIdx]?.lower)) vIdx++;
          const vTok = tokens[vIdx];
          if (vTok?.kind === 'word' && isPureIndicativeVerb(vTok.parses)) {
            const vParses = vTok.parses.filter((p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc');
            if (vParses.length && vParses.every((p) => p.tag.NMbr === 'sing')) {
              const grams = ['VERB', 'plur', ...(vParses[0].tag.TEns ? [vParses[0].tag.TEns] : []), ...(vParses[0].tag.PErs ? ['3per'] : [])];
              const fixed = inflectSafe(vParses[0], grams);
              if (fixed && fixed !== vTok.lower) {
                pushIssue(
                  `msc-local-syn-coord-subj-${vTok.start}`,
                  'spelling',
                  vTok.start,
                  vTok.end,
                  vTok.text,
                  [matchInitialCase(vTok.text, fixed)],
                  `При однородных подлежащих («${t0.text} и ${t2.text}») сказуемое ставится во множественном числе: «${fixed}».`
                );
              }
            }
          }
        }

        // Manner adverb after passive participle: "Адрес указан неверна." -> "неверно"
        if (
          t0.parses.some((p) => p.tag.POS === 'PRTS') &&
          t1.parses.some((p) => p.tag.POS === 'ADJS' && p.tag.GNdr === 'femn') &&
          t1.parses.every((p) => p.tag.POS === 'ADJS')
        ) {
          const advCand = t1.lower.slice(0, -1) + 'о';
          if (morph.parse(advCand).some((p) => p.parser === 'Dictionary' && (p.tag.POS === 'ADVB' || (p.tag.POS === 'ADJS' && p.tag.GNdr === 'neut')))) {
            pushIssue(
              `msc-local-syn-prts-adv-${t1.start}`,
              'spelling',
              t1.start,
              t1.end,
              t1.text,
              [matchInitialCase(t1.text, advCand)],
              `После краткого причастия «${t0.lower}» употребляется наречие: «${advCand}».`
            );
          }
        }

        const index = nounPredicate(tokens, i);
        const target = tokens[index];
        const fixed = index >= 0 && nounPredicateFix(tokens, i, index);
        if (fixed && fixed !== target.lower) {
          pushIssue(
            `msc-local-syn-subject-${target.start}`, 'spelling',
            target.start, target.end, target.text, [matchInitialCase(target.text, fixed)],
            `Согласуйте сказуемое с подлежащим «${t0.text}» в числе и, если нужно, в роде.`
          );
        }
      }
      if (spec) verbIndex = compoundPredicate(tokens, verbIndex, spec.num, spec.gender);
      const verbTok = tokens[verbIndex];
      // «Мама и я пришли», «он и она работают», «Кто, если не ты, ...».
      const coordinated = ['и', 'да', 'или', 'либо'].includes(tokens[i - 1]?.lower) &&
        tokens[i - 2]?.parses.some(p => p.tag.CAse === 'nomn');
      if (spec && verbTok?.kind === 'word' && !coordinated) {
        const pVerb = verbTok.parses;
        const short = shortPredicate(pVerb);
        if (short.length && !short.some(p => p.tag.NMbr === spec.num &&
          (!spec.gender || !p.tag.GNdr || p.tag.GNdr === spec.gender))) {
          const genders = spec.num === 'plur' ? [undefined] : spec.gender ? [spec.gender] : ['masc', 'femn'];
          const variants = genders.flatMap(gender => {
            const forms = new Set(short.map(p => inflectSafe(p, [
              p.tag.POS!, spec.num, ...(gender ? [gender] : []),
              ...(p.tag.TEns ? [p.tag.TEns] : []),
            ])));
            const [form] = forms;
            return forms.size === 1 && form && form !== verbTok.lower ? [matchInitialCase(verbTok.text, form)] : [];
          });
          if (variants.length) pushIssue(
            `msc-local-syn-short-${verbTok.start}`, 'spelling',
            verbTok.start, verbTok.end, verbTok.text, variants,
            `Согласуйте краткую форму с местоимением «${t0.lower}» по числу и роду.`
          );
        }
        if (isPureIndicativeVerb(pVerb)) {
          // If the verb ends in -тся and there is a modal governor in this clause ("Могу ли я обучатся"),
          // it is a missing soft sign (-ться), NOT a person agreement error!
          const isModalGovernedTsya =
            verbTok.lower.endsWith('тся') &&
            tokens.slice(Math.max(0, i - 4), i).some((tk) => tokenIsModalGovernor(tk));
          if (isModalGovernedTsya) {
            // Handled cleanly by the clause-level -тся/-ться resolver below.
          } else {
          const verbParses = pVerb.filter((p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc');
          const agrees = verbParses.some((vp) => {
            if (vp.tag.NMbr !== spec.num) return false;
            if (vp.tag.TEns === 'past') {
              if (spec.num === 'sing' && spec.gender && vp.tag.GNdr && vp.tag.GNdr !== spec.gender) {
                return false;
              }
              return true;
            }
            return !vp.tag.PErs || vp.tag.PErs === spec.pers;
          });
          if (!agrees && verbParses.length > 0) {
            const vp = verbParses[0];
            const targetGrams: string[] = [];
            if (vp.tag.TEns === 'past') {
              targetGrams.push('past', spec.num);
              if (spec.num === 'sing' && spec.gender) {
                targetGrams.push(spec.gender);
              } else if (spec.num === 'sing') {
                targetGrams.push('masc');
              }
            } else {
              targetGrams.push(spec.pers, spec.num);
            }
            const fixedVerbRaw = inflectSafe(vp, targetGrams);
            if (fixedVerbRaw && fixedVerbRaw !== verbTok.lower) {
              const fixedVerb = matchInitialCase(verbTok.text, fixedVerbRaw);
              const replacements = [fixedVerb];
              // For "Я/Ты + plural past" also offer feminine form as 2nd option
              if (vp.tag.TEns === 'past' && (t0.lower === 'я' || t0.lower === 'ты')) {
                const femRaw = inflectSafe(vp, ['past', 'sing', 'femn']);
                if (femRaw && femRaw !== fixedVerbRaw) {
                  replacements.push(matchInitialCase(verbTok.text, femRaw));
                }
              }
              pushIssue(
                `msc-local-syn-sv-${verbTok.start}`,
                'spelling',
                verbTok.start,
                verbTok.end,
                verbTok.text,
                replacements,
                `Согласуйте глагол с местоимением «${t0.lower}» по числу, лицу или роду.`
              );
            }
          }
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 4. Postpositive Participle Phrases ("Книга написанная автором лежит..." -> "Книга, написанная автором, лежит...")
    // ------------------------------------------------------------------
    if (options.enablePunctuation && t1 && t1.kind === 'word' && t2 && t2.kind === 'word') {
      const pNoun = t0.parses;
      const pPrtf = t1.parses;
      if (
        // A preposition may have a rare noun reading as an abbreviation
        // (в = век, с = секунда). It cannot host a participial clause.
        isPureNoun(pNoun) &&
        isPureParticiple(pPrtf) &&
        anyPairAgrees(
          pNoun.filter((p) => p.tag.POS === 'NOUN'),
          pPrtf.filter((p) => p.tag.POS === 'PRTF')
        )
      ) {
        // Verify dependent word(s) after participle (not immediate finite verb or conjunction)
        const pDep = t2.parses;
        const isDependentStart = pDep.some((p) =>
          ['NOUN', 'PREP', 'ADVB', 'NPRO', 'ADJF', 'NUMR', 'PRCL'].includes(p.tag.POS ?? '')
        );
        const isImmediateVerb = pDep.some((p) => p.tag.POS === 'VERB' || p.tag.POS === 'PRTS');

        if (isDependentStart && !isImmediateVerb) {
          // Walk forward up to 6 words to locate the closing boundary of the participle phrase
          let endIdx = i + 2;
          let needsClosingComma = false;

          for (let j = i + 2; j < Math.min(tokens.length, i + 9); j++) {
            const tj = tokens[j];
            if (tj.kind === 'punct') {
              endIdx = j - 1;
              needsClosingComma = false;
              break;
            }
            const pj = tj.parses;
            const isClausePredicate =
              (j > i + 2 &&
                (pj.some((p) => p.tag.POS === 'VERB' || p.tag.POS === 'PRTS' || p.tag.POS === 'PRED') ||
                  (tj.lower === 'не' &&
                    tokens[j + 1]?.kind === 'word' &&
                    tokens[j + 1].parses.some(
                      (p) => p.tag.POS === 'VERB' || p.tag.POS === 'PRTS' || p.tag.POS === 'ADJS'
                    )) ||
                  /^(?:я|мы|ты|вы|он|она|оно|они|уже|всё|все|также)$/.test(tj.lower))) ||
              (j > i + 2 && /^(?:и|но|а|однако|потому|который|которая|которое|которые)$/.test(tj.lower));

            if (isClausePredicate) {
              endIdx = j - 1;
              needsClosingComma = true;
              break;
            }
            endIdx = j;
          }

          // A participle may instead modify the following noun in a nested
          // phrase («стоимость присланных нам материалов»).
          const preposed = tokens.slice(i + 2, endIdx + 1).some(token =>
            isPureNoun(token.parses) && anyPairAgrees(pPrtf, token.parses)
          );
          if (!preposed && endIdx >= i + 2) {
            const phraseEndTok = tokens[endIdx];
            const spanStart = t0.start;
            const spanEnd = phraseEndTok.end;
            const phraseInside = text.slice(t1.start, phraseEndTok.end);
            const fixed = needsClosingComma
              ? `${t0.text}, ${phraseInside},`
              : `${t0.text}, ${phraseInside}`;

            pushIssue(
              `msc-local-syn-prtf-${spanStart}`,
              'punctuation',
              spanStart,
              spanEnd,
              text.slice(spanStart, spanEnd),
              [fixed],
              'Причастный оборот после определяемого существительного обособляется запятыми.'
            );
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 5. Gerund Phrases:
    //    5a) Sentence-start gerund phrase before nominative subject + verb ("Проверив отчёт бухгалтер обнаружил...")
    //    5b) Mid-sentence gerund phrase ("вышел не закрыв дверь" -> "вышел, не закрыв дверь")
    // ------------------------------------------------------------------
    if (options.enablePunctuation && (i === 0 || (tokens[i - 1]?.kind === 'punct' && /^[.!?\n]$/.test(tokens[i - 1].text)))) {
      const hasNeg = t0.lower === 'не' && t1?.kind === 'word';
      const grndIdx = hasNeg ? i + 1 : i;
      const grndTok = tokens[grndIdx];
      if (grndTok?.kind === 'word' && !GERUND_IDIOM_STOP.has(grndTok.lower) && isPureGerund(grndTok.parses)) {
        // Walk dependent words (1..5 tokens) until a nominative noun/pronoun followed by an indicative verb
        for (let k = grndIdx + 2; k < Math.min(tokens.length - 1, grndIdx + 7); k++) {
          const candSubj = tokens[k];
          const nextTok = tokens[k + 1];
          if (candSubj.kind !== 'word') break;
          const prevW = tokens[k - 1];
          if (prevW.kind !== 'word' || PREP_ALLOWED_CASES[prevW.lower] || /^(?:и|а|но|или|что|чтобы|если|когда)$/.test(prevW.lower)) continue;
          const isNomSubj =
            candSubj.parses.some((p) => p.tag.POS === 'NPRO' && p.tag.CAse === 'nomn') ||
            (isPureNoun(candSubj.parses) && candSubj.parses.some((p) => p.tag.CAse === 'nomn'));
          const nextIsVerb =
            nextTok?.kind === 'word' &&
            (nextTok.parses.some((p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc') ||
              (nextTok.lower === 'не' && tokens[k + 2]?.parses.some((p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc')));
          if (isNomSubj && nextIsVerb) {
            pushIssue(
              `msc-local-syn-grnd-start-${prevW.start}`,
              'punctuation',
              prevW.start,
              candSubj.end,
              text.slice(prevW.start, candSubj.end),
              [`${prevW.text},${text.slice(prevW.end, candSubj.end)}`],
              'Деепричастный оборот в начале предложения выделяется запятой.'
            );
            break;
          }
        }
      }
    }

    if (options.enablePunctuation && t1 && t1.kind === 'word') {
      const hasNeg = t1.lower === 'не' && t2?.kind === 'word';
      const grndIdx = hasNeg ? i + 2 : i + 1;
      const grndTok = tokens[grndIdx];
      const depTok = tokens[grndIdx + 1];

      if (
        grndTok?.kind === 'word' &&
        depTok?.kind === 'word' &&
        !GERUND_IDIOM_STOP.has(grndTok.lower) &&
        isPureGerund(grndTok.parses)
      ) {
        // Previous word must be part of the main clause (verb, noun, adverb, or pronoun — NOT a conjunction or preposition)
        const pPrev = t0.parses;
        const validPrev =
          pPrev.some((p) => ['VERB', 'INFN', 'NOUN', 'NPRO', 'ADVB'].includes(p.tag.POS ?? '')) &&
          !['CONJ', 'PREP', 'PRCL'].includes(pPrev[0]?.tag.POS ?? '');
        const pDep = depTok.parses;
        const validDep = pDep.some((p) =>
          ['NOUN', 'NPRO', 'PREP', 'ADJF', 'ADVB', 'NUMR'].includes(p.tag.POS ?? '')
        );

        if (validPrev && validDep && !(hasNeg && ['ничуть', 'совсем', 'даже', 'так', 'ещё', 'еще', 'вовсе'].includes(t0.lower))) {
          const spanStart = t0.start;
          const spanEnd = grndTok.end;
          const afterComma = text.slice(t1.start, grndTok.end);
          pushIssue(
            `msc-local-syn-grnd-${spanStart}`,
            'punctuation',
            spanStart,
            spanEnd,
            text.slice(spanStart, spanEnd),
            [`${t0.text}, ${afterComma}`],
            'Деепричастный оборот выделяется запятой.'
          );
        }
      }
    }
    // ------------------------------------------------------------------
    // 6. Clause-Level -тся / -ться Syntactic Resolver
    // ------------------------------------------------------------------
    if (options.enableSpelling && (t0.lower.endsWith('тся') || t0.lower.endsWith('ться'))) {
      const tsyaFix = resolveTsyaClauseIssue(tokens, i, morph);
      if (tsyaFix) {
        pushIssue(
          `msc-local-syn-tsya-${t0.start}`,
          'spelling',
          t0.start,
          t0.end,
          t0.text,
          tsyaFix.replacements,
          tsyaFix.explanation
        );
      }
    }
  }

  if (options.enablePunctuation) issues.push(...clauseCommas(text, tokens));
  return issues;
}
