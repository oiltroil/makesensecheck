import type { IssueCategory, TextIssue } from '../types';
import type { MaskMatcher } from './textMasking';

interface GrammarPhraseRule {
  pattern: string;
  replacements: string[];
  category: IssueCategory;
  explanation: string;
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

/**
 * Unambiguous Russian confusables, prepositions, government norms, and frequent spelling traps
 * that Hunspell/nspell misses (because individual words exist in the dictionary or are split).
 * Runs 100% offline in < 1 ms (0 API tokens).
 */
const CONFUSABLE_PHRASE_RULES: GrammarPhraseRule[] = [
  // Частые ошибки в предлогах и союзах
  { pattern: 'по приезду', replacements: ['по приезде'], category: 'punctuation', explanation: 'После предлога «по» в значении «после чего-либо» нужен предложный падеж: «по приезде».' },
  { pattern: 'по прилёту', replacements: ['по прилёте'], category: 'punctuation', explanation: 'После предлога «по» в значении «после» нужен предложный падеж: «по прилёте».' },
  { pattern: 'по прилету', replacements: ['по прилёте', 'по прилете'], category: 'punctuation', explanation: 'После предлога «по» в значении «после» нужен предложный падеж: «по прилёте».' },
  { pattern: 'по окончанию', replacements: ['по окончании'], category: 'punctuation', explanation: 'После предлога «по» в значении «после» пишется «по окончании».' },
  { pattern: 'по завершению', replacements: ['по завершении'], category: 'punctuation', explanation: 'После предлога «по» в значении «после» пишется «по завершении».' },
  { pattern: 'по истечению', replacements: ['по истечении'], category: 'punctuation', explanation: 'Правильная норма: «по истечении» (предложный падеж).' },
  { pattern: 'по возвращению', replacements: ['по возвращении'], category: 'punctuation', explanation: 'Правильная норма: «по возвращении» (предложный падеж).' },
  { pattern: 'на протяжение', replacements: ['на протяжении'], category: 'punctuation', explanation: 'Предлог пишется с окончанием «-ии»: «на протяжении».' },
  { pattern: 'в тоже время', replacements: ['в то же время'], category: 'spelling', explanation: 'В устойчивом сочетании «в то же время» частица «же» пишется раздельно.' },
  { pattern: 'по тому что', replacements: ['потому что'], category: 'spelling', explanation: 'Причинный союз пишется как «потому что».' },
  { pattern: 'по скольку', replacements: ['поскольку'], category: 'spelling', explanation: 'Союз «поскольку» пишется слитно.' },
  { pattern: 'во что бы то не стало', replacements: ['во что бы то ни стало'], category: 'spelling', explanation: 'В устойчивом выражении пишется частица «ни»: «во что бы то ни стало».' },
  { pattern: 'что бы то не стало', replacements: ['что бы то ни стало'], category: 'spelling', explanation: 'В устойчивом выражении пишется частица «ни»: «что бы то ни стало».' },

  // Слитное / раздельное / разговорные ошибки
  { pattern: 'вообщем', replacements: ['в общем'], category: 'spelling', explanation: 'Слова «вообщем» не существует: пишите «в общем» или «вообще».' },
  { pattern: 'вобщем', replacements: ['в общем'], category: 'spelling', explanation: 'Правильное написание: «в общем» (раздельно).' },
  { pattern: 'во общем', replacements: ['в общем'], category: 'spelling', explanation: 'Правильное написание: «в общем».' },
  { pattern: 'в крации', replacements: ['вкратце'], category: 'spelling', explanation: 'Наречие пишется слитно и с буквой «т»: «вкратце».' },
  { pattern: 'вкрации', replacements: ['вкратце'], category: 'spelling', explanation: 'Правильное написание: «вкратце».' },
  { pattern: 'в кратце', replacements: ['вкратце'], category: 'spelling', explanation: 'Наречие «вкратце» пишется слитно.' },
  { pattern: 'врятли', replacements: ['вряд ли'], category: 'spelling', explanation: 'Частица «ли» пишется раздельно, в корне «д»: «вряд ли».' },
  { pattern: 'врят ли', replacements: ['вряд ли'], category: 'spelling', explanation: 'В корне пишется «д»: «вряд ли».' },
  { pattern: 'врядли', replacements: ['вряд ли'], category: 'spelling', explanation: 'Частица «ли» пишется раздельно: «вряд ли».' },
  { pattern: 'как-будто', replacements: ['как будто'], category: 'spelling', explanation: 'Союз «как будто» пишется раздельно, без дефиса.' },
  { pattern: 'какбудто', replacements: ['как будто'], category: 'spelling', explanation: 'Союз «как будто» пишется раздельно.' },
  { pattern: 'что-ли', replacements: ['что ли'], category: 'spelling', explanation: 'Частица «ли» пишется раздельно, без дефиса: «что ли».' },
  { pattern: 'незачто', replacements: ['не за что'], category: 'spelling', explanation: 'Выражение «не за что» пишется в три слова.' },
  { pattern: 'не зачто', replacements: ['не за что'], category: 'spelling', explanation: 'Выражение «не за что» пишется в три слова.' },
  { pattern: 'всеравно', replacements: ['всё равно', 'все равно'], category: 'spelling', explanation: 'Выражение «всё равно» пишется раздельно.' },
  { pattern: 'всёравно', replacements: ['всё равно'], category: 'spelling', explanation: 'Выражение «всё равно» пишется раздельно.' },
  { pattern: 'за место', replacements: ['вместо'], category: 'style', explanation: 'Разговорное «за место» лучше заменить на литературное «вместо».' },
  { pattern: 'заместо', replacements: ['вместо'], category: 'style', explanation: 'Разговорное «заместо» лучше заменить на литературное «вместо».' },
  { pattern: 'черезчур', replacements: ['чересчур'], category: 'spelling', explanation: 'Перед глухой «ч» пишется «с»: «чересчур».' },
  { pattern: 'через чур', replacements: ['чересчур'], category: 'spelling', explanation: 'Наречие «чересчур» пишется слитно и с буквой «с».' },
  { pattern: 'черес чур', replacements: ['чересчур'], category: 'spelling', explanation: 'Наречие «чересчур» пишется слитно.' },
  { pattern: 'придти', replacements: ['прийти'], category: 'spelling', explanation: 'Современная норма написания глагола: «прийти».' },
  { pattern: 'координально', replacements: ['кардинально'], category: 'spelling', explanation: 'В значении «коренным образом» пишется «кардинально».' },
  { pattern: 'извените', replacements: ['извините'], category: 'spelling', explanation: 'Проверочное слово «вина», поэтому пишется «извините».' },
  { pattern: 'извени', replacements: ['извини'], category: 'spelling', explanation: 'Проверочное слово «вина», поэтому пишется «извини».' },
  { pattern: 'симпотичный', replacements: ['симпатичный'], category: 'spelling', explanation: 'Проверочное слово «симпатия», пишется «симпатичный».' },
  { pattern: 'симпотичная', replacements: ['симпатичная'], category: 'spelling', explanation: 'Проверочное слово «симпатия», пишется «симпатичная».' },
  { pattern: 'симпотично', replacements: ['симпатично'], category: 'spelling', explanation: 'Проверочное слово «симпатия», пишется «симпатично».' },
  { pattern: 'ихний', replacements: ['их'], category: 'style', explanation: 'Просторечие: в грамотной речи используется «их».' },
  { pattern: 'ихняя', replacements: ['их'], category: 'style', explanation: 'Просторечие: в грамотной речи используется «их».' },
  { pattern: 'ихнее', replacements: ['их'], category: 'style', explanation: 'Просторечие: в грамотной речи используется «их».' },
  { pattern: 'ихние', replacements: ['их'], category: 'style', explanation: 'Просторечие: в грамотной речи используется «их».' },
  { pattern: 'евонный', replacements: ['его'], category: 'style', explanation: 'Просторечие: замените на «его».' },
  { pattern: 'ейный', replacements: ['её'], category: 'style', explanation: 'Просторечие: замените на «её».' },
  { pattern: 'ложить', replacements: ['класть'], category: 'style', explanation: 'Глагол «ложить» без приставки не употребляется: используйте «класть».' },
  { pattern: 'ложу', replacements: ['кладу'], category: 'style', explanation: 'Без приставки используется глагол «класть»: «кладу».' },
  { pattern: 'ложит', replacements: ['кладёт'], category: 'style', explanation: 'Без приставки используется глагол «класть»: «кладёт».' },
  { pattern: 'ложим', replacements: ['кладём'], category: 'style', explanation: 'Без приставки используется глагол «класть»: «кладём».' },
  { pattern: 'ложат', replacements: ['кладут'], category: 'style', explanation: 'Без приставки используется глагол «класть»: «кладут».' },
  { pattern: 'пол часа', replacements: ['полчаса'], category: 'spelling', explanation: 'Слова с «пол-» перед согласной (кроме «л») пишутся слитно: «полчаса».' },
  { pattern: 'пол года', replacements: ['полгода'], category: 'spelling', explanation: 'Пишется слитно: «полгода».' },
  { pattern: 'пол дня', replacements: ['полдня'], category: 'spelling', explanation: 'Пишется слитно: «полдня».' },
  { pattern: 'пол месяца', replacements: ['полмесяца'], category: 'spelling', explanation: 'Пишется слитно: «полмесяца».' },
  { pattern: 'пол литра', replacements: ['пол-литра'], category: 'spelling', explanation: 'Перед буквой «л» часть «пол-» пишется через дефис: «пол-литра».' },
  { pattern: 'ни кто', replacements: ['никто'], category: 'spelling', explanation: 'Отрицательное местоимение без предлога пишется слитно: «никто».' },
  { pattern: 'ни где', replacements: ['нигде'], category: 'spelling', explanation: 'Отрицательное наречие пишется слитно: «нигде».' },
  { pattern: 'ни когда', replacements: ['никогда'], category: 'spelling', explanation: 'Отрицательное наречие пишется слитно: «никогда».' },
  { pattern: 'ни куда', replacements: ['никуда'], category: 'spelling', explanation: 'Отрицательное наречие пишется слитно: «никуда».' },

  // Управление и речевые нормы
  { pattern: 'оплатить за', replacements: ['оплатить', 'заплатить за'], category: 'punctuation', explanation: 'Глагол «оплатить» управляет винительным падежом без предлога («оплатить заказ» или «заплатить за заказ»).' },
  { pattern: 'уделять внимание на', replacements: ['уделять внимание', 'обращать внимание на'], category: 'punctuation', explanation: '«Уделять внимание чему-либо» (без предлога «на») или «обращать внимание на что-либо».' },
  { pattern: 'играть значение', replacements: ['иметь значение', 'играть роль'], category: 'logic', explanation: 'Смешение устойчивых выражений: правильно «иметь значение» или «играть роль».' },
  { pattern: 'иметь роль', replacements: ['играть роль', 'иметь значение'], category: 'logic', explanation: 'Смешение устойчивых выражений: правильно «играть роль» или «иметь значение».' },
  { pattern: 'одержать поражение', replacements: ['потерпеть поражение'], category: 'logic', explanation: 'Одерживают победу, а поражение терпят: «потерпеть поражение».' },
  { pattern: 'скучаю за тобой', replacements: ['скучаю по тебе'], category: 'punctuation', explanation: 'Литературная норма управления: «скучаю по тебе».' },
  { pattern: 'скучаю за вами', replacements: ['скучаю по вам'], category: 'punctuation', explanation: 'Литературная норма управления: «скучаю по вам».' },
  { pattern: 'согласно приказа', replacements: ['согласно приказу'], category: 'punctuation', explanation: 'Предлог «согласно» требует дательного падежа: «согласно приказу».' },
  { pattern: 'согласно договора', replacements: ['согласно договору'], category: 'punctuation', explanation: 'Предлог «согласно» требует дательного падежа: «согласно договору».' },
  { pattern: 'согласно закона', replacements: ['согласно закону'], category: 'punctuation', explanation: 'Предлог «согласно» требует дательного падежа: «согласно закону».' },
  { pattern: 'согласно правил', replacements: ['согласно правилам'], category: 'punctuation', explanation: 'Предлог «согласно» требует дательного падежа: «согласно правилам».' },
  { pattern: 'согласно регламента', replacements: ['согласно регламенту'], category: 'punctuation', explanation: 'Предлог «согласно» требует дательного падежа: «согласно регламенту».' },
  { pattern: 'согласно условий', replacements: ['согласно условиям'], category: 'punctuation', explanation: 'Предлог «согласно» требует дательного падежа: «согласно условиям».' },
  { pattern: 'согласно графика', replacements: ['согласно графику'], category: 'punctuation', explanation: 'Предлог «согласно» требует дательного падежа: «согласно графику».' },
  { pattern: 'согласно плана', replacements: ['согласно плану'], category: 'punctuation', explanation: 'Предлог «согласно» требует дательного падежа: «согласно плану».' },
  { pattern: 'согласно пункта', replacements: ['согласно пункту'], category: 'punctuation', explanation: 'Предлог «согласно» требует дательного падежа: «согласно пункту».' },
  { pattern: 'согласно требований', replacements: ['согласно требованиям'], category: 'punctuation', explanation: 'Предлог «согласно» требует дательного падежа: «согласно требованиям».' },

  // Двойные сравнительные степени
  { pattern: 'более лучше', replacements: ['лучше'], category: 'logic', explanation: 'Двойная сравнительная степень: достаточно «лучше».' },
  { pattern: 'более проще', replacements: ['проще', 'более просто'], category: 'logic', explanation: 'Двойная сравнительная степень: выберите «проще» или «более просто».' },
  { pattern: 'более быстрее', replacements: ['быстрее', 'более быстро'], category: 'logic', explanation: 'Двойная сравнительная степень: выберите «быстрее».' },
  { pattern: 'более легче', replacements: ['легче'], category: 'logic', explanation: 'Двойная сравнительная степень: достаточно «легче».' },
  { pattern: 'более дешевле', replacements: ['дешевле'], category: 'logic', explanation: 'Двойная сравнительная степень: достаточно «дешевле».' },
  { pattern: 'более дороже', replacements: ['дороже'], category: 'logic', explanation: 'Двойная сравнительная степень: достаточно «дороже».' },
  { pattern: 'более точнее', replacements: ['точнее', 'более точно'], category: 'logic', explanation: 'Двойная сравнительная степень: выберите «точнее» или «более точно».' },
  { pattern: 'более качественнее', replacements: ['качественнее', 'более качественно'], category: 'logic', explanation: 'Двойная сравнительная степень: выберите один вариант.' },
  { pattern: 'более эффективнее', replacements: ['эффективнее', 'более эффективно'], category: 'logic', explanation: 'Двойная сравнительная степень: выберите один вариант.' },
  { pattern: 'более выгоднее', replacements: ['выгоднее', 'более выгодно'], category: 'logic', explanation: 'Двойная сравнительная степень: выберите один вариант.' },
  { pattern: 'более удобнее', replacements: ['удобнее', 'более удобно'], category: 'logic', explanation: 'Двойная сравнительная степень: выберите один вариант.' },
  { pattern: 'самый оптимальный', replacements: ['оптимальный'], category: 'logic', explanation: '«Оптимальный» уже означает «наилучший из возможных», слово «самый» лишнее.' },
];

const COMPILED_CONFUSABLES = CONFUSABLE_PHRASE_RULES.map((rule, idx) => ({
  id: idx,
  rule,
  regex: new RegExp(
    `(?<![А-Яа-яЁёA-Za-z0-9-])${escapeRegex(rule.pattern).replace(/ /g, '\\s+')}(?![А-Яа-яЁёA-Za-z0-9-])`,
    'gi'
  ),
}));

// Words before conjunctions where a comma is NOT normally inserted
const NO_COMMA_BEFORE_CONJ_PREV = new Set([
  'и', 'а', 'но', 'или', 'либо', 'не', 'ни', 'же', 'бы', 'ли', 'ведь', 'даже', 'лишь', 'только',
  'именно', 'просто', 'вот', 'для', 'ради', 'вместо', 'из-за', 'оттого', 'потому', 'перед', 'после',
  'прежде', 'при', 'без', 'под', 'над', 'про', 'как', 'чем', 'если', 'когда', 'что', 'чтобы', 'хотя',
  'того', 'тем', 'то', 'этого', 'том', 'так', 'уже', 'ещё', 'еще', 'очень', 'всегда', 'никогда',
  'отчасти', 'скорее', 'особенно', 'частично', 'почти', 'вовсе', 'совсем', 'нет', 'разве', 'будь',
  'вроде', 'словно', 'будто', 'более', 'менее',
]);

// High-precision infinitive triggers before -тся -> -ться
const INFINITIVE_TSYA_RE =
  /(?<![А-Яа-яЁё])(нужно|надо|можно|нельзя|стоит|хочу|хочешь|хочет|хотим|хотите|хотят|хотел[аои]?|буду|будешь|будет|будем|будете|будут|могу|можешь|может|можем|можете|могут|смогу|сможешь|сможет|сможем|сможете|смогут|должен|должна|должно|должны|пора|прид[ёе]тся|пришлось|удастся|удалось|пытаюсь|пытаешься|пытается|пытаемся|пытаетесь|пытаются|стараюсь|стараешься|старается|стараемся|стараетесь|стараются|собираюсь|собирается|собираемся|собираются|успел[аои]?|начал[аои]?|перестал[аои]?|продолжает|продолжаю|продолжают|готов[аы]?|рад[аы]?|любит|люблю|любят|умеет|умею|умеют|боится|боюсь|боятся)(\s+(?:не\s+)?)([а-яё]{3,}(?:и|а|я|е|у|о|ы))тся(?![А-Яа-яЁё])/gi;

// Reverse: explicit 3rd-person singular subject + -иться -> -ится (strictly regular -иться conjugation)
const FINITE_ITSYA_RE =
  /(?<![А-Яа-яЁё])(он|она|оно)(\s+(?:не\s+)?)([а-яё]{2,})иться(?![А-Яа-яЁё])/gi;

// Contextual prepositions & confusables (positive lookahead keeps highlight strictly on the preposition)
const V_TECHENII_RE =
  /(?<![А-Яа-яЁё])(в\s+течени)и(?=\s+(?:дня|недели|месяца|года|часа|минут[ы]?|секунд[ы]?|суток|времени|двух|тр[ёе]х|четыр[ёе]х|пяти|десяти|ближайш[а-яё]+|этого|этой|последн[а-яё]+|всего|всей|рабоч[а-яё]+|\d+)(?![А-Яа-яЁё]))/gi;

const V_PRODOLZHENII_RE =
  /(?<![А-Яа-яЁё])(в\s+продолжени)и(?=\s+(?:дня|недели|месяца|года|часа|минут[ы]?|суток|времени|всего|всей|этого|этой)(?![А-Яа-яЁё]))/gi;

const V_SLEDSTVII_RE =
  /(?<![А-Яа-яЁё])в\s+следствии(?=\s+(?:чего|этого|того|сбоя|ошибки|задержки|поломки|аварии|проблемы)(?![А-Яа-яЁё]))/gi;

const NE_SMOTRYA_RE =
  /(?<![А-Яа-яЁё])не\s+смотря\s+на(?=\s+(?:то|это|вс[ёе]|задержк|сложност|проблем|погод|отказ|препятств|трудност|усилия|просьб))/gi;

const NA_SCHET_RE =
  /(?<![А-Яа-яЁё])на\s+сч[ёе]т(?=\s+(?:заказа|доставки|возврата|бонусов|оплаты|встречи|работы|проекта|этого|него|не[ёе]|них|вас|нас|товара|сроков|документов|задачи|договора|скидки|акции|подписки)(?![А-Яа-яЁё]))/gi;

const IMET_VVIDU_RE =
  /(?<![А-Яа-яЁё])(име(?:ть|ю|ешь|ет|ем|ете|ют|л[аои]?|й(?:те)?|я))\s+ввиду(?![А-Яа-яЁё])/gi;

const V_ZAKLYUCHENII_RE =
  /(?<![А-Яа-яЁё])(в\s+заключени)и(?=\s+(?:хочу|хотел|отметим|отмечу|скажу|добавлю|стоит)|,)/gi;

const ODET_CLOTHES_RE =
  /(?<![А-Яа-яЁё])(оде(?:ть|л[аои]?|ну|нешь|нет|нем|нете|нут|нь(?:те)?|вать|ваю|ваешь|вает|ваем|ваете|вают|вал[аои]?))(\s+(?:куртк|пальто|шапк|обув|плать|рубашк|футболк|свитер|джинс|брюк|костюм|перчатк|очки|маск|наушник|кроссовк|туфл|ботинк|носк|кофт|пиджак|худи|свитшот|кепк|шляп|шарф)[а-яё]*)/gi;

const BLAGODARYA_NEG_RE =
  /(?<![А-Яа-яЁё])благодаря(\s+(?:ошибк|сбо[юя]|поломк|задержк|проблем|авари|кризис|вирус|пожар|штраф|убытк)[а-яё]*)/gi;

// High-precision offline Russian commas
const VERB_CHTO_COMMA_RE =
  /(?<![А-Яа-яЁё])(сказал[аои]?|скажу|говорит|говорю|говорим|думаю|думает|думаем|думал[аои]?|знаю|знает|знаем|знал[аои]?|вижу|видит|видим|видел[аои]?|понимаю|понимает|понимаем|понял[аои]?|считаю|считает|считаем|надеюсь|надеется|надеемся|уверен[аы]?|написал[аои]?|сообщил[аои]?|уточнил[аои]?|проверил[аои]?|оказалось|выяснилось|получилось|жаль|хорошо|важно|рад[аы]?|обещал[аои]?|предупредил[аои]?|подтвердил[аои]?|заметил[аои]?|объяснил[аои]?)\s+(что)(?![А-Яа-яЁё-])/gi;

const CONJ_COMMA_RE =
  /(?<![А-Яа-яЁё])([а-яё]{2,})\s+(но|однако|зато|потому\s+что|поскольку|чтобы|хотя|а\s+также)(?![А-Яа-яЁё-])/gi;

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
const COMMON_RU_NAMES_SET = new Set([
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
  'люба', 'карина', 'диана', 'яна', 'алла', 'инна', 'элина', 'арина', 'кира', 'майя', 'таисия',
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

  // 1. -тся / -ться after unambiguous infinitive triggers
  if (options.enableSpelling) {
    INFINITIVE_TSYA_RE.lastIndex = 0;
    while ((m = INFINITIVE_TSYA_RE.exec(text)) !== null) {
      const stem = m[3].toLowerCase();
      // Russian infinitives NEVER end in vowel + "еться" (e.g. "открываеться" is impossible)
      if (/[аяуеиоы]е$/.test(stem)) continue;
      const verbStart = m.index + m[1].length + m[2].length;
      const origVerb = `${m[3]}тся`;
      const verbEnd = verbStart + origVerb.length;
      const fixedVerb = `${m[3]}ться`;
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

    FINITE_ITSYA_RE.lastIndex = 0;
    while ((m = FINITE_ITSYA_RE.exec(text)) !== null) {
      const verbStart = m.index + m[1].length + m[2].length;
      const origVerb = `${m[3]}иться`;
      const verbEnd = verbStart + origVerb.length;
      const fixedVerb = `${m[3]}ится`;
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

  V_ZAKLYUCHENII_RE.lastIndex = 0;
  while ((m = V_ZAKLYUCHENII_RE.exec(text)) !== null) {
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

  ODET_CLOTHES_RE.lastIndex = 0;
  while ((m = ODET_CLOTHES_RE.exec(text)) !== null) {
    const fixedVerb = matchInitialCase(m[1], `на${m[1].slice(1).toLowerCase()}`);
    pushIssue(
      `msc-local-gram-odet-${m.index}`,
      'style',
      m.index,
      m.index + m[0].length,
      m[0],
      [`${fixedVerb}${m[2]}`],
      'Одевают кого-то, а одежду и вещи надевают: «надеть».'
    );
  }

  BLAGODARYA_NEG_RE.lastIndex = 0;
  while ((m = BLAGODARYA_NEG_RE.exec(text)) !== null) {
    pushIssue(
      `msc-local-gram-blag-${m.index}`,
      'style',
      m.index,
      m.index + m[0].length,
      m[0],
      [`${matchInitialCase(m[0], 'из-за')}${m[1]}`],
      'Предлог «благодаря» используется для положительных причин; для сбоя или ошибки лучше «из-за».'
    );
  }

  // 3. Curated phrase confusables & norms
  for (const item of COMPILED_CONFUSABLES) {
    item.regex.lastIndex = 0;
    while ((m = item.regex.exec(text)) !== null) {
      const original = m[0];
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

    CONJ_COMMA_RE.lastIndex = 0;
    while ((m = CONJ_COMMA_RE.exec(text)) !== null) {
      const prev = m[1].toLowerCase();
      if (NO_COMMA_BEFORE_CONJ_PREV.has(prev)) continue;
      // Avoid flagging "не только ..., но и" when prev is part of "не только"
      const conjLower = m[2].toLowerCase();
      if (conjLower === 'но' && prev === 'только') continue;
      // NEVER insert comma before particle "хотя бы" / "хотя б" ("подтвердилась хотя бы на одном этапе")
      if (conjLower === 'хотя' && /^\s+бы?(?![А-Яа-яЁё])/i.test(text.slice(m.index + m[0].length))) {
        continue;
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

    GREETING_COMMA_RE.lastIndex = 0;
    while ((m = GREETING_COMMA_RE.exec(text)) !== null) {
      const greeting = m[1];
      const nextWord = m[2];
      // Don't flag "Добрый день и спасибо" or "Привет от ..."
      if (['и', 'от', 'из', 'для', 'всем', 'тебе', 'вам', 'друзья', 'коллеги'].includes(nextWord.toLowerCase())) {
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
  }

  return issues;
}
