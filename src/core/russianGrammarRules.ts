import type { IssueCategory, TextIssue } from '../types';
import type { MaskMatcher } from './textMasking';
import rawPhraseRules from './data/russianPhraseRules.json';
import { dictionaryReadings, isDemonstrativeTo, nextWordReadings } from './russianMorphAnalyzer';

export interface GrammarPhraseRule {
  pattern: string;
  replacements: string[];
  category: IssueCategory;
  explanation: string;
  valid?: string;
  invalid?: string;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
  return text.slice(Math.max(0, start - 20), Math.min(text.length, end + 20)).trim();
}

export const CONFUSABLE_PHRASE_RULES: GrammarPhraseRule[] =
  rawPhraseRules as GrammarPhraseRule[];

const COMPILED_CONFUSABLES = CONFUSABLE_PHRASE_RULES.map((rule, idx) => ({
  id: idx,
  rule,
  regex: new RegExp(
    `(?<![А-Яа-яЁёA-Za-z0-9-])${escapeRegex(rule.pattern).replace(/ /g, '\\s+')}(?![А-Яа-яЁёA-Za-z0-9-])`,
    'gi'
  ),
}));

// Literal readings must be rejected before the dictionary of fixed phrases
// is allowed to suppress other checks. Limit both windows to the same sentence.
const TEMPORAL_PO = new Set(['по приезду', 'по прилёту', 'по прилету', 'по окончанию', 'по завершению', 'по истечению', 'по возвращению', 'по прибытию', 'по приходу']);
function phraseFitsContext(pattern: string, text: string, start: number, end: number): boolean {
  const left = text.slice(Math.max(0, start - 80), start).split(/[.!?;\n]/).pop()!.toLowerCase();
  const right = text.slice(end, end + 80).split(/[.!?;\n]/, 1)[0].toLowerCase();
  if (TEMPORAL_PO.has(pattern)) {
    // Distinguish an adverbial of time from "меры по завершению работ",
    // "по окончанию слова" and "помощь по возвращению средств".
    if (/^\s+(?:слов[ао]|глагола|фамилии|существительного|прилагательного|средств|денег|долга)(?![а-яё])/.test(right)) return false;
    if (/(?:определ|суд|узна|различ|работ|мер|план|помощ|услуг|инструкц|рекомендац|вопрос|задач|проект|отч[ёе]т|акт|справк|данн|документ|сводк|протокол)[а-яё]*\s+$/.test(left)) return false;
    return true;
  }
  if (pattern === 'ложу') return /(?:^|[^а-яё])я\s+(?:не\s+)?$/.test(left);
  if (pattern === 'за место') {
    return /^\s+[а-яё]+/.test(right) && !/^\s+(?:в|у|на|под|для|за|из|и|с|по)(?![а-яё])/.test(right)
      && !/(?:бор[еёоть]|плат|мест|конкур|претенд)[а-яё]*\s+$/.test(left);
  }
  if (pattern.startsWith('ни ')) {
    return !/(?:^|[^а-яё])ни\s/.test(left + ' ' + right)
      && /(?:^|[^а-яё])не(?:т)?(?![а-яё])/.test(left + ' ' + right);
  }
  if (pattern === 'уделять внимание на') {
    const readings = nextWordReadings(right);
    return !readings.length || readings.some(p => p.tag.CAse === 'accs');
  }
  if (pattern === 'по скольку') return !/^\s+раз(?![а-яё])/.test(right) && !/^[^.!?\n]*\?/.test(text.slice(end, end + 80));
  if (pattern.startsWith('эффектный ')) return !/(?:внешн|визуал|красив|зрелищ|впечатл|сцен|публику)/.test(left + right);
  if (pattern === 'гарантированный срок') return !/^\s+(?:доставки|оплаты|исполнения|возврата)/.test(right);
  return true;
}

// Words before conjunctions where a comma is NOT normally inserted
const NO_COMMA_BEFORE_CONJ_PREV = new Set([
  'и', 'а', 'но', 'или', 'либо', 'не', 'ни', 'же', 'бы', 'ли', 'ведь', 'даже', 'лишь', 'только',
  'именно', 'просто', 'вот', 'для', 'ради', 'вместо', 'из-за', 'оттого', 'потому', 'перед', 'после',
  'прежде', 'при', 'без', 'под', 'над', 'про', 'во', 'на', 'за', 'со', 'ко', 'об', 'обо', 'по',
  'как', 'чем', 'если', 'когда', 'что', 'чтобы', 'хотя',
  'того', 'тем', 'то', 'этого', 'том', 'так', 'уже', 'ещё', 'еще', 'очень', 'всегда', 'никогда',
  'отчасти', 'скорее', 'особенно', 'частично', 'почти', 'вовсе', 'совсем', 'нет', 'разве', 'будь',
  'вроде', 'словно', 'будто', 'более', 'менее',
]);

// High-precision infinitive triggers before -тся -> -ться (allows optional particles like "ли/бы/уже/просто/не")
const INFINITIVE_TSYA_RE =
  /(?<![А-Яа-яЁё])(нужно|надо|можно|нельзя|стоит|хочу|хочешь|хочет|хотим|хотите|хотят|хотел[аои]?|буду|будешь|будет|будем|будете|будут|могу|можешь|может|можем|можете|могут|смогу|сможешь|сможет|сможем|сможете|смогут|должен|должна|должно|должны|пора|прид[ёе]тся|пришлось|удастся|удалось|пытаюсь|пытаешься|пытается|пытаемся|пытаетесь|пытаются|стараюсь|стараешься|старается|стараемся|стараетесь|стараются|собираюсь|собирается|собираемся|собираются|успел[аои]?|начал[аои]?|перестал[аои]?|продолжает|продолжаю|продолжают|готов[аы]?|рад[аы]?|любит|люблю|любят|умеет|умею|умеют|боится|боюсь|боятся)(\s+(?:(?:ли|бы|уже|ещ[ёе]|просто|сразу|быстро|не)\s+){0,2})([а-яё]{3,}(?:и|а|я|е|у|о|ы))тся(?![А-Яа-яЁё])/gi;

// Interrogative / indirect-question infinitives ("к кому обратится", "не знаю, куда деватся")
const INTERROGATIVE_INF_TSYA_RE =
  /(?<![А-Яа-яЁё])(к\s+кому|кому|куда|зачем)(\s+)([а-яё]{4,}(?:и|а|я))тся(?![А-Яа-яЁё])/gi;

// Reverse: explicit 3rd-person singular subject + -иться -> -ится (strictly regular -иться conjugation)
const FINITE_ITSYA_RE =
  /(?<![А-Яа-яЁё])(он|она|оно)(\s+(?:не\s+)?)([а-яё]{2,})иться(?![А-Яа-яЁё])/gi;

// Contextual prepositions & confusables (structural patterns + short literal blacklists)
const V_TECHENII_RE =
  /(?<![А-Яа-яЁё])(в\s+течени)и(?=(?:\s+[А-Яа-яЁё0-9-]+){0,2}\s+(?:секунд|минут|час|дн|сут|недел|месяц|год|лет|квартал|сезон|век|врем|рабоч|календарн))/gi;

const V_PRODOLZHENII_RE =
  /(?<![А-Яа-яЁё])(в\s+продолжени)и(?=(?:\s+[А-Яа-яЁё0-9-]+){0,2}\s+(?:секунд|минут|час|дн|сут|недел|месяц|год|лет|квартал|сезон|век|врем))/gi;

const V_SLEDSTVII_RE =
  /(?<![А-Яа-яЁё])в\s+следствии(?=\s+(?:чего|этого|того|сбоя|ошибки|задержки|поломки|аварии|проблемы|погод|ремонта|обновления)(?![А-Яа-яЁё]))/gi;

const NE_SMOTRYA_RE = /(?<![А-Яа-яЁё])не\s+смотря\s+на(?=\s+[А-Яа-яЁё0-9])/gi;
const LITERAL_LOOK_PREV_RE =
  /(?:ш[ёе]л|шла|шли|ид[ёе]т|иду|сидел[аои]?|ехал[аои]?|переходил[аои]?|ответил[аои]?|говорил[аои]?|писал[аои]?|подписал[аои]?|сказал[аои]?|стоял[аои]?|прош[ёе]л|прошла|прошли|читал[аои]?|бежал[аои]?)\s*,?\s*$/i;
const LITERAL_LOOK_NEXT_RE =
  /^\s+(?:меня|тебя|него|не[ёе]|них|нас|вас|экран|монитор|телефон|дорог[уи]|часы|сторон[уы]|глаза|пол|потолок|окно|небо|лицо|камер[уы]|список|документ|текст|карт[уы]|таблиц[уы]|график|клавиатур[уы]|бумаг[уи]|людей|собеседника)(?![А-Яа-яЁё])/i;

const NA_SCHET_RE = /(?<![А-Яа-яЁё])на\s+сч[ёе]т(?=\s+[А-Яа-яЁё])/gi;
const LITERAL_BANK_PREV_RE =
  /(?:перевест[иь]|перев[ёе]л[аи]?|перевод[а-яё]*|зачисл[а-яё]*|полож[а-яё]*|внест[иь]|внесл[а-яё]*|поступ[а-яё]*|пришл[аио]|прид[уёе]т|спис[а-яё]*|верн[а-яё]*|упа[сл][а-яё]*|оплат[а-яё]*|средств[а-яё]*|деньг[а-яё]*|сумм[а-яё]*|депозит[а-яё]*|баланс[а-яё]*)\s+(?:[а-яё]+\s+){0,2}$/i;
const LITERAL_BANK_NEXT_RE =
  /^\s+(?:банк[а-яё]*|компани[а-яё]*|организаци[а-яё]*|клиент[а-яё]*|получател[а-яё]*|карт[ыу]|вклад[а-яё]*|фирм[а-яё]*|предприяти[а-яё]*|ип|ооо|№|\d+)/i;
const NASCHET_SPEECH_PREV_RE =
  /(?:спрос[а-яё]*|уточн[а-яё]*|напис[а-яё]*|подум[а-яё]*|договор[а-яё]*|сказ[а-яё]*|узна[а-яё]*|реш[а-яё]*|пережив[а-яё]*|сомнев[а-яё]*|поговор[а-яё]*|пообщ[а-яё]*|обсуд[а-яё]*|предупред[а-яё]*|напомн[а-яё]*|вопрос[а-яё]*|ответ[а-яё]*|мысл[а-яё]*|иде[а-яё]*|мнен[а-яё]*|новост[а-яё]*|информац[а-яё]*|замечан[а-яё]*|комментар[а-яё]*|отзыв[а-яё]*|письм[а-яё]*|сообщен[а-яё]*|пожелан[а-яё]*|предложен[а-яё]*|просьб[а-яё]*|жалоб[а-яё]*|учт[а-яё]*|учест[а-яё]*)\s+(?:[а-яё]+\s+){0,2}$/i;
const NASCHET_TOPIC_NEXT_RE =
  /^\s+(?:заказа|доставки|возврата|бонусов|оплаты|встречи|работы|проекта|этого|него|не[ёе]|них|вас|нас|товара|сроков|документов|задачи|договора|скидки|акции|подписки|поездки|отпуска|выходных|переезда|ремонта|билетов|цены|цен|условий|тарифа|релиза|версии|обновления|доступа|созвона|дедлайна|бюджета)(?![А-Яа-яЁё])/i;

const IMET_VVIDU_RE =
  /(?<![А-Яа-яЁё])(име(?:ть|ю|ешь|ет|ем|ете|ют|л[аои]?|й(?:те)?|я))\s+ввиду(?![А-Яа-яЁё])/gi;

const V_ZAKLYUCHENII_RE =
  /(?<![А-Яа-яЁё])(в\s+заключени)и(?=\s+(?:хочу|хотел|отметим|отмечу|скажу|добавлю|стоит)|,)/gi;

// Remove only a redundant word. Keep the inflected part of the phrase intact.
const REDUNDANT_PHRASE_RE =
  /(?<![\p{L}\d_-])(?:(в[ \t\u00a0]+(?:январе|феврале|марте|апреле|мае|июне|июле|августе|сентябре|октябре|ноябре|декабре))[ \t\u00a0]+месяце|(?:(январ[ьяе]|феврал[ьяе]|март[ае]?|апрел[ьяе]|ма[йяе]|июн[ьяе]|июл[ьяе]|август[ае]?|сентябр[ьяе]|октябр[ьяе]|ноябр[ьяе]|декабр[ьяе])[ \t\u00a0]+месяц[ае]?)|(прейскурант(?:а|у|ом|е|ы|ов|ам|ами|ах)?)[ \t\u00a0]+цен|перв(?:ый|ого|ому|ым|ом)[ \t\u00a0]+(дебют(?:а|у|ом|е)?)|(объедин(?:ить|ил[аио]?|им|ите|яют|яет|ять))[ \t\u00a0]+вместе(?!\s+со?(?!\p{L}))|повторно[ \t\u00a0]+(продублир[а-яё]+)|(верн(?:уться|ул(?:ся|ась|ось|ись)|[ёе]тся|утся|ёмся|емся))[ \t\u00a0]+обратно|памятн(?:ый|ого|ому|ым|ом|ые|ых|ыми)[ \t\u00a0]+(сувенир[а-яё]*)|бесплатн(?:ый|ого|ому|ым|ом|ые|ых|ыми)[ \t\u00a0]+(подар(?:ок|к[ауеи]|ков|кам|ками|ках))|свободн(?:ая|ой|ую|ые|ых|ыми)[ \t\u00a0]+(ваканси[яиюейямх]+)|неожиданн(?:ый|ого|ому|ым|ом|ые|ых|ыми)[ \t\u00a0]+(сюрприз[а-яё]*)|(экспорт(?:а|у|ом|е)?)[ \t\u00a0]+за[ \t\u00a0]+границу|(?:личн(?:ая|ой|ую)|сво(?:я|ей|ю))[ \t\u00a0]+(автобиографи[яиюей]+)|внутренн(?:ий|его|ему|им|ем|ие|их|ими)[ \t\u00a0]+(интерьер[а-яё]*)|совместн(?:ое|ого|ому|ым|ом)[ \t\u00a0]+(сотрудничеств[аоуе]?))(?![\p{L}\d_-])/giu;

const ODET_CLOTHES_RE =
  /(?<![\p{L}\p{N}_-])(оде(?:ть|л[аои]?|ну|нешь|нет|нем|нете|нут|нь(?:те)?|вать|вай(?:те)?|ваю|ваешь|вает|ваем|ваете|вают|вал[аои]?))[ \t\u00a0]+(?:на[ \t]+себя[ \t]+)?((?:[а-яё-]+[ \t\u00a0]+){0,2}?)(куртку|пальто|шапку|обувь|платье|рубашку|футболку|свитер|джинсы|брюки|костюм|перчатки|очки|маску|наушники|гарнитуру|чехол|кроссовки|туфли|ботинки|носки|кофту|пиджак|худи|свитшот|кепку|шляпу|шарф|юбку|плащ|шубу|сапоги|каску|ремень|кольцо|браслет|часы|жилет|пуховик|тапочки|варежки|шорты|шлем|галстук|сандалии|бельё|белье|одежду)(?![\p{L}\p{N}_-])/giu;

// Conjugated government errors: "оплатил(и/им/ит) за ..." and "игра(ет/ют/л) [adj] значение"
const OPLATIT_ZA_RE =
  /(?<![А-Яа-яЁё])(оплат(?:ить|ил[аои]?|им|ит|ите|ишь|ят))\s+за(?=\s+[А-Яа-яЁё])/gi;

const IGRAT_ZNACHENIE_RE =
  /(?<![А-Яа-яЁё])(игра(?:ть|ю|ешь|ет|ем|ете|ют|л[аои]?))(\s+(?:[а-яё]+\s+)?значени[еяю])/gi;

// High-precision offline Russian commas
const VERB_CHTO_COMMA_RE =
  /(?<![А-Яа-яЁё])(сказал[аои]?|скажу|говорит|говорю|говорим|думаю|думает|думаем|думал[аои]?|знаю|знает|знаем|знал[аои]?|вижу|видит|видим|видел[аои]?|понимаю|понимает|понимаем|понял[аои]?|считаю|считает|считаем|надеюсь|надеется|надеемся|уверен[аы]?|написал[аои]?|сообщил[аои]?|уточнил[аои]?|проверил[аои]?|оказалось|оказывается|выяснилось|выясняется|получилось|получается|кажется|казалось|жаль|хорошо|важно|рад[аы]?|извини|извините|прости|простите|обещал[аои]?|предупредил[аои]?|подтвердил[аои]?|заметил[аои]?|объяснил[аои]?|ответил[аои]?)\s+(что)(?![А-Яа-яЁё-])/gi;

// "так <adverb> что" without comma ("так увлечённо что" -> "увлечённо, что")
const TAK_ADV_CHTO_RE =
  /(?<![А-Яа-яЁё])так\s+([а-яё]{4,}(?:но|ко|го|ло|ро|то|во|жо|чо|шо|що))\s+(что)(?![А-Яа-яЁё-])/gi;

const CONJ_COMMA_RE =
  /(?<![А-Яа-яЁё])([а-яё]{2,})\s+(но|однако|зато|потому\s+что|поскольку|чтобы|хотя|а\s+также)(?![А-Яа-яЁё-])/gi;

const CONJ_A_COMMA_RE =
  /(?<![А-Яа-яЁё])([а-яё]{3,})\s+(а)(?=\s+(?:потом|затем|после|теперь|сейчас|дальше|уже|ещ[ёе]|по\s|в\s|на\s|у\s|к\s|с\s|до\s|от\s|не\s|мы|вы|я|он|она|они|оно|вс[ёе]|кажд[а-яё]+|инструкц[а-яё]+|курьер[а-яё]*|менеджер[а-яё]*|клиент[а-яё]*)(?![А-Яа-яЁё]))/gi;

const INTRO_START_RE =
  /(?:^|(?<=[.!?]\s+)|(?<=\n))(К\s+сожалению|К\s+счастью|Во-первых|Во-вторых|В-третьих|Кроме\s+того|Более\s+того|Между\s+прочим|По-моему|По-видимому|К\s+примеру|Кстати|Следовательно|Таким\s+образом|С\s+одной\s+стороны|С\s+другой\s+стороны)\s+([а-яё]{2,})/g;

const INTRO_MID_RE =
  /(?<![А-Яа-яЁё])([А-Яа-яЁё]{2,})\s+(к\s+сожалению|к\s+счастью|во-первых|во-вторых|в-третьих|между\s+прочим|по-моему|по-видимому|к\s+примеру|кстати)\s+([а-яё]{2,})/gi;

// Greeting without comma before next lowercase word ("Привет как дела" -> "Привет, как дела")
const GREETING_COMMA_RE =
  /(?:^|(?<=[.!?\n]\s*))(привет|здравствуй|здравствуйте|добрый\s+день|доброе\s+утро|добрый\s+вечер)\s+([а-яё]{2,})/gi;

// Lowercase sentence start directly after . / ! / ? ("...лет. люблю играть" -> "...лет. Люблю играть")
const SENTENCE_LOWERCASE_RE =
  /([А-Яа-яЁё]{3,})([.!?])[ \t]+([а-яё][а-яё]{2,})/g;

const NON_SENTENCE_END_ABBR = new Set([
  'руб', 'тыс', 'млн', 'млрд', 'стр', 'рис', 'табл', 'тел', 'факс', 'дом', 'корп', 'кв', 'оф',
  'обл', 'гор', 'пос', 'дер', 'им', 'проф', 'акад', 'доц', 'ред', 'изд', 'прим', 'см', 'ср', 'напр',
  'мин', 'сек', 'чел', 'коп', 'экз', 'зам', 'зав', 'нач', 'ген', 'исп', 'подр', 'отд', 'каб',
  'лит', 'рус', 'англ', 'нем', 'фр', 'лат', 'греч', 'сокр', 'букв', 'перен', 'разг', 'устар',
  'спец', 'биол', 'хим', 'физ', 'мат', 'тех', 'экон', 'юр', 'мед', 'полит', 'ист', 'геогр',
  'авт', 'сост', 'пер', 'вып', 'разд', 'прил', 'доп', 'испр', 'перераб', 'изм', 'утв', 'действ',
  'наст', 'прош', 'буд', 'год', 'час', 'сут', 'нед', 'мес',
]);

// Previous words where "к счастью", "кстати", or "по-моему" are literal adverbs/nouns, NOT parenthetical
const LITERAL_K_SCHASTYU_PREV = new Set([
  'путь', 'дорога', 'дорогу', 'шаг', 'ключ', 'стремление', 'привык', 'привыкла', 'привыкли',
  'ближе', 'ведёт', 'ведет', 'приведёт', 'приведет', 'приводит', 'стремится', 'стремиться',
  'отношение', 'отношения', 'тяга', 'тянуться', 'примешалась', 'добавилась',
]);
const LITERAL_KSTATI_PREV = new Set([
  'нельзя', 'очень', 'весьма', 'пришлось', 'пришёлся', 'пришелся', 'пришлась', 'пришлись',
  'приходится', 'был', 'была', 'было', 'были', 'будет', 'будут', 'оказался', 'оказалась',
  'оказалось', 'оказались', 'совсем', 'вполне', 'весьма',
]);
const LITERAL_POMOEMU_PREV = new Set([
  'вышло', 'выходит', 'выйдет', 'получилось', 'получается', 'получится', 'будет', 'стало',
  'сделай', 'сделайте', 'сделаем', 'сделал', 'сделала', 'сделали', 'поступи', 'поступили',
  'решили', 'выбрали', 'живи', 'живут', 'живёт', 'живет',
]);

// Common Russian first names after "зовут/завут/имя" written in lowercase ("зовут соня" -> "Соня")
// Also shared with vocative punctuation rules.
export const COMMON_RU_NAMES_SET = new Set([
  'соня', 'софья', 'софия', 'аня', 'анна', 'маша', 'мария', 'саша', 'александр', 'александра',
  'дима', 'дмитрий', 'катя', 'екатерина', 'оля', 'ольга', 'лена', 'елена', 'наташа', 'наталья',
  'наталия', 'иван', 'ваня', 'сергей', 'серёжа', 'сережа', 'максим', 'макс', 'артём', 'артем',
  'никита', 'данил', 'даниил', 'даня', 'миша', 'михаил', 'андрей', 'алексей', 'лёша', 'леша',
  'павел', 'паша', 'роман', 'рома', 'денис', 'антон', 'влад', 'владислав', 'владимир', 'вова',
  'егор', 'илья', 'кирилл', 'матвей', 'тимофей', 'полина', 'даша', 'дарья', 'вика', 'виктория',
  'ксюша', 'ксения', 'лиза', 'елизавета', 'алина', 'алиса', 'юля', 'юлия', 'таня', 'татьяна',
  'света', 'светлана', 'ира', 'ирина', 'настя', 'анастасия', 'лера', 'валерия', 'валерий',
  'вероника', 'кристина', 'марина', 'оксана', 'евгения', 'евгений', 'женя', 'милана', 'ева',
  'варвара', 'варя', 'ульяна', 'диана', 'олег', 'игорь', 'виктор', 'николай', 'коля', 'юрий',
  'юра', 'борис', 'глеб', 'степан', 'стёпа', 'фёдор', 'федор', 'константин', 'костя', 'стас',
  'станислав', 'ярослав', 'руслан', 'тимур', 'артур', 'георгий', 'гоша', 'марк', 'лев',
  'маргарита', 'рита', 'галина', 'галя', 'людмила', 'люда', 'вера', 'надежда', 'надя', 'любовь',
  'люба', 'карина', 'яна', 'алла', 'инна', 'элина', 'арина', 'кира', 'майя', 'таисия',
  'василий', 'вася', 'пётр', 'петр', 'петя', 'вадим', 'вячеслав', 'григорий', 'гриша', 'виталий',
  'геннадий', 'гена', 'анатолий', 'толя', 'богдан', 'давид', 'эдуард', 'филипп', 'семён', 'семен',
  'захар', 'арсений', 'сеня', 'нина', 'лариса', 'тамара', 'лидия', 'лида', 'зоя', 'жанна',
  'мэри', 'джон', 'майкл', 'алекс', 'том', 'анна-мария',
]);

const NAME_AFTER_ZOVUT_RE =
  /(?<![А-Яа-яЁё])(?:з[оа]вут|имя)\s+([а-яё]{3,14})(?![А-Яа-яЁё])/gi;

export interface OfflineGrammarOptions {
  enableSpelling: boolean;
  enablePunctuation: boolean;
  enableLogic: boolean;
  enableStyle: boolean;
  isValidWord?: (word: string) => boolean;
}

/**
 * Runs deterministic, high-precision offline Russian grammar, confusable, and comma checks
 * (0 ms, 0 API tokens). Designed to complement Hunspell without false positives.
 */
export function runRussianGrammarCheck(
  text: string,
  mask: MaskMatcher,
  options: OfflineGrammarOptions
): TextIssue[] {
  if (!text || text.length < 4 || !/[А-Яа-яЁё]/.test(text)) return [];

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
    if (category === 'style' && !options.enableStyle) return;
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

  // Context matters: «привести в соответствие с» is correct, as is
  // «вмешаться в следствие». Don't replace those phrases unconditionally.
  if (options.enableSpelling) {
    for (const m of text.matchAll(/(?<![\p{L}\d_-])(в[ \t]+соответствие[ \t]+с|в[ \t]+следствие|на[ \t]+столько)(?![\p{L}\d_-])/giu)) {
      const prefix = text.slice(Math.max(0, m.index - 65), m.index);
      const tail = text.slice(m.index + m[0].length, m.index + m[0].length + 60);
      let replacement: string;
      if (/соответствие/i.test(m[0])) {
        if (/(?:приве|приво|привё)[а-яё]*(?:[ \t]+[а-яё]+){0,5}[ \t]+$/i.test(prefix)) continue;
        if (!/(?:^|[.!?]\s*|(?:нужно|следует|надо|действ[а-яё]*|работа[а-яё]*|выполн[а-яё]*)[ \t]+)$/i.test(prefix)) continue;
        replacement = 'в соответствии с';
      } else if (/следствие/i.test(m[0])) {
        if (!/^[ \t]+(?:засухи|аварии|ошибки|дождя|урагана|наводнения|поломки|сбоя|болезни|задержки|отмены|ремонта)(?![а-яё])/i.test(tail)) continue;
        replacement = 'вследствие';
      } else {
        if (!/^[ \t]+[а-яё]+,[ \t]+что(?![а-яё])/i.test(tail) ||
            !nextWordReadings(tail).some(p => ['ADJS', 'ADVB', 'PRED'].includes(p.tag.POS ?? ''))) continue;
        replacement = 'настолько';
      }
      pushIssue('msc-local-gram-context-' + m.index, 'spelling', m.index, m.index + m[0].length,
        m[0], [matchInitialCase(m[0], replacement)], 'В этом значении пишется «' + replacement + '».');
    }
    for (const m of text.matchAll(/(?<![\p{L}\d_-])(?:нет[ \t]+возможности|есть[ \t]+возможность|нужно|необходимо|хочу|можно|просим)[ \t]+([а-яё]{3,}ит)(?![\p{L}\d_-])/giu)) {
      const verb = m[1].toLowerCase();
      const readings = dictionaryReadings(verb).filter(p => p.tag.POS === 'VERB' && p.tag.PErs === '3per');
      if (!readings.length || !dictionaryReadings(verb + 'ь').some(p =>
        p.tag.POS === 'INFN' && readings.some(v => v.normalize().word === p.word))) continue;
      const end = m.index + m[0].length;
      pushIssue('msc-local-gram-inf-' + end, 'spelling', end - verb.length, end, m[1],
        [matchInitialCase(m[1], verb + 'ь')], 'Здесь нужна неопределённая форма глагола с мягким знаком.');
    }
    for (const m of text.matchAll(/(?<![\p{L}\d_-])(?:чей|чь(?:я|[её]|и|его|ему|ей|ю|им|[её]м|их|ими))(то|либо|нибудь)(?![\p{L}\d_-])/giu)) {
      const stem = m[0].slice(0, -m[1].length);
      pushIssue('msc-local-morph-pronoun-' + m.index, 'spelling', m.index, m.index + m[0].length,
        m[0], [stem + '-' + m[1]], 'Неопределённое местоимение с этой частицей пишется через дефис.');
    }
    for (const m of text.matchAll(/(?<![\p{L}\d_-])(что-бы|то-же|так-же)(?![\p{L}\d_-])/giu)) {
      const lower = m[1].toLowerCase();
      const start = m.index;
      const end = start + m[0].length;
      const tail = text.slice(end, end + 60);
      const prefix = text.slice(Math.max(0, start - 40), start);
      let reps: string[];
      let explanation: string;
      if (lower === 'что-бы') {
        const isParticle =
          /^[ \t]+(?:ни|то[ \t]+ни)(?![а-яё])/i.test(tail) ||
          ((start === 0 || /[.!?\n][ \t]*$/.test(prefix)) && /^[^.!?\n]{1,60}\?/.test(tail));
        reps = isParticle ? ['что бы'] : ['чтобы'];
        explanation = isParticle
          ? '«Что бы» с частицей «бы» пишется раздельно, без дефиса.'
          : 'Союз «чтобы» пишется слитно, без дефиса.';
      } else if (lower === 'то-же') {
        const isSeparated =
          /^[ \t]+(?:самое|самая|самые|время|место|дело|решение|что)(?![а-яё])/i.test(tail) ||
          /^[ \t]*,[ \t]*что(?![а-яё])/i.test(tail) ||
          /(?:^|[\s,;(])в[ \t]+$/i.test(prefix);
        reps = isSeparated ? ['то же'] : ['тоже', 'то же'];
        explanation = isSeparated
          ? 'В этом сочетании «то же» пишется раздельно, без дефиса.'
          : 'Дефисное написание «то-же» ошибочно: выберите «тоже» или «то же».';
      } else {
        const isSeparated =
          /^[ \t]+как(?![а-яё])/i.test(tail) ||
          /^[ \t]+[а-яё]+[ \t]*,[ \t]*как(?![а-яё])/i.test(tail);
        reps = isSeparated ? ['так же'] : ['также', 'так же'];
        explanation = isSeparated
          ? 'Перед сравнением с «как» пишется раздельно «так же», без дефиса.'
          : 'Дефисное написание «так-же» ошибочно: выберите «также» или «так же».';
      }
      pushIssue(
        `msc-local-gram-hyphen-${start}`,
        'spelling',
        start,
        end,
        m[0],
        reps.map((r) => matchInitialCase(m[0], r)),
        explanation
      );
    }
  }

  // 1. -тся / -ться after unambiguous infinitive triggers
  if (options.enableSpelling) {
    INFINITIVE_TSYA_RE.lastIndex = 0;
    while ((m = INFINITIVE_TSYA_RE.exec(text)) !== null) {
      const stem = m[3].toLowerCase();
      // Russian infinitives NEVER end in vowel + "еться" (e.g. "открываеться" is impossible)
      if (/[аяуеиоы]е$/.test(stem)) continue;
      const verbStart = m.index + m[1].length + m[2].length;
      const origVerb = text.slice(verbStart, m.index + m[0].length);
      const verbEnd = verbStart + origVerb.length;
      const fixedVerb = matchInitialCase(origVerb, stem + 'ться');
      // Guard against non-existent infinitives via Hunspell dictionary when available
      if (options.isValidWord && !options.isValidWord(fixedVerb.toLowerCase())) continue;
      pushIssue(
        `msc-local-gram-tsya-${verbStart}`,
        'spelling',
        verbStart,
        verbEnd,
        origVerb,
        [fixedVerb],
        `После «${m[1].toLowerCase()}» глагол отвечает на вопрос «что делать / что сделать?», поэтому нужен мягкий знак: «${fixedVerb}».`
      );
    }

    INTERROGATIVE_INF_TSYA_RE.lastIndex = 0;
    while ((m = INTERROGATIVE_INF_TSYA_RE.exec(text)) !== null) {
      const stem = m[3].toLowerCase();
      if (/[аяуеиоы]е$/.test(stem)) continue;
      const verbStart = m.index + m[1].length + m[2].length;
      const origVerb = text.slice(verbStart, m.index + m[0].length);
      // "Кому нравится музыка?", "Куда торопится поезд?" are finite clauses.
      // A valid finite form is ambiguous even if an infinitive is also possible.
      const requestForAdvice = /^к\s+кому$/i.test(m[1]) &&
        /(?:^|[\s.!?])(?:подскажите|скажите|посоветуйте|уточните|объясните)[ \t]*,[ \t]*$/i.test(
          text.slice(Math.max(0, m.index - 48), m.index)
        ) && /^[ \t]*(?:[.!?…]|$)/.test(text.slice(verbStart + origVerb.length));
      if (!requestForAdvice && dictionaryReadings(origVerb).some(p => p.tag.POS === 'VERB')) continue;
      const verbEnd = verbStart + origVerb.length;
      const fixedVerb = matchInitialCase(origVerb, stem + 'ться');
      if (options.isValidWord && !options.isValidWord(fixedVerb.toLowerCase())) continue;
      pushIssue(
        `msc-local-gram-int-tsya-${verbStart}`,
        'spelling',
        verbStart,
        verbEnd,
        origVerb,
        [fixedVerb],
        `В конструкции «${m[1].toLowerCase()} ${fixedVerb}» глагол стоит в неопределённой форме («что делать / что сделать?»), поэтому нужен мягкий знак.`
      );
    }

    FINITE_ITSYA_RE.lastIndex = 0;
    while ((m = FINITE_ITSYA_RE.exec(text)) !== null) {
      if (/^\s+(?:хочет|будет|может|долж[а-яё]+|собирается|решил[ао]?|начал[ао]?|умеет|любит)(?![а-яё])/i.test(text.slice(m.index + m[0].length))) continue;
      const verbStart = m.index + m[1].length + m[2].length;
      const origVerb = text.slice(verbStart, m.index + m[0].length);
      const verbEnd = verbStart + origVerb.length;
      const fixedVerb = matchInitialCase(origVerb, m[3].toLowerCase() + 'ится');
      if (dictionaryReadings(origVerb).length && !dictionaryReadings(fixedVerb).some(p => p.tag.POS === 'VERB')) continue;
      pushIssue(
        `msc-local-gram-itsya-${verbStart}`,
        'spelling',
        verbStart,
        verbEnd,
        origVerb,
        [fixedVerb],
        `После «${m[1].toLowerCase()}» глагол отвечает на вопрос «что делает?», поэтому мягкий знак не нужен: «${fixedVerb}».`
      );
    }
  }

  // 2. Contextual confusables & prepositions
  V_TECHENII_RE.lastIndex = 0;
  while ((m = V_TECHENII_RE.exec(text)) !== null) {
    if (nextWordReadings(text.slice(m.index + m[0].length)).some(p => p.tag.POS === 'NOUN' && !/^(?:секунд|минут|час|дн|сут|недел|месяц|год|лет|квартал|сезон|век|врем)/i.test(p.word))) continue;
    pushIssue(
      `msc-local-gram-tech-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}е`],
      'В значении промежутка времени предлог пишется с буквой «е» на конце: «в течение».'
    );
  }

  V_PRODOLZHENII_RE.lastIndex = 0;
  while ((m = V_PRODOLZHENII_RE.exec(text)) !== null) {
    pushIssue(
      `msc-local-gram-prod-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}е`],
      'В значении промежутка времени предлог пишется с буквой «е» на конце: «в продолжение».'
    );
  }

  V_SLEDSTVII_RE.lastIndex = 0;
  while ((m = V_SLEDSTVII_RE.exec(text)) !== null) {
    pushIssue(
      `msc-local-gram-sled-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [matchInitialCase(m[0], 'вследствие')],
      'Причинный предлог пишется слитно и с буквой «е» на конце: «вследствие».'
    );
  }

  NE_SMOTRYA_RE.lastIndex = 0;
  while ((m = NE_SMOTRYA_RE.exec(text)) !== null) {
    const before = text.slice(Math.max(0, m.index - 28), m.index);
    const after = text.slice(m.index + m[0].length);
    if (LITERAL_LOOK_PREV_RE.test(before) || LITERAL_LOOK_NEXT_RE.test(after)) continue;
    pushIssue(
      `msc-local-gram-nesm-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [matchInitialCase(m[0], 'несмотря на')],
      'Предлог со значением уступки пишется слитно: «несмотря на».'
    );
  }

  NA_SCHET_RE.lastIndex = 0;
  while ((m = NA_SCHET_RE.exec(text)) !== null) {
    const before = text.slice(Math.max(0, m.index - 35), m.index);
    const after = text.slice(m.index + m[0].length);
    if (LITERAL_BANK_PREV_RE.test(before) || LITERAL_BANK_NEXT_RE.test(after)) continue;
    if (!NASCHET_SPEECH_PREV_RE.test(before) && !NASCHET_TOPIC_NEXT_RE.test(after)) continue;
    pushIssue(
      `msc-local-gram-naschet-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [matchInitialCase(m[0], 'насчёт')],
      'Предлог в значении «по поводу, относительно» пишется слитно: «насчёт».'
    );
  }

  IMET_VVIDU_RE.lastIndex = 0;
  while ((m = IMET_VVIDU_RE.exec(text)) !== null) {
    pushIssue(
      `msc-local-gram-vvidu-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]} в виду`],
      'В устойчивом сочетании «иметь в виду» слова пишутся раздельно.'
    );
  }

  // Causal preposition "в виду <gent>" -> "ввиду" (never after "иметь/имею/...")
  for (const vm of text.matchAll(/(?<![А-Яа-яЁё])(в[ \t]+виду)(?=[ \t]+[а-яё]{4,})/giu)) {
    const pos = vm.index!;
    const left = text.slice(Math.max(0, pos - 24), pos).toLowerCase();
    if (/(?:име(?:ть|ю|ешь|ет|ем|ете|ют|л[аои]?|й(?:те)?|я)|держать|держим|оставаться|виднеться)\s*$/.test(left)) {
      continue;
    }
    const rightWord = text.slice(pos + vm[0].length).trim().split(/[^А-Яа-яЁё-]/, 1)[0]?.toLowerCase() ?? '';
    if (!rightWord || /^(?:на|в|у|из|от|к|с|о|об|по|за|под|над|перед|после|что|как|когда|если)$/.test(rightWord)) {
      continue;
    }
    const rightReadings = dictionaryReadings(rightWord);
    if (rightReadings.length && !rightReadings.some((p) => p.tag.CAse === 'gent')) continue;
    pushIssue(
      `msc-local-gram-vvidu-prep-${pos}`,
      'spelling',
      pos,
      pos + vm[0].length,
      vm[0],
      [matchInitialCase(vm[0], 'ввиду')],
      'Предлог в значении «по причине, из-за» пишется слитно: «ввиду».'
    );
  }

  V_ZAKLYUCHENII_RE.lastIndex = 0;
  while ((m = V_ZAKLYUCHENII_RE.exec(text)) !== null) {
    if (text[m.index + m[0].length] === ',') continue;
    pushIssue(
      `msc-local-gram-zakl-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [`${m[1]}е`],
      'В значении «подводя итог» пишется «в заключение» с буквой «е» на конце.'
    );
  }

  // Homographs and paronyms need a lexical frame. These proposals
  // are intentionally manual: a subscription can also be unavailable.
  const offer = (m: RegExpMatchArray, category: IssueCategory, fix: string, reason: string) => {
    const start = m.index! + m[0].lastIndexOf(m[1]);
    if (mask.isMasked(m.index!, m.index! + m[0].length)) return;
    pushIssue('msc-local-usage-' + start, category, start, start + m[1].length, m[1],
      [matchInitialCase(m[1], fix)], reason);
  };
  if (options.enableLogic) {
    for (const m of text.matchAll(/(?<![а-яё])(?:вызываемый(?:[ \t]+вами)?|телефонный|вызванный|номер(?:[ \t]+телефона)?|личный[ \t]+кабинет)[ \t]+(абонемент(?:а|у|ом|е)?)(?![а-яё])/giu)) {
      offer(m, 'logic', m[1].toLowerCase().replace(/^абонемент/, 'абонент'), 'Абонент — пользователь услуги связи. Абонемент даёт право посещения (бассейна, театра, зала).');
    }
    for (const m of text.matchAll(/(?<![а-яё])(абонент(?:а|у|ом|е)?)[ \t]+(?:в[ \t]+(?:тренаж[ёе]рн|спорт|фитнес|бассейн|театр|музей|клуб|зал|йог)|на[ \t]+(?:посещени|заняти|полгода|месяц|год))(?![а-яё])/giu)) {
      offer(m, 'logic', m[1].toLowerCase().replace(/^абонент/, 'абонемент'), 'Документ на посещение зала, бассейна или театра называется «абонемент».');
    }
    for (const m of text.matchAll(/(?<![а-яё])(?:дошл[аои]?|дойти|дошёл|дошел|дойдя|доставлено|доставить|вручени[еяю]|доставк[аиуе])[ \t]+(?:(?:документов|писем|посылок|грузов|заказов)[ \t]+)?(?:до[ \t]+)?(адресант(?:а|у|ам|ов))(?![а-яё])/giu)) {
      offer(m, 'logic', m[1].toLowerCase().replace(/^адресант/, 'адресат'), 'Адресат получает письмо или посылку, адресант его отправляет. Проверьте, о ком идёт речь.');
    }
    for (const m of text.matchAll(/(?<![а-яё])(вздохнул[аои]?|вздыхал[аои]?|вздохнуть|вздыхать)[ \t]+(?:свежий[ \t]+)?(?:воздух|аромат|запах|дым)(?![а-яё])/giu)) {
      offer(m, 'logic', m[1].toLowerCase().replace(/^вз/, 'в'), 'Воздух или аромат вдыхают. Вздохнуть можно, например, с облегчением.');
    }
    for (const m of text.matchAll(/(?<![а-яё])(впечатлительн(?:ый|ые|ая|ое|ого|ому|ым|ом))[ \t]+(?:результат[а-яё]*|успех[а-яё]*|рост|сумм[ауы]|числ[оа]|достижени[ея]|эффект|вид|масштаб)(?![а-яё])/giu)) {
      const end = m[1].toLowerCase().slice(13);
      const map: Record<string, string> = { ый: 'ий', ые: 'ие', ая: 'ая', ое: 'ее', ого: 'его', ому: 'ему', ым: 'им', ом: 'ем' };
      offer(m, 'logic', 'впечатляющ' + (map[end] ?? 'ий'), 'Впечатлительный человек восприимчив к впечатлениям. Здесь речь о том, что производит впечатление.');
    }
    for (const m of text.matchAll(/(?<![а-яё])(искусн(?:ый|ого|ые|ых|ыми|ым))[ \t]+спутник[а-яё]*[ \t]+(?:земли|луны|планеты|марса)(?![а-яё])/giu)) {
      offer(m, 'logic', m[1].toLowerCase().replace(/^искусн/, 'искусственн'), 'Созданный человеком спутник называют искусственным.');
    }
    for (const m of text.matchAll(/(?<![а-яё])(?:поставить|электронн(?:ая|ой|ую)|цифров(?:ая|ой|ую)|ваша|личная|живая|подлинная)[ \t]+(роспис(?:ь|и|ью))(?![а-яё])/giu)) {
      offer(m, 'logic', m[1].toLowerCase().replace(/^роспис/, 'подпис'), 'На документах ставят «подпись». «Роспись» — это настенная живопись или распределение по пунктам.');
    }
    for (const m of text.matchAll(/(?<![а-яё])(гарантированн(?:ое|ого|ому|ым|ом|ые|ых))[ \t]+письм[аоуе](?![а-яё])/giu)) {
      offer(m, 'logic', m[1].toLowerCase().replace(/^гарантированн/, 'гарантийн'), 'Официальное обязательство компании называется «гарантийное письмо».');
    }
    for (const m of text.matchAll(/(?<![а-яё])(эффектн(?:ого|ому|ым|ом|ая|ой|ую|ое|ые|ых|ыми))[ \t]+(?:инструмент[а-яё]*|способ[а-яё]*|метод[а-яё]*|подход[а-яё]*|мер[ауы]|решени[еяй])(?![а-яё])/giu)) {
      offer(m, 'logic', m[1].toLowerCase().replace(/^эффектн/, 'эффективн'), '«Эффективный» означает дающий результат, а «эффектный» — производящий внешнее впечатление.');
    }
    for (const m of text.matchAll(/(?<![а-яё])(экономичн(?:ый|ого|ому|ым|ом|ая|ой|ую|ое|ые|ых))[ \t]+(?:прогноз[а-яё]*|кризис[а-яё]*|рост[а-яё]*|анализ[а-яё]*|развити[ея]|показател[а-яё]*|эффект[а-яё]*|политик[аиу])(?![а-яё])/giu)) {
      const end = m[1].toLowerCase().slice(9);
      const map: Record<string, string> = { ый: 'ий', ого: 'ого', ому: 'ому', ым: 'им', ом: 'ом', ая: 'ая', ой: 'ой', ую: 'ую', ое: 'ое', ые: 'ие', ых: 'их' };
      offer(m, 'logic', 'экономическ' + (map[end] ?? 'ий'), 'Относящийся к экономике — «экономический», а бережливый в расходах — «экономичный».');
    }
    for (const m of text.matchAll(/(?<![а-яё])(экономическ(?:ий|ого|ому|им|ом|ая|ой|ую|ое|ие|их|ими))[ \t]+(?:фургон[а-яё]*|автомобил[а-яё]*|двигател[а-яё]*|мотор[а-яё]*|режим[а-яё]*|расход[а-яё]*|кот[ёе]л|лампочк[аиу]|вариант[а-яё]*)(?![а-яё])/giu)) {
      const end = m[1].toLowerCase().slice(11);
      const map: Record<string, string> = { ий: 'ый', ого: 'ого', ому: 'ому', им: 'ым', ом: 'ом', ая: 'ая', ой: 'ой', ую: 'ую', ое: 'ое', ие: 'ые', их: 'ых', ими: 'ыми' };
      offer(m, 'logic', 'экономичн' + (map[end] ?? 'ый'), 'Выгодный по расходу топлива или ресурсов — «экономичный», а не «экономический».');
    }
    for (const m of text.matchAll(/(?<![а-яё])(дефективн(?:ый|ого|ому|ым|ом|ая|ой|ую|ое|ые|ых|ыми))[ \t]+(?:плат[а-яё]*|детал[а-яё]*|товар[а-яё]*|издели[а-яё]*|парти[яию]|блок[а-яё]*|кабел[а-яё]*|экран[а-яё]*|экземпляр[а-яё]*)(?![а-яё])/giu)) {
      offer(m, 'logic', m[1].toLowerCase().replace(/^дефективн/, 'дефектн'), 'О бракованном изделии говорят «дефектный», а не «дефективный».');
    }
    for (const m of text.matchAll(/(?<![а-яё])(наде(?:ть|л[аои]?|ну|нешь|нет|нем|нете|нут|нь(?:те)?|вать|ваю|вает))[ \t]+(?:реб[ёе]нка|малыша|сына|доч[ьк][а-яё]*|детей|младенца|внука|внучку)(?![а-яё])/giu)) {
      offer(m, 'logic', m[1].toLowerCase().replace(/^на/, 'о'), 'Одевают кого-то («одеть малыша»), а надевают что-то на себя или предмет.');
    }
    for (const m of text.matchAll(/(?<![а-яё])(?:сентябр[ьяе]|октябр[ьяе]|ноябр[ьяе]|апрел[ьяе]|осень|весна|лето|погода|сезон|месяц|день|вечер)[^.!?\n]{0,36}(дождев(?:ой|ым|ого|ому|ом|ая|ое|ые|ых))(?![а-яё])/giu)) {
      const end = m[1].toLowerCase().slice(6);
      const map: Record<string, string> = { ой: 'ый', ым: 'ым', ого: 'ого', ому: 'ому', ом: 'ом', ая: 'ая', ое: 'ое', ые: 'ые', ых: 'ых' };
      offer(m, 'logic', 'дождлив' + (map[end] ?? 'ый'), 'О погоде или сезоне с частыми дождями говорят «дождливый», а «дождевой» относится к воде или червю.');
    }
    for (const m of text.matchAll(/(?<![а-яё])(?:обед|ужин|завтрак|суп|борщ|гуляш|пирог|блюдо|салат|перекус)[^.!?\n]{0,36}(сыт(?:ый|ым|ого|ому|ом|ая|ое|ые|ых))(?![а-яё])/giu)) {
      offer(m, 'logic', m[1].toLowerCase().replace(/^сыт/, 'сытн'), 'О питательной еде говорят «сытный», а «сытый» — о человеке, который поел.');
    }
    for (const m of text.matchAll(/(?<![а-яё])(?:рюкзак|сумк[аиу]|куртк[аиу]|обув[ьи]|подарок|вещ[ьи]|чехол|материал)[^.!?\n]{0,36}(практическ(?:ий|им|ого|ому|ом|ая|ое|ие|их))(?![а-яё])/giu)) {
      const end = m[1].toLowerCase().slice(10);
      const map: Record<string, string> = { ий: 'ый', им: 'ым', ого: 'ого', ому: 'ому', ом: 'ом', ая: 'ая', ое: 'ое', ие: 'ые', их: 'ых' };
      offer(m, 'logic', 'практичн' + (map[end] ?? 'ый'), 'Об удобной в быту вещи говорят «практичный», а не «практический».');
    }
  }
  if (options.enableSpelling) {
    // «Прейти» exists, but a message, notification or code arrives.
    for (const m of text.matchAll(/(?<![а-яё])(?:смс|код|письм[оа]|чек|ответ|уведомлени[ея]|сообщени[ея]|перевод|посылка|деньги)(?:[ \t]+(?:из|от|на)[ \t]+[а-яё]+)?(?:[ \t]+(?:так[ \t]+и|ещё|еще|уже))?(?:[ \t]+не)?[ \t]+(преш(?:л[аои]|[её]л))(?![а-яё])/giu)) {
      offer(m, 'spelling', m[1].toLowerCase().replace(/^пре/, 'при'), 'О получении сообщения или перевода говорят «пришло», «пришёл», «пришли».');
    }
    for (const m of text.matchAll(/(?<![а-яё])спрос[ \t]+(за)[ \t]+(?:билеты|товар[ы]?|услуги|продукцию|квартиры|жильё|жилье|доставку)(?![а-яё])/giu)) {
      offer(m, 'spelling', 'на', 'Если речь о спросе покупателей, употребите «спрос на что-либо».');
    }
    for (const m of text.matchAll(/(?<![а-яё])(?:на|в)[ \t]+(?:моих|своих|его|её|ее|наших|их|ваших|твоих)[ \t]+(газах)(?=[^.!?\n]{0,40}(?:сл[её]з|происход|вырос|исчез|ожил))/giu)) {
      offer(m, 'spelling', 'глазах', 'Проверьте, имеется ли в виду выражение «на глазах» или «в глазах».');
    }
    for (const m of text.matchAll(/(?<![а-яё])(?:трудно|сложно|невозможно|нельзя)[ \t]+(переценить)(?![а-яё])/giu)) {
      offer(m, 'spelling', 'переоценить', 'В значении «оценить слишком высоко» употребляют «переоценить».');
    }
    for (const m of text.matchAll(/(?<![а-яё])(?:при[её]хал[аи]?|прилетел[аи]?|вернул(?:ся|ись|ась)|приехать|прилететь|вернуться)[ \t]+(с[ \t]+(?:Москвы|Петербурга|Казани|Томска|Омска|Новосибирска|Екатеринбурга|Самары|Сочи|Перми|Минска|Тулы|Воронежа|Краснодара|Калуги|Рязани|Иркутска|Уфы|Тюмени))(?![а-яё-])/giu)) {
      if (!/^[сС][ \t]+[А-ЯЁ]/.test(m[1])) continue;
      offer(m, 'spelling', m[1].replace(/^[сС]/, 'из'), 'Для направления «в город» обратная форма — «из города».');
    }
    for (const m of text.matchAll(/(?<![а-яё])(преход(?:ит|ят|или?|ила|ило))[ \t]+(?:(?:новые|чужие|мои|наши|ваши)[ \t]+)?(?:письм[ао]|счета?|уведомлени[ея]|сообщени[ея]|переводы?|код[ы]?)(?![а-яё])/giu)) {
      offer(m, 'spelling', m[1].toLowerCase().replace(/^пре/, 'при'), 'О получении письма или перевода говорят «приходит».');
    }
  }

  // Missing comma before "а не" after inline code / Latin token / digit ("формат `CSV` а не архив")
  if (options.enablePunctuation) {
    for (const cm of text.matchAll(/(`[^`\n]{1,40}`|[A-Za-z0-9]{2,20})([ \t]+)(а[ \t]+не)(?=[ \t]+[А-Яа-яЁёA-Za-z`])/g)) {
      const pos = cm.index! + cm[1].length;
      const frag = cm[2] + cm[3];
      if (mask.isMasked(pos, pos + frag.length)) continue;
      pushIssue(
        `msc-local-gram-code-ane-${pos}`,
        'punctuation',
        pos,
        pos + frag.length,
        frag,
        [',' + frag],
        'Перед противительным союзом «а не» ставится запятая.'
      );
    }

    // Missing closing comma after mid-sentence ", например <verb/noun>" (not before a list colon/dash)
    for (const nm of text.matchAll(/,[ \t]+(например|к[ \t]+примеру)([ \t]+)([а-яё]{3,})(?![ \t]*[:—–-])/giu)) {
      const start = nm.index! + nm[0].indexOf(nm[1]);
      const end = nm.index! + nm[0].length;
      const wordAfter = nm[3].toLowerCase();
      if (/^(?:в|на|по|для|при|из|от|до|с|со|к|ко|у|о|об|через|если|когда|что|чтобы)$/.test(wordAfter)) continue;
      const readings = dictionaryReadings(wordAfter);
      if (!readings.some((p) => p.tag.POS === 'VERB' || p.tag.POS === 'PRTS' || p.tag.POS === 'ADJS')) continue;
      pushIssue(
        `msc-local-gram-naprimer-close-${start}`,
        'punctuation',
        start,
        end,
        text.slice(start, end),
        [`${nm[1]},${nm[2]}${nm[3]}`],
        'Вводное слово «например» выделяется запятыми с обеих сторон.'
      );
    }
  }

  if (options.enableStyle) {
    for (const m of text.matchAll(/(?<![а-яё])(в[ \t]+данный[ \t]+момент[ \t]+времени|в[ \t]+целях[ \t]+осуществления[ \t]+(?:проверки|возврата|оплаты|доставки|перевода)|совместно[ \t]+сотруднича(?:ли|л[ао]?|ем|ют|ет|ть)|скрытый[ \t]+подтекст)(?![а-яё])/giu)) {
      const short = m[1].toLowerCase().replace(/^в[ \t]+данный.*$/, 'сейчас')
        .replace(/^в[ \t]+целях[ \t]+осуществления/, 'для').replace(/^(?:совместно|скрытый)[ \t]+/, '');
      offer(m, 'style', short, 'Эту мысль можно выразить короче.');
    }
    for (const m of text.matchAll(/(?<![а-яё])((?:произвести[ \t]+оплату|осуществить[ \t]+выбор)[ \t]+(?:счёта|счета|заказа|товара|тарифа|варианта|способа|плана|билета|пакета|адреса))(?![а-яё])/giu)) {
      const target = m[1].toLowerCase().split(/[ \t]+/).pop()!.slice(0, -1);
      const short = (/^произвести/i.test(m[1]) ? 'оплатить ' : 'выбрать ') + target;
      offer(m, 'style', short, 'Здесь действие проще назвать одним глаголом.');
    }
    for (const phrase of text.matchAll(REDUNDANT_PHRASE_RE)) {
      const short = phrase.slice(1).find(Boolean);
      if (!short) continue;
      const replacement = matchInitialCase(phrase[0], short);
      pushIssue('msc-local-concise-' + phrase.index, 'style', phrase.index,
        phrase.index + phrase[0].length, phrase[0], [replacement],
        'В этой фразе повторяется один и тот же смысл. Можно написать короче.');
    }
  }

  ODET_CLOTHES_RE.lastIndex = 0;
  while ((m = ODET_CLOTHES_RE.exec(text)) !== null) {
    if (mask.isMasked(m.index, m.index + m[0].length)) continue;
    // A person between the verb and garment changes the construction.
    // Accept only attributive modifiers, never a free sequence of words.
    if (m[2] && !m[2].trim().split(/\s+/).every(word =>
      dictionaryReadings(word.toLowerCase()).some(p => p.tag.POS === 'ADJF' && p.tag.CAse === 'accs')
    )) continue;
    const fixedVerb = matchInitialCase(m[1], `на${m[1].slice(1).toLowerCase()}`);
    pushIssue(
      `msc-local-gram-odet-${m.index}`,
      'logic',
      m.index,
      m.index + m[1].length,
      m[1],
      [fixedVerb],
      'Одевают кого-то, а одежду и вещи надевают: «надеть».'
    );
  }

  OPLATIT_ZA_RE.lastIndex = 0;
  while ((m = OPLATIT_ZA_RE.exec(text)) !== null) {
    // "Оплатить за клиента", "за месяц" and "за счёт..." denote a
    // beneficiary, time or source, not a direct object of the payment.
    const after = text.slice(m.index + m[0].length);
    if (!/^\s+(?:проезд|доставку|услуг[уи]|заказ|товар[ы]?|покупк[уи]|подписку|билет[ы]?|проживание|обучение|ремонт|аренду|интернет|связь|парковку)(?![а-яё])/i.test(after)) continue;
    const verb = m[1];
    const zaplatit = matchInitialCase(verb, `запл${verb.slice(3)}`);
    pushIssue(
      `msc-local-gram-oplat-${m.index}`,
      'spelling',
      m.index,
      m.index + m[0].length,
      m[0],
      [verb, `${zaplatit} за`],
      'Глагол «оплатить» употребляется без предлога «за» («оплатить заказ» или «заплатить за заказ»).'
    );
  }

  IGRAT_ZNACHENIE_RE.lastIndex = 0;
  while ((m = IGRAT_ZNACHENIE_RE.exec(text)) !== null) {
    const verb = m[1].toLowerCase();
    const imetMap: Record<string, string> = {
      играть: 'иметь',
      играю: 'имею',
      играешь: 'имеешь',
      играет: 'имеет',
      играем: 'имеем',
      играете: 'имеете',
      играют: 'имеют',
      играл: 'имел',
      играла: 'имела',
      играло: 'имело',
      играли: 'имели',
    };
    const imet = matchInitialCase(m[1], imetMap[verb] ?? 'иметь');
    pushIssue(
      `msc-local-gram-igrat-${m.index}`,
      'logic',
      m.index,
      m.index + m[0].length,
      m[0],
      [`${imet}${m[2]}`],
      'Смешение выражений: правильно «иметь значение» или «играть роль».'
    );
  }

  // 3. Curated phrase confusables & norms
  for (const item of COMPILED_CONFUSABLES) {
    item.regex.lastIndex = 0;
    while ((m = item.regex.exec(text)) !== null) {
      const original = m[0];
      if (!phraseFitsContext(item.rule.pattern, text, m.index, m.index + original.length)) continue;
      const replacements = item.rule.replacements.map((r) => matchInitialCase(original, r));
      pushIssue(
        `msc-local-gram-ph-${item.id}-${m.index}`,
        item.rule.category,
        m.index,
        m.index + original.length,
        original,
        replacements,
        item.rule.explanation
      );
    }
  }

  // 4. High-precision offline Russian commas
  if (options.enablePunctuation) {
    VERB_CHTO_COMMA_RE.lastIndex = 0;
    while ((m = VERB_CHTO_COMMA_RE.exec(text)) !== null) {
      const afterChto = text.slice(m.index + m[0].length);
      if (!/^[^\S\r\n]+[\p{L}\d«"]/u.test(afterChto)) continue;
      const particle = afterChto.match(/^[^\S\r\n]+то(?![а-яё-])/i);
      if (particle && !isDemonstrativeTo(afterChto.slice(particle[0].length))) continue;
      // Fixed expressions with "что" that never take a comma: "что угодно", "что ли", "что попало", "что надо", "что бы то ни было"
      if (/^\s+(?:угодно|ли|попало|надо|бы\s+то\s+ни\s+было|нибудь|либо)(?![А-Яа-яЁё])/i.test(afterChto)) {
        continue;
      }
      pushIssue(
        `msc-local-gram-cm-chto-${m.index}`,
        'punctuation',
        m.index,
        m.index + m[0].length,
        m[0],
        [`${m[1]}, ${m[2]}`],
        'Перед придаточным с союзом «что» ставится запятая.'
      );
    }

    TAK_ADV_CHTO_RE.lastIndex = 0;
    while ((m = TAK_ADV_CHTO_RE.exec(text)) !== null) {
      const afterChto = text.slice(m.index + m[0].length);
      if (/^\s+(?:угодно|ли|попало|надо|бы\s+то\s+ни\s+было|нибудь|либо)(?![А-Яа-яЁё])/i.test(afterChto)) {
        continue;
      }
      const advStart = m.index + m[0].indexOf(m[1]);
      const frag = text.slice(advStart, m.index + m[0].length);
      pushIssue(
        `msc-local-gram-cm-takchto-${advStart}`,
        'punctuation',
        advStart,
        m.index + m[0].length,
        frag,
        [`${m[1]}, ${m[2]}`],
        'Перед придаточным с союзом «что» после «так + наречие» ставится запятая.'
      );
    }

    CONJ_COMMA_RE.lastIndex = 0;
    while ((m = CONJ_COMMA_RE.exec(text)) !== null) {
      const prev = m[1].toLowerCase();
      if (NO_COMMA_BEFORE_CONJ_PREV.has(prev)) continue;
      // Avoid flagging "не только ..., но и" when prev is part of "не только"
      const conjLower = m[2].toLowerCase();
      if (conjLower === 'но' && /^(?:одно|это|одно-единственное|большое|маленькое|есть|своё|свое)$/.test(prev)) continue;
      if (conjLower === 'но' && prev === 'только') continue;
      // NEVER insert comma before particle "хотя бы" / "хотя б" ("подтвердилась хотя бы на одном этапе")
      if (conjLower === 'хотя' && /^\s+бы?(?![А-Яа-яЁё])/i.test(text.slice(m.index + m[0].length))) {
        continue;
      }
      // Do not insert comma before «зато» when it is an erroneous spelling of preposition+pronoun «за то»
      if (conjLower === 'зато') {
        const afterZato = text.slice(m.index + m[0].length);
        if (
          /^(?:,\s*(?:что|чтобы|как|кто|кого|чего|где|куда|какой|какая|какое|какие)|\s+(?:же|самое|что|чтобы))(?![А-Яа-яЁё])/i.test(afterZato) ||
          nextWordReadings(afterZato).some((p) => p.tag.GNdr === 'neut' && p.tag.NMbr === 'sing' && p.tag.CAse === 'accs')
        ) {
          continue;
        }
      }
      pushIssue(
        `msc-local-gram-cm-conj-${m.index}`,
        'punctuation',
        m.index,
        m.index + m[0].length,
        m[0],
        [`${m[1]}, ${m[2]}`],
        `Перед союзом «${m[2]}» нужна запятая.`
      );
    }

    CONJ_A_COMMA_RE.lastIndex = 0;
    while ((m = CONJ_A_COMMA_RE.exec(text)) !== null) {
      if (m[2] !== 'а') continue;
      const prev = m[1].toLowerCase();
      if (NO_COMMA_BEFORE_CONJ_PREV.has(prev)) continue;
      // Skip "а именно" and "а также" handled by dedicated rules
      const afterA = text.slice(m.index + m[0].length);
      if (/^\s+(?:именно|также)(?![А-Яа-яЁё])/i.test(afterA)) continue;
      pushIssue(
        `msc-local-gram-cm-a-${m.index}`,
        'punctuation',
        m.index,
        m.index + m[0].length,
        m[0],
        [`${m[1]}, ${m[2]}`],
        'Перед противительным союзом «а» нужна запятая.'
      );
    }

    GREETING_COMMA_RE.lastIndex = 0;
    while ((m = GREETING_COMMA_RE.exec(text)) !== null) {
      const greeting = m[1];
      const nextWord = m[2];
      if (/^(?:от|из|для|всем|тебе|вам|родным|дому|передай|передали|пришёл|пришел|прислал[аи]?)$/i.test(nextWord)) continue;
      if (dictionaryReadings(nextWord).some(p => p.tag.CAse === 'datv')) continue;
      if (greeting.includes(' ') && dictionaryReadings(nextWord).some(p => p.tag.PErs === '3per')) continue;
      // When a vocative follows the greeting mid-sentence ("Привет Соня как дела?"),
      // let vocativeRules wrap both commas cleanly in one edit ("Привет, Соня, как").
      const afterMatch = text.slice(m.index + m[0].length);
      if (
        /^[ \t]+[А-Яа-яЁё]/.test(afterMatch) &&
        (COMMON_RU_NAMES_SET.has(nextWord.toLowerCase()) ||
          /^(?:мама|мамочка|мам|папа|папочка|пап|коллеги|друзья|ребята|ребят|бабушка|дедушка)$/i.test(nextWord))
      ) {
        continue;
      }
      pushIssue(
        `msc-local-gram-cm-greet-${m.index}`,
        'punctuation',
        m.index,
        m.index + m[0].length,
        m[0],
        [`${greeting}, ${nextWord}`, `${greeting}! ${nextWord[0].toUpperCase()}${nextWord.slice(1)}`],
        `После приветствия «${greeting}» ставится запятая или восклицательный знак.`
      );
    }

    SENTENCE_LOWERCASE_RE.lastIndex = 0;
    while ((m = SENTENCE_LOWERCASE_RE.exec(text)) !== null) {
      const prevWord = m[1].toLowerCase();
      if (m[2] === '.' && NON_SENTENCE_END_ABBR.has(prevWord)) continue;
      const word = m[3];
      const wordStart = m.index + m[0].length - word.length;
      const fixed = word[0].toUpperCase() + word.slice(1);
      pushIssue(
        `msc-local-gram-cap-sent-${wordStart}`,
        'punctuation',
        wordStart,
        wordStart + word.length,
        word,
        [fixed],
        `Новое предложение начинается с заглавной буквы: «${fixed}».`
      );
    }

    INTRO_START_RE.lastIndex = 0;
    while ((m = INTRO_START_RE.exec(text)) !== null) {
      if (/^(?:таким образом|с одной стороны|с другой стороны)$/i.test(m[1]) &&
          !/^(?:он[аио]?|мы|вы|ты|это|они|можно|нужно|следует|получается)$/i.test(m[2])) continue;
      pushIssue(
        `msc-local-gram-cm-intro1-${m.index}`,
        'punctuation',
        m.index,
        m.index + m[0].length,
        m[0],
        [`${m[1]}, ${m[2]}`],
        `Вводное выражение «${m[1]}» в начале предложения выделяется запятой.`
      );
    }

    INTRO_MID_RE.lastIndex = 0;
    while ((m = INTRO_MID_RE.exec(text)) !== null) {
      // Skip if right before this match there was already a comma on the left word
      const beforeChar = text[m.index - 1] ?? '';
      if (beforeChar === ',') continue;
      const prevLower = m[1].toLowerCase();
      const introLower = m[2].toLowerCase().replace(/\s+/g, ' ');
      if (introLower === 'к счастью' && LITERAL_K_SCHASTYU_PREV.has(prevLower)) continue;
      if (introLower === 'кстати' && LITERAL_KSTATI_PREV.has(prevLower)) continue;
      if (introLower === 'по-моему' && LITERAL_POMOEMU_PREV.has(prevLower)) continue;
      pushIssue(
        `msc-local-gram-cm-intro2-${m.index}`,
        'punctuation',
        m.index,
        m.index + m[0].length,
        m[0],
        [`${m[1]}, ${m[2]}, ${m[3]}`],
        `Вводное выражение «${m[2]}» в середине предложения выделяется запятыми с двух сторон.`
      );
    }
  }

  // 5. Lowercase Russian first names after "зовут / имя" ("зовут соня" -> "Соня")
  if (options.enableSpelling) {
    NAME_AFTER_ZOVUT_RE.lastIndex = 0;
    while ((m = NAME_AFTER_ZOVUT_RE.exec(text)) !== null) {
      const nameRaw = m[1];
      if (!COMMON_RU_NAMES_SET.has(nameRaw)) continue;
      // Already capitalized?
      if (nameRaw[0] !== nameRaw[0].toLowerCase()) continue;
      const nameStart = m.index + m[0].length - nameRaw.length;
      const fixed = nameRaw[0].toUpperCase() + nameRaw.slice(1);
      pushIssue(
        `msc-local-gram-namecap-${nameStart}`,
        'spelling',
        nameStart,
        nameStart + nameRaw.length,
        nameRaw,
        [fixed],
        `Имена собственные пишутся с заглавной буквы: «${fixed}».`
      );
    }

    // 6. High-frequency homograph typos that exist in Hunspell only as rare/niche noun forms:
    // "патом" (chess stalemate instrumental) -> "потом"; "магу" (mage dative) -> "могу" in verbal context
    const PATOM_RE = /(?<![А-Яа-яЁёA-Za-z0-9-])(патом)(?![А-Яа-яЁёA-Za-z0-9-])/gi;
    while ((m = PATOM_RE.exec(text)) !== null) {
      const sentenceWindow = text
        .slice(Math.max(0, m.index - 80), Math.min(text.length, m.index + 85))
        .toLowerCase();
      if (/(?:шахмат|парти[яиюей]|ничь[яеюи]|ферз|корол|доск|закончил|свел[аои]?|свести|обернул|мат(?![а-яё]))/.test(sentenceWindow)) {
        continue;
      }
      const orig = m[1];
      const fixed = matchInitialCase(orig, 'потом');
      pushIssue(
        `msc-local-gram-homograph-patom-${m.index}`,
        'spelling',
        m.index,
        m.index + orig.length,
        orig,
        [fixed],
        `Возможная опечатка: наречие «${fixed}» пишется через «о».`
      );
    }

    const MAGU_RE = /(?<![А-Яа-яЁёA-Za-z0-9-])(магу)(?![А-Яа-яЁёA-Za-z0-9-])/gi;
    while ((m = MAGU_RE.exec(text)) !== null) {
      const left = text.slice(Math.max(0, m.index - 40), m.index).toLowerCase();
      const right = text.slice(m.index + m[0].length, m.index + m[0].length + 40).toLowerCase();
      const prevAdjOrPrep = /(?:великому|тёмному|темному|белому|чёрному|черному|верховному|старому|молодому|доброму|злому|могучему|к|по)\s+$/.test(left);
      if (prevAdjOrPrep) continue;
      const verbalLeft = /(?:^|[.!?,;\n]\s*|(?:я|не|ничем|сам|сама|как|разве|чем|уже|ещ[ёе]|пока|тоже)\s+)$/.test(left);
      const verbalRight = /^\s+(?:ли(?![а-яё])|[а-яё]{3,}(?:ть|ться|ти|чь)(?![а-яё]))/.test(right) ||
        nextWordReadings(right).some((p) => p.tag.POS === 'INFN');
      if (!verbalLeft && !verbalRight) continue;
      const orig = m[1];
      const fixed = matchInitialCase(orig, 'могу');
      pushIssue(
        `msc-local-gram-homograph-magu-${m.index}`,
        'spelling',
        m.index,
        m.index + orig.length,
        orig,
        [fixed],
        `Возможная опечатка: глагол «${fixed}» пишется через «о».`
      );
    }
  }

  return issues;
}
