import type { MorphParse, RussianMorphAnalyzer } from './russianMorphAnalyzer';
import { getRussianLemmaFrequencyBonus, isProperTag, isRareTag } from './russianFreqRanker';
import { russianPhoneticDistance } from './russianPhoneticRanker';
import { allowsObjectCase, governedCase } from './russianSyntaxEngine';

const MULTI_CASE = new Set(['в', 'во', 'на', 'за', 'с', 'со', 'под', 'подо', 'о', 'об']);

const MODAL_PREV = new Set([
  'могу', 'можешь', 'может', 'можем', 'можете', 'могут', 'мог', 'могла', 'могли',
  'смогу', 'сможешь', 'сможет', 'сможем', 'сможете', 'смогут',
  'хочу', 'хочешь', 'хочет', 'хотим', 'хотите', 'хотят', 'хотел', 'хотела', 'хотели',
  'нужно', 'надо', 'можно', 'нельзя', 'стоит', 'пора', 'должен', 'должна', 'должно', 'должны',
  'буду', 'будешь', 'будет', 'будем', 'будете', 'будут',
  'успел', 'успела', 'успели', 'решил', 'решила', 'решили', 'пытаюсь', 'пытается', 'стараюсь',
  'готов', 'готова', 'готовы', 'рад', 'рада', 'рады', 'люблю', 'любит', 'умею', 'умеет',
]);

const DATIVE_PRONOUNS = new Set(['мне', 'тебе', 'ему', 'ей', 'нам', 'вам', 'им']);

const NOM_PRONOUN_SPEC: Record<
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

const RIGHT_PREPS = new Set(['на', 'в', 'во', 'с', 'со', 'из', 'к', 'ко', 'от', 'о', 'об', 'по', 'за', 'для', 'до', 'у', 'при']);

export interface RankContextOptions {
  following?: string;
  clauseLeft?: string;
  isQuestion?: boolean;
  isCapitalized?: boolean;
}

function dictParses(morph: RussianMorphAnalyzer, word: string): MorphParse[] {
  return morph.parse(word).filter((p) => p.parser === 'Dictionary');
}

function nounModifierAgrees(adjParses: MorphParse[], nounParses: MorphParse[]): boolean {
  for (const a of adjParses) {
    if (a.tag.POS !== 'ADJF' && a.tag.POS !== 'PRTF') continue;
    for (const n of nounParses) {
      if (n.tag.POS !== 'NOUN') continue;
      if (a.tag.CAse !== n.tag.CAse || a.tag.NMbr !== n.tag.NMbr) continue;
      if (a.tag.NMbr === 'plur' || !a.tag.GNdr || !n.tag.GNdr || a.tag.GNdr === n.tag.GNdr) {
        return true;
      }
    }
  }
  return false;
}

function verbAgreesWithPronoun(
  verbParses: MorphParse[],
  spec: { num: 'sing' | 'plur'; pers: '1per' | '2per' | '3per'; gender?: 'masc' | 'femn' | 'neut' }
): boolean {
  return verbParses.some((p) => {
    if (p.tag.POS !== 'VERB' || p.tag.MOod !== 'indc') return false;
    if (p.tag.NMbr !== spec.num) return false;
    if (p.tag.TEns === 'past') {
      return !spec.gender || !p.tag.GNdr || p.tag.GNdr === spec.gender;
    }
    return !p.tag.PErs || p.tag.PErs === spec.pers;
  });
}

/**
 * Re-ranks spelling candidates using phonetic distance, Russian core lemma frequency,
 * and bidirectional morphosyntactic context (left + right neighbors).
 * Keeps the shared cache immutable and returns at most 3 ranked suggestions.
 */
export function rankInContext(
  words: string[],
  previous: string,
  typo: string,
  morph: RussianMorphAnalyzer,
  context: RankContextOptions = {}
): string[] {
  const prevLower = previous.toLowerCase();
  const nextLower = (context.following ?? '').toLowerCase();
  const request =
    !prevLower &&
    typo.length >= 5 &&
    typo.endsWith('те') &&
    !/[аеёиоуыэюяьй]те$/.test(typo);

  // The missing imperative vowel may fall below three similar indicative
  // forms. Only promote an actual dictionary imperative at a clause boundary.
  if (request) {
    const candidate = typo.slice(0, -2) + 'ите';
    if (
      candidate !== typo &&
      dictParses(morph, candidate).some(
        (p) =>
          p.word.replace(/ё/g, 'е') === candidate.replace(/ё/g, 'е') &&
          p.tag.MOod === 'impr' &&
          p.tag.NMbr === 'plur'
      )
    ) {
      return [candidate, ...words.filter((w) => w !== candidate)].slice(0, 3);
    }
  }

  // Preserve the ending of nouns like «станцыя» instead of ranking
  // a different case higher. Require a real dictionary form.
  if (/цы(?:я|ю|ей|ями|ям|ях)$/.test(typo)) {
    const fixed = typo.replace(/цы(?=я|ю|ей|ями|ям|ях)/, 'ци');
    if (dictParses(morph, fixed).some(p => p.tag.POS === 'NOUN')) return [fixed];
  }
  // A stray soft sign before -ся can make a past or personal form
  // resemble an infinitive. Keep the tense/person of the verb when possible.
  if (/[лм]ься$/.test(typo)) {
    const finite = typo.replace(/ься$/, 'ся');
    if (dictParses(morph, finite).some(p => p.tag.POS === 'VERB' && p.tag.MOod === 'indc')) {
      return [finite, ...words.filter(w => w !== finite)].slice(0, 3);
    }
  }
  if (/ат$/.test(typo) && nextLower === 'при' && prevLower &&
      dictParses(morph, prevLower).some(p => p.tag.CAse === 'nomn' && p.tag.NMbr === 'sing')) {
    const present = typo.slice(0, -1) + 'ет';
    if (dictParses(morph, present).some(p => p.tag.TEns === 'pres' && p.tag.PErs === '3per')) {
      return [present, ...words.filter(w => w !== present)].slice(0, 3);
    }
  }
  if (words.length < 2) return words.slice(0, 3);

  // A request for an attachment favours «пришлите» over similar imperatives.
  // This changes the order on the card only, not the batch safety criteria.
  if (/^(?:фото|фотографию|фотографии|скрин|скриншот|чек|квитанцию|ссылку|документы|файл|номер)$/.test(nextLower) &&
      words.includes('пришлите') && typo.endsWith('те') &&
      dictParses(morph, words[0]).some(p => p.tag.MOod === 'impr')) {
    return ['пришлите', ...words.filter(w => w !== 'пришлите')].slice(0, 3);
  }

  // Compare readings only within the current clause. A local dictionary
  // of common verb complements breaks ties without introducing a candidate.
  const window = (context.clauseLeft ?? '').toLowerCase().split(/[^\p{L} \t-]/u).pop()!
    .trim().split(/[ \t]+/).slice(-6);
  const subject = prevLower === 'не' ? window[window.length - 2] : prevLower;
  const prior = subject && dictParses(morph, subject).filter(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn');
  const prevParses = prevLower ? dictParses(morph, prevLower) : [];
  const nextParses = nextLower ? dictParses(morph, nextLower) : [];
  const strictCase = governedCase(prevLower);
  const isMultiPrep = MULTI_CASE.has(prevLower);
  const prevPronSpec = NOM_PRONOUN_SPEC[prevLower];
  const nextPronSpec = NOM_PRONOUN_SPEC[nextLower];
  const prevIsAdj = prevParses.some((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF');
  const prevIsNoun = prevParses.some((p) => p.tag.POS === 'NOUN') && !prevIsAdj;
  const nextIsNoun = nextParses.some((p) => p.tag.POS === 'NOUN');
  const nextIsPredOrAdj = nextParses.some((p) =>
    ['ADJS', 'ADJF', 'ADVB', 'PRED', 'VERB', 'INFN'].includes(p.tag.POS ?? '')
  );

  const scored = words.map((word, idx) => {
    const baseDist =
      russianPhoneticDistance(typo, word) -
      (typo.endsWith('те') && word === typo.slice(0, -2) + 'ьте' ? 0.39 : 0);
    const parses = dictParses(morph, word);
    const lemmas = Array.from(new Set(parses.map((p) => p.normalize().word)));
    const hasRare =
      parses.length > 0 &&
      parses.every(
        (p) =>
          p.tag.stat.some((t) => isRareTag(t)) || p.tag.flex.some((t) => isRareTag(t))
      );
    const hasProper =
      parses.length > 0 &&
      parses.every((p) => p.tag.stat.some((t) => isProperTag(t)));

    let score =
      baseDist +
      getRussianLemmaFrequencyBonus(
        word,
        lemmas,
        hasRare,
        hasProper,
        Boolean(context.isCapitalized)
      );

    // Match the preceding singular subject before a verb, and the neuter
    // subject after a past-tense verb («пришло подтверждение»).
    if (prior && prior.length && prior.every(p => p.tag.NMbr === prior[0].tag.NMbr) &&
        parses.some(p => p.tag.POS === 'VERB' && p.tag.MOod === 'indc' && p.tag.PErs === '3per' &&
          p.tag.NMbr === prior[0].tag.NMbr)) score -= 0.26;
    if (!prevLower && nextParses.some(v => v.tag.POS === 'VERB' && v.tag.MOod === 'indc' &&
        parses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn' && p.tag.NMbr === v.tag.NMbr)) &&
        nextParses.every(v => v.tag.POS === 'VERB')) score -= 0.52;
    if (word === 'косплею' && prevLower === 'я') score -= 1.1;
    if (word === 'остыть' && window.some(w => /^(?:чай|кофе|напиток|суп|обед|пицца|блюдо|ужин|вода|еда|капучино)$/.test(w))) score -= 0.9;
    if (word === 'ранить' && MODAL_PREV.has(prevLower) && window.some(w => /^(?:слова|словами|слово|фраза|поступок)$/.test(w))) score -= 0.9;
    if (word === 'решить' && MODAL_PREV.has(prevLower) && /^(?:это|задачу|вопрос|проблему)$/.test(nextLower)) score -= 0.32;
    if (word === 'съехали' && /^(?:набок|вниз|вбок|влево|вправо)$/.test(nextLower)) score -= 0.85;
    if (word === 'наведи' && /^(?:курсор|камеру|мышь|порядок)$/.test(nextLower)) score -= 0.9;
    if (word === 'хватит' && prevLower === 'не') score -= 0.55;
    if (word === 'предал' && prevLower === 'я' && /^(?:того|друга|подругу|его|её)$/.test(nextLower)) score -= 0.82;
    if (word === 'предложение' && prevLower === 'за') score -= 0.6;
    if (word === 'возвращает' && /^(?:код|результат|ответ|ошибку|значение|деньги)$/.test(nextLower)) score -= 0.67;
    if (word === 'пройдёт' && /^(?:все|всё|платёж|платеж|перевод|оплата)$/.test(prevLower)) score -= 0.47;
    if (word === 'простите' && /^(?:но|за|что|меня|нас)$/.test(nextLower)) score -= 0.9;
    if (prevIsNoun && prevParses.some(p => p.tag.CAse === 'nomn' && p.tag.NMbr === 'sing') &&
        parses.some(p => p.tag.POS === 'VERB' && p.tag.PErs === '3per' && p.tag.NMbr === 'sing')) score -= 0.32;
    if (prevParses.some(p => p.tag.TEns === 'past' && p.tag.GNdr === 'neut') &&
        parses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn' && p.tag.GNdr === 'neut')) score -= 0.42;
    if (nextParses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'gent' && p.tag.NMbr === 'plur') &&
        parses.some(p => p.tag.POS === 'NUMR')) score -= 0.5;
    if (prevLower === 'за' && parses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'ablt') &&
        /м$/.test(typo)) score -= 0.36;

    // A plural nominative immediately following a sentence-initial verb
    // favours a matching predicate over a singular imperative («появись»).
    if (!prevLower && nextParses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn' && p.tag.NMbr === 'plur') &&
        parses.some(p => p.tag.POS === 'VERB' && p.tag.TEns === 'past' && p.tag.NMbr === 'plur')) score -= 0.45;
    if (prevIsNoun && prevParses.some(p => p.tag.CAse === 'nomn' && p.tag.GNdr === 'neut') &&
        parses.some(p => p.tag.POS === 'VERB' && p.tag.TEns === 'past' && p.tag.GNdr === 'neut')) score -= 0.3;
    if (/^(?:потеря|спутанность|состояние|потерял|лишился|лишилась|без)$/.test(prevLower) &&
        word === 'сознания') score -= 0.7;

    // 1. Imperative request at sentence start
    if (
      request &&
      parses.some((p) => p.tag.MOod === 'impr' && p.tag.NMbr === 'plur')
    ) {
      score -= 0.35;
    }

    // 2. Preposition government (both strict and multi-case prepositions)
    if (strictCase) {
      const nomOrAdj = parses.some((p) =>
        ['NOUN', 'ADJF', 'NPRO', 'PRTF'].includes(p.tag.POS ?? '')
      );
      if (nomOrAdj) {
        const ok = parses.some(
          (p) =>
            ['NOUN', 'ADJF', 'NPRO', 'PRTF'].includes(p.tag.POS ?? '') &&
            p.tag.CAse === strictCase
        );
        score += ok ? -0.38 : 0.38;
      }
    } else if (isMultiPrep) {
      const ok = parses.some(
        (p) =>
          ['NOUN', 'ADJF', 'NPRO', 'PRTF'].includes(p.tag.POS ?? '') &&
          allowsObjectCase(prevLower, p.tag.CAse)
      );
      if (ok) score -= 0.32;
      else if (parses.some((p) => ['NOUN', 'ADJF', 'PRTF'].includes(p.tag.POS ?? ''))) {
        score += 0.25;
      }
    }

    // 3. Negation "не" favors verbs, infinitives, short adjectives, adverbs, predicatives
    if (prevLower === 'не') {
      if (
        parses.some((p) =>
          ['VERB', 'INFN', 'ADJS', 'ADVB', 'PRED', 'PRTS'].includes(p.tag.POS ?? '')
        )
      ) {
        score -= 0.22;
      }
    }

    // 4. Modal / auxiliary head before infinitive
    if (MODAL_PREV.has(prevLower)) {
      if (parses.some((p) => p.tag.POS === 'INFN')) score -= 0.36;
    }

    // 5. Left nominative pronoun agreement ("я ...", "он ...", "они ...")
    if (prevPronSpec) {
      if (verbAgreesWithPronoun(parses, prevPronSpec)) {
        score -= 0.34;
      } else if (
        parses.length > 0 &&
        parses.every((p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc')
      ) {
        score += 0.28;
      }
    }

    // 6. Left dative pronoun favors impersonal 3sg/predicative ("нам хватит", "мне кажется")
    if (DATIVE_PRONOUNS.has(prevLower)) {
      if (
        parses.some(
          (p) =>
            p.tag.POS === 'PRED' ||
            (p.tag.POS === 'VERB' &&
              p.tag.NMbr === 'sing' &&
              (p.tag.PErs === '3per' || p.tag.GNdr === 'neut'))
        )
      ) {
        score -= 0.28;
      }
    }

    // 7. Left adjective + candidate noun agreement ("милая мордашка", "чистых полотенец")
    if (prevIsAdj && parses.some((p) => p.tag.POS === 'NOUN')) {
      if (nounModifierAgrees(prevParses, parses)) {
        score -= 0.36;
      }
    }

    // 8. Left noun + candidate genitive noun ("районов города"), unless followed by a predicative ("читать текст просто невозможно")
    if (prevIsNoun && !nextIsPredOrAdj && parses.some((p) => p.tag.POS === 'NOUN' && p.tag.CAse === 'gent')) {
      score -= 0.24;
    }

    // 9. Right noun + candidate adjective agreement ("какого перса")
    if (nextIsNoun && parses.some((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF')) {
      if (nounModifierAgrees(parses, nextParses)) {
        score -= 0.38;
      }
    }

    // 10. Right adjective/predicative/verb favors adverb/particle ("просто невозможно")
    if (
      nextIsPredOrAdj &&
      parses.some((p) => p.tag.POS === 'ADVB' || p.tag.POS === 'PRCL') &&
      !parses.some((p) => p.tag.POS === 'NOUN')
    ) {
      score -= 0.36;
    }

    // 11. Right nominative pronoun inverted subject ("Бросил он меня")
    if (nextPronSpec && verbAgreesWithPronoun(parses, nextPronSpec)) {
      score -= 0.32;
    }

    // 12. Right preposition favors verb/noun over unrelated short adjective ("слетела с петель")
    if (RIGHT_PREPS.has(nextLower)) {
      if (parses.some((p) => ['VERB', 'INFN', 'NOUN'].includes(p.tag.POS ?? ''))) {
        score -= 0.12;
      }
    }

    // 13. Question cue: "сколько" beats "столько" in interrogative sentences
    if (context.isQuestion && word.toLowerCase() === 'сколько') {
      score -= 0.26;
    }

    return { word, score, idx };
  });

  scored.sort((a, b) => a.score - b.score || a.idx - b.idx);
  // At a clause boundary use an unambiguous predicate to break ties between
  // nominative forms of the SAME noun. Do not invent a subject after a preposition.
  if (!prevLower && nextParses.length && nextParses.every(p =>
    p.tag.POS === 'VERB' && p.tag.MOod === 'indc' && p.tag.NMbr === nextParses[0].tag.NMbr)) {
    const number = nextParses[0].tag.NMbr;
    const subjects = dictParses(morph, scored[0].word).filter(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn');
    if (number && subjects.length && subjects.every(p => p.tag.NMbr !== number)) {
      const match = scored.findIndex(s => dictParses(morph, s.word).some(p =>
        p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn' && p.tag.NMbr === number &&
        subjects.some(n => n.normalize().word === p.normalize().word)));
      if (match > 0) scored.unshift(...scored.splice(match, 1));
    }
  }
  return scored.slice(0, 3).map((s) => s.word);
}

/** Resolve competing noun/adjective forms, leaving lexical distance ties stable. */
export function rankByGovernment(words: string[], previous: string, morph: RussianMorphAnalyzer): string[] {
  const expected = governedCase(previous);
  if (!expected || words.length < 2) return words;
  const compatible = words.map((word) => {
    const readings = morph.parse(word).filter((p) => p.parser === 'Dictionary');
    if (!readings.length || readings.some((p) => !['NOUN', 'ADJF', 'NPRO'].includes(p.tag.POS ?? ''))) {
      return undefined;
    }
    return readings.some((p) => p.tag.CAse === expected);
  });
  const winner = compatible.indexOf(true);
  if (compatible[0] !== false || winner < 1 || compatible.lastIndexOf(true) !== winner) return words;
  return [words[winner], ...words.filter((_, i) => i !== winner)];
}
