import type { TextIssue } from '../types';
import type { MaskMatcher } from './textMasking';
import { dictionaryReadings, nextWordReadings } from './russianMorphAnalyzer';

function ctx(text: string, start: number, end: number): string {
  return text.slice(Math.max(0, start - 20), Math.min(text.length, end + 20)).trim();
}

// Idioms / fixed comparisons with "как" that NEVER take a comma
const KAK_IDIOM_RE =
  /как\s+(?:снег\s+на\s+голову|правило|минимум|максимум|раз|обычно|всегда|никогда|следует|положено|надо|можно|угодно|бы\s+то\s+ни\s+было|в\s+воду\s+глядел|две\s+капли|свои\s+пять\s+пальцев|белка\s+в\s+колесе|гром\s+среди\s+ясного\s+неба|рукой\s+сняло|ни\s+в\s+ч[ёе]м\s+не\s+бывало|сквозь\s+землю|на\s+духу|на\s+иголках|рыба\s+в\s+воде|кот\s+наплакал)/i;

// Paired conjunctions (very high precision, ~0% FP)
const PAIRED_CONJ_RULES: Array<{
  id: string;
  regex: RegExp;
  buildFixed: (m: RegExpExecArray) => string;
  explanation: string;
}> = [
  {
    id: 'ne-tolko',
    regex: /(?<![А-Яа-яЁё])(не\s+только\s+(?:[А-Яа-яЁё0-9-]+\s+){1,6}?)(но\s+и)(?![А-Яа-яЁё])/gi,
    buildFixed: (m) => `${m[1].trimEnd()}, ${m[2]}`,
    explanation: 'Перед второй частью двойного союза «не только ..., но и» ставится запятая.',
  },
  {
    id: 'kak-tak-i',
    regex: /(?<![А-Яа-яЁё])(как\s+(?:[А-Яа-яЁё0-9-]+\s+){1,5}?)(так\s+и)(?![А-Яа-яЁё])/gi,
    buildFixed: (m) => `${m[1].trimEnd()}, ${m[2]}`,
    explanation: 'Перед второй частью двойного союза «как ..., так и» ставится запятая.',
  },
  {
    id: 'ne-stolko',
    regex: /(?<![А-Яа-яЁё])(не\s+столько\s+(?:[А-Яа-яЁё0-9-]+\s+){1,5}?)(сколько)(?![А-Яа-яЁё])/gi,
    buildFixed: (m) => `${m[1].trimEnd()}, ${m[2]}`,
    explanation: 'Перед второй частью двойного союза «не столько ..., сколько» ставится запятая.',
  },
  {
    id: 'esli-ne-to',
    regex: /(?<![А-Яа-яЁё])(если\s+не\s+(?:[А-Яа-яЁё0-9-]+\s+){1,4}?)(то)(?=\s+[А-Яа-яЁё])/gi,
    buildFixed: (m) => `${m[1].trimEnd()}, ${m[2]}`,
    explanation: 'Перед второй частью союза «если не ..., то» ставится запятая.',
  },
];

// Redundant comma at conjunction junction when "то / так / но" follows ("что, если ..., то" -> "что если ..., то")
const JUNCTION_EXTRA_COMMA_RE =
  /(?<![А-Яа-яЁё])(что|и|но|а),\s+(если|когда|хотя)(?=[^.!?\n]{3,65},\s*(?:то|так|но)(?![А-Яа-яЁё]))/gi;

// Missing comma before "то" in "Если [clause] то [verb/pronoun]"
const ESLI_TO_COMMA_RE =
  /(?:^|(?<=[.!?\n]\s*))(Если|Когда)(\s+(?:[А-Яа-яЁё0-9-]+\s+){1,7}?)то(?=\s+[а-яё]{2,})/g;

// Missing comma before "чем" after comparative adjectives/adverbs
const COMP_CHEM_RE =
  /(?<![А-Яа-яЁё])(лучше|хуже|больше|меньше|быстрее|медленнее|проще|сложнее|дешевле|дороже|выше|ниже|раньше|позже|чаще|реже|точнее|важнее|интереснее|удобнее|выгоднее|сильнее|слабее|длиннее|короче)\s+(чем)(?=\s+[А-Яа-яЁё0-9])/gi;

// Missing comma before "словно / будто" inside clause
const SLOVNO_COMMA_RE =
  /(?<![А-Яа-яЁё])([а-яё]{3,})\s+(словно|будто)(?=\s+[а-яё]{2,})/gi;

// Missing comma in "такой же [1-3 words] как" / "так же [1-3 words] как"
const TAKOI_ZHE_KAK_RE =
  /(?<![А-Яа-яЁё])(так(?:ой|ая|ое|ие)?\s+же(?:\s+[а-яё]{2,})?)\s+(как)(?=\s+[а-яё]{2,})/gi;

// Unambiguous vocatives (обращения) at start of sentence followed by 1st/2nd person / imperative / greeting
const VOCATIVE_GROUP_RE =
  /(?:^|(?<=[.!?\n]\s*))(Коллеги|Друзья|Ребята|Господа|Товарищи)\s+(прошу|подскажите|давайте|смотрите|проверьте|напомните|привет|здравствуйте|добрый|доброе|спасибо|пожалуйста|помогите|обратите|поддержите|не\s+забудьте|расскажите|уточните|посмотрите|отправьте)(?![А-Яа-яЁё])/g;

const VOCATIVE_RESPECT_RE =
  /(?:^|(?<=[.!?\n]\s*))(Уважаемый|Уважаемая|Уважаемые|Дорогой|Дорогая|Дорогие)\s+([А-ЯЁ][а-яё]{2,20})\s+(прошу|подскажите|спасибо|добрый|доброе|здравствуйте|мы|я|ваш[аеи]?|благодарим|направляем|информируем|поздравляем|сообщаем|приглашаем)(?![А-Яа-яЁё])/g;

// Sentence-start interjections ("Ой забыл", "Увы не вышло", "Пожалуйста проверьте")
const INTERJECTION_START_RE =
  /(?:^|(?<=[.!?\n]\s*))(Ой|Ах|Увы|Эх|Пожалуйста)\s+([а-яё]{2,})/g;

// Careful sentence-start perfective adverbial participle phrase ("Проверив заказ мы отправили...")
const GERUND_START_RE =
  /(?:^|(?<=[.!?\n]\s*))((?:Проверив|Открыв|Получив|Увидев|Прочитав|Завершив|Вернувшись|Разобравшись|Убедившись|Уточнив|Подготовив|Закончив|Посмотрев|Отправив|Изучив|Обсудив|Сравнив|Оценив|Проанализировав|Учитывая|Принимая|Опираясь)(?:\s+[а-яё0-9-]+){1,5})\s+(я|мы|ты|вы|он|она|оно|они)(?![А-Яа-яЁё])/g;

const GERUND_TAIL_CONJ_STOP = new Set([
  'что', 'чтобы', 'если', 'когда', 'где', 'куда', 'как', 'почему', 'зачем',
  'поскольку', 'хотя', 'ли', 'либо', 'или', 'но', 'а', 'и',
]);

// Generalizing marker "а именно" without comma before it
const A_IMENNO_RE = /(?<![А-Яа-яЁё,])([а-яё]{2,})\s+а\s+именно(:)?(?![А-Яа-яЁё])/gi;

// Guard for demonstrative pronoun "то" inside "Если / Когда ... то [noun]"
const DEMO_TO_NEXT_RE =
  /^\s+(?:же|самое|время|место|письмо|слово|дело|решение|здание|окно|поле|море|фото|видео|утро|лето|сообщение|число|правило|условие|задание|направление|предложение|объявление|уведомление|обстоятельство|событие|качество|количество)(?![А-Яа-яЁё])/i;
const DEMO_TO_PREV_STOP = new Set([
  'в', 'на', 'про', 'за', 'по', 'о', 'об', 'от', 'до', 'из', 'под', 'над', 'через', 'при', 'для',
  'кто', 'что', 'где', 'куда', 'откуда', 'почему', 'зачем', 'когда', 'какой', 'какая', 'какое', 'какие',
  'увидел', 'увидела', 'увидели', 'выбрать', 'выбрал', 'выбрали', 'открыть', 'открыл', 'открыли',
  'нашёл', 'нашел', 'нашла', 'нашли', 'взял', 'взяла', 'взяли', 'получил', 'получила', 'получили',
  'отправил', 'удалил', 'прочитал', 'проверил', 'показал', 'вспомнил', 'забыл', 'понял', 'сделал',
]);

// Linking / perception verbs where "словно / будто" is part of predicate (NO comma!)
const SLOVNO_PREDICATE_PREV = new Set([
  'как', 'то', 'что', 'или', 'не', 'ни', 'это', 'вот', 'выглядит', 'выглядят', 'выглядел',
  'выглядела', 'выглядели', 'звучит', 'звучат', 'звучал', 'звучала', 'кажется', 'казалось',
  'казался', 'казалась', 'стал', 'стала', 'стало', 'стали', 'был', 'была', 'было', 'были',
  'будет', 'будут', 'есть', 'оказался', 'оказалась', 'оказалось', 'оказались', 'ощущается',
  'смотрится', 'чувствуется', 'весь', 'вся', 'всё', 'все', 'сам', 'сама', 'само', 'сами',
  'просто', 'прямо', 'почти', 'точно', 'ровно', 'уже', 'теперь', 'сейчас', 'тут', 'там', 'здесь',
]);

/**
 * Advanced offline Russian punctuation analyzer (0 ms, 0 API tokens),
 * adapted from open linguistic rule patterns with strict anti-FP guards.
 */
export function runRussianPunctuationCheck(
  text: string,
  mask: MaskMatcher,
  enabled: boolean
): TextIssue[] {
  if (!enabled || !text || text.length < 6 || !/[А-Яа-яЁё]/.test(text)) {
    return [];
  }

  const issues: TextIssue[] = [];
  const overlapsExisting = (start: number, end: number) =>
    issues.some((ex) => start < ex.endOffset && ex.startOffset < end);

  const pushIssue = (
    id: string,
    start: number,
    end: number,
    original: string,
    replacements: string[],
    explanation: string
  ) => {
    if (/[\r\n]/.test(original) || mask.isMasked(start, end) || overlapsExisting(start, end)) return;
    issues.push({
      id,
      category: 'punctuation',
      originalFragment: original,
      contextSnippet: ctx(text, start, end),
      replacements,
      explanation,
      startOffset: start,
      endOffset: end,
      source: 'local',
    });
  };

  let m: RegExpExecArray | null;

  // 1. Paired conjunctions
  for (const rule of PAIRED_CONJ_RULES) {
    rule.regex.lastIndex = 0;
    while ((m = rule.regex.exec(text)) !== null) {
      if (m[1].includes(',')) continue;
      if (rule.id === 'esli-ne-to') {
        const after = text.slice(m.index + m[0].length);
        if (DEMO_TO_NEXT_RE.test(after) || nextWordReadings(after).some(p => p.tag.GNdr === 'neut' && p.tag.CAse === 'accs')) continue;
      }
      pushIssue(
        `msc-local-p2-pair-${rule.id}-${m.index}`,
        m.index,
        m.index + m[0].length,
        m[0],
        [rule.buildFixed(m)],
        rule.explanation
      );
    }
  }

  // 2. Redundant comma at conjunction junction before "... , то/так/но"
  JUNCTION_EXTRA_COMMA_RE.lastIndex = 0;
  while ((m = JUNCTION_EXTRA_COMMA_RE.exec(text)) !== null) {
    pushIssue(
      `msc-local-p2-junc-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]} ${m[2]}`],
      `На стыке союзов «${m[1]} ${m[2]}» запятая не ставится, так как дальше есть вторая часть («то / так / но»).`
    );
  }

  // 3. Missing comma before "то" in "Если ... то ..." (guarded against demonstrative "то")
  ESLI_TO_COMMA_RE.lastIndex = 0;
  while ((m = ESLI_TO_COMMA_RE.exec(text)) !== null) {
    const afterTo = text.slice(m.index + m[0].length);
    if (DEMO_TO_NEXT_RE.test(afterTo) || nextWordReadings(afterTo).some(p => p.tag.GNdr === 'neut' && p.tag.CAse === 'accs')) continue;
    const prevWord = m[2].trim().split(/\s+/).pop()?.toLowerCase() ?? '';
    if (DEMO_TO_PREV_STOP.has(prevWord)) continue;
    const fixed = `${m[1]}${m[2].trimEnd()}, то`;
    pushIssue(
      `msc-local-p2-eslito-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      'Перед второй частью условного союза «если ..., то» ставится запятая.'
    );
  }

  // 4. Missing comma before "чем" after comparative
  COMP_CHEM_RE.lastIndex = 0;
  while ((m = COMP_CHEM_RE.exec(text)) !== null) {
    const before = text.slice(Math.max(0, m.index - 8), m.index).toLowerCase();
    // Skip "не более чем", "не менее чем", "не раньше чем", "не позже чем"
    if (/(?:^|[^а-яё])не\s+$/.test(before)) continue;
    const after = text.slice(m.index + m[0].length);
    if (/^(?:больше|меньше|раньше|позже|дороже|дешевле|выше|ниже)$/i.test(m[1])) {
      if (/^\s+(?:\d|через|в|за|на|к|до|завтра|сегодня|вчера|час|день|месяц|год|недел[юи]|сутки|полчаса|минут[уы]|полгода)(?![а-яё])/i.test(after)) continue;
      if (nextWordReadings(after).some(p => p.tag.POS === 'NUMR' || p.tag.Anum)) continue;
    }
    pushIssue(
      `msc-local-p2-chem-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]}`],
      'Перед сравнительным союзом «чем» ставится запятая.'
    );
  }

  // 5. Missing comma before "словно / будто" (skipping predicate comparisons like "Выглядит словно новый" / "Небо словно зеркало")
  SLOVNO_COMMA_RE.lastIndex = 0;
  while ((m = SLOVNO_COMMA_RE.exec(text)) !== null) {
    const prevLower = m[1].toLowerCase();
    if (SLOVNO_PREDICATE_PREV.has(prevLower)) continue;
    // Require two predicates. "Бежал словно ветер" can describe a manner
    // of action and "его голос словно музыка" is a nominal predicate.
    const beforeReadings = dictionaryReadings(prevLower);
    if (!beforeReadings.some(p => p.tag.POS === 'VERB' && p.tag.MOod === 'indc')) continue;
    const tail = text.slice(m.index + m[0].length, m.index + m[0].length + 80);
    const clause = tail.match(/^(?:[^\S\r\n]+[а-яё]+){1,4}/i)?.[0].trim().split(/\s+/) ?? [];
    if (!clause.some(word => dictionaryReadings(word).some(p => p.tag.MOod === 'indc' && p.score >= 0.1))) continue;
    // Skip sentence-initial subject + predicate ("Небо словно зеркало", "День будто сказка")
    const before = text.slice(Math.max(0, m.index - 3), m.index);
    if (m.index === 0 || /[.!?\n]\s*$/.test(before)) continue;
    pushIssue(
      `msc-local-p2-slovno-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]}`],
      `Перед сравнительным союзом «${m[2]}» ставится запятая.`
    );
  }

  // 6. "такой же ... как" / "так же ... как"
  TAKOI_ZHE_KAK_RE.lastIndex = 0;
  while ((m = TAKOI_ZHE_KAK_RE.exec(text)) !== null) {
    const tail = text.slice(m.index + m[0].length - 3, m.index + m[0].length + 35);
    if (KAK_IDIOM_RE.test(tail)) continue;
    pushIssue(
      `msc-local-p2-takkak-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]}`],
      'Перед сравнительным союзом «как» в конструкции «так(ой) же ..., как» ставится запятая.'
    );
  }

  // 7. Vocatives (обращения) at start of sentence
  VOCATIVE_GROUP_RE.lastIndex = 0;
  while ((m = VOCATIVE_GROUP_RE.exec(text)) !== null) {
    pushIssue(
      `msc-local-p2-voc1-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]}`],
      `Обращение «${m[1]}» в начале предложения выделяется запятой.`
    );
  }

  VOCATIVE_RESPECT_RE.lastIndex = 0;
  while ((m = VOCATIVE_RESPECT_RE.exec(text)) !== null) {
    pushIssue(
      `msc-local-p2-voc2-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]} ${m[2]}, ${m[3]}`],
      `Обращение «${m[1]} ${m[2]}» выделяется запятой.`
    );
  }

  // 8. Sentence-start interjections (skip fixed "Ой ли", "Увы и ах")
  INTERJECTION_START_RE.lastIndex = 0;
  while ((m = INTERJECTION_START_RE.exec(text)) !== null) {
    if (m[1].toLowerCase() === 'ой' && m[2].toLowerCase() === 'ли') continue;
    pushIssue(
      `msc-local-p2-interj-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]}`],
      `Междометие или вежливое слово «${m[1]}» в начале предложения отделяется запятой.`
    );
  }

  // 9. Careful sentence-start gerund phrase (never split before subordinating conjunction like "Учитывая что мы...")
  GERUND_START_RE.lastIndex = 0;
  while ((m = GERUND_START_RE.exec(text)) !== null) {
    const lastPhraseWord = m[1].trim().split(/\s+/).pop()?.toLowerCase() ?? '';
    if (GERUND_TAIL_CONJ_STOP.has(lastPhraseWord)) continue;
    pushIssue(
      `msc-local-p2-gerund-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]}`],
      'Деепричастный оборот в начале предложения выделяется запятой.'
    );
  }

  // 10. Generalizing marker "а именно"
  A_IMENNO_RE.lastIndex = 0;
  while ((m = A_IMENNO_RE.exec(text)) !== null) {
    const hasColon = Boolean(m[2]);
    pushIssue(
      `msc-local-p2-aimenno-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      hasColon ? [`${m[1]}, а именно:`] : [`${m[1]}, а именно`],
      hasColon
        ? 'Перед уточняющим союзом «а именно» ставится запятая.'
        : 'Перед уточняющим союзом «а именно» ставится запятая.'
    );
  }

  return issues;
}
