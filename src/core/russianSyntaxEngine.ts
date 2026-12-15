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

const TOKEN_RE = /([А-Яа-яЁё]+(?:-[А-Яа-яЁё]+)*)|([.,!?;:()«»"—–\n])/g;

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

function dictParses(token: SynToken): MorphParse[] {
  return token.parses.filter((p) => p.parser === 'Dictionary' && p.score >= 0.01);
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
  надо: ['ablt'],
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
  'при', 'над', 'надо', 'перед', 'передо',
]);

// Famous Russian "по + предложный падеж" time/completion norms
const PO_LOCT_NORMS: Record<string, string> = {
  приезду: 'приезде',
  прилёту: 'прилёте',
  прилету: 'прилёте',
  приходу: 'приходе',
  окончанию: 'окончании',
  завершению: 'завершении',
  истечению: 'истечении',
  возвращению: 'возвращении',
};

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
  if (a.tag.NMbr !== b.tag.NMbr) return false;
  if (a.tag.NMbr === 'sing') {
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
    const res = parse.inflect(targetGrams);
    if (res && typeof res.word === 'string' && res.word.length > 0) {
      return res.word;
    }
  } catch {
    // Ignore inflection edge cases
  }
  return null;
}

/**
 * Runs offline OpenCorpora-powered Russian syntax, agreement, preposition government,
 * and participle/gerund punctuation checks (0 external calls, ~1-2 ms per paragraph).
 */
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
    if (m[1]) {
      const raw = m[1];
      const lower = raw.toLowerCase();
      tokens.push({
        kind: 'word',
        text: raw,
        lower,
        start: m.index,
        end: m.index + raw.length,
        parses: morph.parse(lower),
      });
    } else if (m[2]) {
      tokens.push({
        kind: 'punct',
        text: m[2],
        lower: m[2],
        start: m.index,
        end: m.index + m[2].length,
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

    // ------------------------------------------------------------------
    // 1. Preposition case government ("согласно приказа", "по приезду", "без документ")
    // ------------------------------------------------------------------
    if (options.enableSpelling && t1 && t1.kind === 'word' && !isMidSentenceCapitalized(tokens, i + 1)) {
      // 1a. "по приезду / по окончанию / по истечению" -> "по приезде / по окончании / по истечении"
      if (t0.lower === 'по' && PO_LOCT_NORMS[t1.lower]) {
        const fixed = matchInitialCase(t1.text, PO_LOCT_NORMS[t1.lower]);
        const spanText = text.slice(t0.start, t1.end);
        pushIssue(
          `msc-local-syn-poloct-${t0.start}`,
          'spelling',
          t0.start,
          t1.end,
          spanText,
          [`${t0.text} ${fixed}`],
          `В значении «после чего-либо» с предлогом «по» употребляется предложный падеж: «по ${fixed.toLowerCase()}».`
        );
        continue;
      }

      // 1b. Strict single-case prepositions + pure NOUN
      if (STRICT_GOV_PREPS.has(t0.lower)) {
        const allowed = PREP_ALLOWED_CASES[t0.lower];
        const p1 = dictParses(t1);
        if (allowed && isPureNoun(p1)) {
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
            if (inflected && inflected !== t1.lower) {
              const fixedWord = matchInitialCase(t1.text, inflected);
              const caseLabel = CASE_LABELS_RU[targetCase] ?? targetCase;
              pushIssue(
                `msc-local-syn-gov-${t1.start}`,
                'spelling',
                t0.start,
                t1.end,
                text.slice(t0.start, t1.end),
                [`${t0.text} ${fixedWord}`],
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
        t2 &&
        t2.kind === 'word' &&
        !isMidSentenceCapitalized(tokens, i + 1) &&
        !isMidSentenceCapitalized(tokens, i + 2) &&
        !SUBSTANTIVIZED_ADJ_STOP.has(t1.lower)
      ) {
        const allowedCases = PREP_ALLOWED_CASES[t0.lower];
        const pAdj = dictParses(t1);
        const pNoun = dictParses(t2);
        if (isPureAdj(pAdj) && isPureNoun(pNoun)) {
          const adjParses = pAdj.filter((p) => p.tag.POS === 'ADJF');
          const nounParses = pNoun.filter((p) => p.tag.POS === 'NOUN');
          const targetNoun = pickBestTargetNounParse(nounParses, allowedCases);
          if (targetNoun && !anyPairAgrees(adjParses, nounParses, allowedCases)) {
            const targetCase = normalizeCase(targetNoun.tag.CAse);
            const targetNum = targetNoun.tag.NMbr;
            const targetGen = targetNoun.tag.GNdr;
            if (targetCase && targetNum) {
              const grams =
                targetNum === 'sing' && targetGen
                  ? [targetCase, targetNum, targetGen]
                  : [targetCase, targetNum];
              const fixedAdjRaw = inflectSafe(adjParses[0], grams);
              if (fixedAdjRaw && fixedAdjRaw !== t1.lower) {
                const fixedAdj = matchInitialCase(t1.text, fixedAdjRaw);
                pushIssue(
                  `msc-local-syn-prep-agr-${t1.start}`,
                  'spelling',
                  t1.start,
                  t2.end,
                  text.slice(t1.start, t2.end),
                  [`${fixedAdj} ${t2.text}`],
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
      if (
        !hasPrepBefore &&
        !hasNumeralBefore &&
        !hasLinkingBefore &&
        !SUBSTANTIVIZED_ADJ_STOP.has(t0.lower) &&
        !isMidSentenceCapitalized(tokens, i) &&
        !isMidSentenceCapitalized(tokens, i + 1)
      ) {
        const pAdj = dictParses(t0);
        const pNoun = dictParses(t1);
        if (isPureAdj(pAdj) && isPureNoun(pNoun)) {
          const adjParses = pAdj.filter((p) => p.tag.POS === 'ADJF');
          const nounParses = pNoun.filter((p) => p.tag.POS === 'NOUN');
          // Skip if ADJF agrees with the previous noun (postpositive modifier)
          const prevAgreesWithAdj =
            prev?.kind === 'word' &&
            anyPairAgrees(
              dictParses(prev).filter((p) => p.tag.POS === 'NOUN'),
              adjParses
            );
          if (!prevAgreesWithAdj && !anyPairAgrees(adjParses, nounParses)) {
            // Only flag direct ADJF+NOUN when both are in nomn/accs (avoids oblique complements like "нужный клиенту")
            const adjNomAcc = adjParses.some((p) => p.tag.CAse === 'nomn' || p.tag.CAse === 'accs');
            const nounNomAcc = nounParses.find((p) => p.tag.CAse === 'nomn' || p.tag.CAse === 'accs');
            if (adjNomAcc && nounNomAcc && nounNomAcc.tag.CAse && nounNomAcc.tag.NMbr) {
              const grams =
                nounNomAcc.tag.NMbr === 'sing' && nounNomAcc.tag.GNdr
                  ? [nounNomAcc.tag.CAse, nounNomAcc.tag.NMbr, nounNomAcc.tag.GNdr]
                  : [nounNomAcc.tag.CAse, nounNomAcc.tag.NMbr];
              const fixedAdjRaw = inflectSafe(adjParses[0], grams);
              if (fixedAdjRaw && fixedAdjRaw !== t0.lower) {
                const fixedAdj = matchInitialCase(t0.text, fixedAdjRaw);
                pushIssue(
                  `msc-local-syn-agr-${t0.start}`,
                  'spelling',
                  t0.start,
                  t1.end,
                  text.slice(t0.start, t1.end),
                  [`${fixedAdj} ${t1.text}`],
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
      if (spec) {
        const hasNeg = t1.lower === 'не' && t2?.kind === 'word';
        const verbTok = hasNeg ? t2 : t1;
        const pVerb = dictParses(verbTok);
        if (isPureIndicativeVerb(pVerb)) {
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
                `Глагол не согласуется с местоимением «${t0.lower}»: правильно «${t0.lower}${hasNeg ? ' не' : ''} ${fixedVerbRaw}».`
              );
            }
          }
        }
      }
    }

    // ------------------------------------------------------------------
    // 4. Postpositive Participle Phrases ("Книга написанная автором лежит..." -> "Книга, написанная автором, лежит...")
    // ------------------------------------------------------------------
    if (options.enablePunctuation && t1 && t1.kind === 'word' && t2 && t2.kind === 'word') {
      const pNoun = dictParses(t0);
      const pPrtf = dictParses(t1);
      if (
        pNoun.some((p) => p.tag.POS === 'NOUN') &&
        isPureParticiple(pPrtf) &&
        anyPairAgrees(
          pNoun.filter((p) => p.tag.POS === 'NOUN'),
          pPrtf.filter((p) => p.tag.POS === 'PRTF')
        )
      ) {
        // Verify dependent word(s) after participle (not immediate finite verb or conjunction)
        const pDep = dictParses(t2);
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
            const pj = dictParses(tj);
            const isClausePredicate =
              (j > i + 2 &&
                (pj.some((p) => p.tag.POS === 'VERB' || p.tag.POS === 'PRTS' || p.tag.POS === 'PRED') ||
                  (tj.lower === 'не' &&
                    tokens[j + 1]?.kind === 'word' &&
                    dictParses(tokens[j + 1]).some(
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

          if (endIdx >= i + 2) {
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
    // 5. Mid-sentence Gerund Phrases ("вышел не закрыв дверь" -> "вышел, не закрыв дверь")
    // ------------------------------------------------------------------
    if (options.enablePunctuation && t1 && t1.kind === 'word') {
      const hasNeg = t1.lower === 'не' && t2?.kind === 'word';
      const grndIdx = hasNeg ? i + 2 : i + 1;
      const grndTok = tokens[grndIdx];
      const depTok = tokens[grndIdx + 1];

      if (
        grndTok?.kind === 'word' &&
        depTok?.kind === 'word' &&
        !GERUND_IDIOM_STOP.has(grndTok.lower) &&
        isPureGerund(dictParses(grndTok))
      ) {
        // Previous word must be part of the main clause (verb, noun, adverb, or pronoun — NOT a conjunction or preposition)
        const pPrev = dictParses(t0);
        const validPrev =
          pPrev.some((p) => ['VERB', 'INFN', 'NOUN', 'NPRO', 'ADVB'].includes(p.tag.POS ?? '')) &&
          !['CONJ', 'PREP', 'PRCL'].includes(pPrev[0]?.tag.POS ?? '');
        const pDep = dictParses(depTok);
        const validDep = pDep.some((p) =>
          ['NOUN', 'NPRO', 'PREP', 'ADJF', 'ADVB', 'NUMR'].includes(p.tag.POS ?? '')
        );

        if (validPrev && validDep) {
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
  }

  return issues;
}
