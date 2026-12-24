import { isVocativeFirstName } from '../russianPunctuationRules';
import {
  isPureNoun,
  PREP_ALLOWED_CASES,
  type PushSyntaxIssue,
  type SynToken,
} from './syntaxHelpers';

// Unambiguous nominative kinship & collective address nouns (never adjectives/predicates).
const VOCATIVE_ADDRESS_NOUNS = new Set([
  'мама', 'мамочка', 'мамуля', 'мам',
  'папа', 'папочка', 'папуля', 'пап',
  'бабушка', 'бабуля', 'дедушка', 'дедуля',
  'сынок', 'сыночек', 'дочка', 'доченька',
  'братишка', 'сестрёнка', 'сестренка', 'сестричка',
  'коллеги', 'друзья', 'ребята', 'ребят',
  'господа', 'товарищи', 'девчонки', 'парни', 'мальчишки',
]);

const VOCATIVE_EPITHETS = new Set([
  'дорогой', 'дорогая', 'дорогие',
  'уважаемый', 'уважаемая', 'уважаемые',
  'милый', 'милая', 'милые',
  'любимый', 'любимая', 'любимые',
  'родной', 'родная', 'родные',
]);

const VOCATIVE_PREV_STOP = new Set([
  'и', 'или', 'либо', 'а', 'но', 'да', 'как', 'словно', 'будто', 'чем',
  'это', 'вот', 'вон', 'там', 'тут',
  'зовут', 'звали', 'называется', 'называют',
  'мой', 'моя', 'моё', 'мое', 'мои',
  'твой', 'твоя', 'твоё', 'твое', 'твои',
  'наш', 'наша', 'наше', 'наши',
  'ваш', 'ваша', 'ваше', 'ваши',
  'его', 'её', 'ее', 'их', 'свой', 'своя', 'своё', 'свое', 'свои',
  'этот', 'эта', 'это', 'эти', 'тот', 'та', 'то', 'те',
  'такой', 'такая', 'такое', 'такие', 'какой', 'какая', 'какое', 'какие',
  'сам', 'сама', 'само', 'сами', 'весь', 'вся', 'всё', 'все',
  'один', 'одна', 'одно', 'одни', 'другой', 'другая', 'другие',
  'стал', 'стала', 'стало', 'стали', 'был', 'была', 'было', 'были',
  'будет', 'будут', 'является', 'являются', 'оказался', 'оказалась', 'оказались',
  'остался', 'осталась', 'остались', 'есть', 'нет',
]);

const SECOND_PERSON_PRONOUNS = new Set([
  'ты', 'вы',
  'твой', 'твоя', 'твоё', 'твое', 'твои', 'твоих', 'твоим', 'твоей', 'твоего', 'твоему', 'твоём', 'твоем',
  'ваш', 'ваша', 'ваше', 'ваши', 'ваших', 'вашим', 'вашей', 'вашего', 'вашему', 'вашем',
]);

const NOM_SUBJECT_PRONOUNS = new Set(['я', 'мы', 'ты', 'вы', 'он', 'она', 'оно', 'они']);

const GREETING_OR_COURTESY_WORDS = new Set([
  'привет', 'здравствуй', 'здравствуйте', 'приветствую',
  'спасибо', 'благодарю', 'извини', 'извините', 'прости', 'простите',
  'пока', 'поздравляю', 'слушай', 'слушайте', 'подскажи', 'подскажите',
  'скажи', 'скажите', 'помоги', 'помогите',
]);

const QUESTION_OR_DISCOURSE_AFTER_VOC = new Set([
  'ты', 'вы', 'а', 'где', 'куда', 'откуда', 'когда', 'как', 'почему', 'зачем', 'сколько',
  'пожалуйста', 'спасибо', 'привет', 'здравствуй', 'здравствуйте',
  'добрый', 'доброе', 'добрая', 'добрые', 'извини', 'извините', 'прости', 'простите',
  'можно', 'нужно', 'надо', 'давай', 'давайте',
]);

function isCapitalizedWord(raw: string): boolean {
  if (!raw) return false;
  const first = raw[0];
  return first === first.toUpperCase() && first !== first.toLowerCase();
}

function isSentenceBreakPunct(tok: SynToken | undefined): boolean {
  return !tok || (tok.kind === 'punct' && /^[.!?…\n;:]$/.test(tok.text));
}

function isClauseBreakPunct(tok: SynToken | undefined): boolean {
  return !tok || (tok.kind === 'punct' && /^[.!?,…\n;:—–-]$/.test(tok.text));
}

function isVocativeCoreToken(tok: SynToken | undefined): boolean {
  if (!tok || tok.kind !== 'word') return false;
  if (VOCATIVE_ADDRESS_NOUNS.has(tok.lower)) return true;
  if (isCapitalizedWord(tok.text) && tok.text.length >= 3 && tok.text.length <= 18) {
    return isVocativeFirstName(tok.text);
  }
  return false;
}

function isPatronymicToken(tok: SynToken | undefined): boolean {
  if (!tok || tok.kind !== 'word' || !isCapitalizedWord(tok.text)) return false;
  return (
    /(?:ович|евич|ич|овна|евна|ична|инична)$/.test(tok.lower) &&
    tok.parses.some((p) => p.tag.stat.includes('Patr') && p.tag.CAse === 'nomn')
  );
}

function isUnambiguousImperative(tok: SynToken | undefined): boolean {
  if (!tok || tok.kind !== 'word' || !tok.parses.length) return false;
  return (
    tok.parses.some((p) => p.tag.POS === 'VERB' && p.tag.MOod === 'impr') &&
    !tok.parses.some((p) => p.tag.POS === 'NOUN' || p.tag.POS === 'ADJF' || p.tag.POS === 'PREP')
  );
}

function isSecondPersonFiniteVerb(tok: SynToken | undefined): boolean {
  if (!tok || tok.kind !== 'word' || !tok.parses.length) return false;
  return tok.parses.some(
    (p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc' && p.tag.PErs === '2per'
  );
}

function isFirstPersonFiniteVerb(tok: SynToken | undefined): boolean {
  if (!tok || tok.kind !== 'word' || !tok.parses.length) return false;
  return tok.parses.some(
    (p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc' && p.tag.PErs === '1per'
  );
}

function tokenAgreesWithVocativeAsSubject(verbTok: SynToken, vocTok: SynToken): boolean {
  const vocNom = vocTok.parses.filter((p) => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn');
  // Colloquial truncated vocatives ("мам", "пап", "ребят") are never nominative subjects!
  if (!vocNom.length) return false;

  return verbTok.parses.some((vp) => {
    if (vp.tag.POS !== 'VERB' && vp.tag.POS !== 'PRTS') return false;
    if (vp.tag.POS === 'VERB' && vp.tag.MOod !== 'indc') return false;
    if (vp.tag.TEns !== 'past' && vp.tag.PErs !== '3per') return false;
    return vocNom.some((np) => {
      if (np.tag.NMbr && vp.tag.NMbr && np.tag.NMbr !== vp.tag.NMbr) return false;
      if (
        vp.tag.NMbr !== 'plur' &&
        vp.tag.TEns === 'past' &&
        np.tag.GNdr &&
        vp.tag.GNdr &&
        np.tag.GNdr !== vp.tag.GNdr
      ) {
        return false;
      }
      return true;
    });
  });
}

function hasFollowupVocativeTrigger(tokens: SynToken[], nextIdx: number, allowFirstPerson = false): boolean {
  const next = tokens[nextIdx];
  if (!next || next.kind !== 'word') return false;
  if (QUESTION_OR_DISCOURSE_AFTER_VOC.has(next.lower)) return true;
  if (allowFirstPerson && (next.lower === 'я' || next.lower === 'мы')) return true;
  if (isSecondPersonFiniteVerb(next) || isUnambiguousImperative(next)) return true;
  if (next.lower === 'не') {
    const afterNe = tokens[nextIdx + 1];
    if (isUnambiguousImperative(afterNe) || isSecondPersonFiniteVerb(afterNe)) return true;
  }
  return false;
}

function hasClauseCourtesyOpener(clauseTokens: SynToken[]): boolean {
  if (!clauseTokens.length) return false;
  const w0 = clauseTokens[0]?.lower ?? '';
  const w1 = clauseTokens[1]?.lower ?? '';
  if (GREETING_OR_COURTESY_WORDS.has(w0)) return true;
  if (
    (w0 === 'добрый' && (w1 === 'день' || w1 === 'вечер')) ||
    (w0 === 'доброе' && w1 === 'утро') ||
    (w0 === 'спокойной' && w1 === 'ночи') ||
    (w0 === 'доброй' && w1 === 'ночи') ||
    (w0 === 'до' && (w1 === 'свидания' || w1 === 'встречи' || w1 === 'связи')) ||
    (w0 === 'большое' && w1 === 'спасибо') ||
    (w0 === 'огромное' && w1 === 'спасибо') ||
    (w0 === 'с' && (w1 === 'праздником' || w1 === 'днём' || w1 === 'днем' || w1 === 'наступающим')) ||
    (w0 === 'как' && w1 === 'дела') ||
    (w0 === 'как' && (w1 === 'твои' || w1 === 'ваши') && clauseTokens[2]?.lower === 'дела')
  ) {
    return true;
  }
  return false;
}

/**
 * Systemic OpenCorpora-powered Russian vocative (обращение) comma analyzer:
 * handles sentence-final, sentence-initial, and mid-sentence vocatives
 * (personal names, name + patronymic, kinship & collective address nouns)
 * while strictly protecting inverted subjects and equative predicates.
 */
export function checkVocativePunctuation(
  tokens: SynToken[],
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (!isVocativeCoreToken(t)) continue;

    // Expand optional epithet on the left ("дорогая мама") and patronymic on the right ("Иван Петрович")
    let vocStart = i;
    let vocEnd = i;
    if (
      vocStart > 0 &&
      tokens[vocStart - 1]?.kind === 'word' &&
      VOCATIVE_EPITHETS.has(tokens[vocStart - 1].lower)
    ) {
      vocStart--;
    }
    if (isCapitalizedWord(t.text) && isPatronymicToken(tokens[vocEnd + 1])) {
      vocEnd++;
    }

    const prevTok = tokens[vocStart - 1];
    const nextTok = tokens[vocEnd + 1];
    const atSentenceStart = vocStart === 0 || isSentenceBreakPunct(prevTok);
    const atClauseStartAfterComma = prevTok?.kind === 'punct' && prevTok.text === ',';
    const atSentenceEnd = !nextTok || isSentenceBreakPunct(nextTok);

    // 1. Sentence-initial vocative: "Мама ты где?", "Соня помоги!", "Дорогая мама спасибо!"
    // Keep span tight on the vocative itself so adjacent rules (e.g. "помоги, пожалуйста") never collide.
    if (atSentenceStart && nextTok?.kind === 'word' && hasFollowupVocativeTrigger(tokens, vocEnd + 1, false)) {
      const vocText = text.slice(tokens[vocStart].start, tokens[vocEnd].end);
      const spanStart = tokens[vocStart].start;
      const spanEnd = tokens[vocEnd].end;
      pushIssue(
        `msc-local-syn-voc-start-${spanStart}`,
        'punctuation',
        spanStart,
        spanEnd,
        vocText,
        [`${vocText},`],
        `Обращение «${vocText}» в начале предложения выделяется запятой.`
      );
      i = vocEnd;
      continue;
    }

    // 2. Mid-sentence vocative with opening comma present, missing closing comma:
    // "Привет, Соня как дела?", "Слушай, Дима ты успеешь?", "Извини, мама я опоздаю."
    if (atClauseStartAfterComma && nextTok?.kind === 'word') {
      const beforeCommaWord = tokens[vocStart - 2];
      const openerAllowsFirstPerson =
        beforeCommaWord?.kind === 'word' && GREETING_OR_COURTESY_WORDS.has(beforeCommaWord.lower);
      if (hasFollowupVocativeTrigger(tokens, vocEnd + 1, openerAllowsFirstPerson)) {
        const vocText = text.slice(tokens[vocStart].start, tokens[vocEnd].end);
        const spanStart = tokens[vocStart].start;
        const spanEnd = tokens[vocEnd].end;
        pushIssue(
          `msc-local-syn-voc-midclose-${spanStart}`,
          'punctuation',
          spanStart,
          spanEnd,
          vocText,
          [`${vocText},`],
          `Обращение «${vocText}» в середине предложения выделяется запятыми с обеих сторон.`
        );
        i = vocEnd;
        continue;
      }
    }

    // 3. Mid-sentence vocative after greeting/imperative without opening comma (and maybe without closing):
    // "Привет Соня, как дела?" -> "Привет, Соня,"
    // "Привет Соня как дела?"  -> "Привет, Соня, как"
    // "Слушай Дима ты успеешь?" -> "Слушай, Дима, ты"
    if (prevTok?.kind === 'word' && GREETING_OR_COURTESY_WORDS.has(prevTok.lower)) {
      const prevAtStart = vocStart - 1 === 0 || isClauseBreakPunct(tokens[vocStart - 2]);
      if (prevAtStart) {
        const vocText = text.slice(tokens[vocStart].start, tokens[vocEnd].end);
        if (nextTok?.kind === 'punct' && nextTok.text === ',') {
          const spanStart = prevTok.start;
          const spanEnd = nextTok.end;
          pushIssue(
            `msc-local-syn-voc-midopen-${spanStart}`,
            'punctuation',
            spanStart,
            spanEnd,
            text.slice(spanStart, spanEnd),
            [`${prevTok.text},${text.slice(prevTok.end, spanEnd)}`],
            `Обращение «${vocText}» выделяется запятыми с обеих сторон.`
          );
          i = vocEnd;
          continue;
        }
        if (nextTok?.kind === 'word' && hasFollowupVocativeTrigger(tokens, vocEnd + 1, true)) {
          const spanStart = prevTok.start;
          const spanEnd = nextTok.end;
          pushIssue(
            `msc-local-syn-voc-midboth-${spanStart}`,
            'punctuation',
            spanStart,
            spanEnd,
            text.slice(spanStart, spanEnd),
            [`${prevTok.text},${text.slice(prevTok.end, tokens[vocEnd].end)},${text.slice(tokens[vocEnd].end, nextTok.end)}`],
            `Обращение «${vocText}» в середине предложения выделяется запятыми с обеих сторон.`
          );
          i = vocEnd;
          continue;
        }
      }
    }

    // 4. Sentence-final vocative: "Ты тут не живёшь мама!", "Как твои дела Соня?",
    // "Перезвони мне Дима!", "Что думаете коллеги?", "Привет мама!", "Спасибо коллеги!"
    if (atSentenceEnd && prevTok?.kind === 'word') {
      if (VOCATIVE_PREV_STOP.has(prevTok.lower) || PREP_ALLOWED_CASES[prevTok.lower]) {
        continue;
      }
      if (prevTok.parses.some((p) => p.tag.POS === 'PREP' || p.tag.POS === 'CONJ')) {
        continue;
      }
      // Never split an attributive adjective modifying the vocative noun ("моя любимая мама")
      if (
        prevTok.parses.some((p) => p.tag.POS === 'ADJF' && p.tag.CAse === 'nomn') &&
        !VOCATIVE_EPITHETS.has(prevTok.lower)
      ) {
        continue;
      }

      // Walk back to clause start
      let cStart = vocStart - 1;
      while (cStart > 0 && !isClauseBreakPunct(tokens[cStart - 1])) {
        cStart--;
      }
      const clauseBefore = tokens.slice(cStart, vocStart);
      if (clauseBefore.length === 0 || clauseBefore.length > 14) continue;
      // Only consider contiguous Russian prose tokens inside the clause
      if (!clauseBefore.every((tk) => tk.kind === 'word')) continue;

      const hasCourtesy = hasClauseCourtesyOpener(clauseBefore);
      const hasSecondPerson = clauseBefore.some(
        (tk) =>
          SECOND_PERSON_PRONOUNS.has(tk.lower) ||
          isSecondPersonFiniteVerb(tk) ||
          isUnambiguousImperative(tk)
      );
      const hasExplicitFirstPersonSubject =
        clauseBefore.some((tk) => tk.lower === 'я' || tk.lower === 'мы') &&
        clauseBefore.some(
          (tk) =>
            isFirstPersonFiniteVerb(tk) ||
            tk.parses.some((p) => p.tag.POS === 'VERB' || p.tag.POS === 'ADJS' || p.tag.POS === 'PRTS')
        );

      if (!hasCourtesy && !hasSecondPerson && !hasExplicitFirstPersonSubject) {
        continue;
      }

      // Anti-FP guard: if the clause has a past/3rd-person verb agreeing with the candidate
      // vocative AND no other explicit nominative subject ("Мне звонила Соня.", "Тебе написала мама?",
      // "Нам ответили коллеги.", "Вас ждёт Илья."), the candidate is likely an inverted subject!
      const hasOtherNomSubject = clauseBefore.some(
        (tk) =>
          NOM_SUBJECT_PRONOUNS.has(tk.lower) ||
          tk.lower === 'дела' ||
          tk.lower === 'всё' ||
          tk.lower === 'все' ||
          (isPureNoun(tk.parses) &&
            tk.parses.some((p) => p.tag.CAse === 'nomn') &&
            !tk.parses.some((p) => p.tag.CAse === 'datv' || p.tag.CAse === 'gent'))
      );
      const couldBeInvertedSubject =
        !hasOtherNomSubject &&
        clauseBefore.some((tk) => tokenAgreesWithVocativeAsSubject(tk, t));

      if (couldBeInvertedSubject) {
        continue;
      }

      // Guard equative "Это ... Соня" / "У тебя ... мама" without predicate
      if (clauseBefore.some((tk) => tk.lower === 'это' || tk.lower === 'вот' || tk.lower === 'зовут' || tk.lower === 'звали')) {
        if (!clauseBefore.some((tk) => isSecondPersonFiniteVerb(tk) || isUnambiguousImperative(tk))) {
          continue;
        }
      }

      const vocText = text.slice(tokens[vocStart].start, tokens[vocEnd].end);
      const spanStart = prevTok.start;
      const spanEnd = tokens[vocEnd].end;
      pushIssue(
        `msc-local-syn-voc-end-${spanStart}`,
        'punctuation',
        spanStart,
        spanEnd,
        text.slice(spanStart, spanEnd),
        [`${prevTok.text},${text.slice(prevTok.end, spanEnd)}`],
        `Обращение «${vocText}» выделяется запятой.`
      );
      i = vocEnd;
    }
  }
}
