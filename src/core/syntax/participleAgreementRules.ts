import type { MorphParse, RuCase } from '../russianMorphAnalyzer';
import {
  agreeingModifier,
  anyPairAgrees,
  isMidSentenceCapitalized,
  isPureIndicativeVerb,
  isPureNoun,
  isPureParticiple,
  matchInitialCase,
  normalizeCase,
  NUMERAL_SKIP_RE,
  PREP_ALLOWED_CASES,
  SUBSTANTIVIZED_ADJ_STOP,
  type PushSyntaxIssue,
  type SynToken,
} from './syntaxHelpers';

const NONSTANDARD_TAGS = new Set(['Arch', 'Infr', 'Dist', 'Erro', 'Slng']);

function cleanParses(parses: MorphParse[]): MorphParse[] {
  const clean = parses.filter(
    (p) =>
      !p.tag.stat.some((t) => NONSTANDARD_TAGS.has(t) || t === 'Abbr') &&
      !p.tag.flex.some((t) => NONSTANDARD_TAGS.has(t) || t === 'Abbr')
  );
  return clean.length > 0 ? clean : parses;
}

/**
 * Matches full participles including adjectivized ones (e.g. «стоящий», «подходящие», «ведущий»)
 * whose dictionary parses are strictly PRTF / ADJF with at least one PRTF reading.
 */
function isAgreementParticiple(parses: MorphParse[]): boolean {
  const ps = cleanParses(parses);
  if (ps.length === 0) return false;
  if (!ps.some((p) => p.tag.POS === 'PRTF')) return false;
  return ps.every((p) => p.tag.POS === 'PRTF' || p.tag.POS === 'ADJF');
}

function isContentNoun(tok: SynToken | undefined): boolean {
  if (!tok || tok.kind !== 'word' || tok.lower.length < 2) return false;
  if (isPurePreposition(tok)) return false;
  return cleanParses(tok.parses).some((p) => p.tag.POS === 'NOUN');
}

function isClauseBreak(tok: SynToken | undefined): boolean {
  return Boolean(tok && tok.kind === 'punct' && /^[,:;—–.!?\n…()]$/.test(tok.text));
}

function isPurePreposition(tok: SynToken | undefined): boolean {
  if (!tok || tok.kind !== 'word') return false;
  const ps = cleanParses(tok.parses);
  return ps.some((p) => p.tag.POS === 'PREP') && !ps.some((p) => p.tag.POS === 'VERB' || p.tag.POS === 'INFN');
}

const NOM_PERSONAL_PRONOUNS = new Set(['я', 'ты', 'он', 'она', 'оно', 'мы', 'вы', 'они']);

/**
 * Checks whether a personal pronoun in the left clause (with gender inferred from a past verb for я/ты)
 * can be the legitimate detached head of a nominative participle («Он стоял у окна, погружённый в мысли»,
 * «Она закрыла книгу, растроганная финалом», «Я сидел на скамейке, уставший после дороги»).
 */
function pronounSubjectMatchesParticiple(
  tokens: SynToken[],
  clauseStart: number,
  clauseEnd: number,
  prtfParses: MorphParse[]
): boolean {
  const nomPrtf = prtfParses.filter((p) => normalizeCase(p.tag.CAse) === 'nomn');
  if (nomPrtf.length === 0) return false;

  for (let k = clauseStart; k <= clauseEnd; k++) {
    const t = tokens[k];
    if (t.kind !== 'word' || !NOM_PERSONAL_PRONOUNS.has(t.lower)) continue;
    if (k > clauseStart && isPurePreposition(tokens[k - 1])) continue;
    const w = t.lower;
    if (w === 'мы' || w === 'вы' || w === 'они') {
      if (nomPrtf.some((p) => p.tag.NMbr === 'plur')) return true;
      continue;
    }
    if (w === 'он') {
      if (nomPrtf.some((p) => p.tag.NMbr === 'sing' && p.tag.GNdr === 'masc')) return true;
      continue;
    }
    if (w === 'она') {
      if (nomPrtf.some((p) => p.tag.NMbr === 'sing' && p.tag.GNdr === 'femn')) return true;
      continue;
    }
    if (w === 'оно') {
      if (nomPrtf.some((p) => p.tag.NMbr === 'sing' && p.tag.GNdr === 'neut')) return true;
      continue;
    }
    // For «я» / «ты»: infer gender from a past-tense verb in the same clause; if non-past, conservatively protect sing
    let pastGender: string | null = null;
    for (let m = clauseStart; m <= clauseEnd; m++) {
      const vt = tokens[m];
      if (vt.kind !== 'word') continue;
      const vp = cleanParses(vt.parses).find(
        (p) => p.tag.POS === 'VERB' && p.tag.TEns === 'past' && p.tag.NMbr === 'sing' && p.tag.GNdr
      );
      if (vp?.tag.GNdr) {
        pastGender = vp.tag.GNdr;
        break;
      }
    }
    if (pastGender) {
      if (nomPrtf.some((p) => p.tag.NMbr === 'sing' && p.tag.GNdr === pastGender)) return true;
    } else if (nomPrtf.some((p) => p.tag.NMbr === 'sing' && (p.tag.GNdr === 'masc' || p.tag.GNdr === 'femn'))) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves the constrained grammatical readings of a head noun at `nounIdx`,
 * taking into account an immediately preceding agreeing adjective and/or preposition.
 */
function constrainedNounReadings(tokens: SynToken[], nounIdx: number, clauseStart: number): MorphParse[] {
  const noun = tokens[nounIdx];
  let readings = cleanParses(noun.parses).filter((p) => p.tag.POS === 'NOUN' && normalizeCase(p.tag.CAse));
  if (readings.length === 0) return [];

  let leftEdge = nounIdx;
  // Constrain by immediately preceding agreeing ADJF/PRTF if present
  if (leftEdge - 1 >= clauseStart && tokens[leftEdge - 1].kind === 'word') {
    const prevAdj = cleanParses(tokens[leftEdge - 1].parses).filter(
      (p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF'
    );
    if (prevAdj.length > 0 && anyPairAgrees(prevAdj, readings)) {
      const matched = readings.filter((n) => anyPairAgrees(prevAdj, [n]));
      if (matched.length > 0) {
        readings = matched;
        leftEdge--;
      }
    }
  }

  // Constrain by immediately preceding preposition
  if (leftEdge - 1 >= clauseStart && tokens[leftEdge - 1].kind === 'word') {
    const prepWord = tokens[leftEdge - 1].lower;
    const allowed = PREP_ALLOWED_CASES[prepWord];
    if (allowed && isPurePreposition(tokens[leftEdge - 1])) {
      const matched = readings.filter((n) => {
        const c = normalizeCase(n.tag.CAse);
        return Boolean(c && allowed.includes(c));
      });
      if (matched.length > 0) {
        readings = matched;
      }
    }
  }

  // If multiple distinct noun lemmas compete (e.g. «статью»: «статья» accs 0.67 vs «стать» ablt 0.33),
  // keep the dominant lemma when it clearly outweighs rare homographs (especially after a transitive verb).
  const distinctLemmas = new Set(readings.map((r) => r.normalize().word));
  if (distinctLemmas.size > 1) {
    const maxScore = Math.max(...readings.map((r) => r.score));
    const dominant = readings.filter((r) => r.score >= maxScore * 0.65);
    if (dominant.length > 0 && new Set(dominant.map((r) => r.normalize().word)).size === 1) {
      readings = dominant;
    }
  }

  // If noun has both nomn and accs (especially 3rd-declension feminine nouns like «запись», «новость», «дверь»):
  // - constrain to accs when preceded by an incompatible transitive verb («Мы открыли дверь, ведущий...»)
  // - constrain to nomn when at clause start with no preceding verb or preposition («Запись, отправленный вчера, пропала»).
  const hasNom = readings.some((r) => normalizeCase(r.tag.CAse) === 'nomn');
  const hasAcc = readings.some((r) => normalizeCase(r.tag.CAse) === 'accs');
  if (hasNom && hasAcc) {
    if (leftEdge - 1 >= clauseStart && tokens[leftEdge - 1].kind === 'word') {
      const prevVerb = cleanParses(tokens[leftEdge - 1].parses).filter(
        (p) => (p.tag.POS === 'VERB' || p.tag.POS === 'INFN') && p.tag.stat.includes('tran')
      );
      if (prevVerb.length > 0) {
        const verbIncompatibleWithNom = prevVerb.every((vp) =>
          readings
            .filter((r) => normalizeCase(r.tag.CAse) === 'nomn')
            .every(
              (nr) =>
                vp.tag.POS === 'INFN' ||
                vp.tag.PErs === '1per' ||
                vp.tag.PErs === '2per' ||
                (vp.tag.NMbr && nr.tag.NMbr && vp.tag.NMbr !== nr.tag.NMbr) ||
                (vp.tag.TEns === 'past' && vp.tag.NMbr === 'sing' && vp.tag.GNdr && nr.tag.GNdr && vp.tag.GNdr !== nr.tag.GNdr)
            )
        );
        if (verbIncompatibleWithNom) {
          readings = readings.filter((r) => normalizeCase(r.tag.CAse) === 'accs');
        }
      }
    } else if (leftEdge === clauseStart) {
      readings = readings.filter((r) => normalizeCase(r.tag.CAse) === 'nomn');
    }
  }

  return readings;
}

function uniqueParticipleForm(prtfParses: MorphParse[], nounReadings: MorphParse[]): string | null {
  const forms = new Set<string>();
  for (const n of nounReadings) {
    const c = normalizeCase(n.tag.CAse);
    const num = n.tag.NMbr;
    const gender = n.tag.GNdr;
    if (!c || !num || (num === 'sing' && !gender)) return null;
    if (n.tag['Ms-f']) return null;
    const grams = num === 'sing' ? [c, num, gender!] : [c, num];
    for (const p of prtfParses) {
      const inflected = agreeingModifier(p, n, grams);
      if (!inflected) return null;
      forms.add(inflected);
    }
  }
  if (forms.size !== 1) return null;
  return [...forms][0];
}

/**
 * Position A: Post-nominal participial phrase («<Head Noun>, <PRTF> ... [, / . / ! / ?]»).
 * Supports all grammatical cases, any clause position, and sentence-final phrases,
 * with strict protection for detached subject participles, genitive chains, and asyndetic clauses.
 */
function checkPostNominalParticiple(
  tokens: SynToken[],
  i: number,
  pushIssue: PushSyntaxIssue
): boolean {
  const t = tokens[i];
  if (tokens[i - 1]?.kind !== 'punct' || tokens[i - 1].text !== ',') return false;

  const headIdx = i - 2;
  if (headIdx < 0) return false;
  const head = tokens[headIdx];
  if (!head || head.kind !== 'word' || !isPureNoun(head.parses) || isMidSentenceCapitalized(tokens, headIdx)) {
    return false;
  }

  const prtfParses = cleanParses(t.parses).filter((p) => p.tag.POS === 'PRTF');
  if (prtfParses.length === 0) return false;

  // Already agrees with the immediately preceding noun
  if (anyPairAgrees(prtfParses, head.parses)) return false;

  // Scan the participial phrase to its closing punctuation (comma, period, ?, !, ;, —, or end of text)
  let phraseEnd = i;
  let sawInternalVerb = false;
  let rightNounAgrees = false;
  while (phraseEnd + 1 < tokens.length && phraseEnd - i < 12) {
    const nxt = tokens[phraseEnd + 1];
    if (nxt.kind === 'punct' && /^[,.;:!?—–\n]$/.test(nxt.text)) break;
    if (nxt.kind === 'word') {
      // Skip entire prepositional phrase («к этой модели», «в соседнем отделе») so its noun is not mistaken for a right head
      if (isPurePreposition(nxt)) {
        let m = phraseEnd + 2;
        while (
          m < tokens.length &&
          m - phraseEnd <= 4 &&
          tokens[m].kind === 'word' &&
          cleanParses(tokens[m].parses).some((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF') &&
          !isContentNoun(tokens[m])
        ) {
          m++;
        }
        if (m < tokens.length && tokens[m].kind === 'word') {
          phraseEnd = m;
          continue;
        }
      }
      // A participial phrase never contains its own finite indicative verb
      if (isPureIndicativeVerb(nxt.parses)) {
        sawInternalVerb = true;
        break;
      }
      // If a non-prepositional noun inside the span agrees with `t`, `t` may be modifying it to the right!
      if (isContentNoun(nxt) && anyPairAgrees(prtfParses, cleanParses(nxt.parses))) {
        rightNounAgrees = true;
        break;
      }
    }
    phraseEnd++;
  }
  if (sawInternalVerb || rightNounAgrees) return false;
  // Require at least one dependent word or a valid phrase terminator (avoids bare comma lists of adjectives)
  const closingTok = tokens[phraseEnd + 1];
  if (closingTok && closingTok.kind === 'word') return false; // phrase too long (>12 words without boundary)
  if (phraseEnd === i && closingTok?.text === ',') return false; // single word between commas could be list

  // Find the left clause bounds
  let leftClauseStart = headIdx;
  while (leftClauseStart > 0 && !isClauseBreak(tokens[leftClauseStart - 1])) leftClauseStart--;

  // CRITICAL GUARD 1: Detached participle modifying an earlier personal pronoun subject
  if (pronounSubjectMatchesParticiple(tokens, leftClauseStart, headIdx, prtfParses)) return false;

  // CRITICAL GUARD 2: Any OTHER noun in the left clause already agrees with `t`
  // (e.g. «Книга брата, присланная из Москвы», «Девушка шла по улице, увлечённая разговором»,
  //  «Письмо от директора, полученное утром»)
  const leftNouns: number[] = [];
  let hasCoordInLeft = false;
  for (let k = leftClauseStart; k <= headIdx; k++) {
    const tok = tokens[k];
    if (tok.kind !== 'word') continue;
    if (tok.lower === 'и' || tok.lower === 'или' || tok.lower === 'либо') hasCoordInLeft = true;
    if (isContentNoun(tok)) {
      leftNouns.push(k);
      if (k !== headIdx && anyPairAgrees(prtfParses, cleanParses(tok.parses))) {
        return false;
      }
    }
  }

  // CRITICAL GUARD 3: Plural participle after coordinated nouns («Брат и сестра, приехавшие вчера»)
  if (hasCoordInLeft && prtfParses.some((p) => p.tag.NMbr === 'plur')) return false;

  // CRITICAL GUARD 4: If the left clause has another non-PP noun besides `head` and `head` is in a genitive chain
  // where `head` itself is genitive after another noun (`NOUN1 NOUN2.gent, PRTF`), it may be ambiguous which noun
  // the author intended — skip unless `head` is the ONLY noun or preceded by a verb/preposition separating it!
  if (leftNouns.length >= 2) {
    const prevBeforeHead = tokens[headIdx - 1];
    const headIsGenitiveChain =
      prevBeforeHead?.kind === 'word' &&
      prevBeforeHead.parses.some((p) => p.tag.POS === 'NOUN') &&
      head.parses.some((p) => normalizeCase(p.tag.CAse) === 'gent');
    if (headIsGenitiveChain) return false;
  }

  // Constrain head noun readings by its preceding modifier & preposition
  const headReadings = constrainedNounReadings(tokens, headIdx, leftClauseStart);
  if (headReadings.length === 0) return false;

  // Guard against numeral count phrases («два новых дома, стоящих...» — plural genitive participle is valid!)
  if (
    (headIdx > 0 && NUMERAL_SKIP_RE.test(tokens[headIdx - 1].lower)) ||
    (headIdx > 1 && NUMERAL_SKIP_RE.test(tokens[headIdx - 2].lower))
  ) {
    return false;
  }

  // Require all remaining readings of the head noun to yield ONE unique target participle form
  const target = uniqueParticipleForm(prtfParses, headReadings);
  if (!target || target === t.lower) return false;

  pushIssue(
    `msc-local-syn-agreement-${t.start}`,
    'spelling',
    t.start,
    t.end,
    t.text,
    [matchInitialCase(t.text, target)],
    `Согласуйте причастие со словом «${head.text}» в падеже, роде и числе.`
  );
  return true;
}

/**
 * Position B: Pre-nominal participial phrase («[PREP] <PRTF> [0..3 dependents] <Head Noun>»).
 * Supports adjacent and distant pre-nominal participles in nominative and oblique cases,
 * strictly protecting active-participle objects («Читающий книгу мальчик»).
 */
function checkPreNominalParticiple(
  tokens: SynToken[],
  i: number,
  pushIssue: PushSyntaxIssue
): boolean {
  const t = tokens[i];
  const prev = tokens[i - 1];
  if (prev?.kind === 'punct' && prev.text === ',') return false;
  if (prev && NUMERAL_SKIP_RE.test(prev.lower)) return false;

  const prtfParses = cleanParses(t.parses).filter((p) => p.tag.POS === 'PRTF');
  if (prtfParses.length === 0) return false;

  // Guard: do not mistake a post-nominal participle missing its comma («книга написанная автором») for pre-nominal.
  // Exclude NPRO («Это полученное заявка...» is pre-nominal, not modifying «это»!).
  if (isContentNoun(prev) && anyPairAgrees(prtfParses, cleanParses(prev!.parses))) {
    return false;
  }

  const leadingPrep = prev?.kind === 'word' && isPurePreposition(prev) ? prev.lower : null;
  const prepCases: RuCase[] | undefined = leadingPrep ? PREP_ALLOWED_CASES[leadingPrep] : undefined;

  const isPassive = prtfParses.every((p) => Boolean(p.tag.pssv));
  const isActive = prtfParses.some((p) => Boolean(p.tag.actv));

  // First pass: check if ANY noun reachable through valid dependents of `t` already agrees with `t`
  // (e.g. «Читающий книгу мальчик», «Отвечающий требованиям проект»).
  // Never jump over a nominative/accusative head noun for passive participles (e.g. «Принятая заказ система...»).
  let scanEnd = i;
  let k = i + 1;
  while (k < tokens.length && k - i <= 4) {
    const tok = tokens[k];
    if (tok.kind !== 'word') break;
    if (['и', 'или', 'либо', 'а', 'но', 'что', 'чтобы', 'который', 'где', 'когда'].includes(tok.lower)) break;
    if (isPureIndicativeVerb(tok.parses)) break;
    if (isPurePreposition(tok)) {
      let m = k + 1;
      while (m < tokens.length && m - k <= 2 && tokens[m].kind === 'word' && tokens[m].parses.some((p) => p.tag.POS === 'ADJF') && !isContentNoun(tokens[m])) {
        m++;
      }
      if (m < tokens.length && tokens[m].kind === 'word') {
        scanEnd = m;
        k = m + 1;
        continue;
      }
      break;
    }
    if (isContentNoun(tok)) {
      const cleanTok = cleanParses(tok.parses);
      if (anyPairAgrees(prtfParses, cleanTok, prepCases)) {
        return false; // Already properly agreed!
      }
      scanEnd = k;
      // Passive participles can take oblique dependents (instrumental agent «присланное клиентом»,
      // dative recipient «отправленные клиенту», genitive complement «лишённый смысла»),
      // never a nominative/accusative direct object.
      const isObliqueDep = cleanTok.every((p) => {
        const c = normalizeCase(p.tag.CAse);
        return c === 'ablt' || c === 'datv' || c === 'gent';
      });
      if (isPassive && !isObliqueDep) {
        break;
      }
      k++;
      continue;
    }
    scanEnd = k;
    k++;
  }

  // Second pass: walk valid dependents (adverbs, instrumental agent for passive, PPs) to find the head noun
  let cur = i + 1;
  let depSteps = 0;
  while (cur <= scanEnd && depSteps < 3) {
    const tok = tokens[cur];
    if (tok.kind !== 'word') break;

    // Skip prepositional phrase dependent («работающий [в офисе] сотрудники», «стоящий [на холме] доме»)
    if (isPurePreposition(tok)) {
      let m = cur + 1;
      while (m <= scanEnd && tokens[m].kind === 'word' && tokens[m].parses.some((p) => p.tag.POS === 'ADJF') && !tokens[m].parses.some((p) => p.tag.POS === 'NOUN')) {
        m++;
      }
      if (m <= scanEnd && tokens[m].kind === 'word') {
        cur = m + 1;
        depSteps++;
        continue;
      }
      return false;
    }

    // Skip adverb dependent («сделанные [вовремя] отчёт», «написанный [вчера] статью»)
    const tokPs = cleanParses(tok.parses);
    if (tokPs.some((p) => p.tag.POS === 'ADVB') && !tokPs.some((p) => p.tag.POS === 'NOUN')) {
      cur++;
      depSteps++;
      continue;
    }

    // For passive participles, skip pure instrumental agent («присланное [клиентом] заявка», «покрытые [снегом] крыша»)
    // only when another pure noun follows it!
    if (
      isPassive &&
      cur + 1 <= scanEnd &&
      isPureNoun(tok.parses) &&
      tokPs.every((p) => normalizeCase(p.tag.CAse) === 'ablt') &&
      tokens[cur + 1]?.kind === 'word' &&
      isPureNoun(tokens[cur + 1].parses)
    ) {
      cur++;
      depSteps++;
      continue;
    }

    break;
  }

  const headIdx = cur;
  const head = tokens[headIdx];
  if (!head || head.kind !== 'word' || !isPureNoun(head.parses) || isMidSentenceCapitalized(tokens, headIdx)) {
    return false;
  }
  if (anyPairAgrees(prtfParses, head.parses, prepCases)) return false;

  // Determine valid head readings
  let headReadings = cleanParses(head.parses).filter((p) => p.tag.POS === 'NOUN' && normalizeCase(p.tag.CAse));
  if (prepCases) {
    headReadings = headReadings.filter((p) => prepCases.includes(normalizeCase(p.tag.CAse)!));
    if (headReadings.length === 0) return false;
  } else {
    // Without a leading preposition:
    // - For active participles, require head to be a nominative subject (confirmed by a following predicate or pure nomn)
    //   so we NEVER confuse an active participle's oblique object («отвечающий требованиям») for its head noun!
    if (isActive) {
      const nomHead = headReadings.filter((p) => normalizeCase(p.tag.CAse) === 'nomn');
      if (nomHead.length === 0) return false;
      const isAdjacentPure = headIdx === i + 1 && isPureParticiple(t.parses);
      const confirmedSubject =
        isAdjacentPure ||
        headReadings.every((p) => normalizeCase(p.tag.CAse) === 'nomn') ||
        tokens.slice(headIdx + 1, headIdx + 4).some(
          (nxt) =>
            nxt.kind === 'word' &&
            cleanParses(nxt.parses).some(
              (p) =>
                (p.tag.POS === 'VERB' || p.tag.POS === 'ADJS' || p.tag.POS === 'PRTS') &&
                nomHead.some(
                  (n) =>
                    p.tag.NMbr === n.tag.NMbr &&
                    (n.tag.NMbr === 'plur' || !p.tag.GNdr || p.tag.GNdr === n.tag.GNdr)
                )
            )
        );
      if (!confirmedSubject) return false;
      headReadings = nomHead;
    } else {
      // Passive participle without leading preposition: require head to be nomn/accs (not an oblique dependent like gent/datv/ablt/loct)
      const nomAccHead = headReadings.filter((p) => {
        const c = normalizeCase(p.tag.CAse);
        return c === 'nomn' || c === 'accs';
      });
      if (nomAccHead.length === 0) return false;
      // Ensure participle itself is also in nomn/accs (not modifying an unrelated oblique phrase)
      if (!prtfParses.some((p) => {
        const c = normalizeCase(p.tag.CAse);
        return c === 'nomn' || c === 'accs';
      })) {
        return false;
      }
      // For 3rd-declension feminine nouns («запись», «новость», «дверь») without a preceding transitive verb, prefer nomn
      const prevIsTransVerb = Boolean(
        prev?.kind === 'word' &&
          cleanParses(prev.parses).some((p) => (p.tag.POS === 'VERB' || p.tag.POS === 'INFN') && p.tag.stat.includes('tran'))
      );
      const onlyNom = nomAccHead.filter((p) => normalizeCase(p.tag.CAse) === 'nomn');
      headReadings = !prevIsTransVerb && onlyNom.length > 0 ? onlyNom : nomAccHead;
    }
  }

  const target = uniqueParticipleForm(prtfParses, headReadings);
  if (!target || target === t.lower) return false;

  pushIssue(
    `msc-local-syn-agreement-${t.start}`,
    'spelling',
    t.start,
    t.end,
    t.text,
    [matchInitialCase(t.text, target)],
    `Согласуйте причастие со словом «${head.text}» в падеже, роде и числе.`
  );
  return true;
}

/**
 * Checks full participle agreement with its head noun in both post-nominal
 * («Единственная батарея, обогревающие комнату, сломалась», «к дому, стоящий на холме»)
 * and pre-nominal («Присланное клиентом заявка», «В стоящий на холме доме») positions.
 */
export function checkParticipleAgreement(
  tokens: SynToken[],
  i: number,
  pushIssue: PushSyntaxIssue
): boolean {
  const t = tokens[i];
  if (t.kind !== 'word') return false;
  const isPostComma = tokens[i - 1]?.kind === 'punct' && tokens[i - 1].text === ',';
  if (SUBSTANTIVIZED_ADJ_STOP.has(t.lower)) {
    // Allow «ведущий» only in an explicit post-nominal participial phrase («дверь, ведущий в сад»)
    if (!isPostComma || !t.lower.startsWith('ведущ')) return false;
  }
  if (!isPureParticiple(t.parses) && !isAgreementParticiple(t.parses)) return false;

  if (isPostComma) {
    return checkPostNominalParticiple(tokens, i, pushIssue);
  }
  return checkPreNominalParticiple(tokens, i, pushIssue);
}
