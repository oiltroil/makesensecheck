import type { IssueCategory, TextIssue } from '../types';
import type { MaskMatcher } from './textMasking';
import { dictionaryReadings, isDemonstrativeTo, nextWordReadings } from './russianMorphAnalyzer';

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
  return text.slice(Math.max(0, start - 20), Math.min(text.length, end + 20)).trim();
}

// Words that are ALWAYS written together with "не-" even next to intensifiers or "а"
const INSEPARABLE_NE_STEMS = [
  'необход', 'независ', 'нелеп', 'небреж', 'ненаст', 'неизбеж', 'невозм', 'недост',
  'недоум', 'негодов', 'ненавид', 'невзлюб', 'нездоров', 'недооцен', 'недосып',
  'непремен', 'непосред', 'немедлен', 'непрерыв', 'невероят', 'необыч', 'неотъемл',
  'неповтор', 'несомнен', 'неустан', 'нещад', 'неуклюж', 'неряш', 'невежд', 'недосказ',
];

function isInseparableNeWord(wordLower: string): boolean {
  return INSEPARABLE_NE_STEMS.some((stem) => wordLower.startsWith(stem));
}

// Clear clause-starter words after "по этому" that prove it is the conjunction "поэтому"
const POETOMU_CLAUSE_NEXT_RE =
  /^\s+(?:я|мы|ты|вы|он|она|оно|они|все|всё|никто|ничего|здесь|тут|там|сейчас|сегодня|завтра|вчера|уже|ещ[ёе]|теперь|потом|тогда|сразу|лучше|хуже|проще|сложнее|важно|нужно|надо|стоит|можно|нельзя|пришлось|прид[ёе]тся|удалось|получилось|вышло|было|будет|будем|есть|нет|не|и|у|в|на|с|для|если|когда|чтобы|хотя|решили|сделали|перенесли|отменили|просим|советуем|рекомендуем|предлагаем|попробуйте|проверьте|напишите|сообщите|ждать|придётся|стоит|хочется|кажется|приходится)(?![А-Яа-яЁё])/i;

// Indeclinable neuter nouns that can follow "по этому / по новому" without -у/-ю ending
const INDECLINABLE_NEUTER_RE =
  /^\s+(?:фото|видео|метро|кино|кафе|меню|такси|бюро|шоссе|резюме|интервью|портфолио|радио|пианино|пальто|депо|табло)(?![А-Яа-яЁё])/i;

// Clear verb/adverb continuations after "по новому / по старому" (even if ending in -у/-ю like "смотрю")
const PO_NOVOMU_VERB_NEXT_RE =
  /^\s+(?:смотрю|живу|пишу|вижу|работаю|делаю|думаю|считаю|понимаю|знаю|чувствую|выгляжу|звучу|выглядит|работает|звучит|читается|смотрится|воспринимается|решили|сделали|будет|стало|пошло|ид[ёе]т|жив[ёе]т|думает|видит|строят|считают|делают|работать|жить|смотреть|делать|думать|выглядеть)(?![А-Яа-яЁё])/i;

// Real genitive nouns taking "пол-" hyphen before vowel / "л" (protects literal "пол" = floor/gender)
const POL_HYPHEN_GENITIVE_NOUNS = new Set([
  'арбуза', 'апельсина', 'ананаса', 'автобуса', 'аудитории', 'армии', 'аллеи', 'аптеки', 'апреля', 'августа',
  'яблока', 'ящика', 'яйца', 'января',
  'литра', 'лимона', 'ложки', 'листа', 'ленты', 'лета', 'луковицы', 'леса', 'линии',
  'огурца', 'окна', 'острова', 'офиса', 'отдела', 'отпуска', 'оборота', 'обеда', 'осени', 'октября', 'озера', 'облака',
  'улицы', 'урока', 'утра', 'упаковки', 'ужина', 'уха',
  'экрана', 'этажа', 'эфира', 'эпохи',
  'игры', 'июня', 'июля', 'истории', 'идеи',
  'елки', 'ёлки', 'юбки', 'юга',
]);

// Verbs right before literal "пол" (floor / gender)
const LITERAL_POL_PREV_RE =
  /(?:укажите|выберите|изменить|помыть|мыть|протереть|покрасить|стелить|вымыть|подмести|чистый|грязный|мокрый|тёплый|теплый|мужской|женский)\s+$/i;

// Subject/clause starters after ", а" that mean a new clause, NOT an antonym contrast for "не"
const NE_CONTRAST_CLAUSE_START = new Set([
  'я', 'мы', 'ты', 'вы', 'он', 'она', 'оно', 'они', 'это', 'там', 'тут', 'здесь', 'потом',
  'сейчас', 'вдруг', 'рядом', 'уже', 'ещё', 'еще', 'даже', 'ведь', 'потому', 'поэтому',
  'зато', 'просто', 'только', 'всё', 'все', 'так', 'вот', 'потом', 'затем', 'после',
  'внутри', 'снаружи', 'вокруг', 'сверху', 'снизу', 'вкус', 'цена', 'вид', 'цвет', 'срок',
]);

interface SimpleMorphRule {
  pattern: string;
  replacements: string[];
  category: IssueCategory;
  explanation: string;
}

const SIMPLE_MORPH_RULES: SimpleMorphRule[] = [
  // Слитно/раздельно омофоны и устойчивые
  { pattern: 'а так же', replacements: ['а также'], category: 'spelling', explanation: 'Союз «а также» в значении «и» пишется слитно.' },
  { pattern: 'от того что', replacements: ['оттого что'], category: 'spelling', explanation: 'Причинный союз «оттого что» (= потому что) пишется слитно.' },
  { pattern: 'в виду того что', replacements: ['ввиду того что'], category: 'spelling', explanation: 'Предлог причины «ввиду того что» пишется слитно.' },
  { pattern: 'в виду того, что', replacements: ['ввиду того, что', 'потому что'], category: 'spelling', explanation: 'Предлог причины «ввиду» пишется слитно.' },
  { pattern: 'в последствии', replacements: ['впоследствии'], category: 'spelling', explanation: 'Наречие времени «впоследствии» пишется слитно и с «и» на конце.' },

  // Дефисные наречия, частицы и устойчивые сочетания
  { pattern: 'по русски', replacements: ['по-русски'], category: 'spelling', explanation: 'Наречие с приставкой «по-» и суффиксом «-ски» пишется через дефис: «по-русски».' },
  { pattern: 'по английски', replacements: ['по-английски'], category: 'spelling', explanation: 'Наречие с «по-» и «-ски» пишется через дефис: «по-английски».' },
  { pattern: 'по дружески', replacements: ['по-дружески'], category: 'spelling', explanation: 'Наречие пишется через дефис: «по-дружески».' },
  { pattern: 'по человечески', replacements: ['по-человечески'], category: 'spelling', explanation: 'Наречие пишется через дефис: «по-человечески».' },
  { pattern: 'по детски', replacements: ['по-детски'], category: 'spelling', explanation: 'Наречие пишется через дефис: «по-детски».' },
  { pattern: 'по мужски', replacements: ['по-мужски'], category: 'spelling', explanation: 'Наречие пишется через дефис: «по-мужски».' },
  { pattern: 'по женски', replacements: ['по-женски'], category: 'spelling', explanation: 'Наречие пишется через дефис: «по-женски».' },
  { pattern: 'по немногу', replacements: ['понемногу'], category: 'spelling', explanation: 'Наречие «понемногу» пишется слитно.' },
  { pattern: 'во первых', replacements: ['во-первых'], category: 'spelling', explanation: 'Вводное слово «во-первых» пишется через дефис.' },
  { pattern: 'во вторых', replacements: ['во-вторых'], category: 'spelling', explanation: 'Вводное слово «во-вторых» пишется через дефис.' },
  { pattern: 'в третьих', replacements: ['в-третьих'], category: 'spelling', explanation: 'Вводное слово «в-третьих» пишется через дефис.' },
  { pattern: 'всё таки', replacements: ['всё-таки'], category: 'spelling', explanation: 'Частица «всё-таки» пишется через дефис.' },
  { pattern: 'все таки', replacements: ['всё-таки', 'все-таки'], category: 'spelling', explanation: 'Частица «всё-таки» пишется через дефис.' },
  { pattern: 'довольно таки', replacements: ['довольно-таки'], category: 'spelling', explanation: 'Частица «-таки» с наречием «довольно» пишется через дефис: «довольно-таки».' },
  { pattern: 'прямо таки', replacements: ['прямо-таки'], category: 'spelling', explanation: 'Частица «-таки» с наречием «прямо» пишется через дефис: «прямо-таки».' },
  { pattern: 'опять таки', replacements: ['опять-таки'], category: 'spelling', explanation: 'Частица «-таки» с наречием «опять» пишется через дефис: «опять-таки».' },
  { pattern: 'тоже самое', replacements: ['то же самое'], category: 'spelling', explanation: 'Местоимение «то» с частицей «же» перед «самое» пишется раздельно: «то же самое».' },
  { pattern: 'из за', replacements: ['из-за'], category: 'spelling', explanation: 'Сложный предлог «из-за» пишется через дефис.' },
  { pattern: 'из под', replacements: ['из-под'], category: 'spelling', explanation: 'Сложный предлог «из-под» пишется через дефис.' },
  { pattern: 'чуть чуть', replacements: ['чуть-чуть'], category: 'spelling', explanation: 'Наречие «чуть-чуть» пишется через дефис.' },
  { pattern: 'еле еле', replacements: ['еле-еле'], category: 'spelling', explanation: 'Наречие «еле-еле» пишется через дефис.' },
  { pattern: 'давным давно', replacements: ['давным-давно'], category: 'spelling', explanation: 'Наречие «давным-давно» пишется через дефис.' },
  { pattern: 'кое кто', replacements: ['кое-кто'], category: 'spelling', explanation: 'Приставка «кое-» пишется через дефис: «кое-кто».' },
  { pattern: 'кое что', replacements: ['кое-что'], category: 'spelling', explanation: 'Приставка «кое-» пишется через дефис: «кое-что».' },
  { pattern: 'кое где', replacements: ['кое-где'], category: 'spelling', explanation: 'Приставка «кое-» пишется через дефис: «кое-где».' },
  { pattern: 'кое как', replacements: ['кое-как'], category: 'spelling', explanation: 'Приставка «кое-» пишется через дефис: «кое-как».' },
  { pattern: 'кое куда', replacements: ['кое-куда'], category: 'spelling', explanation: 'Приставка «кое-» пишется через дефис: «кое-куда».' },
  { pattern: 'куда нибудь', replacements: ['куда-нибудь'], category: 'spelling', explanation: 'Суффикс «-нибудь» пишется через дефис: «куда-нибудь».' },
  { pattern: 'поллитра', replacements: ['пол-литра'], category: 'spelling', explanation: 'Перед «л» часть «пол-» пишется через дефис: «пол-литра».' },
  { pattern: 'поллимона', replacements: ['пол-лимона'], category: 'spelling', explanation: 'Перед «л» часть «пол-» пишется через дефис: «пол-лимона».' },
  { pattern: 'поларбуза', replacements: ['пол-арбуза'], category: 'spelling', explanation: 'Перед гласной часть «пол-» пишется через дефис: «пол-арбуза».' },

  // Частые ошибки в корнях с чередованием
  { pattern: 'загарать', replacements: ['загорать'], category: 'spelling', explanation: 'Корень -гар-/-гор- без ударения пишется с «о»: «загорать».' },
  { pattern: 'вырости', replacements: ['вырасти'], category: 'spelling', explanation: 'Перед «ст» пишется «а»: «вырасти».' },
  { pattern: 'ростение', replacements: ['растение'], category: 'spelling', explanation: 'Перед «ст» пишется «а»: «растение».' },
  { pattern: 'ростения', replacements: ['растения'], category: 'spelling', explanation: 'Перед «ст» пишется «а»: «растения».' },
  { pattern: 'прилогать', replacements: ['прилагать'], category: 'spelling', explanation: 'В корне -лаг-/-лож- перед «г» пишется «а»: «прилагать».' },
  { pattern: 'предполажить', replacements: ['предположить'], category: 'spelling', explanation: 'В корне -лаг-/-лож- перед «ж» пишется «о»: «предположить».' },
  { pattern: 'предполажил', replacements: ['предположил'], category: 'spelling', explanation: 'Перед «ж» пишется «о»: «предположил».' },
  { pattern: 'прикосаться', replacements: ['прикасаться'], category: 'spelling', explanation: 'Перед суффиксом «-а-» в корне -кас-/-кос- пишется «а»: «прикасаться».' },
  { pattern: 'каснуться', replacements: ['коснуться'], category: 'spelling', explanation: 'Без суффикса «-а-» в корне -кас-/-кос- пишется «о»: «коснуться».' },
  { pattern: 'блестать', replacements: ['блистать'], category: 'spelling', explanation: 'Перед суффиксом «-а-» пишется «и»: «блистать».' },
  { pattern: 'вытерать', replacements: ['вытирать'], category: 'spelling', explanation: 'Перед суффиксом «-а-» пишется «и»: «вытирать».' },
  { pattern: 'собиру', replacements: ['соберу'], category: 'spelling', explanation: 'Без суффикса «-а-» в корне -бер-/-бир- пишется «е»: «соберу».' },
  { pattern: 'расстелать', replacements: ['расстилать'], category: 'spelling', explanation: 'Перед суффиксом «-а-» в корне -стел-/-стил- пишется «и»: «расстилать».' },

  // Слитное «не» с глаголами
  { pattern: 'незнаю', replacements: ['не знаю'], category: 'spelling', explanation: 'Частица «не» с глаголами пишется раздельно: «не знаю».' },
  { pattern: 'немогу', replacements: ['не могу'], category: 'spelling', explanation: 'Частица «не» с глаголами пишется раздельно: «не могу».' },
  { pattern: 'нехочу', replacements: ['не хочу'], category: 'spelling', explanation: 'Частица «не» с глаголами пишется раздельно: «не хочу».' },
  { pattern: 'небуду', replacements: ['не буду'], category: 'spelling', explanation: 'Частица «не» с глаголами пишется раздельно: «не буду».' },
  { pattern: 'небыло', replacements: ['не было'], category: 'spelling', explanation: 'Частица «не» с глаголами пишется раздельно: «не было».' },
  { pattern: 'невижу', replacements: ['не вижу'], category: 'spelling', explanation: 'Частица «не» с глаголами пишется раздельно: «не вижу».' },
  { pattern: 'непонимаю', replacements: ['не понимаю'], category: 'spelling', explanation: 'Частица «не» с глаголами пишется раздельно: «не понимаю».' },
  { pattern: 'неуспел', replacements: ['не успел'], category: 'spelling', explanation: 'Частица «не» с глаголами пишется раздельно: «не успел».' },
  { pattern: 'несмог', replacements: ['не смог'], category: 'spelling', explanation: 'Частица «не» с глаголами пишется раздельно: «не смог».' },
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const COMPILED_SIMPLE_MORPH = SIMPLE_MORPH_RULES.map((rule, idx) => ({
  id: idx,
  rule,
  regex: new RegExp(
    `(?<![А-Яа-яЁёA-Za-z0-9-])${escapeRegex(rule.pattern).replace(/ /g, '\\s+')}(?![А-Яа-яЁёA-Za-z0-9-])`,
    'gi'
  ),
}));

// Contextual regexes
const TAKZHE_KAK_RE = /(?<![А-Яа-яЁё])также(?=(?:,)?\s+как(?![А-Яа-яЁё]))/gi;
const CHTO_BY_RE = /(?<![А-Яа-яЁё])что\s+бы(?=\s+[А-Яа-яЁё])/gi;
const CHTO_BY_INF_NEXT_RE = /^\s+(?:не\s+)?[а-яё]{3,}(?:ить|ать|ять|еть|уть|оть|ыть|ться)(?![А-Яа-яЁё])/i;
const CHTO_BY_SUBJ_NEXT_RE =
  /^\s+(?:не\s+(?:было|стало|вышло|получилось|пропало|сломалось|случилось|потерялись|терялись|пришлось)|(?:[а-яё]+\s+){1,3}(?:не\s+)?[а-яё]{2,}(?:л|ла|ло|ли|лся|лась|лось|лись)(?![А-Яа-яЁё]))/i;
const CHTO_BY_QUESTION_PREV_RE =
  /(?:знаю|знает|знаем|знал[аои]?|понять|решить|выбрать|думаю|думает|думаем|подумай|подумать|ищу|ищет|ищем|подскажите|посоветуйте|спросил[аои]?|узнать|гадаю|интересно)\s*,?\s*$/i;
const ZA_TO_AFTER_COMMA_RE = /(?<=,\s*)за\s+то(?=\s+[А-Яа-яЁё])/gi;
const ZA_TO_LITERAL_NEXT_RE =
  /^\s+(?:же|самое|время|место|дело|слово|здание|дерево|окно|письмо|решение|сообщение|фото|видео|утро|лето|число|правило|условие|задание|направление|предложение|объявление|преступление|нарушение|поведение|отношение|обслуживание|качество|количество|что|как|куда|откуда)(?![А-Яа-яЁё])/i;
const PO_ETOMU_RE = /(?<![А-Яа-яЁё])по\s+этому(?![А-Яа-яЁё])/gi;
const PO_ETOMU_NEUTER_DATIVE_RE =
  /^\s+(?:времени|имени|племени|знамени|пламени|семени|стремени|темени)(?![А-Яа-яЁё])/i;
const PO_NOVOMU_RE = /(?<![А-Яа-яЁё])по\s+(новому|старому|моему|твоему|нашему|вашему|своему|прежнему|настоящему|видимому)(?![А-Яа-яЁё])/gi;
const POL_HYPHEN_RE =
  /(?<![А-Яа-яЁё])пол\s+([аеёиоуыэюял][а-яё]{2,}|[А-ЯЁ][а-яё]{2,})(?![А-Яа-яЁё])/g;
const INDEFINITE_RE =
  /(?<![\p{L}\d_-])(кто|кого|кому|кем|ком|что|чего|чему|чем|чём|где|куда|откуда|когда|почему|зачем|как|как(?:ой|ая|ое|ие|ого|ому|ую|им|ом|их|ими|ою)|чей|чь(?:я|[ёе]|и|его|ему|ей|ю|им|[её]м|их|ими)|скольк(?:о|их|им|ими))[^\S\r\n]+(то|нибудь|либо)(?![\p{L}\d_-])/giu;

// Emphatic particle "-то" after adverbs/pronouns ("этом то" -> "этом-то", "так то" -> "так-то", "вообще то" -> "вообще-то")
const EMPHATIC_TO_RE =
  /(?<![\p{L}\d_-])(вообще|так|теперь|этом|этого|наконец|я|ты|он|она|мы|вы|они|сам|сама|само|сами|самого|самой|самих|тут|там|здесь|сейчас|потом|тогда)[^\S\r\n]+(то)(?![\p{L}\d_-])/giu;

// "тоже" + neuter singular noun ("тоже блюдо" -> "то же блюдо")
const TOZHE_NEUT_NOUN_RE =
  /(?<![\p{L}\d_-])(тоже)[^\S\r\n]+([а-яё]{3,})(?![\p{L}\d_-])/giu;

// "Чтобы <pronoun> <past verb> ...?" or "Чтобы <dative pronoun> <infinitive> ...?" -> "Что бы ..."
const CHTOBY_QUESTION_RE =
  /(?:^|(?<=[.!?\n]\s*))(Чтобы)[^\S\r\n]+(?:(?:ты|вы|я|мы|он|она|они)[^\S\r\n]+[а-яё]{3,}(?:л|ла|ло|ли|лся|лась|лось|лись)|(?:мне|тебе|ему|ей|нам|вам|им)[^\S\r\n]+[а-яё]{3,}(?:ть|ться|ти|чь))([^.!?\n]{0,80}\?)/g;

// Double "нн" in short passive participles ("поврежденно" -> "повреждено", "выполненно" -> "выполнено")
const SHORT_PRTS_NN_RE =
  /(?<![\p{L}\d_-])([а-яё]{4,})(ен|ан|ян)но(?![\p{L}\d_-])/giu;

// "не осталось не одного" -> "ни одного"
const NE_ODNOGO_RE =
  /(?<![\p{L}\d_-])(?:нет|не\s+(?:было|будет|осталось|остаётся|остается|нашлось|нашёл|нашел|нашла|нашли|видел[аои]?|вижу|встретил[аои]?|получил[аои]?|сделал[аои]?|сказал[аои]?|пришл[оаи]|бывает))[^\S\r\n]+(не)(?=[^\S\r\n]+(?:одного|одной|одно|одних|разу|слова|шага|рубля|дня|раза)(?![\p{L}\d_-]))/giu;

// "на день рождение" -> "на день рождения"
const DEN_ROZHDENIE_RE =
  /(?<![\p{L}\d_-])(на|в|про|ко?\s+дню|после|до)[^\S\r\n]+(день)[^\S\r\n]+(рождение)(?![\p{L}\d_-])/giu;

// "не куда / не где / не откуда / не зачем / не кому" before infinitive or было/будет
const SEPARATE_NEG_ADV_RE =
  /(?<![\p{L}\d_-])не[^\S\r\n]+(куда|где|откуда|зачем|кому)(?=[^\S\r\n]+(?:было|будет|стало|[а-яё]{3,}(?:ть|ться|ти|чь))(?![\p{L}\d_-]))/giu;

// Colloquial imperative "Ложи" / "Ложите" -> "Клади" / "Кладите"
const LOZHI_IMPR_RE =
  /(?:^|(?<=[.!?,;\n]\s*))(Ложи|Ложите)(?=[^\S\r\n]+[а-яё]{2,})/gi;

// "далеко не(сложный)", "вовсе не(нужно)", "никому ненужный", "ничем неоправданный" -> separate "не"
const NE_INTENSIFIER_RE =
  /(?<![А-Яа-яЁё])(далеко|вовсе|отнюдь|ничуть|нисколько|никому|ничему|ничем|нигде|никогда|никуда|никоим\s+образом)\s+не([а-яё]{4,})(?![А-Яа-яЁё])/gi;
// "не(дорогой), а дешёвый" -> separate "не"
const NE_CONTRAST_A_RE =
  /(?<![А-Яа-яЁё])не([а-яё]{4,})(?=,\s+а\s+([а-яё]{2,}))/gi;
// Separate "не <stem>" where <stem> is not a valid Russian word, while "не<stem>" is (e.g. "не обходимо", "не избежно", "не брежно", "не навидит")
const NE_SPLIT_INSEPARABLE_RE =
  /(?<![\p{L}\d_-])(не)[^\S\r\n]+([а-яё]{4,28})(?![\p{L}\d_-])/giu;

// Extended -тся/-ться: ONLY unambiguous modal predicates (never adverbs like "легко открывается" or "приятно смотрится"!)
const EXT_INF_TSYA_RE =
  /(?<![А-Яа-яЁё])(чтобы|невозможно|необходимо|желательно|бесполезно)(\s+(?:не\s+)?)([а-яё]{3,}(?:и|а|я|е|у|о|ы))тся(?![А-Яа-яЁё])/gi;

// Extended reverse -ться -> -тся after dative pronoun or "это/всё" ("мне кажеться" -> "кажется", "всё получиться" -> "получится")
const EXT_FINITE_TSYA_RE =
  /(?<![А-Яа-яЁё])(мне|тебе|ему|ей|нам|вам|им|это|всё|все|оно|никто)\s+(каже|нрави|оста[ёе]|приходи|уда[ёе]|получае|получи|хоче|касае|требуе|прид[ёе]|думае|вери|представляе)ться(?![А-Яа-яЁё])/gi;

// Contextual пре-/при- paronyms
const PRE_PRI_RULES: Array<{ regex: RegExp; replacement: string; explanation: string }> = [
  {
    regex: /(?<![А-Яа-яЁё])прибывать(?=\s+в\s+(?:уверенности|неведении|растерянности|шоке|удивлении|ожидании|сомнении|офисе|городе|стране|отпуске))/gi,
    replacement: 'пребывать',
    explanation: 'В значении «находиться где-либо / в каком-либо состоянии» пишется «пребывать».',
  },
  {
    regex: /(?<![А-Яа-яЁё])приёмник(?=\s+(?:директора|руководителя|должности|бизнеса|традиций|трона))/gi,
    replacement: 'преемник',
    explanation: 'Продолжатель дела или должности пишется через «е»: «преемник».',
  },
];

// Preserve the verb's aspect, mood and inflection. Arguments are bounded by
// punctuation and checked against dictionary readings; no fuzzy substitutions.
interface ParonymFrame {
  from: string;
  to: string;
  explanation: string;
  objects: Set<string>;
  preposition?: string;
  recipient?: boolean;
  audience?: boolean;
}
const PARONYM_VERBS = new Map<string, ParonymFrame>();
function registerParonym(lemmas: string[], frame: ParonymFrame) {
  for (const lemma of lemmas) PARONYM_VERBS.set(lemma, frame);
}
registerParonym(['предать', 'предавать'], {
  objects: new Set(['значение', 'значения', 'форму', 'вид', 'уверенности', 'уверенность', 'сил', 'смысл', 'силы', 'важность']),
  from: 'пре', to: 'при',
  explanation: 'В значении «добавить качество или значение» пишется «придать».',
});
registerParonym(['придать', 'придавать'], {
  objects: new Set(['огласке', 'забвению', 'суду', 'анафеме']),
  from: 'при', to: 'пре',
  explanation: 'В значении «подвергнуть чему-либо» употребляется глагол «предать».',
});
registerParonym(['представить', 'представлять'], {
  objects: new Set(['доступ', 'отсрочку', 'скидку', 'отпуск', 'льготу', 'возможность', 'выходной', 'выходные', 'отгул', 'отгулы', 'право', 'права']),
  from: 'предст', to: 'предост', recipient: true,
  explanation: 'В значении «дать возможность воспользоваться» употребляется «предоставить».',
});
registerParonym(['предоставить', 'предоставлять'], {
  objects: new Set(['докладчика', 'докладчицу', 'спикера', 'ведущего', 'ведущую', 'гостя', 'гостью', 'выступающего']),
  from: 'предост', to: 'предст', audience: true,
  explanation: 'В значении «познакомить кого-либо с аудиторией» употребляется «представить».',
});
registerParonym(['преступить', 'преступать'], {
  objects: new Set(['работе', 'делу', 'занятиям', 'исполнению', 'проверке', 'выполнению', 'обсуждению', 'решению', 'разработке']),
  from: 'пре', to: 'при', preposition: 'к',
  explanation: 'В значении «начать» пишется «приступить к делу».',
});
registerParonym(['приступить', 'приступать'], {
  objects: new Set(['закон', 'заповедь', 'черту']),
  from: 'при', to: 'пре',
  explanation: 'В значении «нарушить, перейти границу» пишется «преступить».',
});
registerParonym(['прибывать'], {
  objects: new Set(['уверенности', 'неведении', 'растерянности', 'удивлении', 'заблуждении', 'здравии', 'унынии', 'бездействии']),
  from: 'при', to: 'пре', preposition: 'в',
  explanation: 'В значении «находиться в состоянии» пишется «пребывать».',
});

const PARONYM_CANDIDATE = /(?<![\p{L}\d_-])пр[еи](?:д|ступ|быв)[а-яё]+(?![\p{L}\d_-])/giu;
const AUDIENCE = new Set(['публике', 'зрителям', 'аудитории', 'слушателям']);
const dativeRecipient = (word: string) => word !== 'себе' && dictionaryReadings(word).some(p =>
  p.tag.CAse === 'datv' && (p.tag.POS === 'NPRO' || (p.tag.POS === 'NOUN' && p.tag.anim))
);

function paronymFix(text: string, start: number, verb: string, mask: MaskMatcher) {
  const lower = verb.toLowerCase();
  const source = dictionaryReadings(lower).find(p => p.tag.POS === 'VERB' || p.tag.POS === 'INFN');
  if (!source) return;
  const frame = PARONYM_VERBS.get(source.normalize().word);
  if (!frame) return;
  let end = start + verb.length;
  const args: string[] = [];
  for (let i = 0; i < 4; i++) {
    const next = /^[^\S\r\n]+([а-яё]+)(?![\p{L}\d_-])/iu.exec(text.slice(end, end + 64));
    if (!next || mask.isMasked(end, end + next[0].length)) break;
    end += next[0].length;
    args.push(next[1].toLowerCase());
  }
  let j = 0;
  if (frame.preposition && args[j++] !== frame.preposition) return;
  const recipient = frame.audience ? (s: string) => AUDIENCE.has(s) : dativeRecipient;
  let hasRecipient = false;
  if (frame.recipient || frame.audience) {
    const prev = /([а-яё]+)[^\S\r\n]+$/i.exec(text.slice(Math.max(0, start - 60), start))?.[1];
    if (args[j] && recipient(args[j])) {
      hasRecipient = true;
      j++;
    } else if (prev) hasRecipient = recipient(prev.toLowerCase());
  }
  const modifier = args[j];
  if (!modifier) return;
  if (!frame.objects.has(modifier)) {
    const object = args[j + 1];
    if (!object || !frame.objects.has(object)) return;
    if (!dictionaryReadings(modifier).some(a => a.tag.POS === 'ADJF' && dictionaryReadings(object).some(n =>
      a.tag.CAse === n.tag.CAse && a.tag.NMbr === n.tag.NMbr &&
      (a.tag.NMbr === 'plur' || a.tag.GNdr === n.tag.GNdr)
    ))) return;
    j++;
  }
  if (frame.recipient || frame.audience) {
    // «Представьте отпуск на море» and «представляю возможность как ...»
    // can mean imagining or depicting. Require a beneficiary or audience.
    const next = args[j + 1];
    if (next === 'как' || (next === 'в' && args[j + 2] === 'виде')) return;
    if (!hasRecipient && !(next && recipient(next)) &&
        !(frame.recipient && args[j] === 'доступ' && next === 'к')) return;
  }
  const right = frame.recipient && /^прав[оа]$/.test(args[j]);
  if (right && (!args[j + 1] || !(
      args[j + 1] === 'на' || dictionaryReadings(args[j + 1]).some(p =>
        p.tag.POS === 'INFN' || p.tag.POS === 'NOUN' && p.tag.CAse === 'gent')))) return;
  const leave = frame.recipient && /^(?:выходной|выходные|отгул|отгулы)$/.test(args[j]);
  // «Выходной» can be an adjective, as in «выходной сигнал».
  if (leave && args[j + 1] && dictionaryReadings(args[j + 1]).some(p =>
      p.tag.POS === 'NOUN' && (p.tag.CAse === 'accs' || p.tag.CAse === 'nomn'))) return;
  const fixed = lower.replace(frame.from, frame.to);
  if (!dictionaryReadings(fixed).some(p => p.tag.POS === source.tag.POS && p.tag.flex.join() === source.tag.flex.join())) return;
  return { fixed: matchInitialCase(verb, fixed), reason: frame.explanation, manual: leave || right };
}
const FUSED_NE = /(?<![\p{L}\d_-])не([а-яё]{3,48})(?![\p{L}\d_-])/giu;

export interface MorphologyOptions {
  enableSpelling: boolean;
  isValidWord?: (word: string) => boolean;
}

/**
 * Runs offline Russian morphology, solid/separate homophones, hyphens, alternations,
 * and extended -тся/-ться checks (0 ms, 0 API tokens).
 */
export function runRussianMorphologyCheck(
  text: string,
  mask: MaskMatcher,
  options: MorphologyOptions
): TextIssue[] {
  if (!options.enableSpelling || !text || text.length < 4 || !/[А-Яа-яЁё]/.test(text)) {
    return [];
  }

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
    if (/[\r\n]/.test(original) || mask.isMasked(start, end) || overlapsExisting(start, end)) return;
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

  let m: RegExpExecArray | null;

  // 1. Curated unambiguous morphology / hyphen / alternation rules
  for (const item of COMPILED_SIMPLE_MORPH) {
    item.regex.lastIndex = 0;
    while ((m = item.regex.exec(text)) !== null) {
      const orig = m[0];
      const after = text.slice(m.index + orig.length, m.index + orig.length + 80);
      if (item.rule.pattern === 'а так же' && /^(?:,?\s+)(?:как|и|точно)(?![а-яё])/i.test(after)) continue;
      if (item.rule.pattern === 'от того что' && /завис[а-яё]*\s+$/i.test(text.slice(Math.max(0, m.index - 25), m.index))) continue;
      if (item.rule.pattern === 'в виду того, что' && /име[а-яё]*\s+$/i.test(text.slice(Math.max(0, m.index - 25), m.index))) continue;
      if (['во первых', 'во вторых', 'в третьих'].includes(item.rule.pattern) &&
          nextWordReadings(after).some(p => p.tag.CAse === 'loct' && p.tag.NMbr === 'plur')) continue;
      // Guard "в последствии по делу"
      if (
        item.rule.pattern === 'в последствии' &&
        /^\s+по\s+делу/i.test(text.slice(m.index + orig.length))
      ) {
        continue;
      }
      pushIssue(
        `msc-local-morph-ph-${item.id}-${m.index}`,
        item.rule.category,
        m.index,
        m.index + orig.length,
        orig,
        item.rule.replacements.map((r) => matchInitialCase(orig, r)),
        item.rule.explanation
      );
    }
  }

  // 2. "также как" -> "так же"
  TAKZHE_KAK_RE.lastIndex = 0;
  while ((m = TAKZHE_KAK_RE.exec(text)) !== null) {
    // "Сообщите также как..." may introduce a second indirect question.
    const tail = text.slice(m.index + m[0].length);
    if (!tail.startsWith(',') && !/^\s+как\s+и(?![а-яё])/i.test(tail)) continue;
    pushIssue(
      `msc-local-morph-takzhe-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [matchInitialCase(m[0], 'так же')],
      'В сравнительной конструкции «так же, как» наречие «так» с частицей «же» пишется раздельно.'
    );
  }

  // 3. "что бы" -> "чтобы" in purpose clauses (infinitive OR subjunctive clause), guarded against questions & "что бы ни"
  CHTO_BY_RE.lastIndex = 0;
  while ((m = CHTO_BY_RE.exec(text)) !== null) {
    const before = text.slice(Math.max(0, m.index - 28), m.index);
    const after = text.slice(m.index + m[0].length);
    if (/^(?:\s+[а-яё]+){0,3}\s+ни(?![А-Яа-яЁё])/i.test(after)) continue;
    if (CHTO_BY_QUESTION_PREV_RE.test(before)) continue;
    const restOfSentence = text.slice(m.index, m.index + 200).split('\n', 1)[0];
    const endPunct = restOfSentence.match(/[.!?]/)?.[0];
    if (endPunct === '?') continue;
    const hasInfinitive = CHTO_BY_INF_NEXT_RE.test(after);
    const hasNegImpersonal = /^\s+не\s+(?:было|стало|вышло|получилось|пропало|сломалось|случилось|потерялись|терялись|пришлось)(?![А-Яа-яЁё])/i.test(after);
    const hasSubjunctiveClause = /,\s*$/.test(before) && CHTO_BY_SUBJ_NEXT_RE.test(after);
    if (!hasInfinitive && !hasNegImpersonal && !hasSubjunctiveClause) continue;
    pushIssue(
      `msc-local-morph-chtoby-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [matchInitialCase(m[0], 'чтобы')],
      'Союз цели «чтобы» пишется слитно.'
    );
  }

  // 4. ", за то" -> ", зато" (structural check with literal demonstrative noun blacklist)
  ZA_TO_AFTER_COMMA_RE.lastIndex = 0;
  while ((m = ZA_TO_AFTER_COMMA_RE.exec(text)) !== null) {
    const after = text.slice(m.index + m[0].length);
    if (ZA_TO_LITERAL_NEXT_RE.test(after)) continue;
    if (nextWordReadings(after).some(p => p.tag.GNdr === 'neut' && p.tag.CAse === 'accs')) continue;
    pushIssue(
      `msc-local-morph-zato-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [matchInitialCase(m[0], 'зато')],
      'Союз «зато» (в значении «но, однако») пишется слитно.'
    );
  }

  // 5. "по этому" -> "поэтому" (structural dative-case check: masculine/neuter dative ends in -у/-ю/-ому/-ему)
  PO_ETOMU_RE.lastIndex = 0;
  while ((m = PO_ETOMU_RE.exec(text)) !== null) {
    const after = text.slice(m.index + m[0].length);
    if (INDECLINABLE_NEUTER_RE.test(after) || PO_ETOMU_NEUTER_DATIVE_RE.test(after)) continue;
    // Intervening particles and adverbs do not settle the reading. Compare
    // «по этому уже известному пути» with «поэтому уже выезжаем».
    const tail = after.replace(/^(?:[ \t]+(?:пока|уже|ещ[ёе]|не|так|весьма|очень|давно)(?=[ \t])){1,3}/i, '');
    if (!/^[ \t]+[а-яё]/i.test(tail) || INDECLINABLE_NEUTER_RE.test(tail)) continue;
    const readings = nextWordReadings(tail);
    if (readings.some(p => p.tag.CAse === 'datv')) continue;
    if (!POETOMU_CLAUSE_NEXT_RE.test(tail) && !readings.some(p => p.tag.POS === 'VERB' || p.tag.POS === 'INFN')) continue;
    pushIssue(
      `msc-local-morph-poetomu-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [matchInitialCase(m[0], 'поэтому')],
      'Наречие причины «поэтому» пишется слитно (если далее нет существительного в дательном падеже).'
    );
  }

  // 6. "по новому / по моему" -> "по-новому / по-моему" (guarded against ANY dative noun!)
  PO_NOVOMU_RE.lastIndex = 0;
  while ((m = PO_NOVOMU_RE.exec(text)) !== null) {
    const after = text.slice(m.index + m[0].length);
    if (INDECLINABLE_NEUTER_RE.test(after)) continue;
    const secondLower = m[1].toLowerCase();
    const next = nextWordReadings(after);
    if (next.some(p => p.tag.CAse === 'datv')) continue;
    const isEndOrPunct = /^\s*(?:[,.;:!?]|$|\n)/.test(after);
    if (
      (secondLower === 'моему' || secondLower === 'твоему' || secondLower === 'нашему' || secondLower === 'вашему') &&
      !isEndOrPunct
    ) {
      continue;
    }
    if (!isEndOrPunct) {
      const nextWord = after.match(/^\s+([а-яё]+)/i)?.[1]?.toLowerCase() ?? '';
      // Skip dative nouns like "по новому мосту / парку / стилю / закону / адресу"
      if (!nextWord || (/(?:у|ю|ому|ему)$/.test(nextWord) && !PO_NOVOMU_VERB_NEXT_RE.test(after))) {
        continue;
      }
      // Require a clear verb/adverb/conjunction continuation rather than an unknown noun
      const adverbial = next.some(p => ['VERB', 'INFN', 'ADVB', 'ADJS', 'PRTS'].includes(p.tag.POS ?? '')) ||
        (secondLower === 'настоящему' && next.some(p => p.tag.POS === 'ADJF'));
      if (!adverbial && !PO_NOVOMU_VERB_NEXT_RE.test(after) && !/^(?:и|а|но|или|в|на|с|к|по|для|что|как|уже|ещё|еще|теперь|сейчас|здесь|тут)$/.test(nextWord)) {
        continue;
      }
    }
    pushIssue(
      `msc-local-morph-po-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [matchInitialCase(m[0], `по-${secondLower}`)],
      `Наречие «по-${secondLower}» пишется через дефис.`
    );
  }

  // 7. "пол + vowel / л / Capital" -> "пол-..." (strictly genitive nouns & place names, never literal floor/gender!)
  POL_HYPHEN_RE.lastIndex = 0;
  while ((m = POL_HYPHEN_RE.exec(text)) !== null) {
    const word2 = m[1];
    const word2Lower = word2.toLowerCase();
    const before = text.slice(Math.max(0, m.index - 20), m.index);
    if (LITERAL_POL_PREV_RE.test(before)) continue;
    const isCapitalProperGenitive =
      word2[0] !== word2[0].toLowerCase() &&
      /(?:ы|и|а|я)$/.test(word2Lower) &&
      word2Lower.length >= 4;
    if (!POL_HYPHEN_GENITIVE_NOUNS.has(word2Lower) && !isCapitalProperGenitive) {
      continue;
    }
    const fixed = matchInitialCase(m[0], `пол-${word2}`);
    pushIssue(
      `msc-local-morph-pol-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      `Слова с «пол-» перед гласной, буквой «л» или заглавной пишутся через дефис: «${fixed}».`
    );
  }

  // 8. A single inflected pronoun inventory for all three indefinite postfixes.
  INDEFINITE_RE.lastIndex = 0;
  while ((m = INDEFINITE_RE.exec(text)) !== null) {
    const after = text.slice(m.index + m[0].length);
    const leftLower = m[1].toLowerCase();
    const suffix = m[2].toLowerCase();
    // «Какое то время» contains an indefinite modifier. Contrast
    // «Какое то здание?» and «Какое то было время!» to avoid guessing.
    const duration = leftLower === 'какое' && /^[ \t]+время(?![а-яё])/i.test(after) &&
      !/^[^.!?\n]*\?/.test(after) && !/(?:если|когда)[^.!?\n]*$/i.test(text.slice(Math.max(0, m.index - 90), m.index));
    if (suffix === 'то' && !duration && (isDemonstrativeTo(after) || /^\s*:/.test(after))) continue;
    if (suffix === 'либо' && /^[^.!?\n]{1,90},\s*либо(?![а-яё])/i.test(after)) continue;
    // "Как то ... то ..." can also introduce alternating actions (never "что то ..., то").
    if (suffix === 'то' && leftLower === 'как' && /^[^.!?\n]{1,90},\s*то(?![а-яё])/i.test(after)) continue;
    const fixed = matchInitialCase(m[0], `${leftLower}-${suffix}`);
    pushIssue(
      'msc-local-morph-' + (suffix === 'то' ? 'to-' : 'nibud-') + m.index,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      `Суффикс «-${suffix}» пишется через дефис: «${fixed}».`
    );
  }

  // 8b. Emphatic particle "-то" after adverbs/pronouns ("этом то" -> "этом-то", "вообще то" -> "вообще-то")
  EMPHATIC_TO_RE.lastIndex = 0;
  while ((m = EMPHATIC_TO_RE.exec(text)) !== null) {
    const after = text.slice(m.index + m[0].length);
    if (isDemonstrativeTo(after) || /^\s*:/.test(after)) continue;
    const clauseLeft = text.slice(Math.max(0, m.index - 80), m.index).split(/[.!?;\n]/).pop()!.toLowerCase();
    if (/^(?:я|ты|он|она|мы|вы|они)$/i.test(m[1])) {
      const next = nextWordReadings(after);
      if (!next.some(p => p.tag.MOod === 'indc') && !/^[ \t]+(?:себе|же|ведь|уж)(?![а-яё])/i.test(after)) continue;
      if (/(?:^|[^а-яё])то[ \t]+$/i.test(clauseLeft) || /^[^.!?\n]{1,60},\s*то\s/i.test(after)) continue;
    }
    // Never turn conditional correlative "если ... так то ..." / "когда ... то ..." into "-то"
    if (/(?:^|[^а-яё])(?:если|когда|раз|коль|ежели)(?![а-яё])/.test(clauseLeft)) continue;
    if (m[1].toLowerCase() === 'так' && /(?:^|[^а-яё])(?:и|а|не)\s+$/.test(clauseLeft)) continue;
    const fixed = matchInitialCase(m[0], `${m[1].toLowerCase()}-то`);
    pushIssue(
      `msc-local-morph-emphto-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      `Усилительная частица «-то» пишется через дефис: «${fixed}».`
    );
  }

  // 8c. "тоже <neuter singular noun>" -> "то же <noun>" ("заказывали тоже блюдо")
  TOZHE_NEUT_NOUN_RE.lastIndex = 0;
  while ((m = TOZHE_NEUT_NOUN_RE.exec(text)) !== null) {
    const nextW = m[2].toLowerCase();
    const nextReads = dictionaryReadings(nextW);
    const isPureNeutSingNoun =
      nextReads.length > 0 &&
      nextReads.some((p) => p.tag.POS === 'NOUN' && p.tag.GNdr === 'neut' && p.tag.NMbr === 'sing' && (p.tag.CAse === 'nomn' || p.tag.CAse === 'accs')) &&
      nextReads.every((p) => p.tag.POS === 'NOUN');
    if (!isPureNeutSingNoun) continue;
    // Skip when "тоже" modifies a following predicate after a nominative subject ("Это тоже дело.")
    const prevWord = /([а-яё]+)[^\S\r\n]+$/i.exec(text.slice(Math.max(0, m.index - 30), m.index))?.[1]?.toLowerCase() ?? '';
    if (!prevWord || ['это', 'оно', 'он', 'она', 'они', 'я', 'мы', 'вы', 'ты', 'там', 'тут', 'здесь', 'и', 'а', 'но'].includes(prevWord)) continue;
    const fixed = matchInitialCase(m[1], 'то же');
    pushIssue(
      `msc-local-morph-tozhe-${m.index}`,
      'spelling',
      m.index,
      m.index + m[1].length,
      m[1],
      [fixed],
      'Перед существительным среднего рода в значении «то самое» пишется раздельно: «то же».'
    );
  }

  // 8d. Interrogative "Чтобы ты выбрал...?" / "Чтобы мне приготовить...?" -> "Что бы ..."
  CHTOBY_QUESTION_RE.lastIndex = 0;
  while ((m = CHTOBY_QUESTION_RE.exec(text)) !== null) {
    // Only when there is no comma splitting a subordinate "Чтобы ..., нужно..."
    if (m[2].includes(',')) continue;
    const fixed = matchInitialCase(m[1], 'что бы');
    pushIssue(
      `msc-local-morph-chtoby-q-${m.index}`,
      'spelling',
      m.index,
      m.index + m[1].length,
      m[1],
      [fixed],
      'В вопросе местоимение «что» с частицей «бы» пишется раздельно: «что бы».'
    );
  }

  // 8d2. Short passive participles with erroneous double "нн" ("поврежденно" -> "повреждено")
  SHORT_PRTS_NN_RE.lastIndex = 0;
  while ((m = SHORT_PRTS_NN_RE.exec(text)) !== null) {
    const lower = m[0].toLowerCase();
    const reads = dictionaryReadings(lower);
    // Only flag when OpenCorpora marks it strictly as PRTS (never adverbs like "уверенно", "временно", "медленно")
    if (reads.length === 0 || !reads.every((p) => p.tag.POS === 'PRTS')) continue;
    const singleN = `${m[1].toLowerCase()}${m[2].toLowerCase()}о`;
    if (!dictionaryReadings(singleN).some((p) => p.tag.POS === 'PRTS')) continue;
    const fixed = matchInitialCase(m[0], singleN);
    pushIssue(
      `msc-local-morph-prts-nn-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      `В кратких страдательных причастиях всегда пишется одна буква «н»: «${fixed}».`
    );
  }

  // 8d3. "не осталось не одного" -> "ни одного"
  NE_ODNOGO_RE.lastIndex = 0;
  while ((m = NE_ODNOGO_RE.exec(text)) !== null) {
    const neStart = m.index + m[0].length - m[1].length;
    const fixed = matchInitialCase(m[1], 'ни');
    pushIssue(
      `msc-local-morph-niodnogo-${neStart}`,
      'spelling',
      neStart,
      neStart + m[1].length,
      m[1],
      [fixed],
      'Для усиления отрицания употребляется частица «ни» («ни одного», «ни разу»).'
    );
  }

  // 8d4. "на день рождение" -> "на день рождения"
  DEN_ROZHDENIE_RE.lastIndex = 0;
  while ((m = DEN_ROZHDENIE_RE.exec(text)) !== null) {
    const start = m.index + m[0].length - m[2].length - 1 - m[3].length;
    const frag = text.slice(start, m.index + m[0].length);
    const fixed = `${m[2]} ${matchInitialCase(m[3], 'рождения')}`;
    pushIssue(
      `msc-local-morph-bday-${start}`,
      'spelling',
      start,
      m.index + m[0].length,
      frag,
      [fixed],
      'Устойчивое сочетание: «день рождения» (в родительном падеже).'
    );
  }

  // 8e. "не куда / не где / не откуда / не зачем / не кому" -> "некуда / негде / ..."
  SEPARATE_NEG_ADV_RE.lastIndex = 0;
  while ((m = SEPARATE_NEG_ADV_RE.exec(text)) !== null) {
    const fixed = matchInitialCase(m[0], `не${m[1].toLowerCase()}`);
    pushIssue(
      `msc-local-morph-negadv-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      `Отрицательное местоимение/наречие «${fixed}» без предлога пишется слитно.`
    );
  }

  // 8f. Imperative "Ложи / Ложите" -> "Клади / Кладите"
  LOZHI_IMPR_RE.lastIndex = 0;
  while ((m = LOZHI_IMPR_RE.exec(text)) !== null) {
    const fixed = matchInitialCase(m[1], m[1].toLowerCase() === 'ложите' ? 'кладите' : 'клади');
    pushIssue(
      `msc-local-morph-lozhi-${m.index}`,
      'spelling',
      m.index,
      m.index + m[1].length,
      m[1],
      [fixed],
      `В русском языке без приставки употребляется глагол «класть»: «${fixed}».`
    );
  }

  // 9. "далеко несложный" -> "далеко не сложный"
  NE_INTENSIFIER_RE.lastIndex = 0;
  while ((m = NE_INTENSIFIER_RE.exec(text)) !== null) {
    const fullNeWord = `не${m[2].toLowerCase()}`;
    if (isInseparableNeWord(fullNeWord)) continue;
    const positive = dictionaryReadings(m[2]);
    if (positive.length && !positive.some(p => ['ADJF', 'ADJS', 'ADVB', 'PRTF'].includes(p.tag.POS ?? ''))) continue;
    if (!positive.length && options.isValidWord && !options.isValidWord(m[2].toLowerCase())) continue;
    const fixed = `${m[1]} не ${m[2]}`;
    pushIssue(
      `msc-local-morph-ne-int-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      `Со словами-усилителями («${m[1].toLowerCase()}») частица «не» пишется раздельно: «${fixed}».`
    );
  }

  // 9b. Separate "не <stem>" when <stem> does not exist without "не" ("не избежно" -> "неизбежно", "не навидит" -> "ненавидит")
  NE_SPLIT_INSEPARABLE_RE.lastIndex = 0;
  while ((m = NE_SPLIT_INSEPARABLE_RE.exec(text)) !== null) {
    const rawStem = m[2];
    if (rawStem[0] !== rawStem[0].toLowerCase()) continue;
    const stem = rawStem.toLowerCase();
    const fused = `не${stem}`;
    const isObsoleteObkhodim = /^обходим(?:о|ый|ая|ое|ые|ого|ой|ым|ых|ыми|ую|ому|ом|ост[иью])$/.test(stem);
    if (!isObsoleteObkhodim && options.isValidWord?.(stem)) continue;
    const stemReads = dictionaryReadings(stem);
    // Allow rare obsolete PRTS like "обходимо" (absent from Hunspell) when the fused form is a standard word in Hunspell + OpenCorpora
    const stemBlocked = stemReads.length > 0 && !stemReads.every((p) => p.tag.POS === 'PRTS');
    if (stemBlocked) continue;
    const fusedReads = dictionaryReadings(fused);
    if (!fusedReads.some((p) => ['ADJF', 'ADJS', 'ADVB', 'VERB', 'INFN', 'NOUN', 'PRTF', 'PRED'].includes(p.tag.POS ?? ''))) {
      continue;
    }
    if (options.isValidWord && !options.isValidWord(fused)) continue;
    const fixed = matchInitialCase(m[1], fused);
    pushIssue(
      `msc-local-morph-ne-insep-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      `Слово «${fixed}» не употребляется без «не» и пишется слитно.`
    );
  }

  // 10. "недорогой, а дешёвый" -> "не дорогой, а дешёвый" (guarded against new clauses after ", а"!)
  NE_CONTRAST_A_RE.lastIndex = 0;
  while ((m = NE_CONTRAST_A_RE.exec(text)) !== null) {
    const fullNeWord = m[0].toLowerCase();
    const contrastWord = (m[2] ?? '').toLowerCase();
    if (isInseparableNeWord(fullNeWord)) continue;
    if (NE_CONTRAST_CLAUSE_START.has(contrastWord)) continue;
    // Both sides must look like adjectives/adverbs/participles (avoids "Отель небольшой, а рядом море")
    const adjAdvSuffix = /(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|но|ко|го|ло|ро|то|во|ен|на|ны|ан|ян)$/;
    if (!adjAdvSuffix.test(fullNeWord) || !adjAdvSuffix.test(contrastWord)) {
      continue;
    }
    const fixed = matchInitialCase(m[0], `не ${m[1]}`);
    pushIssue(
      `msc-local-morph-ne-a-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      `При противопоставлении с союзом «а» частица «не» пишется раздельно: «${fixed}».`
    );
  }

  // 11. Extended -тся / -ться (with strict morphological + dictionary guard)
  EXT_INF_TSYA_RE.lastIndex = 0;
  while ((m = EXT_INF_TSYA_RE.exec(text)) !== null) {
    const stem = m[3].toLowerCase();
    if (/[аяуеиоы]е$/.test(stem)) continue;
    const verbStart = m.index + m[1].length + m[2].length;
    const origVerb = text.slice(verbStart, m.index + m[0].length);
    const fixedVerb = matchInitialCase(origVerb, stem + 'ться');
    if (options.isValidWord && !options.isValidWord(fixedVerb.toLowerCase())) continue;
    pushIssue(
      `msc-local-gram-tsya-ext-${verbStart}`,
      'spelling',
      verbStart,
      verbStart + origVerb.length,
      origVerb,
      [fixedVerb],
      `После «${m[1].toLowerCase()}» глагол отвечает на вопрос «что делать / что сделать?», нужен мягкий знак: «${fixedVerb}».`
    );
  }

  EXT_FINITE_TSYA_RE.lastIndex = 0;
  while ((m = EXT_FINITE_TSYA_RE.exec(text)) !== null) {
    const origVerb = m[0].slice(-m[2].length - 4);
    const verbStart = m.index + m[0].length - origVerb.length;
    const fixedVerb = matchInitialCase(origVerb, m[2].toLowerCase() + 'тся');
    if (dictionaryReadings(origVerb).some(p => p.tag.POS === 'INFN')) {
      // "Это может мне нравиться", "должно всё получиться".
      const preceding = text.slice(Math.max(0, m.index - 50), m.index);
      if (/(?:мож[а-яё]*|мог[а-яё]*|долж[а-яё]+|хоч[а-яё]+|буд[а-яё]+|как|чтобы|нужно|зачем)(?:\s+[а-яё]+){0,2}\s+$/i.test(preceding)) continue;
    }
    pushIssue(
      `msc-local-gram-itsya-ext-${verbStart}`,
      'spelling',
      verbStart,
      verbStart + origVerb.length,
      origVerb,
      [fixedVerb],
      `Глагол стоит в 3-м лице («что делает / сделает?»), поэтому мягкий знак не нужен: «${fixedVerb}».`
    );
  }

  // 12. Contextual пре-/при- paronyms
  for (let i = 0; i < PRE_PRI_RULES.length; i++) {
    const pr = PRE_PRI_RULES[i];
    pr.regex.lastIndex = 0;
    while ((m = pr.regex.exec(text)) !== null) {
      pushIssue(
        `msc-local-morph-prepri-${i}-${m.index}`,
        'spelling',
        m.index,
        m.index + m[0].length,
        m[0],
        [matchInitialCase(m[0], pr.replacement)],
        pr.explanation
      );
    }
  }

  for (const match of text.matchAll(PARONYM_CANDIDATE)) {
    const verb = match[0];
    const start = match.index!;
    const result = paronymFix(text, start, verb, mask);
    if (result) pushIssue(
      (result.manual ? 'msc-local-paronym-review-' : 'msc-local-morph-context-') + start, 'spelling',
      start, start + verb.length, verb, [result.fixed], result.reason
    );
  }

  // Only split an unknown whole token if *all* dictionary readings of the
  // remainder are verbs, short passive participles (PRTS), or comparatives (COMP: "нелучше" -> "не лучше").
  for (const match of text.matchAll(FUSED_NE)) {
    const [word, remainder] = match;
    const lower = word.toLowerCase();
    const start = match.index!;
    if (lower.startsWith('недо') || isInseparableNeWord(lower) || mask.isMasked(start, start + word.length)) continue;
    if (dictionaryReadings(lower).length || options.isValidWord?.(lower)) continue;
    const readings = dictionaryReadings(remainder);
    if (!readings.length) continue;
    const isVerbOrPrts = readings.every(p => p.tag.POS === 'VERB' || p.tag.POS === 'INFN' || p.tag.POS === 'PRTS');
    const isComp =
      !isVerbOrPrts &&
      readings.some(p => p.tag.POS === 'COMP') &&
      readings.every(p => p.tag.POS === 'COMP' || p.tag.POS === 'PRCL' || p.tag.POS === 'ADVB');
    if (!isVerbOrPrts && !isComp) continue;
    const isParticiple = readings.some(p => p.tag.POS === 'PRTS');
    pushIssue(
      'msc-local-morph-ne-verb-' + start, 'spelling', start, start + word.length, word,
      [matchInitialCase(word, 'не ' + remainder.toLowerCase())],
      isComp
        ? 'Частица «не» со сравнительной степенью пишется раздельно.'
        : isParticiple
          ? 'Частица «не» с краткими причастиями пишется раздельно.'
          : 'Частица «не» с этим глаголом пишется раздельно.'
    );
  }

  return issues;
}
