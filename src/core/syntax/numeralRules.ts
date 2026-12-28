import type { MorphParse } from '../russianMorphAnalyzer';
import {
  CASE_LABELS_RU,
  inflectSafe,
  isMidSentenceCapitalized,
  matchInitialCase,
  normalizeCase,
  type PushSyntaxIssue,
  type SynToken,
} from './syntaxHelpers';

// =============================================================================
// 1. Complete compositional Russian cardinal numeral paradigms (normative «ё»)
// =============================================================================
type CoreCase = 'nomn' | 'gent' | 'datv' | 'accs' | 'ablt' | 'loct';
type CaseForms = Record<CoreCase, string>;

interface CardinalParadigm {
  lemma: string;
  forms: CaseForms;
  /** Additional normative variants accepted as valid for a given case */
  altValid?: Partial<Record<CoreCase, string[]>>;
}

const CARDINAL_PARADIGMS: CardinalParadigm[] = [
  { lemma: 'полтора', forms: { nomn: 'полтора', gent: 'полутора', datv: 'полутора', accs: 'полтора', ablt: 'полутора', loct: 'полутора' }, altValid: { nomn: ['полторы'], accs: ['полторы'] } },
  { lemma: 'полтораста', forms: { nomn: 'полтораста', gent: 'полутораста', datv: 'полутораста', accs: 'полтораста', ablt: 'полутораста', loct: 'полутораста' } },
  { lemma: 'сорок', forms: { nomn: 'сорок', gent: 'сорока', datv: 'сорока', accs: 'сорок', ablt: 'сорока', loct: 'сорока' } },
  { lemma: 'девяносто', forms: { nomn: 'девяносто', gent: 'девяноста', datv: 'девяноста', accs: 'девяносто', ablt: 'девяноста', loct: 'девяноста' } },
  { lemma: 'сто', forms: { nomn: 'сто', gent: 'ста', datv: 'ста', accs: 'сто', ablt: 'ста', loct: 'ста' } },
  { lemma: 'двести', forms: { nomn: 'двести', gent: 'двухсот', datv: 'двумстам', accs: 'двести', ablt: 'двумястами', loct: 'двухстах' } },
  { lemma: 'триста', forms: { nomn: 'триста', gent: 'трёхсот', datv: 'трёмстам', accs: 'триста', ablt: 'тремястами', loct: 'трёхстах' } },
  { lemma: 'четыреста', forms: { nomn: 'четыреста', gent: 'четырёхсот', datv: 'четырёмстам', accs: 'четыреста', ablt: 'четырьмястами', loct: 'четырёхстах' } },
  { lemma: 'пятьсот', forms: { nomn: 'пятьсот', gent: 'пятисот', datv: 'пятистам', accs: 'пятьсот', ablt: 'пятьюстами', loct: 'пятистах' } },
  { lemma: 'шестьсот', forms: { nomn: 'шестьсот', gent: 'шестисот', datv: 'шестистам', accs: 'шестьсот', ablt: 'шестьюстами', loct: 'шестистах' } },
  { lemma: 'семьсот', forms: { nomn: 'семьсот', gent: 'семисот', datv: 'семистам', accs: 'семьсот', ablt: 'семьюстами', loct: 'семистах' } },
  { lemma: 'восемьсот', forms: { nomn: 'восемьсот', gent: 'восьмисот', datv: 'восьмистам', accs: 'восемьсот', ablt: 'восемьюстами', loct: 'восьмистах' }, altValid: { ablt: ['восьмьюстами'] } },
  { lemma: 'девятьсот', forms: { nomn: 'девятьсот', gent: 'девятисот', datv: 'девятистам', accs: 'девятьсот', ablt: 'девятьюстами', loct: 'девятистах' } },
  { lemma: 'пятьдесят', forms: { nomn: 'пятьдесят', gent: 'пятидесяти', datv: 'пятидесяти', accs: 'пятьдесят', ablt: 'пятьюдесятью', loct: 'пятидесяти' } },
  { lemma: 'шестьдесят', forms: { nomn: 'шестьдесят', gent: 'шестидесяти', datv: 'шестидесяти', accs: 'шестьдесят', ablt: 'шестьюдесятью', loct: 'шестидесяти' } },
  { lemma: 'семьдесят', forms: { nomn: 'семьдесят', gent: 'семидесяти', datv: 'семидесяти', accs: 'семьдесят', ablt: 'семьюдесятью', loct: 'семидесяти' } },
  { lemma: 'восемьдесят', forms: { nomn: 'восемьдесят', gent: 'восьмидесяти', datv: 'восьмидесяти', accs: 'восемьдесят', ablt: 'восемьюдесятью', loct: 'восьмидесяти' }, altValid: { ablt: ['восьмьюдесятью'] } },
  { lemma: 'двадцать', forms: { nomn: 'двадцать', gent: 'двадцати', datv: 'двадцати', accs: 'двадцать', ablt: 'двадцатью', loct: 'двадцати' } },
  { lemma: 'тридцать', forms: { nomn: 'тридцать', gent: 'тридцати', datv: 'тридцати', accs: 'тридцать', ablt: 'тридцатью', loct: 'тридцати' } },
  { lemma: 'одиннадцать', forms: { nomn: 'одиннадцать', gent: 'одиннадцати', datv: 'одиннадцати', accs: 'одиннадцать', ablt: 'одиннадцатью', loct: 'одиннадцати' } },
  { lemma: 'двенадцать', forms: { nomn: 'двенадцать', gent: 'двенадцати', datv: 'двенадцати', accs: 'двенадцать', ablt: 'двенадцатью', loct: 'двенадцати' } },
  { lemma: 'тринадцать', forms: { nomn: 'тринадцать', gent: 'тринадцати', datv: 'тринадцати', accs: 'тринадцать', ablt: 'тринадцатью', loct: 'тринадцати' } },
  { lemma: 'четырнадцать', forms: { nomn: 'четырнадцать', gent: 'четырнадцати', datv: 'четырнадцати', accs: 'четырнадцать', ablt: 'четырнадцатью', loct: 'четырнадцати' } },
  { lemma: 'пятнадцать', forms: { nomn: 'пятнадцать', gent: 'пятнадцати', datv: 'пятнадцати', accs: 'пятнадцать', ablt: 'пятнадцатью', loct: 'пятнадцати' } },
  { lemma: 'шестнадцать', forms: { nomn: 'шестнадцать', gent: 'шестнадцати', datv: 'шестнадцати', accs: 'шестнадцать', ablt: 'шестнадцатью', loct: 'шестнадцати' } },
  { lemma: 'семнадцать', forms: { nomn: 'семнадцать', gent: 'семнадцати', datv: 'семнадцати', accs: 'семнадцать', ablt: 'семнадцатью', loct: 'семнадцати' } },
  { lemma: 'восемнадцать', forms: { nomn: 'восемнадцать', gent: 'восемнадцати', datv: 'восемнадцати', accs: 'восемнадцать', ablt: 'восемнадцатью', loct: 'восемнадцати' } },
  { lemma: 'девятнадцать', forms: { nomn: 'девятнадцать', gent: 'девятнадцати', datv: 'девятнадцати', accs: 'девятнадцать', ablt: 'девятнадцатью', loct: 'девятнадцати' } },
  { lemma: 'два', forms: { nomn: 'два', gent: 'двух', datv: 'двум', accs: 'два', ablt: 'двумя', loct: 'двух' }, altValid: { nomn: ['две'], accs: ['две', 'двух'] } },
  { lemma: 'три', forms: { nomn: 'три', gent: 'трёх', datv: 'трём', accs: 'три', ablt: 'тремя', loct: 'трёх' }, altValid: { accs: ['трёх'] } },
  { lemma: 'четыре', forms: { nomn: 'четыре', gent: 'четырёх', datv: 'четырём', accs: 'четыре', ablt: 'четырьмя', loct: 'четырёх' }, altValid: { accs: ['четырёх'] } },
  { lemma: 'пять', forms: { nomn: 'пять', gent: 'пяти', datv: 'пяти', accs: 'пять', ablt: 'пятью', loct: 'пяти' } },
  { lemma: 'шесть', forms: { nomn: 'шесть', gent: 'шести', datv: 'шести', accs: 'шесть', ablt: 'шестью', loct: 'шести' } },
  { lemma: 'семь', forms: { nomn: 'семь', gent: 'семи', datv: 'семи', accs: 'семь', ablt: 'семью', loct: 'семи' } },
  { lemma: 'восемь', forms: { nomn: 'восемь', gent: 'восьми', datv: 'восьми', accs: 'восемь', ablt: 'восемью', loct: 'восьми' }, altValid: { ablt: ['восьмью'] } },
  { lemma: 'девять', forms: { nomn: 'девять', gent: 'девяти', datv: 'девяти', accs: 'девять', ablt: 'девятью', loct: 'девяти' } },
  { lemma: 'десять', forms: { nomn: 'десять', gent: 'десяти', datv: 'десяти', accs: 'десять', ablt: 'десятью', loct: 'десяти' } },
];

// Map normalized (ё->е) form -> paradigm
const FORM_TO_PARADIGM = new Map<string, CardinalParadigm>();
for (const p of CARDINAL_PARADIGMS) {
  for (const val of Object.values(p.forms)) {
    FORM_TO_PARADIGM.set(val.replace(/ё/g, 'е'), p);
  }
  if (p.altValid) {
    for (const arr of Object.values(p.altValid)) {
      for (const v of arr ?? []) FORM_TO_PARADIGM.set(v.replace(/ё/g, 'е'), p);
    }
  }
}

// Malformed / non-existent Russian numeral forms (unambiguously wrong in any context)
const MALFORMED_NUMERALS: Record<string, { fixed: string; reason: string }> = {
  // Broken instrumental of 200..900
  двухстами: { fixed: 'двумястами', reason: 'В творительном падеже склоняются обе части числительного: «двумястами».' },
  трехстами: { fixed: 'тремястами', reason: 'В творительном падеже склоняются обе части числительного: «тремястами».' },
  четырехстами: { fixed: 'четырьмястами', reason: 'В творительном падеже склоняются обе части числительного: «четырьмястами».' },
  пятистами: { fixed: 'пятьюстами', reason: 'В творительном падеже склоняются обе части числительного: «пятьюстами».' },
  шестистами: { fixed: 'шестьюстами', reason: 'В творительном падеже склоняются обе части числительного: «шестьюстами».' },
  семистами: { fixed: 'семьюстами', reason: 'В творительном падеже склоняются обе части числительного: «семьюстами».' },
  восьмистами: { fixed: 'восемьюстами', reason: 'В творительном падеже склоняются обе части числительного: «восемьюстами».' },
  девятистами: { fixed: 'девятьюстами', reason: 'В творительном падеже склоняются обе части числительного: «девятьюстами».' },
  двумяста: { fixed: 'двумястами', reason: 'В творительном падеже склоняются обе части числительного: «двумястами».' },
  тремяста: { fixed: 'тремястами', reason: 'В творительном падеже склоняются обе части числительного: «тремястами».' },
  четырьмяста: { fixed: 'четырьмястами', reason: 'В творительном падеже склоняются обе части числительного: «четырьмястами».' },
  пятьюста: { fixed: 'пятьюстами', reason: 'В творительном падеже склоняются обе части числительного: «пятьюстами».' },
  шестьюста: { fixed: 'шестьюстами', reason: 'В творительном падеже склоняются обе части числительного: «шестьюстами».' },
  семьюста: { fixed: 'семьюстами', reason: 'В творительном падеже склоняются обе части числительного: «семьюстами».' },
  восемьюста: { fixed: 'восемьюстами', reason: 'В творительном падеже склоняются обе части числительного: «восемьюстами».' },
  девятьюста: { fixed: 'девятьюстами', reason: 'В творительном падеже склоняются обе части числительного: «девятьюстами».' },
  // Broken genitive of 200..900
  двухста: { fixed: 'двухсот', reason: 'В родительном падеже числительное «двести» имеет форму «двухсот».' },
  трехста: { fixed: 'трёхсот', reason: 'В родительном падеже числительное «триста» имеет форму «трёхсот».' },
  четырехста: { fixed: 'четырёхсот', reason: 'В родительном падеже числительное «четыреста» имеет форму «четырёхсот».' },
  пятиста: { fixed: 'пятисот', reason: 'В родительном падеже числительное «пятьсот» имеет форму «пятисот».' },
  шестиста: { fixed: 'шестисот', reason: 'В родительном падеже числительное «шестьсот» имеет форму «шестисот».' },
  семиста: { fixed: 'семисот', reason: 'В родительном падеже числительное «семьсот» имеет форму «семисот».' },
  восьмиста: { fixed: 'восьмисот', reason: 'В родительном падеже числительное «восемьсот» имеет форму «восьмисот».' },
  девятиста: { fixed: 'девятисот', reason: 'В родительном падеже числительное «девятьсот» имеет форму «девятисот».' },
  // Broken instrumental of 50..80
  пятидесятью: { fixed: 'пятьюдесятью', reason: 'В творительном падеже склоняются обе части числительного: «пятьюдесятью».' },
  шестидесятью: { fixed: 'шестьюдесятью', reason: 'В творительном падеже склоняются обе части числительного: «шестьюдесятью».' },
  семидесятью: { fixed: 'семьюдесятью', reason: 'В творительном падеже склоняются обе части числительного: «семьюдесятью».' },
  восьмидесятью: { fixed: 'восемьюдесятью', reason: 'В творительном падеже склоняются обе части числительного: «восемьюдесятью».' },
  // Broken oblique of полтора / полтораста
  полуторам: { fixed: 'полутора', reason: 'Во всех косвенных падежах числительное «полтора» имеет форму «полутора».' },
  полторам: { fixed: 'полутора', reason: 'Во всех косвенных падежах числительное «полтора» имеет форму «полутора».' },
  полуторах: { fixed: 'полутора', reason: 'Во всех косвенных падежах числительное «полтора» имеет форму «полутора».' },
  полторах: { fixed: 'полутора', reason: 'Во всех косвенных падежах числительное «полтора» имеет форму «полутора».' },
  полуторами: { fixed: 'полутора', reason: 'Во всех косвенных падежах числительное «полтора» имеет форму «полутора».' },
  полторами: { fixed: 'полутора', reason: 'Во всех косвенных падежах числительное «полтора» имеет форму «полутора».' },
  полтору: { fixed: 'полутора', reason: 'Во всех косвенных падежах числительное «полтора» имеет форму «полутора».' },
  полуторастах: { fixed: 'полутораста', reason: 'Во всех косвенных падежах числительное «полтораста» имеет форму «полутораста».' },
  полторастах: { fixed: 'полутораста', reason: 'Во всех косвенных падежах числительное «полтораста» имеет форму «полутораста».' },
  полуторастам: { fixed: 'полутораста', reason: 'Во всех косвенных падежах числительное «полтораста» имеет форму «полутораста».' },
  полторастам: { fixed: 'полутораста', reason: 'Во всех косвенных падежах числительное «полтораста» имеет форму «полутораста».' },
  полуторастами: { fixed: 'полутораста', reason: 'Во всех косвенных падежах числительное «полтораста» имеет форму «полутораста».' },
  полторастами: { fixed: 'полутораста', reason: 'Во всех косвенных падежах числительное «полтораста» имеет форму «полутораста».' },
  // Broken oblique of девяносто
  девяностами: { fixed: 'девяноста', reason: 'Во всех косвенных падежах числительное «девяносто» имеет форму «девяноста».' },
  девяностах: { fixed: 'девяноста', reason: 'Во всех косвенных падежах числительное «девяносто» имеет форму «девяноста».' },
  девяностам: { fixed: 'девяноста', reason: 'Во всех косвенных падежах числительное «девяносто» имеет форму «девяноста».' },
};

// Strict single-case governors before cardinals
const STRICT_NUM_GOVERNORS: Record<string, CoreCase> = {
  более: 'gent',
  менее: 'gent',
  больше: 'gent',
  меньше: 'gent',
  свыше: 'gent',
  около: 'gent',
  после: 'gent',
  до: 'gent',
  от: 'gent',
  из: 'gent',
  без: 'gent',
  у: 'gent',
  кроме: 'gent',
  вместо: 'gent',
  ради: 'gent',
  для: 'gent',
  порядка: 'gent',
  к: 'datv',
  ко: 'datv',
  благодаря: 'datv',
  согласно: 'datv',
  вопреки: 'datv',
  навстречу: 'datv',
  при: 'loct',
  о: 'loct',
  об: 'loct',
  обо: 'loct',
  над: 'ablt',
  перед: 'ablt',
  передо: 'ablt',
  между: 'ablt',
};

const OBA_TO_OBE: Record<string, string> = {
  оба: 'обе',
  обоих: 'обеих',
  обоим: 'обеим',
  обоими: 'обеими',
};
const OBE_TO_OBA: Record<string, string> = {
  обе: 'оба',
  обеих: 'обоих',
  обеим: 'обоим',
  обеими: 'обоими',
};

function cleanParses(parses: MorphParse[]): MorphParse[] {
  const nonAbbr = parses.filter((p) => !p.tag.stat.includes('Abbr'));
  return nonAbbr.length > 0 ? nonAbbr : parses;
}

function isOrdinalToken(t: SynToken | undefined): boolean {
  if (!t || t.kind !== 'word') return false;
  return cleanParses(t.parses).some((p) => p.tag.stat.includes('Anum'));
}

function isPureNounToken(t: SynToken | undefined): boolean {
  if (!t || t.kind !== 'word' || t.lower.length < 2) return false;
  const ps = cleanParses(t.parses);
  if (ps.length === 0 || ps.some((p) => p.tag.POS === 'PREP')) return false;
  if (!ps.some((p) => p.tag.POS === 'NOUN')) return false;
  // Allow nouns with rare homographic verb readings (e.g. «минут» = минута / минуть, «правил» = правило / править)
  const hasStrongVerb = ps.some((p) => p.tag.POS === 'VERB' && p.score >= 0.3);
  return !hasStrongVerb;
}

function isFormValidForCase(wordLower: string, paradigm: CardinalParadigm, targetCase: CoreCase): boolean {
  const norm = wordLower.replace(/ё/g, 'е');
  if (paradigm.forms[targetCase].replace(/ё/g, 'е') === norm) return true;
  const alts = paradigm.altValid?.[targetCase];
  if (alts && alts.some((a) => a.replace(/ё/g, 'е') === norm)) return true;
  return false;
}

function lookupParadigm(t: SynToken | undefined): CardinalParadigm | null {
  if (!t || t.kind !== 'word') return null;
  // Never treat all-caps «СТО» as numeral «сто»
  if (t.text === 'СТО') return null;
  const norm = t.lower.replace(/ё/g, 'е');
  return FORM_TO_PARADIGM.get(norm) ?? null;
}

/**
 * Systemic declension and agreement checker for Russian cardinal numerals:
 *  - N1: Malformed numeral forms («двухстами» -> «двумястами», «полуторах» -> «полутора»)
 *  - N2: Gender agreement of «полтора / полторы» and «оба / обе»
 *  - N3: Oblique case declension of simple and compound cardinals after prepositions & comparatives
 *  - N4: Plural noun agreement after oblique «полутора» («около полутора часа» -> «около полутора часов»)
 */
export function checkNumeralRules(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const t0 = tokens[i];
  if (t0.kind !== 'word') return;

  const norm0 = t0.lower.replace(/ё/g, 'е');

  // N1: Unambiguously malformed numeral forms
  const malformed = MALFORMED_NUMERALS[norm0];
  if (malformed) {
    pushIssue(
      `msc-local-syn-num-form-${t0.start}`,
      'spelling',
      t0.start,
      t0.end,
      t0.text,
      [matchInitialCase(t0.text, malformed.fixed)],
      malformed.reason
    );
    return;
  }

  // N1b: «сороками / сороках / сорокам» before a plural noun (protects bird «сорока» when standalone!)
  if (norm0 === 'сороками' || norm0 === 'сороках' || norm0 === 'сорокам') {
    const next = tokens[i + 1];
    if (isPureNounToken(next) && cleanParses(next!.parses).some((p) => p.tag.NMbr === 'plur')) {
      pushIssue(
        `msc-local-syn-num-form-${t0.start}`,
        'spelling',
        t0.start,
        t0.end,
        t0.text,
        [matchInitialCase(t0.text, 'сорока')],
        'Во всех косвенных падежах числительное «сорок» имеет форму «сорока».'
      );
      return;
    }
  }

  // N2a: Gender agreement of «полтора / полторы» (when NOT governed by an oblique preposition/comparative)
  if (t0.lower === 'полтора' || t0.lower === 'полторы') {
    const prev = tokens[i - 1];
    const hasObliqueGov =
      prev?.kind === 'word' &&
      (Boolean(STRICT_NUM_GOVERNORS[prev.lower]) || ['в', 'во', 'на', 'с', 'со'].includes(prev.lower));
    if (!hasObliqueGov) {
      checkPoltoraGender(tokens, i, pushIssue);
    }
  }

  // N2b: Gender agreement of «оба / обе / обоих / обеих / обоим / обеим / обоими / обеими»
  if (OBA_TO_OBE[t0.lower] || OBE_TO_OBA[t0.lower]) {
    checkObaObeGender(tokens, i, pushIssue);
    return;
  }

  // N3: Oblique case government of simple & compound cardinal numerals
  checkGovernedCardinalDeclension(tokens, i, text, pushIssue);

  // N4: Standalone oblique «полутора» + singular genitive noun («около полутора часа» -> «полутора часов»)
  if (t0.lower === 'полутора') {
    checkPolutoraNounPlural(tokens, i, pushIssue);
  }
}

function checkPoltoraGender(tokens: SynToken[], i: number, pushIssue: PushSyntaxIssue): void {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];
  const t2 = tokens[i + 2];
  if (!t1 || t1.kind !== 'word') return;

  // Locate head noun (either immediately after or after 1 agreeing adjective)
  let nounTok: SynToken | undefined;
  if (isPureNounToken(t1)) {
    nounTok = t1;
  } else if (
    cleanParses(t1.parses).some((p) => p.tag.POS === 'ADJF') &&
    isPureNounToken(t2)
  ) {
    nounTok = t2;
  }
  if (!nounTok) return;

  const nounPs = cleanParses(nounTok.parses).filter((p) => p.tag.POS === 'NOUN');
  // Skip pluralia tantum («суток»), common gender («Ms-f»), or oblique plural nouns (handled by case rule)
  if (nounPs.some((p) => p.tag.stat.includes('Pltm') || p.tag.stat.includes('Ms-f'))) return;
  const genSing = nounPs.filter((p) => normalizeCase(p.tag.CAse) === 'gent' && p.tag.NMbr === 'sing');
  if (genSing.length === 0) return;

  const genders = new Set(genSing.map((p) => p.tag.GNdr).filter(Boolean));
  if (genders.size !== 1) return;
  const g = [...genders][0];

  if (t0.lower === 'полтора' && g === 'femn') {
    pushIssue(
      `msc-local-syn-num-gender-${t0.start}`,
      'spelling',
      t0.start,
      t0.end,
      t0.text,
      [matchInitialCase(t0.text, 'полторы')],
      `С существительным женского рода «${nounTok.lower}» употребляется форма «полторы».`
    );
  } else if (t0.lower === 'полторы' && (g === 'masc' || g === 'neut')) {
    pushIssue(
      `msc-local-syn-num-gender-${t0.start}`,
      'spelling',
      t0.start,
      t0.end,
      t0.text,
      [matchInitialCase(t0.text, 'полтора')],
      `С существительным мужского/среднего рода «${nounTok.lower}» употребляется форма «полтора».`
    );
  }
}

function checkObaObeGender(tokens: SynToken[], i: number, pushIssue: PushSyntaxIssue): void {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];
  const t2 = tokens[i + 2];
  if (!t1 || t1.kind !== 'word' || isMidSentenceCapitalized(tokens, i + 1)) return;

  let nounTok: SynToken | undefined;
  if (isPureNounToken(t1)) {
    nounTok = t1;
  } else if (cleanParses(t1.parses).some((p) => p.tag.POS === 'ADJF') && isPureNounToken(t2)) {
    nounTok = t2;
  }
  if (!nounTok) return;

  const nounPs = cleanParses(nounTok.parses).filter((p) => p.tag.POS === 'NOUN');
  if (nounPs.some((p) => p.tag.stat.includes('Pltm') || p.tag.stat.includes('Ms-f'))) return;
  const genders = new Set(nounPs.map((p) => p.tag.GNdr).filter(Boolean));
  if (genders.size !== 1) return;
  const g = [...genders][0];

  if (OBA_TO_OBE[t0.lower] && g === 'femn') {
    const fixed = OBA_TO_OBE[t0.lower];
    pushIssue(
      `msc-local-syn-num-gender-${t0.start}`,
      'spelling',
      t0.start,
      t0.end,
      t0.text,
      [matchInitialCase(t0.text, fixed)],
      `С существительным женского рода «${nounTok.lower}» употребляется форма «${fixed}».`
    );
  } else if (OBE_TO_OBA[t0.lower] && (g === 'masc' || g === 'neut')) {
    const fixed = OBE_TO_OBA[t0.lower];
    pushIssue(
      `msc-local-syn-num-gender-${t0.start}`,
      'spelling',
      t0.start,
      t0.end,
      t0.text,
      [matchInitialCase(t0.text, fixed)],
      `С существительным мужского/среднего рода «${nounTok.lower}» употребляется форма «${fixed}».`
    );
  }
}

function checkGovernedCardinalDeclension(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const gov = tokens[i];
  const strictCase = STRICT_NUM_GOVERNORS[gov.lower];
  const isInOn = gov.lower === 'в' || gov.lower === 'во' || gov.lower === 'на';
  const isWith = gov.lower === 'с' || gov.lower === 'со';
  if (!strictCase && !isInOn && !isWith) return;

  // Guard: «более»/«менее» after «тем» («тем более сто человек» -> clause, not comparative quantity)
  if ((gov.lower === 'более' || gov.lower === 'менее') && tokens[i - 1]?.lower === 'тем') return;
  // Guard: «после того» / «до того» / «из-за» etc. already won't match lookupParadigm

  // Collect consecutive cardinal numeral words starting at i + 1 (1..4 tokens)
  const numStart = i + 1;
  let numEnd = numStart - 1;
  const paradigms: Array<{ idx: number; tok: SynToken; paradigm: CardinalParadigm }> = [];

  for (let k = numStart; k < Math.min(tokens.length, numStart + 4); k++) {
    const tk = tokens[k];
    const p = lookupParadigm(tk);
    if (!p) break;
    // Skip «сорока» when it could be the bird («о сороке» won't match; «без сорока» before a non-plural noun is skipped below)
    paradigms.push({ idx: k, tok: tk, paradigm: p });
    numEnd = k;
  }
  if (paradigms.length === 0) return;

  const afterNum = tokens[numEnd + 1];
  if (!afterNum || afterNum.kind !== 'word') return;

  // CRITICAL GUARD: Compound Russian ordinal («в тысяча девятьсот девяносто пятом году», «к двести пятой странице»)
  if (isOrdinalToken(afterNum)) return;

  // Locate the head noun following the numeral span (allow 0..1 ADJF, or range «от двести до триста рублей»)
  let headNoun: SynToken | undefined;
  let isRangeStart = false;
  if (isPureNounToken(afterNum)) {
    headNoun = afterNum;
  } else if (
    cleanParses(afterNum.parses).some((p) => p.tag.POS === 'ADJF') &&
    isPureNounToken(tokens[numEnd + 2])
  ) {
    headNoun = tokens[numEnd + 2];
  } else if (
    gov.lower === 'от' &&
    afterNum.lower === 'до' &&
    lookupParadigm(tokens[numEnd + 2])
  ) {
    isRangeStart = true;
  }
  if (!headNoun && !isRangeStart) return;

  // Protect «сорока» = magpie (require plural noun after «сорок»/«сорока», or compound numeral)
  if (
    paradigms.length === 1 &&
    paradigms[0].paradigm.lemma === 'сорок' &&
    headNoun &&
    !cleanParses(headNoun.parses).some((p) => p.tag.NMbr === 'plur')
  ) {
    return;
  }

  // Determine target grammatical case
  let targetCase: CoreCase | null = null;
  if (strictCase) {
    // Extra guard for «до» / «от» / «о»: skip if head noun is clearly nominative-only unrelated subject
    targetCase = strictCase;
    // For «о/об/обо» + «полтора/сто/...»: «о» can take accs only in idioms («рука об руку»), before numerals it's loct!
    // Require noun to be compatible with targetCase (or genitive for poltora singular error like «около полтора часа»)
    if (headNoun) {
      const nounPs = cleanParses(headNoun.parses).filter((p) => p.tag.POS === 'NOUN');
      const matchesTarget = nounPs.some((p) => normalizeCase(p.tag.CAse) === targetCase);
      const isPoltoraSingErr =
        targetCase === 'gent' &&
        paradigms.length === 1 &&
        paradigms[0].paradigm.lemma === 'полтора' &&
        nounPs.some((p) => normalizeCase(p.tag.CAse) === 'gent' && p.tag.NMbr === 'sing');
      // For «к»/«при»/«о»/«над»/«перед»/«между» require the noun to actually be in `targetCase` (plur),
      // so we never misfire on weird ellipsis or broken syntax!
      if (!matchesTarget && !isPoltoraSingErr) return;
    }
  } else if (isInOn && headNoun) {
    // Disambiguate «в / на» by the following noun: ONLY «loct, plur» proves prepositional case
    // («в полтора километрах», «в пятьсот метрах», «на триста страницах»; NEVER «в полтора раза», «на двести рублей»!)
    const nounPs = cleanParses(headNoun.parses).filter((p) => p.tag.POS === 'NOUN');
    const isLoctPlur =
      nounPs.length > 0 &&
      nounPs.some((p) => normalizeCase(p.tag.CAse) === 'loct' && p.tag.NMbr === 'plur') &&
      !nounPs.some((p) => normalizeCase(p.tag.CAse) === 'accs' || normalizeCase(p.tag.CAse) === 'gent');
    if (!isLoctPlur) return;
    targetCase = 'loct';
  } else if (isWith && headNoun) {
    // Disambiguate «с / со» by the following noun: ONLY «ablt, plur» proves instrumental case
    // («с двести рублями», «с пятьсот участниками»; NEVER approximative «с полтора метра»!)
    const nounPs = cleanParses(headNoun.parses).filter((p) => p.tag.POS === 'NOUN');
    const isAbltPlur =
      nounPs.length > 0 &&
      nounPs.some((p) => normalizeCase(p.tag.CAse) === 'ablt' && p.tag.NMbr === 'plur') &&
      !nounPs.some((p) => normalizeCase(p.tag.CAse) === 'accs' || normalizeCase(p.tag.CAse) === 'gent');
    if (!isAbltPlur) return;
    targetCase = 'ablt';
  }
  if (!targetCase) return;

  // Check if any cardinal word in the span is NOT in `targetCase`
  const anyWrong = paradigms.some(({ tok, paradigm }) => !isFormValidForCase(tok.lower, paradigm, targetCase!));
  if (!anyWrong) return;

  // Build the fully inflected compound numeral span
  let spanEnd = paradigms[paradigms.length - 1].tok.end;
  let rebuilt = '';
  for (let idx = 0; idx < paradigms.length; idx++) {
    const { tok, paradigm } = paradigms[idx];
    if (idx > 0) {
      rebuilt += text.slice(paradigms[idx - 1].tok.end, tok.start);
    }
    const wordFixed = isFormValidForCase(tok.lower, paradigm, targetCase)
      ? tok.text
      : matchInitialCase(tok.text, paradigm.forms[targetCase]);
    rebuilt += wordFixed;
  }

  // If fixing «около полтора часа» -> also pluralize singular genitive noun -> «около полутора часов» in one pass!
  if (
    targetCase === 'gent' &&
    paradigms.length === 1 &&
    paradigms[0].paradigm.lemma === 'полтора' &&
    headNoun &&
    headNoun === afterNum
  ) {
    const pluralNoun = getPolutoraPluralFix(headNoun);
    if (pluralNoun) {
      rebuilt += text.slice(spanEnd, headNoun.start) + matchInitialCase(headNoun.text, pluralNoun);
      spanEnd = headNoun.end;
    }
  }

  const spanStart = paradigms[0].tok.start;
  const orig = text.slice(spanStart, spanEnd);
  if (rebuilt === orig) return;

  const caseLabel = CASE_LABELS_RU[targetCase] ?? targetCase;
  pushIssue(
    `msc-local-syn-num-case-${spanStart}`,
    'spelling',
    spanStart,
    spanEnd,
    orig,
    [rebuilt],
    `После «${gov.lower}» числительное ставится в ${caseLabel} падеже: «${rebuilt}».`
  );
}

function getPolutoraPluralFix(nounTok: SynToken): string | null {
  const nounPs = cleanParses(nounTok.parses).filter((p) => p.tag.POS === 'NOUN');
  if (nounPs.length === 0) return null;
  if (nounPs.some((p) => p.tag.stat.includes('Pltm') || p.tag.NMbr === 'plur')) return null;
  const genSing = nounPs.find((p) => normalizeCase(p.tag.CAse) === 'gent' && p.tag.NMbr === 'sing');
  if (!genSing) return null;

  const inflected = inflectSafe(genSing, ['NOUN', 'gent', 'plur']);
  if (!inflected || inflected === nounTok.lower) return null;
  return inflected;
}

function checkPolutoraNounPlural(
  tokens: SynToken[],
  i: number,
  pushIssue: PushSyntaxIssue
): void {
  const prev = tokens[i - 1];
  const next = tokens[i + 1];
  if (!prev || prev.kind !== 'word' || STRICT_NUM_GOVERNORS[prev.lower] !== 'gent') return;
  if (!isPureNounToken(next)) return;

  const pluralFix = getPolutoraPluralFix(next!);
  if (!pluralFix) return;

  pushIssue(
    `msc-local-syn-num-plur-${next!.start}`,
    'spelling',
    next!.start,
    next!.end,
    next!.text,
    [matchInitialCase(next!.text, pluralFix)],
    `В косвенных падежах после «полутора» существительное ставится во множественном числе: «полутора ${pluralFix}».`
  );
}
