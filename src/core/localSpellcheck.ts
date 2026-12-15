import nspell from 'nspell';
import type { TautologyMode, TextIssue, TextTone } from '../types';
import { runEditorialCheck } from './editorialRules';
import { runGlavredCheck } from './glavredRules';
import { runHumanizerCheck } from './humanizerRules';
import { runLayoutMistakeCheck } from './layoutDetector';
import { runRussianGrammarCheck } from './russianGrammarRules';
import { runRussianMorphologyCheck } from './russianMorphologyRules';
import { suggestRussianWord } from './russianPhoneticRanker';
import { runRussianPunctuationCheck } from './russianPunctuationRules';
import { splitIntoSentences } from './sentenceSplitter';
import { buildTautologyIssues } from './tautologyDetector';
import { buildNonProseMask } from './textMasking';
import { runTypographyHints } from './typographyRules';
import { UNAMBIGUOUS_YO_MAP } from './yoDictionary';

type NSpellInstance = ReturnType<typeof nspell>;

let spellcheckerInstance: NSpellInstance | null = null;
let spellcheckerLoading: Promise<NSpellInstance> | null = null;

// Cyrillic-Latin homoglyph mapping (common keyboard layout mistakes inside Russian words)
const LATIN_TO_CYRILLIC_LOOKALIKES: Record<string, string> = {
  a: 'а',
  A: 'А',
  c: 'с',
  C: 'С',
  e: 'е',
  E: 'Е',
  o: 'о',
  O: 'О',
  p: 'р',
  P: 'Р',
  x: 'х',
  X: 'Х',
  y: 'у',
  H: 'Н',
  K: 'К',
  M: 'М',
  T: 'Т',
  B: 'В',
};

function matchWordCase(source: string, target: string): string {
  if (!target) return target;
  if (source === source.toUpperCase() && source.length > 1) {
    return target.toUpperCase();
  }
  const first = source[0];
  if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

function getContextSnippet(text: string, start: number, end: number): string {
  const ctxStart = Math.max(0, start - 20);
  const ctxEnd = Math.min(text.length, end + 20);
  return text.slice(ctxStart, ctxEnd).trim();
}

/**
 * Lazily loads the offline Russian Hunspell dictionary (dictionary-ru)
 * bundled in dist/dictionaries/ru.{aff,dic}.
 */
export async function getRussianSpellchecker(): Promise<NSpellInstance> {
  if (spellcheckerInstance) return spellcheckerInstance;
  if (spellcheckerLoading) return spellcheckerLoading;

  spellcheckerLoading = (async () => {
    const affUrl = chrome.runtime.getURL('dictionaries/ru.aff');
    const dicUrl = chrome.runtime.getURL('dictionaries/ru.dic');
    const [affResp, dicResp] = await Promise.all([fetch(affUrl), fetch(dicUrl)]);

    if (!affResp.ok || !dicResp.ok) {
      throw new Error('Не удалось загрузить локальный русский словарь MakeSenseCheck.');
    }

    const [affText, dicText] = await Promise.all([affResp.text(), dicResp.text()]);
    const checker = nspell(affText, dicText);

    // Add modern Russian IT / support / everyday vocabulary WITH Hunspell affix models
    // so nspell automatically recognizes all Russian case/number/tense inflections!
    const modeledNounsMasc = [
      'чат',
      'скриншот',
      'скринкаст',
      'фидбэк',
      'фидбек',
      'саппорт',
      'тикет',
      'дедлайн',
      'митап',
      'промпт',
      'чатбот',
      'фронтенд',
      'бэкенд',
      'фуллстек',
      'деплой',
      'рефакторинг',
      'релиз',
      'багфикс',
      'таск',
      'трекер',
      'браузер',
      'телеграм',
      'мессенджер',
      'подкаст',
      'блогер',
      'маркетплейс',
      'кешбэк',
      'кэшбэк',
      'кэш',
      'кеш',
      'провайдер',
      'токен',
      'эндпоинт',
      'коммит',
      'пуллреквест',
      'мердж',
      'воркер',
      'виджет',
      'интерфейс',
      'контент',
      'оверлей',
      'попап',
      'тултип',
      'синонимайзер',
      'канцелярит',
      'плеоназм',
      'баннер',
      'аккаунт',
      'логин',
      'пароль',
      'сервис',
      'клиент',
      'профиль',
      'сайт',
      'домен',
      'плагин',
      'смайлик',
      'эмодзи',
      'стикер',
      'бот',
      'пост',
      'репост',
      'лайк',
      'дизлайк',
      'коммент',
      'фолловер',
      'подписчик',
      'менеджер',
      'дизайнер',
      'разработчик',
      'тестировщик',
      'копирайтер',
      'фрилансер',
      'бренд',
      'тренд',
      'гайд',
      'чек-лист',
      'чеклист',
      'дашборд',
      'апдейт',
      'баг',
      'патч',
      'скрипт',
      'сервер',
      'хостинг',
      'трафик',
      'таргет',
      'оффер',
      'лид',
      'кейс',
      'инсайт',
      'воркшоп',
      'вебинар',
      'онбординг',
      'скролл',
      'свайп',
      'клик',
      'даблклик',
      'ховер',
      'фокус',
      'дропдаун',
      'модал',
      'инпут',
      'кэшбек',
      'промокод',
      'бонус',
      'кешбек',
      'ролл',
      'бокс',
      'лутбокс',
      'чизкейк',
      'круассан',
      'сэндвич',
      'маффин',
      'меланж',
      'стафилококк',
      'саппик',
      'вайб',
      'кринж',
      'рилс',
      'самовывоз',
      'предзаказ',
      'курьер',
      'созвон',
      'стартап',
      'подрядчик',
      'менеджмент',
      'брендинг',
      'ретеншн',
      'раф',
    ];
    for (const w of modeledNounsMasc) {
      checker.add(w, 'блокнот');
    }

    const modeledAdjectives = [
      'релизный',
      'кастомный',
      'дефолтный',
      'акционный',
      'бонусный',
      'скидочный',
      'тестовый',
      'офлайновый',
      'онлайновый',
    ];
    for (const w of modeledAdjectives) {
      checker.add(w, 'новый');
    }

    const modeledNounsFem = [
      'фича',
      'техподдержка',
      'поддержка',
      'рассылка',
      'подписка',
      'настройка',
      'обновка',
      'кнопка',
      'вкладка',
      'ссылка',
      'аватарка',
      'фотка',
      'картинка',
      'сторис',
      'аналитика',
      'метрика',
      'сальмонелла',
      'удалёнка',
      'удаленка',
    ];
    for (const w of modeledNounsFem) {
      checker.add(w, 'карта');
    }

    const modeledNounsFemIa = [
      'листерия',
      'эмпатия',
      'кастомизация',
      'валидация',
      'синхронизация',
      'авторизация',
      'аутентификация',
      'верификация',
      'персонализация',
      'компенсация',
      'детализация',
      'оптимизация',
      'автоматизация',
      'локализация',
      'ёфикация',
      'тавтология',
      'геолокация',
      'регистрация',
      'интеграция',
      'презентация',
      'коммуникация',
      'модерация',
      'конверсия',
      'релокация',
    ];
    for (const w of modeledNounsFemIa) {
      checker.add(w, 'история');
    }

    const modeledInvariants = [
      'онлайн',
      'офлайн',
      'оффлайн',
      'локально',
      'эспрессо',
      'американо',
      'маккиато',
      'фраппе',
      'капучино',
      'латте',
      'матча',
      'смузи',
      'брауни',
      'бариста',
      'кофейня',
      'кофейни',
      'кофейне',
      'кофейню',
      'кофейней',
      'кофеен',
      'кофейням',
      'кофейнями',
      'кофейнях',
      'выгорание',
      'выгорания',
      'выгорании',
      'нейросеть',
      'нейросети',
      'нейросетей',
      'нейросетями',
      'нейросетях',
      'апи',
      'репозиторий',
      'репозитория',
      'репозитории',
      'репозиториев',
      'кэширование',
      'кэширования',
      'кэшировании',
      'расширение',
      'расширения',
      'расширении',
      'расширений',
      'приложение',
      'приложения',
      'приложении',
      'приложений',
      'обновление',
      'обновления',
      'обновлении',
      'уведомление',
      'уведомления',
      'уведомлений',
      'сообщение',
      'сообщения',
      'сообщений',
      'ок',
      'окей',
      'норм',
      'плиз',
      'сорри',
      'спс',
      'пж',
      'прив',
      'угу',
      'ага',
      'сдэк',
      'дринкит',
      'пачка',
      'юджайл',
      'юзедеск',
    ];
    for (const w of modeledInvariants) {
      checker.add(w);
    }

    const modeledVerbs = [
      ['начислить', 'отчислить'],
      ['начислиться', 'случиться'],
      ['зачислить', 'отчислить'],
      ['перечислить', 'отчислить'],
      ['засчитать', 'прочитать'],
      ['засчитаться', 'остаться'],
      ['отписать', 'написать'],
      ['отписаться', 'подписаться'],
      ['созвониться', 'позвонить'],
      ['залогиниться', 'случиться'],
      ['разлогиниться', 'случиться'],
      ['зафикситься', 'случиться'],
      ['апдейтиться', 'случиться'],
      ['кастомизировать', 'организовать'],
      ['продублировать', 'организовать'],
      ['синхронизировать', 'организовать'],
      ['валидировать', 'организовать'],
      ['подгрузить', 'погрузить'],
      ['догрузить', 'погрузить'],
      ['отгрузить', 'погрузить'],
      ['скроллить', 'строить'],
      ['кликнуть', 'крикнуть'],
      ['лайкнуть', 'крикнуть'],
      ['пофиксить', 'строить'],
      ['задеплоить', 'строить'],
      ['закоммитить', 'строить'],
      ['заскринить', 'строить'],
      ['зарегать', 'прочитать'],
      ['гуглить', 'строить'],
      ['загуглить', 'строить'],
    ] as const;
    for (const [verb, model] of modeledVerbs) {
      checker.add(verb, model);
    }

    spellcheckerInstance = checker;
    return checker;
  })();

  try {
    return await spellcheckerLoading;
  } catch (err) {
    spellcheckerLoading = null;
    throw err;
  }
}

function isCorrectRussianWord(checker: NSpellInstance, word: string, customSet: Set<string>): boolean {
  const lower = word.toLowerCase();
  if (customSet.has(lower)) return true;
  if (checker.correct(word) || checker.correct(lower)) return true;

  // Handle hyphenated Russian words (e.g. "кто-то", "по-русски", "бизнес-план", "онлайн-курс")
  if (word.includes('-')) {
    const parts = word.split('-').filter(Boolean);
    if (
      parts.length >= 2 &&
      parts.every(
        (p) =>
          p.length <= 2 ||
          customSet.has(p.toLowerCase()) ||
          checker.correct(p) ||
          checker.correct(p.toLowerCase())
      )
    ) {
      return true;
    }
  }

  // Handle Russian adverbs / short neuter adjectives in "-о" derived from valid "-ый/-ой/-ий/-ое" adjectives
  // (e.g., "обрывочно" from "обрывочный"/"обрывочное")
  if (lower.length >= 6 && lower.endsWith('о')) {
    const stem = lower.slice(0, -1);
    if (
      checker.correct(`${stem}ое`) ||
      checker.correct(`${stem}ый`) ||
      checker.correct(`${stem}ий`) ||
      checker.correct(`${stem}ой`)
    ) {
      return true;
    }
  }

  // Handle Russian reflexive verbs in "-ся/-сь" whose non-reflexive base is in the dictionary
  // (e.g., "засчитались" -> "засчитали", "начислился" -> "начислил")
  if (lower.length >= 6 && (lower.endsWith('ся') || lower.endsWith('сь'))) {
    const base = lower.slice(0, -2);
    if (base.length >= 4 && checker.correct(base)) {
      return true;
    }
  }

  // Try ё-normalized fallback if user typed 'е' instead of 'ё' (when yoification is disabled)
  if (lower.includes('е')) {
    const yoTarget = UNAMBIGUOUS_YO_MAP[lower];
    if (yoTarget && checker.correct(yoTarget)) {
      return true;
    }
  }

  return false;
}

export interface LocalCheckOptions {
  customDictionary: string[];
  enableSpelling: boolean;
  enablePunctuation: boolean;
  enableLogic: boolean;
  enableStyle: boolean;
  enableYoification: boolean;
  enableLocalPunctuation: boolean;
  enableAutoDash?: boolean;
  enableGlavredFilter: boolean;
  enableHumanizerFilter?: boolean;
  enableLongSentenceHint?: boolean;
  enableLayoutFix: boolean;
  enableFillerWords?: boolean;
  enableEuphonyCheck?: boolean;
  enableConsistencyCheck?: boolean;
  tone?: TextTone;
  teamStopWords?: Array<{ word: string; replacement?: string }>;
  tautologyMode: TautologyMode;
}

/**
 * Level 1: Instant offline Russian spellcheck + layout fix + mini punctuation + Glavred + tautology (0 API calls).
 */
export async function runLocalSpellcheck(
  text: string,
  options: LocalCheckOptions
): Promise<TextIssue[]> {
  if (!text.trim()) {
    return [];
  }

  const issues: TextIssue[] = [];

  // Unified masking: URLs, emails, handles, hashtags, code blocks, filenames, SKUs/order IDs
  const mask = buildNonProseMask(text);
  const isMasked = (start: number, end: number) => mask.isMasked(start, end);

  const hasCyrillic = /[А-Яа-яЁё]/.test(text);
  const hasLatin = /[A-Za-z]/.test(text);

  // --- PART A0: High-Precision Offline Russian Grammar, Morphology & Advanced Commas (0 ms) ---
  const pushUnique = (incoming: TextIssue[]) => {
    for (const iss of incoming) {
      const overlaps = issues.some(
        (ex) => iss.startOffset < ex.endOffset && ex.startOffset < iss.endOffset
      );
      if (!overlaps) {
        issues.push(iss);
      }
    }
  };

  let loadedChecker: NSpellInstance | null = null;
  const loadedCustomSet = new Set(options.customDictionary.map((w) => w.toLowerCase()));
  if (options.enableSpelling && (hasCyrillic || (options.enableLayoutFix && hasLatin))) {
    loadedChecker = await getRussianSpellchecker();
  }
  const isValidDictWord = loadedChecker
    ? (w: string) => isCorrectRussianWord(loadedChecker!, w, loadedCustomSet)
    : undefined;

  if (hasCyrillic) {
    pushUnique(
      runRussianPunctuationCheck(
        text,
        mask,
        options.enablePunctuation && options.enableLocalPunctuation
      )
    );
    pushUnique(
      runRussianGrammarCheck(text, mask, {
        enableSpelling: options.enableSpelling,
        enablePunctuation: options.enablePunctuation && options.enableLocalPunctuation,
        enableLogic: options.enableLogic,
        enableStyle: options.enableStyle,
        isValidWord: isValidDictWord,
      })
    );
    pushUnique(
      runRussianMorphologyCheck(text, mask, {
        enableSpelling: options.enableSpelling,
        isValidWord: isValidDictWord,
      })
    );
  }
  const grammarCovers = (start: number, end: number) =>
    issues.some((ex) => start < ex.endOffset && ex.startOffset < end);

  // --- PART A: Offline Russian Spelling & Layout Fix (nspell + dictionary-ru) ---
  if (loadedChecker && options.enableSpelling && (hasCyrillic || (options.enableLayoutFix && hasLatin))) {
    const checker = loadedChecker;
    const customSet = loadedCustomSet;

    // Typography hints that benefit from dictionary check (double Shift caps "ПРивет", symbols, ranges, nested quotes, ё-homographs)
    if (hasCyrillic) {
      pushUnique(
        runTypographyHints(text, mask, {
          enableLocalPunctuation: options.enablePunctuation && options.enableLocalPunctuation,
          enableYoification: options.enableYoification,
          isValidWord: (w) => isCorrectRussianWord(checker, w, customSet),
        })
      );
    }

    // 0. Wrong keyboard layout (QWERTY -> ЙЦУКЕН, e.g. "ghbdtn" -> "привет")
    if (options.enableLayoutFix && hasLatin) {
      const layoutIssues = runLayoutMistakeCheck(text, mask, (w) =>
        isCorrectRussianWord(checker, w, customSet)
      );
      issues.push(...layoutIssues);
    }

    if (hasCyrillic) {

    // 1. Mixed Cyrillic+Latin lookalike typos (e.g. "привeт" with Latin 'e')
    const mixedRegex = /[А-Яа-яЁёA-Za-z]+/g;
    let mixedMatch: RegExpExecArray | null;
    const mixedCheckedOffsets = new Set<number>();
    while ((mixedMatch = mixedRegex.exec(text)) !== null) {
      const token = mixedMatch[0];
      const start = mixedMatch.index;
      const end = start + token.length;
      if (isMasked(start, end)) continue;

      const hasCyr = /[А-Яа-яЁё]/.test(token);
      const hasLat = /[A-Za-z]/.test(token);
      if (hasCyr && hasLat) {
        let fixed = '';
        let allMapped = true;
        for (const ch of token) {
          if (/[A-Za-z]/.test(ch)) {
            if (LATIN_TO_CYRILLIC_LOOKALIKES[ch]) {
              fixed += LATIN_TO_CYRILLIC_LOOKALIKES[ch];
            } else {
              allMapped = false;
              break;
            }
          } else {
            fixed += ch;
          }
        }
        if (allMapped && fixed !== token && isCorrectRussianWord(checker, fixed, customSet)) {
          mixedCheckedOffsets.add(start);
          issues.push({
            id: `msc-local-mix-${start}`,
            category: 'spelling',
            originalFragment: token,
            contextSnippet: getContextSnippet(text, start, end),
            replacements: [fixed],
            explanation: 'Смешана русская и латинская раскладка в одном слове.',
            startOffset: start,
            endOffset: end,
            source: 'local',
          });
        }
      }
    }

    // 2. Russian word spellcheck via nspell + dictionary-ru
    const wordRegex = /[А-Яа-яЁё]+(?:-[А-Яа-яЁё]+)*/g;
    let match: RegExpExecArray | null;
    let prevWord = '';
    let prevEnd = -1;

    while ((match = wordRegex.exec(text)) !== null) {
      const word = match[0];
      const start = match.index;
      const end = start + word.length;
      const lower = word.toLowerCase();

      if (isMasked(start, end) || mixedCheckedOffsets.has(start)) {
        prevWord = lower;
        prevEnd = end;
        continue;
      }

      // 2a. Accidental immediate word repetition ("и и", "на на", "в в")
      if (
        prevWord &&
        prevWord === lower &&
        prevEnd >= 0 &&
        /^[ \t]+$/.test(text.slice(prevEnd, start))
      ) {
        const repeatStart = prevEnd - prevWord.length;
        const repeatFragment = text.slice(repeatStart, end);
        issues.push({
          id: `msc-local-dup-${repeatStart}`,
          category: 'spelling',
          originalFragment: repeatFragment,
          contextSnippet: getContextSnippet(text, repeatStart, end),
          replacements: [text.slice(repeatStart, prevEnd)],
          explanation: `Случайный повтор слова «${lower}» подряд.`,
          startOffset: repeatStart,
          endOffset: end,
          source: 'local',
        });
      }

      prevWord = lower;
      prevEnd = end;

      // Skip single letters, pure uppercase abbreviations (e.g. ООО, РФ, МГУ, СССР),
      // and attached Russian gender/plural suffix parens like "Уважаемый(ая)", "документ(ы)"
      if (word.length <= 1) continue;
      if (word.length <= 5 && word === word.toUpperCase()) continue;
      if (
        word.length <= 3 &&
        word === lower &&
        text[start - 1] === '(' &&
        text[end] === ')' &&
        /[а-яё]/i.test(text[start - 2] ?? '')
      ) {
        continue;
      }

      // Optional unambiguous yoification
      if (options.enableYoification && UNAMBIGUOUS_YO_MAP[lower]) {
        const yoWord = UNAMBIGUOUS_YO_MAP[lower];
        if (yoWord !== lower && !customSet.has(lower)) {
          const replacement = matchWordCase(word, yoWord);
          issues.push({
            id: `msc-local-yo-${start}`,
            category: 'spelling',
            originalFragment: word,
            contextSnippet: getContextSnippet(text, start, end),
            replacements: [replacement],
            explanation: `Рекомендуется написание через «ё»: «${replacement}».`,
            startOffset: start,
            endOffset: end,
            source: 'local',
          });
          continue;
        }
      }

      // Skip capitalized proper nouns:
      // 1) inside quotes («Весталаб», "ВкусВилл")
      // 2) mid-sentence names/cities/brands (e.g. "Эллиночка", "Астана", "Дринкит")
      // 3) clear Russian diminutive/patronymic/surname forms even at sentence start ("Эллиночка, привет!")
      const isCapitalized = word[0] !== word[0].toLowerCase() && word[0] === word[0].toUpperCase();
      if (isCapitalized && /^[А-ЯЁ][а-яё-]+$/.test(word)) {
        const beforeCh = text[start - 1] ?? '';
        const afterCh = text[end] ?? '';
        if (
          (beforeCh === '«' && afterCh === '»') ||
          (beforeCh === '"' && afterCh === '"') ||
          (beforeCh === '„' && afterCh === '“')
        ) {
          continue;
        }
        const beforeTrimmed = text.slice(0, start).replace(/[ \t]+$/, '');
        const prevSignificant = beforeTrimmed[beforeTrimmed.length - 1] ?? '';
        const isSentenceStart =
          beforeTrimmed.length === 0 ||
          /[.!?\n\r…—–]/.test(prevSignificant);
        if (!isSentenceStart) {
          continue;
        }
        if (
          /^[А-ЯЁ][а-яё]{3,}(?:очк[аиеу]|ечк[аиеу]|еньк[аиеу]|ович|евич|овна|евна|енко|чук)$/.test(
            word
          )
        ) {
          continue;
        }
      }

      // Main nspell dictionary check (skip if already covered by contextual grammar rule)
      if (!grammarCovers(start, end) && !isCorrectRussianWord(checker, word, customSet)) {
        const rawSuggestions = checker.suggest(lower);
        const rankedSuggestions = suggestRussianWord(
          lower,
          (cand) => isCorrectRussianWord(checker, cand, customSet),
          rawSuggestions
        );
        const suggestions = Array.from(
          new Set(rankedSuggestions.map((s) => matchWordCase(word, s)))
        ).slice(0, 3);

        issues.push({
          id: `msc-local-sp-${start}`,
          category: 'spelling',
          originalFragment: word,
          contextSnippet: getContextSnippet(text, start, end),
          replacements: suggestions,
          explanation:
            suggestions.length > 0
              ? `Возможная опечатка или орфографическая ошибка в слове «${word}».`
              : `Слово «${word}» не найдено в словаре. Проверьте написание или добавьте в словарь.`,
          startOffset: start,
          endOffset: end,
          source: 'local',
        });
      }
    }
    }
  }

  // --- PART B: Offline Level-1 Mini Punctuation & Russian Typography (0 ms, 0 API calls) ---
  if (options.enableLocalPunctuation && hasCyrillic) {
    if (options.enablePunctuation) {
      const punctRanges: Array<[number, number]> = [];
      const overlapsPunct = (s: number, e: number) =>
        punctRanges.some(([ps, pe]) => s < pe && ps < e);

      // B0. Swapped space around comma/semicolon/colon: "привет ,как" -> "привет, как"
      const swappedSpacePunct = /([А-Яа-яЁё0-9»)])([ \t]+)([,;:])([А-Яа-яЁё])/g;
      let m: RegExpExecArray | null;
      while ((m = swappedSpacePunct.exec(text)) !== null) {
        const full = m[0];
        const start = m.index;
        const end = start + full.length;
        if (isMasked(start, end)) continue;
        punctRanges.push([start, end]);
        issues.push({
          id: `msc-local-p-nospace-${start}`,
          category: 'punctuation',
          originalFragment: full,
          contextSnippet: getContextSnippet(text, start, end),
          replacements: [`${m[1]}${m[3]} ${m[4]}`],
          explanation: `Пробел должен стоять после знака «${m[3]}», а не перед ним.`,
          startOffset: start,
          endOffset: end,
          source: 'local',
        });
      }

      // B1. Extra space before punctuation: "слово ," -> "слово,"
      const spaceBeforePunct = /([А-Яа-яЁё0-9»)])([ \t]+)([.,!?;:])(?=\s|$|[»"'\]])/g;
      while ((m = spaceBeforePunct.exec(text)) !== null) {
        const full = m[0];
        const punct = m[3];
        const start = m.index;
        const end = start + full.length;
        if (isMasked(start, end) || overlapsPunct(start, end)) continue;
        // Skip emoticons like " :)" or " ;)"
        const nextChar = text[end] ?? '';
        if ((punct === ':' || punct === ';') && /[()DРpP/\\]/.test(nextChar)) continue;
        const fixed = `${m[1]}${punct}`;
        punctRanges.push([start, end]);
        issues.push({
          id: `msc-local-p-spbefore-${start}`,
          category: 'punctuation',
          originalFragment: full,
          contextSnippet: getContextSnippet(text, start, end),
          replacements: [fixed],
          explanation: `Лишний пробел перед знаком «${punct}».`,
          startOffset: start,
          endOffset: end,
          source: 'local',
        });
      }

      // B2. Missing space after comma / semicolon / colon between Russian words: "привет,как" -> "привет, как"
      const noSpaceAfterPunct = /([А-Яа-яЁё])([,;:])([А-Яа-яЁё])/g;
      while ((m = noSpaceAfterPunct.exec(text)) !== null) {
        const full = m[0];
        const start = m.index;
        const end = start + full.length;
        if (isMasked(start, end) || overlapsPunct(start, end)) continue;
        const fixed = `${m[1]}${m[2]} ${m[3]}`;
        punctRanges.push([start, end]);
        issues.push({
          id: `msc-local-p-nospace-${start}`,
          category: 'punctuation',
          originalFragment: full,
          contextSnippet: getContextSnippet(text, start, end),
          replacements: [fixed],
          explanation: `После знака «${m[2]}» нужен пробел.`,
          startOffset: start,
          endOffset: end,
          source: 'local',
        });
      }

      // B3. Missing space after sentence-ending punctuation before capitalized Russian word: "дом.Он" -> "дом. Он"
      const noSpaceAfterDot = /([а-яё]{2,})([.!?])([А-ЯЁ][а-яё]+)/g;
      while ((m = noSpaceAfterDot.exec(text)) !== null) {
        const full = m[0];
        const start = m.index;
        const end = start + full.length;
        if (isMasked(start, end)) continue;
        const fixed = `${m[1]}${m[2]} ${m[3]}`;
        issues.push({
          id: `msc-local-p-dotspace-${start}`,
          category: 'punctuation',
          originalFragment: full,
          contextSnippet: getContextSnippet(text, start, end),
          replacements: [fixed],
          explanation: `После знака «${m[2]}» перед новым предложением нужен пробел.`,
          startOffset: start,
          endOffset: end,
          source: 'local',
        });
      }

      // B4. Double or multiple spaces inside a line
      const multiSpace = /([^\s\n])([ ]{2,})([^\s\n])/g;
      while ((m = multiSpace.exec(text)) !== null) {
        const spacesStart = m.index + m[1].length;
        const spacesEnd = spacesStart + m[2].length;
        if (isMasked(spacesStart, spacesEnd)) continue;
        const full = m[0];
        const start = m.index;
        const end = start + full.length;
        issues.push({
          id: `msc-local-p-dblsp-${spacesStart}`,
          category: 'punctuation',
          originalFragment: full,
          contextSnippet: getContextSnippet(text, start, end),
          replacements: [`${m[1]} ${m[3]}`],
          explanation: 'Лишние повторяющиеся пробелы между словами.',
          startOffset: start,
          endOffset: end,
          source: 'local',
        });
      }

      // B5. Hyphen with spaces instead of Russian em-dash: " - " -> " — " (can be toggled off)
      if (options.enableAutoDash ?? true) {
        const hyphenAsDash = /([А-Яа-яЁё0-9»)]) - ([А-Яа-яЁё0-9«(])/g;
        while ((m = hyphenAsDash.exec(text)) !== null) {
          const start = m.index + m[1].length;
          const end = start + 3; // " - "
          if (isMasked(start, end)) continue;
          issues.push({
            id: `msc-local-p-dash-${start}`,
            category: 'punctuation',
            originalFragment: ' - ',
            contextSnippet: getContextSnippet(text, m.index, m.index + m[0].length),
            replacements: [' — '],
            explanation: 'В русском тексте между словами вместо дефиса используется длинное тире (—).',
            startOffset: start,
            endOffset: end,
            source: 'local',
          });
        }
      }

      // B7. Stray spaces inside parentheses or guillemets: "( слово )" -> "(слово)", "« слово »" -> "«слово»"
      const innerSpaceBrackets = /(\([ \t]+|[ \t]+\)|«[ \t]+|[ \t]+»)/g;
      while ((m = innerSpaceBrackets.exec(text)) !== null) {
        const start = m.index;
        const end = start + m[0].length;
        if (isMasked(start, end) || overlapsPunct(start, end)) continue;
        const fixed = m[0].replace(/[ \t]+/g, '');
        punctRanges.push([start, end]);
        issues.push({
          id: `msc-local-p-brsp-${start}`,
          category: 'punctuation',
          originalFragment: m[0],
          contextSnippet: getContextSnippet(text, start, end),
          replacements: [fixed],
          explanation: 'Внутри скобок и кавычек лишние пробелы не ставятся.',
          startOffset: start,
          endOffset: end,
          source: 'local',
        });
      }

      // B8. Missing space before opening parenthesis after a Russian word: "слово(детали)" -> "слово (детали)"
      // Skips Russian gender/plural inflection parens like "сотрудник(и)", "написал(а)", "уважаемый(ая)"
      const missingSpaceBeforeParen = /([а-яё]{2,})\(([А-Яа-яЁё]+)/g;
      while ((m = missingSpaceBeforeParen.exec(text)) !== null) {
        const innerPreview = m[2];
        const afterInner = text[m.index + m[0].length] ?? '';
        if (afterInner === ')' && innerPreview.length <= 3 && innerPreview === innerPreview.toLowerCase()) {
          continue;
        }
        const start = m.index;
        const end = start + m[1].length + 2; // Keep highlight tight on "слово(д"
        if (isMasked(start, end) || overlapsPunct(start, end)) continue;
        punctRanges.push([start, end]);
        issues.push({
          id: `msc-local-p-paren-${start}`,
          category: 'punctuation',
          originalFragment: `${m[1]}(${innerPreview[0]}`,
          contextSnippet: getContextSnippet(text, start, end),
          replacements: [`${m[1]} (${innerPreview[0]}`],
          explanation: 'Перед открывающей скобкой нужен пробел.',
          startOffset: start,
          endOffset: end,
          source: 'local',
        });
      }

      // B9. Excessive punctuation spam: "!!!!" -> "!", "????" -> "?"
      const spamPunct = /([!?])\1{3,}/g;
      while ((m = spamPunct.exec(text)) !== null) {
        const start = m.index;
        const end = start + m[0].length;
        if (isMasked(start, end)) continue;
        issues.push({
          id: `msc-local-p-spam-${start}`,
          category: 'style',
          originalFragment: m[0],
          contextSnippet: getContextSnippet(text, start, end),
          replacements: [m[1]],
          explanation: 'Слишком много повторяющихся знаков подряд: достаточно одного.',
          startOffset: start,
          endOffset: end,
          source: 'local',
        });
      }

      // B10. Number glued directly to Russian unit: "500руб" -> "500 руб", "15мин" -> "15 мин"
      const gluedUnit = /(?<![A-Za-zА-Яа-яЁё0-9])(\d+)(руб\.?|тыс\.?|млн\.?|млрд\.?|км|см|мм|кг|гр|мин\.?|сек\.?|дн\.?)(?![А-Яа-яЁёA-Za-z0-9])/gi;
      while ((m = gluedUnit.exec(text)) !== null) {
        const start = m.index;
        const end = start + m[0].length;
        if (isMasked(start, end)) continue;
        issues.push({
          id: `msc-local-p-unit-${start}`,
          category: 'punctuation',
          originalFragment: m[0],
          contextSnippet: getContextSnippet(text, start, end),
          replacements: [`${m[1]} ${m[2]}`],
          explanation: 'Между числом и единицей измерения ставится пробел.',
          startOffset: start,
          endOffset: end,
          source: 'local',
        });
      }

      // B11. Accidental CAPS LOCK phrase (3+ consecutive Cyrillic words in ALL CAPS, >= 14 chars)
      const capsPhrase = /(?<![А-Яа-яЁё])([А-ЯЁ]{2,}(?:[ \t]+[А-ЯЁ]{2,}){2,})(?![А-Яа-яЁё])/g;
      while ((m = capsPhrase.exec(text)) !== null) {
        const frag = m[1];
        if (frag.length < 14) continue;
        const words = frag.split(/[ \t]+/);
        // Skip sequences of short abbreviations (like "ООО РФ МГУ")
        const longWords = words.filter((w) => w.length >= 4);
        if (longWords.length < 2) continue;
        const start = m.index;
        const end = start + frag.length;
        if (isMasked(start, end)) continue;
        const lower = frag.toLowerCase();
        const sentenceCased = lower[0].toUpperCase() + lower.slice(1);
        issues.push({
          id: `msc-local-caps-${start}`,
          category: 'style',
          originalFragment: frag,
          contextSnippet: getContextSnippet(text, start, end),
          replacements: [sentenceCased, lower],
          explanation: 'Похоже, случайно включён Caps Lock: текст капсом воспринимается как крик.',
          startOffset: start,
          endOffset: end,
          source: 'local',
        });
      }
    }

    // B6. Straight double quotes around Russian phrases -> Russian guillemets «...»
    if (options.enableStyle) {
      const straightQuotes = /"([^"\n]{2,80})"/g;
      let qm: RegExpExecArray | null;
      while ((qm = straightQuotes.exec(text)) !== null) {
        const inner = qm[1];
        const start = qm.index;
        const end = start + qm[0].length;
        if (isMasked(start, end)) continue;
        // Only flag natural Russian phrases, never JSON / code snippets
        if (!/[А-Яа-яЁё]/.test(inner) || /[{}=;<>\\]/.test(inner)) continue;
        // Skip if already flagged as nested quote inside «...»
        if (issues.some((ex) => start < ex.endOffset && ex.startOffset < end)) continue;
        issues.push({
          id: `msc-local-st-quotes-${start}`,
          category: 'style',
          originalFragment: qm[0],
          contextSnippet: getContextSnippet(text, start, end),
          replacements: [`«${inner}»`],
          explanation: 'В русской типографике рекомендуется использовать кавычки-«ёлочки».',
          startOffset: start,
          endOffset: end,
          source: 'local',
        });
      }
    }
  }

  // --- PART C: Offline Glavred Clarity & Bureaucracy Filter (0 ms, 0 API tokens) ---
  if (options.enableLogic && options.enableGlavredFilter && hasCyrillic) {
    const glavredIssues = runGlavredCheck(text, mask);
    for (const gl of glavredIssues) {
      const overlapsExisting = issues.some(
        (ex) => gl.startOffset < ex.endOffset && ex.startOffset < gl.endOffset
      );
      if (!overlapsExisting) {
        issues.push(gl);
      }
    }
  }

  // --- PART C2: Offline Humanizer AI-Tell Filter (0 ms, 0 API tokens) ---
  if (options.enableStyle && (options.enableHumanizerFilter ?? true) && (hasCyrillic || hasLatin)) {
    pushUnique(runHumanizerCheck(text, mask));
  }

  // --- PART C3: Extended Offline Editorial, Fillers, Genitive Chains, Euphony, Team Stop-Words & вы/Вы Consistency ---
  if (hasCyrillic) {
    // Also run non-dictionary typography hints if spelling was disabled
    if (!loadedChecker && options.enablePunctuation && options.enableLocalPunctuation) {
      pushUnique(
        runTypographyHints(text, mask, {
          enableLocalPunctuation: true,
          enableYoification: options.enableYoification,
        })
      );
    }

    pushUnique(
      runEditorialCheck(text, mask, {
        enableGlavred: options.enableLogic && options.enableGlavredFilter,
        enableFillerWords: options.enableStyle && (options.enableFillerWords ?? true),
        enableEuphony: options.enableStyle && (options.enableEuphonyCheck ?? true),
        enablePassiveAgent: options.enableStyle && (options.enableHumanizerFilter ?? true),
        enableConsistency: (options.enableConsistencyCheck ?? true) && (options.enableStyle || options.enableSpelling),
        tone: options.tone,
        teamStopWords: options.enableStyle ? options.teamStopWords : undefined,
      })
    );
  }

  // --- PART D: Smart Tautology Detection (off / soft proximity window / strict) ---
  if (options.enableStyle && options.tautologyMode !== 'off' && hasCyrillic) {
    const tautologyIssues = buildTautologyIssues(text, options.tautologyMode, 2);
    for (const taut of tautologyIssues) {
      const overlapsExisting = issues.some(
        (ex) => taut.startOffset < ex.endOffset && ex.startOffset < taut.endOffset
      );
      if (!overlapsExisting) {
        issues.push(taut);
      }
    }
  }

  // --- PART E: Offline Overloaded / Long Sentence Hint (0 ms, 0 API tokens) ---
  if (options.enableStyle && (options.enableLongSentenceHint ?? true) && hasCyrillic) {
    const sentences = splitIntoSentences(text);
    for (const s of sentences) {
      if (s.text.includes('\n')) continue;
      if (/^(?:[-•*–—]|\d+[.)])\s/.test(s.text)) continue;
      if (isMasked(s.startOffset, s.endOffset)) continue;

      const words = s.text.match(/[А-Яа-яЁёA-Za-z]+(?:-[А-Яа-яЁёA-Za-z]+)*/g) ?? [];
      const wordCount = words.length;
      if (wordCount < 26) continue;

      const pauseMarks = (s.text.match(/[,;—]/g) ?? []).length;
      if (wordCount >= 32 || (wordCount >= 26 && pauseMarks >= 4)) {
        const overlapsExisting = issues.some(
          (ex) => s.startOffset < ex.endOffset && ex.startOffset < s.endOffset
        );
        if (!overlapsExisting) {
          issues.push({
            id: `msc-local-long-${s.startOffset}`,
            category: 'style',
            originalFragment: s.text,
            contextSnippet: s.text.slice(0, 90),
            replacements: [],
            explanation: `Перегруженное предложение (${wordCount} сл., знаков пауз: ${pauseMarks}). Разбейте его на 2 коротких, чтобы мысль читалась легче и не терялась логика.`,
            startOffset: s.startOffset,
            endOffset: s.endOffset,
            source: 'local',
          });
        }
      }
    }
  }

  return issues.sort((a, b) => a.startOffset - b.startOffset || a.endOffset - b.endOffset);
}
