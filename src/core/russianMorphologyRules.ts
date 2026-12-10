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

// Dative-case nouns/adjectives after "по этому ..." where "по этому" MUST stay separate
const PO_ETOMU_DATIVE_RE =
  /^\s+(?:вопросу|поводу|адресу|маршруту|договору|заказу|делу|сч[ёе]ту|случаю|принципу|пункту|проекту|направлению|номеру|телефону|ссылке|документу|правилу|регламенту|списку|графику|плану|этапу|товару|продукту|каналу|чату|письму|обращению|запросу|решению|условию|факту|критерию|стандарту|образцу|шаблону|пути|поводу|направлению|курсу|предмету|сценарию|варианту|формату|заданию|отч[ёе]ту|списку|[а-яё]{3,}(?:ому|ему|ову|еву|ию|нию|тию|ству|нию))(?![А-Яа-яЁё])/i;

// Nouns/pronouns after "по новому ..." where "по новому" MUST stay separate (not adverb "по-новому")
const PO_DATIVE_NOUN_RE =
  /^\s+(?:закону|договору|адресу|правилу|графику|плану|маршруту|проекту|стандарту|регламенту|курсу|тарифу|формату|сценарию|варианту|заказу|номеру|шаблону|принципу|методу|способу|пути|направлению|расписанию|документу|списку|прайсу|каталогу|сайту|делу|вопросу|мнению|опыту|совету|усмотрению|желанию|запросу|требованию|предложению|решению|поручению|расч[ёе]ту|прогнозу|подсч[ёе]ту|ощущению|впечатлению|самочувствию|[а-яё]{3,}(?:ому|ему|ию|нию|ству))(?![А-Яа-яЁё])/i;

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
  { pattern: 'полярбуза', replacements: ['пол-арбуза'], category: 'spelling', explanation: 'Перед гласной часть «пол-» пишется через дефис: «пол-арбуза».' },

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
const TAKZHE_KAK_RE = /(?<![А-Яа-яЁё])также(?=\s+как(?![А-Яа-яЁё]))/gi;
const CHTO_BY_INF_RE =
  /(?<![А-Яа-яЁё])что\s+бы(?=\s+(?:не\s+)?(?:успеть|получить|сделать|понять|проверить|узнать|найти|посмотреть|купить|отправить|решить|исправить|улучшить|помочь|попасть|избежать|сохранить|закрыть|открыть|начать|закончить|подготовить|убедиться|разобраться|выяснить|уточнить|обсудить|договориться)(?![А-Яа-яЁё]))/gi;
const ZA_TO_ADV_RE =
  /(?<=,\s*)за\s+то(?=\s+(?:быстро|дёшево|дешево|удобно|качественно|надёжно|надежно|понятно|просто|точно|честно|бесплатно|выгодно|красиво|вкусно|тепло|весело|спокойно|работает|помогает|экономит|успеем|успели|получилось|вышло|стало|будет|мы|я|он|она|они)(?![А-Яа-яЁё]))/gi;
const PO_ETOMU_RE = /(?<![А-Яа-яЁё])по\s+этому(?![А-Яа-яЁё])/gi;
const PO_NOVOMU_RE = /(?<![А-Яа-яЁё])по\s+(новому|старому|моему|твоему|нашему|вашему)(?![А-Яа-яЁё])/gi;
const POL_HYPHEN_RE =
  /(?<![А-Яа-яЁё])пол\s+([аеёиоуыэюял][а-яё]{2,}|[А-ЯЁ][а-яё]{2,})(?![А-Яа-яЁё])/g;
const INDEF_TO_RE =
  /(?<![А-Яа-яЁё])(кто|что|где|куда|откуда|почему|зачем|когда|какой|какая|какое|какие)\s+то(?![А-Яа-яЁё])/gi;

// "далеко не(сложный)", "вовсе не(нужно)" -> separate "не"
const NE_INTENSIFIER_RE =
  /(?<![А-Яа-яЁё])(далеко|вовсе|отнюдь|ничуть|нисколько)\s+не([а-яё]{4,})(?![А-Яа-яЁё])/gi;
// "не(дорогой), а дешёвый" -> separate "не"
const NE_CONTRAST_A_RE =
  /(?<![А-Яа-яЁё])не([а-яё]{4,})(?=,\s+а\s+[а-яё]{2,})/gi;

// Extended -тся/-ться: after "чтобы / важно / сложно / трудно / легко / приятно / полезно / невозможно / достаточно"
const EXT_INF_TSYA_RE =
  /(?<![А-Яа-яЁё])(чтобы|важно|сложно|трудно|легко|приятно|полезно|опасно|интересно|невозможно|достаточно|необходимо|желательно|бесполезно)(\s+(?:не\s+)?)([а-яё]{3,}(?:и|а|я|е|у|о))тся(?![А-Яа-яЁё])/gi;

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

  // 3. "что бы + infinitive" -> "чтобы"
  CHTO_BY_INF_RE.lastIndex = 0;
  while ((m = CHTO_BY_INF_RE.exec(text)) !== null) {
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

  // 4. ", за то + adverb/predicate" -> ", зато"
  ZA_TO_ADV_RE.lastIndex = 0;
  while ((m = ZA_TO_ADV_RE.exec(text)) !== null) {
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

  // 5. "по этому" (not followed by dative noun) -> "поэтому"
  PO_ETOMU_RE.lastIndex = 0;
  while ((m = PO_ETOMU_RE.exec(text)) !== null) {
    const after = text.slice(m.index + m[0].length);
    if (PO_ETOMU_DATIVE_RE.test(after)) continue;
    // Must be followed by a word/comma (avoid trailing incomplete phrase)
    if (!/^\s*[,А-Яа-яЁё]/.test(after)) continue;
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

  // 6. "по новому / по моему" -> "по-новому / по-моему" (guarded against dative nouns!)
  PO_NOVOMU_RE.lastIndex = 0;
  while ((m = PO_NOVOMU_RE.exec(text)) !== null) {
    const after = text.slice(m.index + m[0].length);
    if (PO_DATIVE_NOUN_RE.test(after)) continue;
    // Require comma/period/end or verb-like context (for "по моему" specifically require punctuation or end to avoid "по моему [rare noun]")
    const secondLower = m[1].toLowerCase();
    if (
      (secondLower === 'моему' || secondLower === 'твоему' || secondLower === 'нашему' || secondLower === 'вашему') &&
      !/^\s*(?:[,.;:!?]|$|\n)/.test(after)
    ) {
      continue;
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

  // 7. "пол + vowel / л / Capital" -> "пол-..."
  POL_HYPHEN_RE.lastIndex = 0;
  while ((m = POL_HYPHEN_RE.exec(text)) !== null) {
    const word2 = m[1];
    const word2Lower = word2.toLowerCase();
    // Skip literal "пол" (floor/gender): "пол идеально чистый", "пол липкий", "пол мужской"
    if (
      ['идеально', 'липкий', 'ламинат', 'отличный', 'очень', 'уже', 'или', 'если', 'либо', 'оказался', 'остался', 'отмыли', 'убрали'].includes(
        word2Lower
      )
    ) {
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

  // 8. "кто то / что то / где то" -> "кто-то / что-то / где-то"
  INDEF_TO_RE.lastIndex = 0;
  while ((m = INDEF_TO_RE.exec(text)) !== null) {
    const after = text.slice(m.index + m[0].length);
    // Avoid conditional "если кто то" or "то ..., то ..." or "что то [noun]" ("что то письмо")
    if (/^\s+(?:самое|же|дело|письмо|здание|место|время|слово|решение|сообщение|утро|лето|фото|видео|окно|поле|море|дерево)/i.test(after)) {
      continue;
    }
    const before = text.slice(Math.max(0, m.index - 15), m.index).toLowerCase();
    if (/\b(?:если|когда|раз)\s+$/.test(before)) continue;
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

  // 10. "недорогой, а дешёвый" -> "не дорогой, а дешёвый"
  NE_CONTRAST_A_RE.lastIndex = 0;
  while ((m = NE_CONTRAST_A_RE.exec(text)) !== null) {
    const fullNeWord = m[0].toLowerCase();
    if (isInseparableNeWord(fullNeWord)) continue;
    // Only apply to adjectives/adverbs/participles ending in typical suffixes (avoid nouns like "недостаток, а преимущество")
    if (!/(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|но|ко|го|ло|ро|то|во|ен|на|ны|ан|ян)$/.test(fullNeWord)) {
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

  // 11. Extended -тся / -ться
  EXT_INF_TSYA_RE.lastIndex = 0;
  while ((m = EXT_INF_TSYA_RE.exec(text)) !== null) {
    const verbStart = m.index + m[1].length + m[2].length;
    const origVerb = `${m[3]}тся`;
    const fixedVerb = `${m[3]}ться`;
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
