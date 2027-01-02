/**
 * Productive Russian morphological & compound word decomposer (0 KB dictionary overhead).
 * Recognizes valid modern Russian words formed via productive prefixes, numeric/tech
 * first stems, and hyphenated compounds without hand-patching individual wordforms.
 */

// Long/unambiguous productive first stems & prefixes (safe with rest.length >= 4)
const LONG_COMPOUND_PREFIXES = [
  'четырёх', 'четырех', 'между', 'внутри', 'взаимо', 'интернет', 'стартап', 'бизнес',
  'фитнес', 'бьюти', 'металло', 'электро', 'энерго', 'мульти', 'стерео', 'квадро',
  'ультра', 'экстра', 'псевдо', 'онлайн', 'офлайн', 'оффлайн', 'крипто', 'медиа',
  'техно', 'социо', 'психо', 'нефте', 'спорт', 'супер', 'гипер', 'квази',
  'контр', 'прото', 'сверх', 'микро', 'макро', 'аудио', 'видео', 'радио', 'нейро',
  'гидро', 'термо', 'космо', 'астро', 'много', 'разно', 'едино', 'равно', 'высоко',
  'низко', 'долго', 'кратко', 'быстро', 'свеже', 'обще', 'перепод', 'предо',
  'полу', 'двух', 'трёх', 'трех', 'пяти', 'шести', 'семи', 'восьми', 'девяти',
  'десяти', 'мало', 'одно', 'само', 'авто', 'авиа', 'теле', 'фото', 'кино', 'кофе',
  'кибер', 'нано', 'мини', 'мега', 'гига', 'тера', 'поли', 'моно', 'мото', 'вело',
  'аэро', 'инфо', 'фито', 'агро', 'газо', 'спец', 'глав', 'вице',
  'обер', 'архи', 'анти', 'пост', 'недо',
];

// Shorter productive modern compound stems (require rest.length >= 5 to avoid accidental typo matches)
const SHORT_PRODUCTIVE_PREFIXES = [
  'веб', 'био', 'эко', 'гео', 'зоо', 'гос', 'нац', 'фин', 'зам', 'экс', 'топ', 'арт',
  'фуд', 'шоу', 'нео', 'дез', 'дис', 'суб', 'вне', 'проф', 'пром', 'торг', 'строй',
];

// Known valid hyphenated stems (e.g. "онлайн-встреча", "веб-версия", "пресс-релиз")
const HYPHEN_PRODUCTIVE_LEFT = new Set([
  'веб', 'онлайн', 'офлайн', 'оффлайн', 'мини', 'микро', 'макро', 'мега', 'супер',
  'гипер', 'ультра', 'мульти', 'топ', 'экс', 'вице', 'обер', 'пресс', 'бизнес',
  'интернет', 'медиа', 'арт', 'шоу', 'бьюти', 'фитнес', 'спорт', 'фуд', 'кофе',
  'чай', 'видео', 'аудио', 'фото', 'радио', 'теле', 'кино', 'авто', 'авиа',
  'крипто', 'кибер', 'нейро', 'эко', 'био', 'гео', 'нано', 'техно', 'инфо',
  'стартап', 'бренд', 'промо', 'демо', 'бета', 'альфа', 'тест', 'чек', 'чат', 'скан',
  'флеш', 'флэш', 'смарт', 'лайф', 'тайм', 'кросс', 'мастер', 'конференц',
  'интернет', 'контент', 'дизайн', 'маркетинг', 'продакт', 'проджект', 'тим',
  'бэк', 'фронт', 'фулл', 'десктоп', 'мобайл', 'клауд', 'сервис', 'клиент',
  'пол', 'полу', 'эко', 'анти', 'контр', 'псевдо', 'квази', 'пост', 'нео',
  'айс', 'матча', 'колд', 'флэт', 'флет', 'бабл', 'дрип', 'фильтр', 'батч',
  'латте', 'эспрессо', 'гастро', 'апарт', 'бутик', 'попап', 'куар', 'стоп',
]);

// Known valid hyphenated Russian reduplications & loanword pairs
const KNOWN_HYPHEN_WORDS = new Set([
  'чак-чак', 'чак-чака', 'чак-чаком', 'чак-чаке', 'чак-чаку',
  'пинг-понг', 'пинг-понга', 'пинг-понгом', 'пинг-понге',
  'тик-так', 'тук-тук', 'ням-ням', 'бла-бла', 'ля-ля', 'вау-эффект',
  'чек-лист', 'чек-листа', 'чек-листе', 'чек-листы', 'чек-листов', 'чек-листу', 'чек-листом',
  'бизнес-ланч', 'бизнес-ланча', 'бизнес-ланчи', 'бизнес-план', 'бизнес-плана',
  'мастер-класс', 'мастер-класса', 'мастер-классы', 'мастер-классов', 'мастер-классе',
  'пресс-релиз', 'пресс-релиза', 'пресс-релизы', 'пресс-релизов', 'пресс-релизе',
  'кофе-брейк', 'кофе-брейка', 'кофе-брейке', 'кофе-брейки',
  'онлайн-чат', 'онлайн-чата', 'онлайн-чате', 'онлайн-курс', 'онлайн-курса', 'онлайн-курсы',
  'офлайн-режим', 'офлайн-режима', 'офлайн-режиме',
  'веб-сайт', 'веб-сайта', 'веб-сайте', 'веб-сайты', 'веб-приложение', 'веб-приложения',
  'топ-менеджер', 'топ-менеджера', 'топ-менеджеры', 'топ-менеджеров',
  'интернет-магазин', 'интернет-магазина', 'интернет-магазине', 'интернет-магазины',
  'пуш-уведомление', 'пуш-уведомления', 'пуш-уведомлений', 'пуш-уведомлениях',
  'фулл-стек', 'бэк-офис', 'фронт-офис', 'тим-лид', 'код-ревью', 'пулл-реквест',
  'юнит-тест', 'юнит-теста', 'юнит-тесты', 'юнит-тестов',
  'релиз-кандидат', 'хот-фикс', 'баг-трекер', 'таск-трекер', 'даш-борд',
  'сплит-тест', 'сплит-теста', 'сплит-тесты', 'лонг-рид', 'стоп-слово', 'стоп-слова',
  'стоп-лист', 'стоп-листа', 'шорт-лист', 'шорт-листа', 'чек-ап', 'чек-апа',
  'поп-ап', 'поп-апа', 'поп-апы', 'дроп-даун', 'фоллоу-ап', 'стенд-ап', 'митап',
  'секонд-хенд', 'фаст-фуд', 'стрит-фуд', 'крафт-бумага', 'лаунж-зона',
  'блок-схема', 'блок-схемы', 'блок-схему', 'блок-схеме',
  'ток-шоу', 'реалити-шоу', 'стендап-шоу',
]);

// Verb endings that MUST NOT be accepted after "не-" (prevents "незнаю", "немогу", "небыло", "неуспел")
const VERB_ENDING_RE =
  /(?:ться|тся|ть|аю|яю|ею|ую|ию|ешь|ёшь|ишь|ет|ёт|ит|ем|ём|им|ете|ёте|ите|ут|ют|ат|ят|ал|ала|ало|али|ил|ила|ило|или|ел|ела|ело|ели|ял|яла|яло|яли|ул|ула|уло|ули|ыл|ыла|ыло|ыли|мог|смог|могла|могли|успел|успела|успели|буду|будет|будем|будут|хочу|хочет|хотим|хотят|знаю|знает|знаем|знают|вижу|видит|видим|видят)$/;

// Safe nominal/adjectival endings for productive "не-" prefixation (e.g. "несостыковки", "недопустимость")
const SAFE_NE_NOMINAL_RE =
  /(?:ость|ости|остью|остей|остям|остями|остях|ение|ения|ению|ением|ении|ений|ание|ания|анию|анием|ании|аний|овка|овки|овке|овку|овкой|овок|овкам|овками|овках|ывка|ывки|ывке|ывку|ывкой|ывок|ство|ства|ству|ством|стве|ств|изна|изны|изне|изну|изной|ота|оты|оте|оту|отой|ный|ная|ное|ные|ного|ной|ному|ным|ном|ных|ными|ский|ская|ское|ские|ского|ской|скому|ским|ском|ских|скими)$/;

/**
 * Checks if `wordLower` is a valid productive Russian compound or prefixed word
 * given a fast exact-dictionary lookup function `hasExact`.
 */
export function isValidProductiveRussianWord(
  wordLower: string,
  hasExact: (candidate: string) => boolean
): boolean {
  if (wordLower.length < 6) return false;

  // 1. Hyphenated words
  if (wordLower.includes('-')) {
    if (KNOWN_HYPHEN_WORDS.has(wordLower)) return true;

    const parts = wordLower.split('-');
    if (parts.length === 2) {
      const [left, right] = parts;
      if (left.length >= 2 && right.length >= 3) {
        // Exact reduplication of a valid 3+ letter word ("быстро-быстро", "тихо-тихо")
        if (left === right && left.length >= 3 && hasExact(left)) {
          return true;
        }
        // Reject erroneously hyphenated words whose fused form is an exact dictionary word
        // (e.g. "высоко-качественный" -> "высококачественный", "обще-доступный" -> "общедоступный")
        if (left.length >= 3 && right.length >= 4 && hasExact(left + right)) {
          return false;
        }
        // Productive hyphen prefix + valid dictionary word ("онлайн-встреча", "веб-версия")
        if (HYPHEN_PRODUCTIVE_LEFT.has(left) && hasExact(right)) {
          return true;
        }
        // Two valid Russian words joined by hyphen (each >= 4 chars, e.g. "бизнес-аналитик", "интернет-портал")
        if (left.length >= 4 && right.length >= 4 && hasExact(left) && hasExact(right)) {
          return true;
        }
        // Russian "по-" adverb with "-ски/-цки/-ому/-ему/-ьи" (including "по-турецки", "по-волчьи")
        if (
          left === 'по' &&
          /(?:ски|цки|ому|ему|ьи)$/.test(right) &&
          (hasExact(right) || hasExact(`${right}й`) || hasExact(`${right.slice(0, -1)}ой`))
        ) {
          return true;
        }
        // Russian "в-/во-" ordinal intro adverb ("в-четвёртых", "в-пятых", ...)
        if ((left === 'в' || left === 'во') && /(?:ых|их)$/.test(right) && hasExact(right)) {
          return true;
        }
        // Compass/color/compound hyphenated adjectives ("юго-восточный", "тёмно-синий", "научно-технический")
        if (
          /^(?:темно|тёмно|светло|ярко|бледно|нежно|густо|тускло|северо|юго|научно|социально|общественно|военно|торгово|учебно|физико|химико|историко|культурно|финансово|жилищно|российско|англо|русско|немецко|французско)$/.test(left) &&
          hasExact(right)
        ) {
          return true;
        }
      }
    }
    return false;
  }

  // 2. Productive "не-" with non-verb nominal/adjectival stems (e.g. "несостыковки", "недоработка")
  if (wordLower.startsWith('не') && wordLower.length >= 7) {
    const rest = wordLower.slice(2);
    if (
      rest.length >= 5 &&
      !VERB_ENDING_RE.test(rest) &&
      SAFE_NE_NOMINAL_RE.test(rest) &&
      hasExact(rest)
    ) {
      return true;
    }
  }

  // 3. Long productive compound prefixes / first stems (e.g. "двухфакторную", "кофемашина")
  for (let i = 0; i < LONG_COMPOUND_PREFIXES.length; i++) {
    const prefix = LONG_COMPOUND_PREFIXES[i];
    if (wordLower.length >= prefix.length + 4 && wordLower.startsWith(prefix)) {
      const rest = wordLower.slice(prefix.length);
      if (hasExact(rest)) {
        return true;
      }
    }
  }

  // 4. Short productive prefixes (require rest.length >= 5)
  for (let i = 0; i < SHORT_PRODUCTIVE_PREFIXES.length; i++) {
    const prefix = SHORT_PRODUCTIVE_PREFIXES[i];
    if (wordLower.length >= prefix.length + 5 && wordLower.startsWith(prefix)) {
      const rest = wordLower.slice(prefix.length);
      // «вне-» forms adjectives and nouns. A coincidental past-tense verb
      // («вне» + «доили») must not suppress checking the entire token.
      if (prefix === 'вне' && /[аяеиуы]л[аои]?(?:сь|ся)?$/.test(rest)) continue;
      if (hasExact(rest)) {
        return true;
      }
    }
  }

  // 5. Productive Russian "пол-" + consonant-initial genitive noun ("полстолетия", "полстраны", "полкилометра")
  // Excludes vowels and "л" because those require a hyphen ("пол-арбуза", "пол-литра").
  if (
    wordLower.startsWith('пол') &&
    wordLower.length >= 9 &&
    /^[бвгджзйкмнпрстфхцчшщ]/.test(wordLower.slice(3)) &&
    /[аяиыу]$/.test(wordLower) &&
    hasExact(wordLower.slice(3))
  ) {
    return true;
  }

  return false;
}
