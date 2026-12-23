import type { RussianMorphAnalyzer } from '../russianMorphAnalyzer';
import {
  getClauseBounds,
  inflectSafe,
  isPureNoun,
  matchInitialCase,
  PREP_ALLOWED_CASES,
  type SynToken,
} from './syntaxHelpers';

const MODAL_INF_LEMMAS = new Set([
  'мочь', 'смочь', 'хотеть', 'захотеть', 'должный', 'стоить', 'остаться', 'оставаться',
  'успеть', 'успевать', 'помочь', 'помогать', 'решить', 'решать', 'предпочесть', 'предпочитать',
  'начать', 'начинать', 'стать', 'перестать', 'переставать', 'продолжить', 'продолжать',
  'пытаться', 'попытаться', 'стараться', 'постараться', 'собираться', 'готовый', 'рад',
  'любить', 'уметь', 'бояться', 'приходиться', 'прийтись', 'удаться', 'удаваться',
  'просить', 'попросить', 'предложить', 'предлагать', 'позволить', 'позволять',
  'разрешить', 'разрешать', 'запретить', 'запрещать', 'научиться', 'учиться',
  'привыкнуть', 'привыкать', 'забыть', 'забывать', 'обещать', 'пообещать', 'планировать',
  'мечтать', 'надеяться', 'попробовать', 'пробовать', 'хватать', 'хватить', 'заставить', 'вынудить', 'вынуждать', 'уговорить', 'заставлять',
  'договориться', 'договариваться', 'согласиться', 'соглашаться', 'рискнуть', 'рисковать',
  'отказаться', 'отказываться', 'стремиться',
]);

const MODAL_INF_WORDS = new Set([
  'нужно', 'надо', 'можно', 'нельзя', 'стоит', 'пора', 'должен', 'должна', 'должно', 'должны',
  'невозможно', 'необходимо', 'желательно', 'бесполезно', 'важно', 'трудно', 'сложно', 'легко',
  'нечего', 'некому', 'некуда', 'незачем', 'хватало', 'хватит', 'осталось', 'остаётся', 'остается',
  'придётся', 'придется', 'пришлось', 'удастся', 'удалось', 'чтобы',
  'лучше', 'проще', 'легче', 'сложнее', 'важнее', 'удобнее', 'быстрее', 'безопаснее',
  'дешевле', 'полезнее', 'приятнее', 'правильнее', 'разумнее', 'надёжнее', 'надежнее',
]);

const IMPERSONAL_REFLEXIVE_INF = new Set([
  'вериться', 'поздоровиться', 'нездоровиться', 'смеркаться', 'хотеться', 'думаться', 'казаться',
  'мерещиться', 'прийтись', 'удаться', 'нравиться', 'понадобиться', 'остаться',
]);

export function tokenIsModalGovernor(tok: SynToken): boolean {
  if (tok.kind !== 'word') return false;
  if (MODAL_INF_WORDS.has(tok.lower)) return true;
  return tok.parses.some(
    (p) =>
      ['VERB', 'INFN', 'ADJS', 'PRED', 'PRTS'].includes(p.tag.POS ?? '') &&
      MODAL_INF_LEMMAS.has(p.normalize().word)
  );
}

export function resolveTsyaClauseIssue(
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
    // Comparative / temporal infinitive clauses: "прежде чем обращаться", "чем торопиться"
    if (tokens[idx - 1]?.lower === 'чем' || (tokens[idx - 2]?.lower === 'чем' && tokens[idx - 1]?.lower === 'не')) {
      return null;
    }
    if (['чтобы', 'зачем', 'куда', 'как'].includes(tokens[cStart]?.lower) ||
        tokens.slice(cStart, idx).some(t => t.parses.some(p => p.tag.POS === 'INFN') ||
          /^не(?:успел[аои]?|может|хочет|смог(?:л[аои])?|решил[аои]?)$/.test(t.lower))) {
      return null;
    }
    // Skip headline / bare infinitive questions like "Смириться или бороться?"
    const infParses = tok.parses.filter((p) => p.tag.POS === 'INFN');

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

    let finiteForm: string | null = null;
    if (infParses.length > 0) {
      // Handle Russian 1st-conjugation exception: стелиться -> стелется (not colloquial стелится)
      finiteForm =
        lower === 'стелиться' && targetNum === 'sing'
          ? 'стелется'
          : inflectSafe(infParses[0], ['VERB', 'indc', ...(infParses[0].tag.Impe ? [infParses[0].tag.perf ? 'futr' : 'pres'] : ['3per']), targetNum]);
    } else if (targetNum === 'sing' && lower.length >= 8 && lower.endsWith('иться') && !tok.parses.length) {
      // Modern prefixed -иться verbs absent from OpenCorpora (e.g. "подгрузиться" -> "подгрузится")
      finiteForm = `${lower.slice(0, -4)}тся`;
    }
    if (!finiteForm || !finiteForm.endsWith('тся') || finiteForm === lower) return null;

    const fixed = matchInitialCase(tok.text, finiteForm);
    return {
      replacements: [fixed],
      explanation: `Глагол стоит в 3-м лице («что делает / сделает?»), поэтому мягкий знак не нужен: «${fixed}».`,
    };
  }

  return null;
}
