import type { IssueCategory } from '../../types';
import type { MaskMatcher } from '../textMasking';
import type { MorphParse, RuCase, RussianMorphAnalyzer } from '../russianMorphAnalyzer';

export interface SynToken {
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
  isValidWord?: (word: string) => boolean;
}

export type PushSyntaxIssue = (
  id: string,
  category: IssueCategory,
  start: number,
  end: number,
  original: string,
  replacements: string[],
  explanation: string
) => void;

// Numbers, emoji, other scripts and masked fragments interrupt syntactic adjacency.
// In particular, "к 12 часам" must never be treated as "к часам".
const TOKEN_RE = /([\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*)|([^\s]|\n)/gu;
const RUSSIAN_WORD = /^[а-яё]+(?:-[а-яё]+)*$/i;

export function tokenizeRussianSyntax(
  text: string,
  mask: MaskMatcher,
  morph: RussianMorphAnalyzer
): SynToken[] {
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
  return tokens;
}

export function normalizeCase(c?: RuCase): RuCase | undefined {
  if (!c) return undefined;
  if (c === 'loc2') return 'loct';
  if (c === 'gen2') return 'gent';
  return c;
}

export function matchInitialCase(source: string, target: string): string {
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

export function ctx(text: string, start: number, end: number): string {
  return text.slice(Math.max(0, start - 24), Math.min(text.length, end + 24)).trim();
}

export function isMidSentenceCapitalized(tokens: SynToken[], idx: number): boolean {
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
export const PREP_ALLOWED_CASES: Record<string, RuCase[]> = {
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

export const STRICT_GOV_PREPS = new Set([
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

export const VERB_PARTICLES = new Set(['не', 'уже', 'ещё', 'еще', 'бы', 'же', 'тоже', 'сегодня', 'вчера', 'сейчас']);

// Numerals that trigger genitive/nominative mismatch in Russian ("два новых дома", "три больших проекта")
export const NUMERAL_SKIP_RE = /^(?:два|две|три|четыре|оба|обе|полтора|полторы|\d+)$/;

// Substantivized adjectives that act as nouns themselves
export const SUBSTANTIVIZED_ADJ_STOP = new Set([
  'выходной', 'выходные', 'знакомый', 'знакомая', 'знакомые', 'военный', 'военные',
  'взрослый', 'взрослые', 'больной', 'больные', 'рабочий', 'рабочие', 'служащий',
  'дежурный', 'прохожий', 'учёный', 'ученый', 'ведущий', 'заведующий', 'управляющий',
  'пострадавший', 'обвиняемый', 'подозреваемый', 'животное', 'насекомое', 'мороженое',
  'пирожное', 'запятая', 'набережная', 'гостиная', 'ванная', 'столовая', 'прихожая',
  'наличные', 'чаевые', 'суточные', 'данные', 'главное', 'будущее', 'прошлое',
  'настоящее', 'первый', 'второй', 'третий', 'русский', 'английский',
]);

// Linking verbs where ADJF may be a predicate followed by an unrelated oblique complement ("кажется сложным читателю")
export const LINKING_VERBS = new Set([
  'быть', 'был', 'была', 'было', 'были', 'будет', 'будут', 'буду', 'будем',
  'стать', 'стал', 'стала', 'стало', 'стали', 'станет', 'станут',
  'казаться', 'кажется', 'казался', 'казалась', 'казалось', 'казались',
  'оказаться', 'оказался', 'оказалась', 'оказалось', 'оказались',
  'оставаться', 'остаётся', 'остается', 'остался', 'осталась', 'остались',
  'являться', 'является', 'являются', 'выглядеть', 'выглядит', 'выглядят',
  'считаться', 'считается', 'считаются',
]);

export const CASE_LABELS_RU: Record<string, string> = {
  nomn: 'именительном',
  gent: 'родительном',
  datv: 'дательном',
  accs: 'винительном',
  ablt: 'творительном',
  loct: 'предложном',
};

export const CLAUSE_SPLIT_WORDS = new Set([
  'что', 'когда', 'если', 'хотя', 'потому', 'поскольку', 'но', 'а', 'зато', 'однако',
  'который', 'которая', 'которое', 'которые', 'где', 'пока', 'поэтому',
]);

export function getClauseBounds(tokens: SynToken[], idx: number): [number, number] {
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

export function isPureAdj(parses: MorphParse[]): boolean {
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

export function isPureNoun(parses: MorphParse[]): boolean {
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

export function isPureParticiple(parses: MorphParse[]): boolean {
  if (parses.length === 0) return false;
  const hasPrtf = parses.some((p) => p.tag.POS === 'PRTF');
  if (!hasPrtf) return false;
  // Exclude adjectivized participles (also tagged ADJF/NOUN) and verbs
  const hasConflict = parses.some((p) =>
    ['ADJF', 'NOUN', 'VERB', 'INFN', 'ADVB', 'PREP', 'CONJ', 'PRCL'].includes(p.tag.POS ?? '')
  );
  return !hasConflict;
}

export function isPureGerund(parses: MorphParse[]): boolean {
  if (parses.length === 0) return false;
  const hasGrnd = parses.some((p) => p.tag.POS === 'GRND');
  if (!hasGrnd) return false;
  const hasConflict = parses.some((p) =>
    ['PREP', 'CONJ', 'ADVB', 'NOUN', 'ADJF', 'PRCL', 'VERB'].includes(p.tag.POS ?? '')
  );
  return !hasConflict;
}

export function isPureIndicativeVerb(parses: MorphParse[]): boolean {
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

export function pairAgrees(a: MorphParse, b: MorphParse, allowedCases?: RuCase[]): boolean {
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

export function anyPairAgrees(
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

export function pickBestTargetNounParse(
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

export function inflectSafe(parse: MorphParse, targetGrams: string[]): string | null {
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
export function agreeingModifier(parse: MorphParse, noun: MorphParse, grams: string[]) {
  if (grams.includes('accs') && (grams.includes('plur') || grams.includes('masc'))) {
    const animacy = noun.tag.stat.find(tag => tag === 'anim' || tag === 'inan');
    if (!animacy) return null;
    return inflectModifier(parse, [...grams, animacy]);
  }
  return inflectModifier(parse, grams);
}

export function inflectModifier(parse: MorphParse, grams: string[]): string | null {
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
