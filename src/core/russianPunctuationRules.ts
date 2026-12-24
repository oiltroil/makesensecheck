import type { TextIssue } from '../types';
import type { MaskMatcher } from './textMasking';
import { COMMON_RU_NAMES_SET } from './russianGrammarRules';
import { dictionaryReadings, nextWordReadings } from './russianMorphAnalyzer';

// Ambiguous names that are also everyday common nouns ("вера", "надежда", "любовь", "роман", "лев", "майя", "том")
const AMBIGUOUS_COMMON_NAMES = new Set(['вера', 'надежда', 'любовь', 'роман', 'лев', 'том']);
export const isVocativeFirstName = (raw: string): boolean => {
  const lower = raw.toLowerCase();
  if (COMMON_RU_NAMES_SET.has(lower) && !AMBIGUOUS_COMMON_NAMES.has(lower)) return true;
  const nameReads = dictionaryReadings(lower);
  return (
    nameReads.some((p) => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn' && p.tag.stat.includes('Name')) &&
    !nameReads.some(
      (p) =>
        !p.tag.stat.some((t) => t === 'Name' || t === 'Geox' || t === 'Surn') &&
        (p.tag.POS !== 'NOUN' || p.tag.CAse === 'nomn') &&
        p.score >= 0.15
    )
  );
};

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

// Missing comma before "то" in "Если [clause] то [verb/pronoun]" (supports nested commas inside condition)
const ESLI_TO_COMMA_RE =
  /(?:^|(?<=[.!?\n]\s*))(Если|Когда)(\s+(?:[А-Яа-яЁё0-9-]+,?\s+){1,13}?)то(?=\s+[а-яё]{2,})/g;

// Causal conjunction "так как" without comma before it
const TAK_KAK_COMMA_RE =
  /(?<![А-Яа-яЁё,])([А-Яа-яЁё0-9-]{2,})\s+(так\s+как)(?=\s+[А-Яа-яЁё0-9])/gi;
const TAK_KAK_PREV_STOP = new Set(['и', 'а', 'но', 'или', 'не', 'ни', 'ведь', 'что', 'если', 'когда', 'потому', 'просто', 'почти', 'точно']);

// Missing opening comma before parenthetical expression that ALREADY has its closing comma
const UNCLOSED_PARENTHETICAL_RE =
  /(?<![А-Яа-яЁё,])([А-Яа-яЁё]{2,})\s+(как\s+всегда|как\s+обычно|как\s+правило|как\s+по\s+мне|как\s+говорится|пожалуйста|по-моему|к\s+сожалению|к\s+счастью|наверное|кажется|пожалуй|кстати|видимо|по-видимому|во-первых|во-вторых|в-третьих|короче\s+говоря|честно\s+говоря|собственно\s+говоря|между\s+прочим|одним\s+словом|кроме\s+того|более\s+того|скорее\s+всего|по\s+сути|без\s+сомнения|конечно|разумеется),/gi;

// Sentence-initial unambiguous parenthetical expressions without comma
// ("К сожалению мы не успеем" -> "К сожалению, мы не успеем", "Во-первых нужно..." -> "Во-первых, нужно...")
const INTRO_PARENTHETICAL_START_RE =
  /(?:^|(?<=[.!?\n][ \t]*))(К\s+сожалению|К\s+счастью|К\s+удивлению|К\s+стыду|Во-первых|Во-вторых|В-третьих|Честно\s+говоря|Короче\s+говоря|Собственно\s+говоря|Проще\s+говоря|Мягко\s+говоря|Грубо\s+говоря|Строго\s+говоря|Иначе\s+говоря|Между\s+прочим|Одним\s+словом|Кроме\s+того|Более\s+того|По\s+всей\s+видимости|По\s+всей\s+вероятности|Как\s+правило|Как\s+назло|Без\s+сомнения|Вне\s+сомнения|К\s+слову\s+сказать|Кстати\s+говоря|По-моему|По-твоему|По-вашему|Разумеется|Конечно)[ \t]+([А-Яа-яЁё0-9«"][А-Яа-яЁё0-9-]*)/g;

// Mid-sentence unambiguous parenthetical expressions missing BOTH commas
// ("Мы к сожалению не успеем" -> "Мы, к сожалению, не успеем", "Он по-моему ошибся" -> "Он, по-моему, ошибся")
const UNWRAPPED_PARENTHETICAL_MID_RE =
  /(?<![А-Яа-яЁё,])([А-Яа-яЁё]{2,})[ \t]+(к\s+сожалению|к\s+счастью|к\s+удивлению|во-первых|во-вторых|в-третьих|честно\s+говоря|короче\s+говоря|собственно\s+говоря|проще\s+говоря|мягко\s+говоря|грубо\s+говоря|строго\s+говоря|иначе\s+говоря|между\s+прочим|по\s+всей\s+видимости|по\s+всей\s+вероятности|как\s+правило|как\s+назло|без\s+сомнения|кстати\s+говоря|по-моему|по-твоему|по-вашему|разумеется)[ \t]+([А-Яа-яЁё0-9«"][А-Яа-яЁё0-9-]*)/gi;

const PARENTHETICAL_NON_INTRO_PREV = new Set([
  'путь', 'пути', 'дорога', 'дорогу', 'ключ', 'шаг', 'стремиться', 'стремится',
  'идти', 'идёт', 'идет', 'вести', 'ведёт', 'ведет', 'привести', 'приведёт', 'приведет',
  'прийти', 'пришёл', 'пришел', 'пришла', 'склонить', 'свести', 'принять', 'приняли',
  'сделать', 'сделай', 'сделайте', 'сделал', 'сделала', 'сделали', 'вышло', 'вышел',
  'получилось', 'будет', 'было', 'стало', 'решил', 'решила', 'решили',
]);

// Mid-sentence compound subordinating conjunctions without comma before them
// ("Мы вышли несмотря на то что шёл дождь" -> "вышли, несмотря на то что")
const COMPOUND_SUBORD_CONJ_RE =
  /(?<![А-Яа-яЁё,])([А-Яа-яЁё]{2,})[ \t]+(несмотря\s+на\s+то\s+что|ввиду\s+того\s+что|благодаря\s+тому\s+что|из-за\s+того\s+что|вследствие\s+того\s+что)(?=[ \t]+[А-Яа-яЁё0-9])/gi;

// Prepositional exclusionary phrase at sentence start: "Кроме нас кто-нибудь ещё..." -> "Кроме нас, ..."
const KROME_START_RE =
  /(?:^|(?<=[.!?\n]\s*))(Кроме\s+(?:нас|вас|них|меня|тебя|него|неё|нее|того|этого|всего))\s+([а-яё]{2,})/g;

// Colloquial causal conjunction "а то": "... от работы а то ..." -> "... от работы, а то ..."
const A_TO_COMMA_RE =
  /(?<![А-Яа-яЁё,])([а-яё]{3,})\s+(а\s+то)(?=\s+[а-яё]{2,})/gi;
const PARENTHETICAL_PREV_STOP = new Set(['и', 'а', 'но', 'или', 'либо', 'не', 'ни', 'что', 'чтобы', 'если', 'когда', 'где', 'куда', 'как', 'ведь', 'хотя', 'даже', 'лишь', 'только']);

// Direct speech colon before guillemets: «Она тихо спросила «Ты дома?»» -> «Она тихо спросила: «Ты дома?»»
const DIRECT_SPEECH_COLON_RE =
  /(?<![А-Яа-яЁё])(сказал[аои]?|спросил[аои]?|ответил[аои]?|крикнул[аои]?|прошептал[аои]?|подумал[аои]?|добавил[аои]?|воскликнул[аои]?|заявил[аои]?|произн[ёе]с(?:л[аои])?|пробормотал[аои]?|заметил[аои]?)\s+(«[А-ЯЁ])/g;

// Superfluous comma after "Давай, обсудим" / "Давайте, проверим"
const DAVAI_EXTRA_COMMA_RE =
  /(?:^|(?<=[.!?\n]\s*))(Давай|Давайте),\s+([а-яё]{3,})(?![А-Яа-яЁё-])/g;

// Missing comma before "чем" after comparative adjectives/adverbs
const COMP_CHEM_RE =
  /(?<![А-Яа-яЁё])(лучше|хуже|больше|меньше|быстрее|медленнее|проще|сложнее|дешевле|дороже|выше|ниже|раньше|позже|чаще|реже|точнее|важнее|интереснее|удобнее|выгоднее|сильнее|слабее|длиннее|короче)\s+(чем)(?=\s+[А-Яа-яЁё0-9])/gi;

// Missing comma before "словно / будто" inside clause
const SLOVNO_COMMA_RE =
  /(?<![А-Яа-яЁё])([а-яё]{3,})\s+(словно|будто)(?=\s+[а-яё]{2,})/gi;

// Missing comma in "такой же [1-3 words] как" / "так же [1-3 words] как"
const TAKOI_ZHE_KAK_RE =
  /(?<![А-Яа-яЁё])(так(?:ой|ая|ое|ие)?\s+же(?:\s+[а-яё]{2,})?)\s+(как)(?=\s+[а-яё]{2,})/gi;

// Unambiguous vocatives (обращения) at start of sentence followed by 1st/2nd person / imperative / question / greeting
const VOCATIVE_GROUP_RE =
  /(?:^|(?<=[.!?\n]\s*))(Коллеги|Друзья|Ребята|Господа|Товарищи)\s+(прошу|подскажите|пришлите|приходите|сообщите|напишите|передайте|давайте|смотрите|проверьте|напомните|привет|здравствуйте|добрый|доброе|спасибо|пожалуйста|помогите|обратите|поддержите|не\s+забудьте|расскажите|уточните|посмотрите|отправьте|кому|кто|кого|где|куда|когда|как|почему|зачем|сколько|а|вы|мы)(?![А-Яа-яЁё])/g;

const VOCATIVE_NAME_START_RE =
  /(?:^|(?<=[.!?\n]\s*))([А-ЯЁ][а-яё]{2,18})\s+(ты|вы|а|где|куда|когда|как|почему|зачем|сколько|пожалуйста|спасибо|привет|здравствуй|здравствуйте|не|подпишите|уточните|подтвердите|сообщите|прикрепите|напишите|позвоните|обновите|выберите|введите|ответьте|ответь|напиши|уточни|позвони|проверьте|пришлите|отправьте|посмотрите|подскажите|напомните|помогите|посмотри|скажи|помоги|проверь|пришли|отправь)(?![А-Яа-яЁё])/g;

const VOCATIVE_NAME_END_RE =
  /(?<![А-Яа-яЁё])(Спасибо(?:\s+за\s+[а-яё]+)?|Привет|Здравствуй|Здравствуйте|Доброе\s+утро|Добрый\s+день|Добрый\s+вечер|Извини|Извините|Прости|Простите|Пока|До\s+свидания)\s+([А-ЯЁ][а-яё]{2,18})(?=[!?.\n]|$)/g;

const VOCATIVE_RESPECT_RE =
  /(?:^|(?<=[.!?\n]\s*))(Уважаемый|Уважаемая|Уважаемые|Дорогой|Дорогая|Дорогие)\s+([А-ЯЁ][а-яё]{2,20})\s+(прошу|подскажите|спасибо|добрый|доброе|здравствуйте|мы|я|ваш[аеи]?|благодарим|направляем|информируем|поздравляем|сообщаем|приглашаем)(?![А-Яа-яЁё])/g;

// Sentence-start interjections & polite discourse markers ("Ой забыл", "О ужас где", "Скажите вы помните")
const INTERJECTION_START_RE =
  /(?:^|(?<=[.!?\n]\s*))(Ой|Ах|Увы|Эх|Пожалуй|Пожалуйста|Океюшки|О\s+ужас|О\s+боже|Господи)\s+([а-яё]{1,})/g;

const SKAZHITE_START_RE =
  /(?:^|(?<=[.!?\n]\s*))(Скажите|Подскажите)\s+(вы|ты|пожалуйста|а|кто|где|куда|когда|как|почему|зачем|сколько)(?![А-Яа-яЁё])/g;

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
    if (m[2].trimEnd().endsWith(',')) continue;
    const afterTo = text.slice(m.index + m[0].length);
    if (DEMO_TO_NEXT_RE.test(afterTo) || nextWordReadings(afterTo).some(p => p.tag.GNdr === 'neut' && p.tag.CAse === 'accs')) continue;
    const prevWord = m[2].trim().split(/\s+/).pop()?.toLowerCase() ?? '';
    if (DEMO_TO_PREV_STOP.has(prevWord) || ['а', 'или', 'и', 'либо', 'не'].includes(prevWord)) continue;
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

  // 3b. Causal conjunction "так как" (never misclassify manner "Сделайте так, как я показал")
  TAK_KAK_COMMA_RE.lastIndex = 0;
  while ((m = TAK_KAK_COMMA_RE.exec(text)) !== null) {
    const prevLower = m[1].toLowerCase();
    if (prevLower === 'чем') {
      pushIssue('msc-local-p2-comparison-' + m.index, m.index, m.index + m[0].length, m[0],
        [m[0].replace(/так(?=[ \t]+как)/i, '$&,')], 'В сравнении «чем так, как …» запятая ставится после «так».');
      continue;
    }
    if (TAK_KAK_PREV_STOP.has(prevLower)) continue;
    if (dictionaryReadings(prevLower).some((p) => p.tag.MOod === 'impr')) continue;
    const afterTakKak = text.slice(m.index + m[0].length, m.index + m[0].length + 40).toLowerCase();
    if (/^\s+(?:я|ты|вы|мы|он|она|они)\s+(?:показал|просил|сказал|написал|объяснил|хотел|счита|дума|дела)/i.test(afterTakKak)) continue;
    if (/^\s+(?:нужно|надо|следует|положено|принято|удобно|удобнее|лучше)(?![а-яё])/i.test(afterTakKak)) continue;
    pushIssue(
      `msc-local-p2-takkak2-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]}`],
      'Перед причинным союзом «так как» ставится запятая.'
    );
  }

  // 3c. Missing opening comma before parenthetical that already has a closing comma
  UNCLOSED_PARENTHETICAL_RE.lastIndex = 0;
  while ((m = UNCLOSED_PARENTHETICAL_RE.exec(text)) !== null) {
    if (PARENTHETICAL_PREV_STOP.has(m[1].toLowerCase())) continue;
    // «Всегда пожалуйста» — цельный ответ на благодарность, не вставка в просьбу.
    if (/^пожалуйста$/i.test(m[2]) && (/^ну$/i.test(m[1]) ||
        (/^всегда$/i.test(m[1]) && !/[\p{L}\d][ \t]*$/u.test(text.slice(0, m.index))))) continue;
    // «Мне кажется, …» is a predicate, unlike «Я, кажется, …».
    if (m[2].toLowerCase() === 'кажется' &&
        (dictionaryReadings(m[1].toLowerCase()).some(p => p.tag.CAse === 'datv') ||
          /^[ \t]+что(?![а-яё])/i.test(text.slice(m.index + m[0].length)))) continue;
    pushIssue(
      `msc-local-p2-paren-open-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]},`],
      `Вводное выражение «${m[2]}» выделяется запятыми с обеих сторон.`
    );
  }

  // 3c1a. Sentence-initial unambiguous parenthetical without comma
  INTRO_PARENTHETICAL_START_RE.lastIndex = 0;
  while ((m = INTRO_PARENTHETICAL_START_RE.exec(text)) !== null) {
    const paren = m[1];
    const parenLower = paren.toLowerCase().replace(/\s+/g, ' ');
    const nextW = m[2].toLowerCase();
    // "Кроме того что ..." / "Конечно же, ..." / "Конечно ли" guards
    if (parenLower === 'кроме того' && /^(?:что|кто|какой|какая|какое|какие)$/.test(nextW)) continue;
    if (parenLower === 'конечно' && /^(?:же|ли|ж)$/.test(nextW)) continue;
    if (parenLower === 'по-моему' && /^(?:желанию|мнению|плану|расчёту|расчету|счёту|счету|заказу|запросу|выбору|совету|усмотрению|опыту|предложению)$/.test(nextW)) continue;
    pushIssue(
      `msc-local-p2-intro-start-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${paren}, ${m[2]}`],
      `Вводное выражение «${paren}» в начале предложения выделяется запятой.`
    );
  }

  // 3c1b. Mid-sentence unambiguous parenthetical missing BOTH commas
  UNWRAPPED_PARENTHETICAL_MID_RE.lastIndex = 0;
  while ((m = UNWRAPPED_PARENTHETICAL_MID_RE.exec(text)) !== null) {
    const prevLower = m[1].toLowerCase();
    const paren = m[2];
    const parenLower = paren.toLowerCase().replace(/\s+/g, ' ');
    const nextW = m[3];
    const nextLower = nextW.toLowerCase();
    if (PARENTHETICAL_PREV_STOP.has(prevLower) || PARENTHETICAL_NON_INTRO_PREV.has(prevLower)) continue;
    if (parenLower === 'по-моему' && /^(?:желанию|мнению|плану|расчёту|расчету|счёту|счету|заказу|запросу|выбору|совету|усмотрению|опыту|предложению)$/.test(nextLower)) continue;
    if (parenLower === 'к счастью' && dictionaryReadings(prevLower).some((p) => p.tag.POS === 'PREP')) continue;
    if (parenLower === 'как правило' && prevLower === 'принять') continue;
    // Skip if closing comma already exists (handled by UNCLOSED_PARENTHETICAL_RE)
    const afterParen = text.slice(m.index + m[1].length + 1 + paren.length);
    if (/^\s*,/.test(afterParen)) continue;
    pushIssue(
      `msc-local-p2-paren-mid-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${paren}, ${nextW}`],
      `Вводное выражение «${paren}» в середине предложения выделяется запятыми с обеих сторон.`
    );
  }

  // 3c1c. Mid-sentence compound subordinating conjunctions ("несмотря на то что", "ввиду того что", ...)
  COMPOUND_SUBORD_CONJ_RE.lastIndex = 0;
  while ((m = COMPOUND_SUBORD_CONJ_RE.exec(text)) !== null) {
    const prevLower = m[1].toLowerCase();
    if (TAK_KAK_PREV_STOP.has(prevLower)) continue;
    pushIssue(
      `msc-local-p2-subconj-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]}`],
      `Перед составным подчинительным союзом «${m[2]}» ставится запятая.`
    );
  }

  // 3c2. Sentence-start exclusionary phrase "Кроме нас, ..."
  KROME_START_RE.lastIndex = 0;
  while ((m = KROME_START_RE.exec(text)) !== null) {
    if (
      m[1].toLowerCase().replace(/\s+/g, ' ') === 'кроме того' &&
      /^(?:что|кто|какой|какая|какое|какие)$/i.test(m[2])
    ) {
      continue;
    }
    pushIssue(
      `msc-local-p2-krome-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]}`],
      `Оборот «${m[1]}» в начале предложения выделяется запятой.`
    );
  }

  // 3c3. Causal "а то" ("... от работы, а то ...")
  A_TO_COMMA_RE.lastIndex = 0;
  while ((m = A_TO_COMMA_RE.exec(text)) !== null) {
    const prevLower = m[1].toLowerCase();
    if (PARENTHETICAL_PREV_STOP.has(prevLower)) continue;
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
    if (DEMO_TO_NEXT_RE.test(after)) continue;
    pushIssue(
      `msc-local-p2-ato-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]}`],
      'Перед союзом «а то» ставится запятая.'
    );
  }

  // 3d. Direct speech colon before «...»
  DIRECT_SPEECH_COLON_RE.lastIndex = 0;
  while ((m = DIRECT_SPEECH_COLON_RE.exec(text)) !== null) {
    pushIssue(
      `msc-local-p2-speech-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}: ${m[2]}`],
      'Перед прямой речью после слов автора ставится двоеточие.'
    );
  }

  // 3e. Superfluous comma after "Давай, <1pl verb/inf>"
  DAVAI_EXTRA_COMMA_RE.lastIndex = 0;
  while ((m = DAVAI_EXTRA_COMMA_RE.exec(text)) !== null) {
    const nextReads = dictionaryReadings(m[2].toLowerCase());
    const isHortativeVerb = nextReads.some(
      (p) =>
        p.tag.POS === 'INFN' ||
        (p.tag.POS === 'VERB' && p.tag.PErs === '1per' && p.tag.NMbr === 'plur')
    );
    if (!isHortativeVerb) continue;
    pushIssue(
      `msc-local-p2-davai-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]} ${m[2]}`],
      `После побудительной частицы «${m[1]}» перед глаголом запятая не ставится.`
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

  // The label or code is protected. Anchor the comma on the following
  // whitespace, never on a masked ID or inside a quoted button name.
  for (const m of text.matchAll(/(?:^|(?<=[.!?\n]))[ \t]*(?:если|когда)[ \t]+(?:[а-яё-]+[ \t]+){1,9}(?:код(?:ом)?[ \t]+[A-ZА-Я]{1,4}[-_]?\d{1,6}|(?:кнопку|пункт|вкладку)[ \t]+«[^»\n]{1,40}»)([ \t]+(?:проверьте|перезапустите|отключите|нажмите|включите|напишите|обновите|откройте|попробуйте|введите|пришлите|уточните|меня|нас|мы|я|вы))(?![а-яё])/giu)) {
    const start = m.index! + m[0].length - m[1].length;
    if (mask.isMasked(m.index!, m.index! + 1) || !m[0].split(/[ \t]+/).some(w =>
        dictionaryReadings(w.toLowerCase()).some(p => p.tag.POS === 'VERB' && p.tag.MOod === 'indc'))) continue;
    pushIssue('msc-local-p2-label-' + start, start, start + m[1].length, m[1], [',' + m[1]],
      'После условия с кодом или названием кнопки нужна запятая.');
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

  // A full first name and patronymic are a vocative only before a request.
  for (const m of text.matchAll(/(?:^|(?<=[.!?\n][ \t]*))([А-ЯЁ][а-яё]{1,20}[ \t]+[А-ЯЁ][а-яё]{2,20}(?:ич|на))(?=[ \t]+(?:можно|будьте|прошу|пожалуйста|подскажите|помогите|скажите|проверьте|здравствуйте|добрый|уточните|сообщите|прикрепите|подтвердите|напишите|пришлите|отправьте)(?![а-яё]))/g)) {
    if (!isVocativeFirstName(m[1].split(/[ \t]/)[0])) continue;
    pushIssue('msc-local-p2-vocname2-' + m.index, m.index, m.index + m[0].length,
      m[0], [m[0] + ','], 'Имя и отчество в обращении отделяются запятой.');
  }

  VOCATIVE_NAME_START_RE.lastIndex = 0;
  while ((m = VOCATIVE_NAME_START_RE.exec(text)) !== null) {
    if (!isVocativeFirstName(m[1])) continue;
    if (m[2] === 'не' && !nextWordReadings(text.slice(m.index + m[0].length)).some(p => p.tag.MOod === 'impr')) continue;
    pushIssue(
      `msc-local-p2-vocname1-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]}`],
      `Обращение «${m[1]}» в начале предложения выделяется запятой.`
    );
  }

  VOCATIVE_NAME_END_RE.lastIndex = 0;
  while ((m = VOCATIVE_NAME_END_RE.exec(text)) !== null) {
    if (!isVocativeFirstName(m[2])) continue;
    pushIssue(
      `msc-local-p2-vocname2-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]}`],
      `Обращение «${m[2]}» выделяется запятой.`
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

  // 8. Sentence-start interjections & polite openers (skip fixed "Ой ли", "Увы и ах")
  INTERJECTION_START_RE.lastIndex = 0;
  while ((m = INTERJECTION_START_RE.exec(text)) !== null) {
    const interj = m[1].toLowerCase();
    const nextW = m[2].toLowerCase();
    if (interj === 'ой' && nextW === 'ли') continue;
    if (['ах', 'ох'].includes(interj) && ['ты', 'вы'].includes(nextW)) continue;
    if ((interj === 'увы' || interj === 'ах') && nextW === 'и') continue;
    if (nextW.length === 1 && nextW !== 'а') continue;
    pushIssue(
      `msc-local-p2-interj-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]}`],
      `Междометие или вежливое слово «${m[1]}» в начале предложения отделяется запятой.`
    );
  }

  SKAZHITE_START_RE.lastIndex = 0;
  while ((m = SKAZHITE_START_RE.exec(text)) !== null) {
    // Let the imperative rule handle both commas in one correction.
    if (m[2] === 'пожалуйста') continue;
    pushIssue(
      `msc-local-p2-skazhite-${m.index}`,
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}, ${m[2]}`],
      `Вводное слово «${m[1]}» в начале вопроса отделяется запятой.`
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
