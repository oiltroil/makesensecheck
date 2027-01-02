import type { TautologyMode, TextIssue, TextTone } from '../types';
import { runEditorialCheck } from './editorialRules';
import { runGlavredCheck } from './glavredRules';
import { runHumanizerCheck } from './humanizerRules';
import { reportIssues } from './reportRules';
import {
  applyModernRussianVocabulary,
  type DictionaryLike,
  FastRussianDictionary,
} from './fastRussianDict';
import { runLayoutMistakeCheck, convertTextLayout } from './layoutDetector';
import { LruCache } from './lruCache';
import { conflict, distinctCommaEdits, editBounds, isBatchFixable } from './issueRanges';
import { runRussianGrammarCheck } from './russianGrammarRules';
import { runRussianMorphologyCheck } from './russianMorphologyRules';
import {
  isCommonRussianTypo,
  russianPhoneticDistance,
  suggestRussianWord,
} from './russianPhoneticRanker';
import { isVocativeFirstName, runRussianPunctuationCheck } from './russianPunctuationRules';
import { dictionaryReadings, ensureRussianMorphLoaded, nextWordReadings } from './russianMorphAnalyzer';
import { governedCase, runRussianSyntaxCheck } from './russianSyntaxEngine';
import { isNumericCompoundNounPart } from './syntax/productiveMorphRules';
import { splitIntoSentences } from './sentenceSplitter';
import { buildTautologyIssues } from './tautologyDetector';
import { buildNonProseMask } from './textMasking';
import { runTypographyHints } from './typographyRules';
import { rankInContext } from './spellingContext';
import { missingSpace } from './wordBoundaries';
import { UNAMBIGUOUS_YO_MAP } from './yoDictionary';

let fastDictInstance: FastRussianDictionary | null = null;
let fastDictLoading: Promise<FastRussianDictionary> | null = null;
let lastFastDictLoadStats: { fetchMs: number; parseMs: number; totalMs: number } | null = null;
const suggestionCache = new LruCache<string[]>(2000, 30 * 60 * 1000);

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

async function loadRawRussianDictionaryTexts(): Promise<{ affText: string; dicText: string }> {
  const affUrl = chrome.runtime.getURL('dictionaries/ru.aff');
  const dicUrl = chrome.runtime.getURL('dictionaries/ru.dic');
  const [affResp, dicResp] = await Promise.all([fetch(affUrl), fetch(dicUrl)]);

  if (!affResp.ok || !dicResp.ok) {
    throw new Error('Не удалось загрузить локальный русский словарь MakeSenseCheck.');
  }

  const [affText, dicText] = await Promise.all([affResp.text(), dicResp.text()]);
  return { affText, dicText };
}

export function getFastDictLoadStats(): { fetchMs: number; parseMs: number; totalMs: number } | null {
  return lastFastDictLoadStats;
}

export function isFastRussianDictionaryLoaded(): boolean {
  return fastDictInstance !== null;
}

/**
 * Fast offline Russian dictionary (~50 ms cold start, zero heavy nspell runtime overhead).
 * Raw 3.5 MB dictionary strings are released for GC immediately after parsing.
 */
export async function getFastRussianDictionary(): Promise<FastRussianDictionary> {
  if (fastDictInstance) return fastDictInstance;
  if (fastDictLoading) return fastDictLoading;

  fastDictLoading = (async () => {
    const t0 = performance.now();
    const { affText, dicText } = await loadRawRussianDictionaryTexts();
    const tFetch = performance.now();
    const fastDict = FastRussianDictionary.parse(affText, dicText);
    applyModernRussianVocabulary(fastDict);
    const tEnd = performance.now();
    lastFastDictLoadStats = {
      fetchMs: Math.round((tFetch - t0) * 10) / 10,
      parseMs: Math.round((tEnd - tFetch) * 10) / 10,
      totalMs: Math.round((tEnd - t0) * 10) / 10,
    };
    fastDictInstance = fastDict;
    return fastDict;
  })();

  try {
    return await fastDictLoading;
  } catch (err) {
    fastDictLoading = null;
    throw err;
  }
}

/**
 * Always false in v2.3+: heavy Tier-2 nspell has been fully replaced by cached
 * FastRussianDictionary + phonetic/ЙЦУКЕН 2-edit ranking (eliminating 2-8s SW freezes).
 */
export function isFullSpellcheckerLoaded(): boolean {
  return false;
}

// OpenCorpora tags marking non-standard, distorted, slang, or misspelled words that must NOT whitelist typos.
const MORPH_NONSTANDARD_TAGS = new Set(['Erro', 'Dist', 'Infr', 'Slng', 'Arch', 'Init']);
const MORPH_PROPER_TAGS = new Set(['Name', 'Surn', 'Patr', 'Geox', 'Orgn', 'Abbr']);

// Obvious keyboard mash or unpronounceable sequences when no close dictionary candidate exists.
const OBVIOUS_GIBBERISH_RE =
  /(.)\1{2,}|[бвгджзйклмнпрстфхцчшщ]{5,}|[аеёиоуыэюя]{4,}|(?:фыва|олдж|йцук|ячсм|прол)/i;

function isObviousCyrillicTypoWithoutSuggestion(lower: string): boolean {
  if (lower.length < 4 || lower.includes('-')) return false;
  return OBVIOUS_GIBBERISH_RE.test(lower);
}
// Recognition only. Adding these forms to the suggestion dictionary would
// introduce slang as a replacement in otherwise formal correspondence.
// Accept colloquial or technical forms without proposing them as fixes.
const ACCEPT_ONLY = /^(?:разрулива(?:ть|й|йте|ешь|ет|ем|ю|ют|ла|ли|л)|заагр(?:ить|ил|или|ила|ю|ишь|ит)|кинчик(?:а|и|у|ом|ов|ам|ами|е|ах)?|политот(?:а|ой|е|у|ы)|простолюдинск(?:ая|ой|ий|ие|их|ими|им|ую|ое|ого)|пугалк(?:а|у|и|е|ой|ам|ами|ах)|штроб(?:а|у|ы|ой|е|ам|ами|ах)?|оборонк(?:а|е|и|у|ой)|репит(?:е|а|у|ом)?|родаки|родаков|магаз(?:а|у|е|ом)?|спасиб|боись|пёрл(?:ы|ов|ам|ами|ах)|прог(?:а|у|е|ой|и|ами|ах)|могёт|ути|еба(?:ть|л[аои]?)(?:ся|сь)?|еби(?:сь|тесь)|ноунейм(?:а|ов|ам|ы|е|ом|ами|ах)?|заспидранить|пкшн(?:ая|ой|ый|ые|ом|ых)|шавух(?:а|е|у|и|ой)|фурри)$/i;
const INFORMAL_WORD = /^(?:(?:скуф|думер|бумер|зумер|хилер|дамагер|читер|чит|диз|бутер|толкан|спавн|респавн|баф|дебаф|лут|гринд|крафт)(?:а|у|ом|е|ы|ов|ам|ами|ах)?|(?:хил|сидуш|бутыля)к(?:а|и|е|у|ой|ою|ам|ами|ах)|няшн(?:ый|ая|ое|ые|ого|ой|ому|ым|ую|ых|ыми|ом)|(?:скип|лут)а(?:ть|ю|ешь|ет|ем|ете|ют|л[аои]?|й|йте)|спавн(?:иться|ится|ятся|имся|итесь|ился|илась|ились)|фильм(?:ец|ца|цу|цем|це|цы|цев)|исекай|ребзь|нехило|впадлу|чё|малёх|малёха)$/i;

function isCorrectRussianWord(checker: DictionaryLike, word: string, customSet: Set<string>): boolean {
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

  // Handle Russian reflexive verbs in "-ся/-сь" whose non-reflexive base is in the exact dictionary
  // (e.g., "засчитались" -> "засчитали", "начислился" -> "начислил")
  if (lower.length >= 6 && (lower.endsWith('ся') || lower.endsWith('сь'))) {
    const base = lower.slice(0, -2);
    const checkBase = checker.correctExact ? checker.correctExact(base) : checker.correct(base);
    // «занят» is a short participle, not evidence that «занятся» exists.
    // Require a verb here, including when a noun has the same spelling.
    if (base.length >= 4 && checkBase && dictionaryReadings(base).some(p =>
      p.tag.POS === 'VERB' || p.tag.POS === 'INFN'
    )) {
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

// The first suggestion is visible even if it is unsafe for one-click
// acceptance. Avoid declaring a repeated key to be a typo if the missing
// letter interpretation produces a competing word.
function needsContextReview(typo: string, previous: string, suggestions: string[], tail: string) {
  const fix = suggestions[0].toLowerCase();
  if (previous === 'не' && fix === 'против') return false;
  if (suggestions.length > 1 && /(.)\1/.test(typo) && fix.length === typo.length - 1 &&
      suggestions.slice(1).some(s => s.length >= typo.length)) return true;
  if (previous && /^[а-яё]+$/i.test(previous)) {
    const required = governedCase(previous);
    if (required) {
      const readings = dictionaryReadings(fix);
      if (readings.length && readings.every(p => p.tag.POS === 'NOUN' || p.tag.POS === 'ADJF') &&
          readings.every(p => p.tag.CAse !== required)) return true;
    }
  }
  const right = nextWordReadings(tail);
  if (!previous && right.length && right.every(p => p.tag.POS === 'VERB' && p.tag.MOod === 'indc')) {
    const subjects = dictionaryReadings(fix).filter(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn');
    return subjects.length > 0 && !subjects.some(n => right.some(v => v.tag.NMbr === n.tag.NMbr));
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
  enableTypographyQuotes?: boolean;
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
  const grammarRanges: { start: number; end: number }[] = [];
  const pushUnique = (incoming: TextIssue[]) => {
    for (const iss of incoming) {
      const bounds = editBounds(iss);
      if (!grammarRanges.some(ex => conflict(ex, bounds))) {
        issues.push(iss);
        grammarRanges.push(bounds);
      }
    }
  };

  let loadedChecker: FastRussianDictionary | null = null;
  const loadedCustomSet = new Set(options.customDictionary.map((w) => w.toLowerCase()));
  const [checkerRes, morphAnalyzer] = await Promise.all([
    options.enableSpelling && (hasCyrillic || (options.enableLayoutFix && hasLatin))
      ? getFastRussianDictionary()
      : Promise.resolve(null),
    hasCyrillic && (options.enableSpelling || options.enablePunctuation || options.enableLogic)
      ? ensureRussianMorphLoaded()
      : Promise.resolve(null),
  ]);
  loadedChecker = checkerRes;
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
    if (morphAnalyzer) {
      pushUnique(
        runRussianSyntaxCheck(text, mask, morphAnalyzer, {
          enableSpelling: options.enableSpelling,
          enablePunctuation: options.enablePunctuation && options.enableLocalPunctuation,
          enableLogic: options.enableLogic,
          isValidWord: isValidDictWord,
        })
      );
    }
    // Run explicit team stop-words BEFORE generic spellcheck so non-dictionary slang/diminutives
    // (e.g. "промокодик" -> "промокод") receive the exact team replacement without waking nspell
    if (options.enableStyle && options.teamStopWords && options.teamStopWords.length > 0) {
      pushUnique(
        runEditorialCheck(text, mask, {
          enableGlavred: false,
          enableFillerWords: false,
          enableEuphony: false,
          enablePassiveAgent: false,
          enableConsistency: false,
          teamStopWords: options.teamStopWords,
        })
      );
    }
  }
  if (hasCyrillic && (options.enableLogic || options.enableStyle)) {
    pushUnique(reportIssues(text, mask, options.enableLogic, options.enableStyle));
  }
  const grammarCovers = (start: number, end: number) =>
    grammarRanges.some(ex => start < ex.end && ex.start < end);

  // --- PART A: Offline Russian Spelling & Layout Fix (nspell + dictionary-ru) ---
  if (loadedChecker && options.enableSpelling && (hasCyrillic || (options.enableLayoutFix && hasLatin))) {
    const checker = loadedChecker;
    const customSet = loadedCustomSet;
    // Keep suggestions influenced by a private dictionary scoped to this check.
    const cache = customSet.size ? new Map<string, string[]>() : suggestionCache;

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
      pushUnique(layoutIssues);
    }

    if (hasCyrillic) {

    // 1. Mixed Cyrillic+Latin lookalike typos (e.g. "привeт" with Latin 'e')
    const mixedRegex = /[А-Яа-яЁёA-Za-z]+/g;
    let mixedMatch: RegExpExecArray | null;
    while ((mixedMatch = mixedRegex.exec(text)) !== null) {
      const token = mixedMatch[0];
      const start = mixedMatch.index;
      const end = start + token.length;
      if (isMasked(start, end)) continue;

      const hasCyr = /[А-Яа-яЁё]/.test(token);
      const hasLat = /[A-Za-z]/.test(token);
      if (hasCyr && hasLat) {
        if (token.length > 40 || customSet.has(token.toLowerCase())) continue;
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
        // A single switched key may not be a visual lookalike, or may sit next to a Cyrillic typo (e.g. "пhавила", "рhавила").
        if ((!allMapped || !checker.correctExact(fixed)) && options.enableLayoutFix &&
          token.length >= 4 && !/[а-яё][A-Z]|[a-z][А-ЯЁ]/.test(token)) {
          const latMatches = token.match(/[a-z]/gi) ?? [];
          const cyrCount = token.length - latMatches.length;
          if (latMatches.length === 1 && cyrCount >= 3) {
            const candidate = token.replace(/[a-z]/i, c => convertTextLayout(c) ?? LATIN_TO_CYRILLIC_LOOKALIKES[c] ?? c);
            if (checker.correctExact(candidate)) {
              fixed = candidate;
              allMapped = true;
            } else if (/^[А-Яа-яЁё]+$/.test(candidate)) {
              const candLower = candidate.toLowerCase();
              const isExact = (w: string) => checker.correctExact(w);
              let sugs = suggestRussianWord(candLower, isExact, options.customDictionary);
              if (sugs.length === 0 && candLower.length >= 5) {
                // Visual Latin-Cyrillic confusion (e.g. Cyrillic 'р' typed for Latin 'p' -> 'п') or adjacent typo
                const visualAlts: Record<string, string[]> = {
                  р: ['п'],
                  п: ['р', 'н'],
                  с: ['ц', 'о'],
                  х: ['ж', 'к'],
                  у: ['и', 'ы'],
                  н: ['п', 'и'],
                  в: ['б'],
                };
                const recovered: string[] = [];
                for (let idx = 0; idx < candLower.length; idx++) {
                  const alts = visualAlts[candLower[idx]];
                  if (!alts) continue;
                  for (const alt of alts) {
                    const variant = candLower.slice(0, idx) + alt + candLower.slice(idx + 1);
                    if (isExact(variant) && !recovered.includes(variant)) {
                      recovered.push(variant);
                    }
                  }
                }
                sugs = recovered;
              }
              if (sugs.length > 0 && russianPhoneticDistance(candLower, sugs[0]) <= 1.25) {
                fixed = matchWordCase(token, sugs[0]);
                allMapped = true;
              }
            }
          }
        }
        if (allMapped && fixed !== token && isCorrectRussianWord(checker, fixed, customSet)) {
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
    const wordRegex = /(?<![\p{L}\p{N}_])[А-Яа-яЁё]+(?:-[А-Яа-яЁё]+)*(?![\p{L}\p{N}_])/gu;
    let match: RegExpExecArray | null;
    let prevWord = '';
    let prevEnd = -1;

    while ((match = wordRegex.exec(text)) !== null) {
      const word = match[0];
      const start = match.index;
      const end = start + word.length;
      const lower = word.toLowerCase();

      if (word.length > 48 || isMasked(start, end)) {
        prevWord = '';
        prevEnd = end;
        continue;
      }

      const adjacent = prevEnd >= 0 && /^[ \t]+$/.test(text.slice(prevEnd, start));
      const preceding = adjacent ? prevWord : '';
      const precedingEnd = prevEnd;
      // 2a. Accidental immediate word repetition ("и и", "на на", "в в")
      if (
        prevWord &&
        prevWord === lower &&
        adjacent &&
        // Do not remove intentional emphasis in a batch correction.
        !/^(?:очень|давно|далеко|еле|чуть|тихо|быстро|да|нет|то|вот|ну)$/.test(lower)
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

      if (lower === 'гига' && /(?:^|\s)(?:два|три|четыре)(?:[ \t]+[а-яё]+)?[ \t]+$/i.test(text.slice(Math.max(0, start - 34), start))) continue;
      if (lower === 'мана' && /^(?:какого|этого|того|моего|нашего)$/.test(preceding.toLowerCase())) continue;
      if (text[start - 1] === '-' && /\d/.test(text[start - 2] ?? '') && isNumericCompoundNounPart(lower)) continue;
      if (customSet.has(lower) || grammarCovers(start, end) || INFORMAL_WORD.test(lower) || ACCEPT_ONLY.test(lower)) continue;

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

      // Smart proper-noun classifier:
      // 1) Quoted names («Весталаб», "ВкусВилл") are always skipped.
      // 2) Mid-sentence capitalized words not in the dictionary are STILL checked for
      //    close same-initial typos of real words or known cities ("Маскве" -> "Москве",
      //    "Панедельник" -> "понедельник", "Добрый Вечир" -> "Вечер"), while genuine
      //    proper names / brands ("Эллиночка", "Астаны", "Юджайле") are skipped cleanly!
      const isCapitalized = word[0] !== word[0].toLowerCase() && word[0] === word[0].toUpperCase();
      let isMidSentenceProperCandidate = false;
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
        const beforeTrimmed = text.slice(Math.max(0, start - 80), start).replace(/[ \t]+$/, '');
        const prevSignificant = beforeTrimmed[beforeTrimmed.length - 1] ?? '';
        const isSentenceStart =
          beforeTrimmed.length === 0 ||
          /[.!?\n\r…—–]/.test(prevSignificant);
        if (!isSentenceStart) {
          isMidSentenceProperCandidate = true;
        } else if (
          /^[А-ЯЁ][а-яё]{3,}(?:очк[аиеу]|ечк[аиеу]|еньк[аиеу]|ович|евич|овна|евна|енко|чук)$/.test(
            word
          )
        ) {
          isMidSentenceProperCandidate = true;
        }
      }

      // Main fast dictionary check (skip if already covered by contextual grammar rule)
      if (!isCorrectRussianWord(checker, word, customSet)) {
        // Productive solid «пол-» + consonant-initial inanimate singular genitive noun («полторта», «полбанки», «полчашки»)
        if (
          morphAnalyzer &&
          !word.includes('-') &&
          lower.startsWith('пол') &&
          lower.length >= 7 &&
          /^[бвгджзйкмнпрстфхцчшщ]/.test(lower.slice(3)) &&
          checker.correctExact(lower.slice(3)) &&
          morphAnalyzer
            .parse(lower.slice(3))
            .some(
              (p) =>
                p.parser === 'Dictionary' &&
                p.tag.POS === 'NOUN' &&
                p.tag.CAse === 'gent' &&
                p.tag.NMbr === 'sing' &&
                !p.tag.stat.includes('anim')
            )
        ) {
          continue;
        }
        // Only accept exact standard dictionary analyses, never suffix predictions or OpenCorpora Infr/Dist/Erro/Slng entries.
        if (
          morphAnalyzer &&
          !word.includes('-') &&
          !isCommonRussianTypo(lower) &&
          morphAnalyzer.parse(lower).some((p) => {
            if (p.parser !== 'Dictionary') return false;
            if (p.word.replace(/ё/g, 'е') !== lower.replace(/ё/g, 'е')) return false;
            const hasNonStandard =
              p.tag.stat.some((t) => MORPH_NONSTANDARD_TAGS.has(t)) ||
              p.tag.flex.some((t) => MORPH_NONSTANDARD_TAGS.has(t));
            if (hasNonStandard) return false;
            if (!isCapitalized && p.tag.stat.some((t) => MORPH_PROPER_TAGS.has(t))) return false;
            return true;
          })
        ) {
          continue;
        }
        // A lowercase spelling of a known dictionary proper noun (e.g. "томск" -> "Томск",
        // "москве" -> "Москве", "ростов-на-дону" -> "Ростов-на-Дону") should suggest
        // capitalization rather than a random common-word neighbor like "томик".
        if (!isCapitalized && lower.length >= 3 && !isCommonRussianTypo(lower)) {
          const titleCase = lower.includes('-')
            ? lower
                .split('-')
                .map((part, idx) =>
                  idx > 0 && /^(?:на|де|эль|ла|ле|дю|ан|о|и)$/.test(part)
                    ? part
                    : part
                      ? part[0].toUpperCase() + part.slice(1)
                      : part
                )
                .join('-')
            : lower[0].toUpperCase() + lower.slice(1);
          const isExactProper = checker.correctExact
            ? checker.correctExact(titleCase)
            : checker.correct(titleCase);
          if (isExactProper) {
            issues.push({
              id: `msc-local-proper-case-${start}`,
              category: 'spelling',
              originalFragment: word,
              contextSnippet: getContextSnippet(text, start, end),
              replacements: [titleCase],
              requiresReview: true,
              explanation: `Имя собственное «${titleCase}» пишется с заглавной буквы.`,
              startOffset: start,
              endOffset: end,
              source: 'local',
            });
            continue;
          }
        }
        const isExactDictWord = (cand: string) =>
          customSet.has(cand.toLowerCase()) ||
          (checker.correctExact ? checker.correctExact(cand) : checker.correct(cand));
        const isCandValid = isCapitalized
          ? (cand: string) =>
              isExactDictWord(cand) ||
              isExactDictWord(cand[0].toUpperCase() + cand.slice(1))
          : (cand: string) => isExactDictWord(cand);
        const capPrefix = isCapitalized ? 'U:' : 'L:';
        const cacheKey = capPrefix + lower;
        let rankedSuggestions = cache.get(cacheKey);
        if (rankedSuggestions === undefined) {
          rankedSuggestions = suggestRussianWord(lower, isCandValid, [], 6);
          cache.set(cacheKey, rankedSuggestions);
        }

        if (morphAnalyzer && !isMidSentenceProperCandidate) {
          const nextMatch = /^[ \t]+([А-Яа-яЁё]+(?:-[А-Яа-яЁё]+)*)/.exec(text.slice(end, end + 40));
          const following = nextMatch ? nextMatch[1] : '';
          const sentTail = text.slice(end, end + 120).split(/[.!\n]/, 1)[0];
          const isQuestion = sentTail.includes('?');
          rankedSuggestions = rankInContext(rankedSuggestions, preceding, lower, morphAnalyzer, {
            following,
            clauseLeft: text.slice(Math.max(0, start - 84), start),
            isQuestion,
            isCapitalized,
          });
        } else {
          rankedSuggestions = rankedSuggestions.slice(0, 3);
        }

        if (isMidSentenceProperCandidate) {
          // Only flag a capitalized mid-sentence word if it has a very close same-first-letter
          // phonetic/transposition match (e.g. "Маскве" -> "Москве", "Панедельник" -> "понедельник").
          const top = rankedSuggestions[0];
          const isCloseSameInitialTypo =
            Boolean(top) &&
            top[0].toLowerCase() === lower[0] &&
            lower.length >= 5 &&
            russianPhoneticDistance(lower, top) <= 0.55;
          if (!isCloseSameInitialTypo) {
            continue;
          }
        }

        if (morphAnalyzer && !isMidSentenceProperCandidate && word !== word.toUpperCase() &&
            (!isCapitalized || /^[А-ЯЁ][а-яё]+$/.test(word)) &&
            (!rankedSuggestions.length || russianPhoneticDistance(lower, rankedSuggestions[0]) > 0.85)) {
          const split = missingSpace(lower, morphAnalyzer, w => checker.correctExact(w), !!rankedSuggestions.length);
          if (split) {
            issues.push({
              id: `msc-local-word-break-${start}`, source: 'local', category: 'spelling',
              startOffset: start, endOffset: end, originalFragment: word,
              contextSnippet: getContextSnippet(text, start, end),
              replacements: [matchWordCase(word, split), ...rankedSuggestions.slice(0, 2).map(s => matchWordCase(word, s))],
              explanation: 'Возможно, между словами пропущен пробел.',
            });
            continue;
          }
        }
        // An unknown name or neologism alone is too weak a signal,
        // but obvious keyboard mash / stretched letters should still be flagged.
        if (!rankedSuggestions.length) {
          if (!isMidSentenceProperCandidate && isObviousCyrillicTypoWithoutSuggestion(lower)) {
            issues.push({
              id: `msc-local-sp-${start}`,
              category: 'spelling',
              originalFragment: word,
              contextSnippet: getContextSnippet(text, start, end),
              replacements: [],
              explanation: `Слово «${word}» не найдено в словаре. Проверьте написание или добавьте в словарь.`,
              startOffset: start,
              endOffset: end,
              source: 'local',
            });
          }
          continue;
        }
        const suggestions = Array.from(
          new Set(rankedSuggestions.map((s) => matchWordCase(word, s)))
        ).slice(0, 3);

        // Keep a mistyped «пожалуйста» and the commas around it together.
        // Consume only the word and its leading space, never the verb's markup.
        if (options.enablePunctuation && options.enableLocalPunctuation &&
            suggestions[0] === 'пожалуйста' && preceding &&
            dictionaryReadings(preceding).some(p => p.tag.MOod === 'impr')) {
          const left = precedingEnd;
          const suffix = /^[ \t]+[а-яё]/i.test(text.slice(end, end + 32)) ? ',' : '';
          issues.push({
            id: 'msc-local-sp-known-please-' + start, source: 'local', category: 'spelling',
            originalFragment: text.slice(left, end), startOffset: left, endOffset: end,
            replacements: [',' + text.slice(left, start) + 'пожалуйста' + suffix],
            contextSnippet: getContextSnippet(text, left, end),
            explanation: 'В просьбе «пожалуйста» пишется с «й» и выделяется запятыми.',
          });
          continue;
        }
        issues.push({
          id: `msc-local-sp-${isCommonRussianTypo(lower) ? 'known-' : ''}${start}`,
          category: 'spelling',
          originalFragment: word,
          contextSnippet: getContextSnippet(text, start, end),
          replacements: suggestions,
          requiresReview: !isCommonRussianTypo(lower) && needsContextReview(lower, preceding, suggestions, text.slice(end, end + 48)),
          explanation: `Возможная опечатка или орфографическая ошибка в слове «${word}».`,
          startOffset: start,
          endOffset: end,
          source: 'local',
        });
      }
    }
    }
  }

  // Keep the comma independent from the greeting, even when the greeting
  // itself is misspelled. The name still needs manual confirmation.
  if (options.enableLocalPunctuation && options.enablePunctuation) {
    for (const issue of issues.slice()) {
      if (issue.category !== 'spelling' || !isBatchFixable(issue) ||
          loadedCustomSet.has(issue.originalFragment.toLowerCase()) ||
          !/^(?:привет|здравствуй|здравствуйте|спасибо)$/i.test(issue.replacements[0])) continue;
      const start = issue.endOffset;
      const name = /^([ \t]+)([А-ЯЁ][а-яё]{2,18})(?=[!?.\n]|$)/.exec(text.slice(start));
      if (!name || !isVocativeFirstName(name[2]) || isMasked(start, start + name[0].length)) continue;
      pushUnique([{
        id: 'msc-local-p2-vocname2-' + start, source: 'local', category: 'punctuation',
        originalFragment: name[0], startOffset: start, endOffset: start + name[0].length,
        replacements: [',' + name[0]], contextSnippet: getContextSnippet(text, start, start + name[0].length),
        explanation: 'Обращение после приветствия отделяется запятой.',
      }]);
    }
  }

  // A repaired relative pronoun itself needs a comma. Keep the two
  // edits disjoint and keep the original UTF-16 offsets throughout.
  if (options.enableLocalPunctuation && options.enablePunctuation) {
    for (const issue of issues.slice()) {
      if (issue.category !== 'spelling' || !isBatchFixable(issue) ||
          loadedCustomSet.has(issue.originalFragment.toLowerCase())) continue;
      const corrected = issue.replacements[0].toLowerCase();
      const left = text.slice(Math.max(0, issue.startOffset - 95), issue.startOffset);
      const right = text.slice(issue.endOffset, issue.endOffset + 70);
      const anchor = /([а-яё]+)([ \t]+)$/i.exec(left);
      if (!anchor || anchor[1].length < 2) continue;
      // The dictionary also reads «в» and «с» as nouns (letters). Never
      // split a preposition from its pronoun, even while repairing a typo.
      const readings = dictionaryReadings(anchor[1].toLowerCase());
      if (readings.some(p => p.tag.POS === 'PREP')) continue;
      const relative = /^котор(?:ый|ая|ое|ые|ого|ой|ых|ым|ыми|ую|ому|ом)$/.test(corrected) &&
        readings.some(p => p.tag.POS === 'NOUN') &&
        right.split(/[.,;:!?\n]/, 1)[0].trim().split(/\s+/).slice(0, 6)
          .some(w => dictionaryReadings(w.toLowerCase()).some(p => p.tag.MOod === 'indc'));
      if (!relative) continue;
      const start = issue.startOffset - anchor[0].length;
      if (isMasked(start, issue.startOffset)) continue;
      pushUnique([{ id: 'msc-local-relative-' + start, category: 'punctuation', source: 'local',
        startOffset: start, endOffset: issue.startOffset, originalFragment: anchor[0],
        replacements: [anchor[1] + ',' + anchor[2]], explanation: 'Отделите придаточную часть запятой.',
        contextSnippet: getContextSnippet(text, start, issue.endOffset) }]);
    }
  }

  // A corrected predicate can expose a missing comma. Re-evaluate only
  // adjacent conjunctions, without feeding any other fixes back into spelling.
  // Anchor the insertion at the space so both edits survive a single undo step.
  if (options.enableLocalPunctuation && options.enablePunctuation &&
      /[ \t](?:что|если|когда|где|почему)[ \t]/i.test(text)) {
    const commaOffsets = new Set(issues.filter(i => i.category === 'punctuation').map(i => editBounds(i).start));
    for (const issue of issues.slice()) {
      if (issue.category !== 'spelling' || loadedCustomSet.has(issue.originalFragment.toLowerCase()) ||
          (!isBatchFixable(issue) && !/^(?:казалось|показалось|выяснилось|оказалось)$/i.test(issue.replacements[0] ?? ''))) continue;
      const start = issue.endOffset;
      const after = text.slice(start, start + 96);
      const match = /^([ \t]+)(что|если|когда|где|почему)(?![\p{L}\d_-])[ \t]+([а-яё]+)(?![\p{L}\d_-])/iu.exec(after);
      if (!match || /^(?:угодно|попало|бы|то|ли|нибудь|либо|за|только)$/i.test(match[3])) continue;
      const head = issue.replacements[0].toLowerCase();
      const marker = match[2].toLowerCase();
      const asks = /^(?:не )?(?:знаю|знаем|знаете|знает|понимаю|понимаем|помню|помним|скажите|подскажите|уточните)$/.test(head);
      if (!(asks && marker !== 'если') &&
          !(marker === 'что' && /^(?:извините|извини|простите|прости|уверен[аы]?|казалось|кажется|верить|думаю|считаю|сказал[аои]?|сообщил[аои]?)$/.test(head)) &&
          !(marker === 'если' && /^(?:против|изменить|нравится|понравилось)$/.test(head))) continue;
      const tail = after.slice(match[1].length + marker.length).split(/[.,;:!?\n]/, 1)[0].trim();
      if (!/^уверен[аы]?$/.test(head) && !tail.split(/\s+/).slice(0, 5).some(w => dictionaryReadings(w.toLowerCase())
        .some(p => ['VERB', 'INFN', 'PRTS', 'PRED'].includes(p.tag.POS ?? '')))) continue;
      const fragment = match[1] + match[2], end = start + fragment.length;
      if (isMasked(start, end) || commaOffsets.has(start)) continue;
      commaOffsets.add(start);
      issues.push({
        id: 'msc-local-dependent-' + start, requiresReview: !isBatchFixable(issue), source: 'local', category: 'punctuation',
        originalFragment: fragment, startOffset: start, endOffset: end, replacements: [',' + fragment],
        contextSnippet: getContextSnippet(text, start, end),
        explanation: 'Перед придаточной частью нужна запятая.',
      });
    }
  }

  // A repaired sentence-initial introductory word or «если честно» can expose
  // a missing comma right after it. Anchor the comma at the following space so
  // both spelling and punctuation edits apply in one undoable batch.
  if (options.enableLocalPunctuation && options.enablePunctuation) {
    const commaOffsets = new Set(issues.filter(i => i.category === 'punctuation').map(i => editBounds(i).start));
    for (const issue of issues.slice()) {
      if (issue.category !== 'spelling' || !isBatchFixable(issue) ||
          loadedCustomSet.has(issue.originalFragment.toLowerCase())) continue;
      const repaired = issue.replacements[0].toLowerCase();
      const left = text.slice(Math.max(0, issue.startOffset - 24), issue.startOffset);
      const isStart = issue.startOffset === 0 || /(?:^|[.!?\n])[ \t]*$/.test(left);
      const isIfHonestly = repaired === 'честно' && /(?:^|[.!?\n])[ \t]*если[ \t]+$/i.test(left);
      const isIntroWord = isStart && /^(?:кажется|казалось|наверное|возможно|кстати|похоже|конечно|в общем)$/.test(repaired);
      if (!isIfHonestly && !isIntroWord) continue;
      const start = issue.endOffset;
      const after = text.slice(start, start + 96);
      const next = /^([ \t]+)(я|мы|ты|вы|он|она|оно|они|всё|все|стоит|нужно|надо)(?![\p{L}\d_-])/iu.exec(after);
      if (!next) continue;
      const tail = after.slice(next[0].length).split(/[.,;:!?\n]/, 1)[0].trim();
      if (!tail.split(/\s+/).slice(0, 5).some(w => dictionaryReadings(w.toLowerCase())
        .some(p => ['VERB', 'INFN', 'PRTS', 'PRED', 'ADJS'].includes(p.tag.POS ?? '')))) continue;
      const fragment = next[0], end = start + fragment.length;
      if (isMasked(start, end) || commaOffsets.has(start)) continue;
      commaOffsets.add(start);
      issues.push({
        id: 'msc-local-intro-after-typo-' + start,
        source: 'local',
        category: 'punctuation',
        originalFragment: fragment,
        startOffset: start,
        endOffset: end,
        replacements: [',' + fragment],
        contextSnippet: getContextSnippet(text, issue.startOffset, end),
        explanation: 'Отделите вводное слово или оборот запятой.',
      });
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
          id: `msc-local-p-swapped-${start}`,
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

      // B5. Hyphen (or double-hyphen) with spaces instead of Russian em-dash: " - " / " -- " -> " — "
      // Works after Cyrillic, @mentions, #hashtags, Latin brands (Telegram - это...), quotes and parens,
      // while skipping arithmetic ("10 - 5"), pure non-Cyrillic code/CLI, and masked code/URL spans.
      if ((options.enableAutoDash ?? false) && /[А-Яа-яЁё]/.test(text)) {
        const hyphenAsDash = /(?<=[^\s])([ \t]+-{1,2}[ \t]+)(?=[^\s])/g;
        while ((m = hyphenAsDash.exec(text)) !== null) {
          const start = m.index;
          const dashSpan = m[1];
          const end = start + dashSpan.length;
          const leftChar = text[start - 1] ?? '';
          const rightChar = text[end] ?? '';
          // Only check mask on the dash span itself (NOT on an adjacent @mention / #hashtag!)
          if (isMasked(start, end)) continue;
          // Skip arithmetic subtraction ("10 - 5", "2026 - 2024")
          if (/\d/.test(leftChar) && /\d/.test(rightChar)) continue;
          // Require prose-like boundary characters (avoid ASCII art, arrows, bullets)
          if (!/[А-Яа-яЁёA-Za-z0-9»)"\uFFFC]/.test(leftChar) || !/[А-Яа-яЁёA-Za-z0-9«("\uFFFC]/.test(rightChar)) {
            continue;
          }
          // Require Cyrillic on at least one neighboring word (so English/CLI "foo - bar" or "cmd - v" isn't touched)
          const leftWord = text.slice(Math.max(0, start - 32), start).match(/[\p{L}\p{N}_@#-]+$/u)?.[0] ?? '';
          const rightWord = text.slice(end, Math.min(text.length, end + 32)).match(/^[\p{L}\p{N}_@#-]+/u)?.[0] ?? '';
          const hasNeighborCyrillic = /[А-Яа-яЁё]/.test(leftWord) || /[А-Яа-яЁё]/.test(rightWord);
          if (!hasNeighborCyrillic) continue;
          // Avoid single-letter Latin CLI flags after spaces ("флаг - v")
          if (dashSpan.trim() === '-' && /^[A-Za-z]$/.test(rightWord)) continue;
          issues.push({
            id: `msc-local-p-dash-${start}`,
            category: 'punctuation',
            originalFragment: dashSpan,
            contextSnippet: getContextSnippet(text, Math.max(0, start - 16), Math.min(text.length, end + 16)),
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

    // B6. Straight double quotes around Russian phrases -> Russian guillemets «...» (opt-in editorial toggle)
    if (options.enableStyle && (options.enableTypographyQuotes ?? false)) {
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

  // --- PART C: Offline Glavred Clarity & Bureaucracy Filter (0 API tokens) ---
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

  // --- PART C2: Offline Humanizer AI-Tell Filter (0 API tokens) ---
  if (options.enableStyle && (options.enableHumanizerFilter ?? false) && (hasCyrillic || hasLatin)) {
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

    const enableEditorialGlavred = options.enableLogic && options.enableGlavredFilter;
    const enableFillerWords = options.enableStyle && (options.enableFillerWords ?? false);
    const enableEuphony = options.enableStyle && (options.enableEuphonyCheck ?? false);
    const enablePassiveAgent = options.enableStyle && (options.enableHumanizerFilter ?? false);
    const enableConsistency =
      (options.enableConsistencyCheck ?? false) && (options.enableStyle || options.enableSpelling);

    if (
      enableEditorialGlavred ||
      enableFillerWords ||
      enableEuphony ||
      enablePassiveAgent ||
      enableConsistency
    ) {
      pushUnique(
        runEditorialCheck(text, mask, {
          enableGlavred: enableEditorialGlavred,
          enableFillerWords,
          enableEuphony,
          enablePassiveAgent,
          enableConsistency,
          tone: options.tone,
        })
      );
    }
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
  if (options.enableStyle && (options.enableLongSentenceHint ?? false) && hasCyrillic) {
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

  const enabled = {
    spelling: options.enableSpelling, punctuation: options.enablePunctuation,
    logic: options.enableLogic, style: options.enableStyle,
  };
  // Later typography and style passes also produce suggestions directly.
  // Resolve by actual edit, so identical insertions collapse, while a typo
  // next to a missing comma can be fixed in the same transaction.
  const selected = new Set<string>();
  return distinctCommaEdits(issues.filter(i => enabled[i.category] &&
    !i.originalFragment.includes('\uFFFC') &&
    text.slice(i.startOffset, i.endOffset) === i.originalFragment &&
    !(i.category === 'spelling' && loadedCustomSet.has(i.originalFragment.toLowerCase()))
  )).filter(issue => {
    const { start, end } = editBounds(issue);
    const key = issue.category + ':' + start + ':' + end;
    if (selected.has(key)) return false;
    selected.add(key);
    return true;
  }).sort((a, b) => a.startOffset - b.startOffset || a.endOffset - b.endOffset);
}
