import {
  anyPairAgrees,
  isPureGerund,
  isPureNoun,
  isPureParticiple,
  PREP_ALLOWED_CASES,
  type PushSyntaxIssue,
  type SynToken,
} from './syntaxHelpers';
import { tokenIsModalGovernor } from './tsyaClauseRules';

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

const RELATIVE_HEADS = new Set(['тот', 'та', 'те', 'того', 'тому', 'тех', 'теми', 'тем', 'все', 'всем', 'всех', 'никто', 'никого']);
const OBJECT_HEADS = new Set(['то', 'том', 'тем', 'тому', 'того', 'всё', 'спасибо', 'жаль']);

// Idiomatic / adverbialized gerunds that are NOT set off by commas
const GERUND_IDIOM_STOP = new Set([
  'молча', 'стоя', 'сидя', 'лёжа', 'лежа', 'шутя', 'нехотя', 'глядя', 'спеша',
  'сломя', 'спустя', 'покладая', 'смыкая', 'затаив', 'положа', 'скрепя',
  'несмотря', 'благодаря', 'включая', 'исключая', 'начиная', 'кончая',
  'играючи', 'припеваючи', 'крадучись', 'очертя', 'разинув',
  'говоря', 'выражаясь', 'судя',
]);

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
      !['от', 'вместо', 'из-за', 'ввиду', 'вследствие', 'потому', 'несмотря'].includes(previous) &&
      !(previous === 'на' && tokens[index - 2]?.lower === 'несмотря')) ||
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

export function checkClauseIntroPunctuation(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];
  const t2 = tokens[i + 2];
  if (t1?.kind !== 'word') return;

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

export function checkParticipleAndGerundPunctuation(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];
  const t2 = tokens[i + 2];

  // 4. Postpositive Participle Phrases ("Книга написанная автором лежит..." -> "Книга, написанная автором, лежит...")
  if (t1 && t1.kind === 'word' && t2 && t2.kind === 'word') {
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

  // 5a. Sentence-start gerund phrase before nominative subject + verb ("Проверив отчёт бухгалтер обнаружил...")
  if (i === 0 || (tokens[i - 1]?.kind === 'punct' && /^[.!?\n]$/.test(tokens[i - 1].text))) {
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

  // 5b. Mid-sentence gerund phrase ("вышел не закрыв дверь" -> "вышел, не закрыв дверь")
  if (t1 && t1.kind === 'word') {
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

  // 6a. Stray comma between bare sentence-initial subject NP and its agreeing predicate verb
  // ("Оператор, пообещал...", "Команда разработки, уже закрыла...", "Старый трамвай, медленно свернул...")
  if (
    t1?.kind === 'punct' &&
    t1.text === ',' &&
    t2?.kind === 'word' &&
    !['и', 'а', 'но', 'или', 'либо', 'что', 'чтобы', 'если', 'когда', 'где', 'куда', 'как', 'хотя', 'потому', 'поскольку', 'пока', 'который', 'которая', 'которое', 'которые', 'например', 'однако', 'конечно', 'видимо', 'кажется', 'пожалуйста', 'кстати'].includes(t2.lower)
  ) {
    // Locate clause start (must be start of sentence — no preceding comma/conjunction inside this clause)
    let cStart = i;
    while (cStart > 0 && tokens[cStart - 1].kind === 'word') cStart--;
    const atSentenceStart =
      cStart === 0 || (tokens[cStart - 1].kind === 'punct' && /^[.!?\n]$/.test(tokens[cStart - 1].text));
    const npLen = i - cStart + 1;

    if (atSentenceStart && npLen >= 1 && npLen <= 5) {
      const npTokens = tokens.slice(cStart, i + 1);
      const hasOnlyNominalWords = npTokens.every(
        (tk) =>
          tk.kind === 'word' &&
          tk.parses.length > 0 &&
          !tk.parses.some((p) => ['VERB', 'INFN', 'PRTF', 'PRTS', 'GRND', 'CONJ', 'PREP', 'INTJ'].includes(p.tag.POS ?? '')) &&
          !['кстати', 'конечно', 'вероятно', 'возможно', 'похоже', 'кажется', 'наверное', 'пожалуйста', 'привет', 'здравствуйте', 'спасибо', 'извините', 'простите', 'во-первых', 'во-вторых', 'в-третьих', 'значит', 'следовательно', 'итак', 'однако', 'по-моему', 'видимо'].includes(tk.lower)
      );
      // Require an unambiguous nominative head noun in the NP (not a personal vocative first name)
      const nomHeadTok = npTokens.find(
        (tk) =>
          isPureNoun(tk.parses) &&
          tk.parses.some((p) => p.tag.CAse === 'nomn') &&
          !tk.parses.some((p) => p.tag.stat.some((s) => s === 'Name' || s === 'Patr'))
      );

      // Right side: optional single adverb ("уже", "медленно") + agreeing 3rd-person or past finite verb
      const verbIdx =
        t2.parses.some((p) => p.tag.POS === 'ADVB' || p.tag.POS === 'PRCL') &&
        !t2.parses.some((p) => p.tag.POS === 'VERB') &&
        tokens[i + 3]?.kind === 'word'
          ? i + 3
          : i + 2;
      const verbTok = tokens[verbIdx];
      const nextIsAgreeingFiniteVerb =
        Boolean(nomHeadTok) &&
        verbTok?.kind === 'word' &&
        verbTok.parses.length > 0 &&
        verbTok.parses.every((p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc') &&
        verbTok.parses.some((vp) => {
          if (vp.tag.TEns !== 'past' && vp.tag.PErs !== '3per') return false;
          return nomHeadTok!.parses.some(
            (np) =>
              np.tag.POS === 'NOUN' &&
              np.tag.CAse === 'nomn' &&
              np.tag.NMbr === vp.tag.NMbr &&
              (vp.tag.NMbr === 'plur' || vp.tag.TEns !== 'past' || !np.tag.GNdr || !vp.tag.GNdr || np.tag.GNdr === vp.tag.GNdr)
          );
        });

      if (hasOnlyNominalWords && nextIsAgreeingFiniteVerb) {
        pushIssue(
          `msc-local-syn-stray-subj-comma-${t1.start}`,
          'punctuation',
          t0.start,
          t2.end,
          text.slice(t0.start, t2.end),
          [`${t0.text}${text.slice(t1.end, t2.end)}`],
          'Между подлежащим и сказуемым запятая не ставится.'
        );
      }
    }

    // 6b. Stray comma between transitive verb/infinitive and its immediate direct object,
    // or between modal/control verb and its dependent infinitive ("Банк заблокировал, мою карту", "мы решили, согреться")
    const isVerbHead =
      t0.parses.length > 0 &&
      t0.parses.every((p) => p.tag.POS === 'VERB' || p.tag.POS === 'INFN') &&
      !t0.parses.some((p) => p.tag.MOod === 'impr') &&
      !['сказать', 'говорить', 'думать', 'знать', 'видеть', 'понимать', 'считать', 'надеяться', 'писать', 'написать', 'сообщить', 'уточнить', 'спросить', 'ответить', 'обещать', 'оказаться', 'казаться', 'выясниться', 'получиться', 'извинить', 'простить'].includes(
        t0.parses[0].normalize().word
      );
    const isTransitiveHead = isVerbHead && t0.parses.every((p) => p.tag.TRns === 'tran');
    const isModalControlHead = isVerbHead && tokenIsModalGovernor(t0);
    const rightIsInf = t2.parses.length > 0 && t2.parses.every((p) => p.tag.POS === 'INFN');
    const rightIsBareObj =
      t2.parses.length > 0 &&
      !['всё', 'все', 'это', 'то', 'такой', 'какой', 'кто', 'что'].includes(t2.lower) &&
      (t2.parses.every((p) => p.tag.POS === 'NOUN' || p.tag.POS === 'ADJF') ||
        (t2.lower === 'мою' &&
          tokens[i + 3]?.kind === 'word' &&
          tokens[i + 3].parses.some((p) => p.tag.POS === 'NOUN' && p.tag.GNdr === 'femn' && p.tag.CAse === 'accs'))) &&
      t2.parses.some((p) => p.tag.CAse === 'accs' || p.tag.CAse === 'gent') &&
      !t2.parses.some((p) => p.tag.POS === 'GRND' || p.tag.POS === 'PRTF');
    // Ensure there isn't a closing comma, an indirect question particle "ли",
    // a subordinate-clause opener before t0 (where "," closes the subordinate clause!),
    // or a new clause's finite verb right after t2.
    const noCloseComma =
      !(tokens[i + 3]?.kind === 'punct' && tokens[i + 3].text === ',') &&
      !(tokens[i + 4]?.kind === 'punct' && tokens[i + 4].text === ',');
    const hasLiParticle = tokens
      .slice(i + 3, Math.min(tokens.length, i + 7))
      .some((tk) => tk.kind === 'word' && tk.lower === 'ли');
    const inSubordinateClause = tokens
      .slice(Math.max(0, i - 8), i)
      .some(
        (tk) =>
          tk.kind === 'word' &&
          /^(?:если|когда|хотя|чтобы|пока|раз|поскольку|прежде|чем|где|куда|откуда|как)$/.test(tk.lower)
      );
    const hasLaterFiniteVerbInClause = tokens
      .slice(i + 3, Math.min(tokens.length, i + 10))
      .some((tk) => tk.kind === 'word' && tk.parses.some((p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc'));

    if (
      noCloseComma &&
      !hasLiParticle &&
      !inSubordinateClause &&
      !hasLaterFiniteVerbInClause &&
      ((isModalControlHead && rightIsInf) || (isTransitiveHead && rightIsBareObj))
    ) {
      pushIssue(
        `msc-local-syn-stray-obj-comma-${t1.start}`,
        'punctuation',
        t0.start,
        t2.end,
        text.slice(t0.start, t2.end),
        [`${t0.text}${text.slice(t1.end, t2.end)}`],
        'Между глаголом и его прямым дополнением или зависимым инфинитивом запятая не ставится.'
      );
    }
  }

  // 6c. Missing colon after generalizing noun phrase before an enumeration
  // ("три ключевые метрики выручка, валовая маржа и удержание", "следующие риски нехватка, ...", "два фактора удорожание ... и ...")
  if (
    t1?.kind === 'word' &&
    isPureNoun(t0.parses) &&
    isPureNoun(t1.parses) &&
    t0.parses.some((p) => p.tag.CAse === 'nomn' || p.tag.CAse === 'accs') &&
    t1.parses.some((p) => p.tag.CAse === 'nomn' || p.tag.CAse === 'accs') &&
    !t1.parses.some((p) => p.tag.CAse === 'gent')
  ) {
    const leftWindow = tokens.slice(Math.max(0, i - 3), i).map((tk) => tk.lower);
    const hasGeneralizer = leftWindow.some((w) =>
      /^(?:следующ(?:ие|их)|два|две|три|четыре|пять|все|такие)$/.test(w)
    );
    // Look ahead for a comma or "и" list item within 8 tokens (confirming a real enumeration)
    const rightSlice = tokens.slice(i + 2, Math.min(tokens.length, i + 10));
    const hasListSep = rightSlice.some(
      (tk) => (tk.kind === 'punct' && tk.text === ',') || (tk.kind === 'word' && tk.lower === 'и')
    );
    const hasColonAlready = rightSlice.some((tk) => tk.kind === 'punct' && tk.text === ':');
    const hasVerbBeforeList = rightSlice
      .slice(0, 3)
      .some((tk) => tk.kind === 'word' && tk.parses.some((p) => p.tag.POS === 'VERB'));

    if (hasGeneralizer && hasListSep && !hasColonAlready && !hasVerbBeforeList) {
      pushIssue(
        `msc-local-syn-colon-enum-${t0.end}`,
        'punctuation',
        t0.start,
        t1.end,
        text.slice(t0.start, t1.end),
        [`${t0.text}:${text.slice(t0.end, t1.end)}`],
        'После обобщающего слова перед перечислением ставится двоеточие.'
      );
    }
  }
}
