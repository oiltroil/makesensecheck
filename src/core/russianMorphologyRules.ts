import type { IssueCategory, TextIssue } from '../types';
import type { MaskMatcher } from './textMasking';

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
  { pattern: 'по прежнему', replacements: ['по-прежнему'], category: 'spelling', explanation: 'Наречие «по-прежнему» пишется через дефис.' },
  { pattern: 'по своему', replacements: ['по-своему'], category: 'spelling', explanation: 'Наречие «по-своему» пишется через дефис.' },
  { pattern: 'по настоящему', replacements: ['по-настоящему'], category: 'spelling', explanation: 'Наречие «по-настоящему» пишется через дефис.' },
  { pattern: 'по видимому', replacements: ['по-видимому'], category: 'spelling', explanation: 'Вводное слово «по-видимому» пишется через дефис.' },
  { pattern: 'по немногу', replacements: ['понемногу'], category: 'spelling', explanation: 'Наречие «понемногу» пишется слитно.' },
  { pattern: 'во первых', replacements: ['во-первых'], category: 'spelling', explanation: 'Вводное слово «во-первых» пишется через дефис.' },
  { pattern: 'во вторых', replacements: ['во-вторых'], category: 'spelling', explanation: 'Вводное слово «во-вторых» пишется через дефис.' },
  { pattern: 'в третьих', replacements: ['в-третьих'], category: 'spelling', explanation: 'Вводное слово «в-третьих» пишется через дефис.' },
  { pattern: 'всё таки', replacements: ['всё-таки'], category: 'spelling', explanation: 'Частица «всё-таки» пишется через дефис.' },
  { pattern: 'все таки', replacements: ['всё-таки', 'все-таки'], category: 'spelling', explanation: 'Частица «всё-таки» пишется через дефис.' },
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
  { pattern: 'кто нибудь', replacements: ['кто-нибудь'], category: 'spelling', explanation: 'Суффикс «-нибудь» пишется через дефис: «кто-нибудь».' },
  { pattern: 'что нибудь', replacements: ['что-нибудь'], category: 'spelling', explanation: 'Суффикс «-нибудь» пишется через дефис: «что-нибудь».' },
  { pattern: 'где нибудь', replacements: ['где-нибудь'], category: 'spelling', explanation: 'Суффикс «-нибудь» пишется через дефис: «где-нибудь».' },
  { pattern: 'как нибудь', replacements: ['как-нибудь'], category: 'spelling', explanation: 'Суффикс «-нибудь» пишется через дефис: «как-нибудь».' },
  { pattern: 'когда нибудь', replacements: ['когда-нибудь'], category: 'spelling', explanation: 'Суффикс «-нибудь» пишется через дефис: «когда-нибудь».' },
  { pattern: 'куда нибудь', replacements: ['куда-нибудь'], category: 'spelling', explanation: 'Суффикс «-нибудь» пишется через дефис: «куда-нибудь».' },
  { pattern: 'кто либо', replacements: ['кто-либо'], category: 'spelling', explanation: 'Суффикс «-либо» пишется через дефис: «кто-либо».' },
  { pattern: 'что либо', replacements: ['что-либо'], category: 'spelling', explanation: 'Суффикс «-либо» пишется через дефис: «что-либо».' },
  { pattern: 'где либо', replacements: ['где-либо'], category: 'spelling', explanation: 'Суффикс «-либо» пишется через дефис: «где-либо».' },
  { pattern: 'как либо', replacements: ['как-либо'], category: 'spelling', explanation: 'Суффикс «-либо» пишется через дефис: «как-либо».' },
  { pattern: 'когда либо', replacements: ['когда-либо'], category: 'spelling', explanation: 'Суффикс «-либо» пишется через дефис: «когда-либо».' },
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
const PO_NOVOMU_RE = /(?<![А-Яа-яЁё])по\s+(новому|старому|моему|твоему|нашему|вашему)(?![А-Яа-яЁё])/gi;
const POL_HYPHEN_RE =
  /(?<![А-Яа-яЁё])пол\s+([аеёиоуыэюял][а-яё]{2,}|[А-ЯЁ][а-яё]{2,})(?![А-Яа-яЁё])/g;
const INDEF_TO_RE =
  /(?<![А-Яа-яЁё])(кто|что|где|куда|откуда|почему|зачем|когда|какой|какая|какое|какие)\s+то(?![А-Яа-яЁё])/gi;
const INDEF_NIBUD_RE =
  /(?<![А-Яа-яЁё])(кто|что|где|куда|откуда|когда|как|какой|какая|какое|какие|какого|какому|какую|каким|каком|каких|какими|чей|чья|чь[ёе]|чьи|сколько)\s+(нибудь|либо)(?![А-Яа-яЁё])/gi;

// "далеко не(сложный)", "вовсе не(нужно)" -> separate "не"
const NE_INTENSIFIER_RE =
  /(?<![А-Яа-яЁё])(далеко|вовсе|отнюдь|ничуть|нисколько)\s+не([а-яё]{4,})(?![А-Яа-яЁё])/gi;
// "не(дорогой), а дешёвый" -> separate "не"
const NE_CONTRAST_A_RE =
  /(?<![А-Яа-яЁё])не([а-яё]{4,})(?=,\s+а\s+([а-яё]{2,}))/gi;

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
    regex: /(?<![А-Яа-яЁё])предать(?=\s+(?:значение|значения|форму|вид|уверенности|сил|огласке|смысл))/gi,
    replacement: 'придать',
    explanation: 'В значении «добавить качество или значение» пишется «придать» («придать значение»).',
  },
  {
    regex: /(?<![А-Яа-яЁё])приёмник(?=\s+(?:директора|руководителя|должности|бизнеса|традиций|трона))/gi,
    replacement: 'преемник',
    explanation: 'Продолжатель дела или должности пишется через «е»: «преемник».',
  },
];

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

  let m: RegExpExecArray | null;

  // 1. Curated unambiguous morphology / hyphen / alternation rules
  for (const item of COMPILED_SIMPLE_MORPH) {
    item.regex.lastIndex = 0;
    while ((m = item.regex.exec(text)) !== null) {
      const orig = m[0];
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
    if (/^\s+ни(?![А-Яа-яЁё])/i.test(after)) continue;
    if (CHTO_BY_QUESTION_PREV_RE.test(before)) continue;
    const restOfSentence = text.slice(m.index, text.indexOf('\n', m.index) === -1 ? text.length : text.indexOf('\n', m.index));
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
    const nextWord = after.match(/^\s+([а-яё]+)/i)?.[1]?.toLowerCase() ?? '';
    if (!nextWord) continue;
    // Dative singular nouns/adjectives agreeing with "этому" end in -у/-ю/-ому/-ему
    if (/(?:у|ю|ому|ему)$/.test(nextWord) && !POETOMU_CLAUSE_NEXT_RE.test(after)) continue;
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
      if (!PO_NOVOMU_VERB_NEXT_RE.test(after) && !/^(?:и|а|но|или|в|на|с|к|по|для|что|как|уже|ещё|еще|теперь|сейчас|здесь|тут)$/.test(nextWord)) {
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

  // 8. "кто то / что то / где то / какая то" -> "кто-то / что-то / где-то / какая-то"
  INDEF_TO_RE.lastIndex = 0;
  while ((m = INDEF_TO_RE.exec(text)) !== null) {
    const after = text.slice(m.index + m[0].length);
    // Avoid demonstrative "что то письмо" / "что то же самое"
    if (/^\s+(?:самое|же|дело|письмо|здание|место|время|слово|решение|сообщение|утро|лето|фото|видео|окно|поле|море|дерево)/i.test(after)) {
      continue;
    }
    const fixed = matchInitialCase(m[0], `${m[1].toLowerCase()}-то`);
    pushIssue(
      `msc-local-morph-to-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      `Неопределённая частица «-то» пишется через дефис: «${fixed}».`
    );
  }

  // 8b. Universal indefinite pronouns with "-нибудь / -либо" ("какой нибудь" -> "какой-нибудь")
  INDEF_NIBUD_RE.lastIndex = 0;
  while ((m = INDEF_NIBUD_RE.exec(text)) !== null) {
    const fixed = matchInitialCase(m[0], `${m[1].toLowerCase()}-${m[2].toLowerCase()}`);
    pushIssue(
      `msc-local-morph-nibud-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      `Суффикс «-${m[2].toLowerCase()}» пишется через дефис: «${fixed}».`
    );
  }

  // 9. "далеко несложный" -> "далеко не сложный"
  NE_INTENSIFIER_RE.lastIndex = 0;
  while ((m = NE_INTENSIFIER_RE.exec(text)) !== null) {
    const fullNeWord = `не${m[2].toLowerCase()}`;
    if (isInseparableNeWord(fullNeWord)) continue;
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
    const origVerb = `${m[3]}тся`;
    const fixedVerb = `${m[3]}ться`;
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
    const origVerb = `${m[2]}ться`;
    const verbStart = m.index + m[0].length - origVerb.length;
    const fixedVerb = `${m[2]}тся`;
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

  return issues;
}
