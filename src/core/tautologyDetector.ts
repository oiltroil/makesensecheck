import type { TautologyMode, TextIssue } from '../types';
import { buildNonProseMask } from './textMasking';

/**
 * Common Russian function words, pronouns, prepositions, conjunctions, and auxiliary verbs
 * that naturally repeat in any text and must NOT be flagged as tautology.
 */
const RUSSIAN_STOP_WORDS = new Set([
  'быть',
  'было',
  'была',
  'были',
  'будет',
  'будут',
  'будем',
  'будете',
  'есть',
  'этого',
  'этом',
  'этой',
  'этим',
  'этих',
  'этот',
  'эту',
  'того',
  'тому',
  'такой',
  'такая',
  'такое',
  'такие',
  'таких',
  'таким',
  'свой',
  'своя',
  'своё',
  'свое',
  'свои',
  'своих',
  'своим',
  'свою',
  'наш',
  'наша',
  'наше',
  'наши',
  'наших',
  'нашим',
  'нашу',
  'ваш',
  'ваша',
  'ваше',
  'ваши',
  'ваших',
  'вашим',
  'вашу',
  'меня',
  'мне',
  'мной',
  'тебя',
  'тебе',
  'тобой',
  'него',
  'нему',
  'неё',
  'нее',
  'ними',
  'себя',
  'себе',
  'собой',
  'нами',
  'вами',
  'если',
  'чтобы',
  'чтоб',
  'потому',
  'поэтому',
  'когда',
  'тогда',
  'куда',
  'откуда',
  'здесь',
  'очень',
  'только',
  'также',
  'тоже',
  'после',
  'перед',
  'через',
  'между',
  'можно',
  'нужно',
  'надо',
  'стоит',
  'более',
  'менее',
  'даже',
  'пока',
  'потом',
  'затем',
  'всегда',
  'никогда',
  'сейчас',
  'теперь',
  'может',
  'могут',
  'можем',
  'можете',
  'хочу',
  'хочет',
  'хотим',
  'один',
  'одна',
  'одно',
  'одни',
  'одних',
  'всех',
  'всем',
  'всей',
  'всю',
  'весь',
  'самый',
  'самая',
  'самое',
  'самые',
  'который',
  'которая',
  'которое',
  'которые',
  'которых',
  'которой',
  'которому',
  'другой',
  'другая',
  'другое',
  'другие',
  'других',
  'каждый',
  'каждая',
  'каждое',
  'любой',
  'любая',
  'любое',
  'пожалуйста',
  'спасибо',
]);

const INFLECTION_ENDINGS = [
  'иями',
  'ями',
  'ами',
  'его',
  'ого',
  'ему',
  'ому',
  'ими',
  'ыми',
  'ей',
  'ой',
  'ий',
  'ый',
  'ая',
  'яя',
  'ое',
  'ее',
  'ие',
  'ые',
  'ую',
  'юю',
  'ом',
  'ем',
  'ам',
  'ям',
  'ах',
  'ях',
  'ов',
  'ев',
  'ёв',
  'ия',
  'ие',
  'ию',
  'ии',
  'ся',
  'сь',
  'ть',
  'ти',
  'ет',
  'ёт',
  'ит',
  'ут',
  'ют',
  'ат',
  'ят',
  'ем',
  'им',
  'ал',
  'ял',
  'ил',
  'ла',
  'ло',
  'ли',
  'а',
  'я',
  'у',
  'ю',
  'е',
  'и',
  'ы',
  'о',
];

export function stemRussianWord(word: string): string {
  const lower = word.toLowerCase().replace(/ё/g, 'е');
  if (lower.length <= 4) return lower;

  for (const ending of INFLECTION_ENDINGS) {
    if (lower.endsWith(ending) && lower.length - ending.length >= 4) {
      const candidate = lower.slice(0, -ending.length);
      if (candidate.endsWith('ок') && candidate.length >= 5) {
        return candidate.slice(0, -2) + 'к';
      }
      if (candidate.endsWith('ек') && candidate.length >= 5) {
        return candidate.slice(0, -2) + 'к';
      }
      return candidate;
    }
  }

  return lower;
}

export interface TautologyOccurrence {
  word: string;
  startOffset: number;
  endOffset: number;
  wordIndex: number;
  paragraphIndex: number;
}

export interface TautologyGroup {
  stem: string;
  canonicalWord: string;
  count: number;
  flaggedOccurrences: TautologyOccurrence[];
  allForms: string[];
}

function isSentenceStart(text: string, offset: number): boolean {
  let i = offset - 1;
  while (i >= 0 && /[ \t«"'(—–-]/.test(text[i])) i--;
  if (i < 0) return true;
  return /[.!?\n…]/.test(text[i]);
}

const SOFT_WINDOW_WORDS = 45;

/**
 * Finds tautologies respecting:
 * - mode: 'off' (disabled), 'soft' (3+ occurrences within a 45-word / same-or-adjacent paragraph window),
 *   or 'strict' (3+ occurrences anywhere in the text).
 * - Protects quoted product names / titles («...», "...") and mid-sentence proper nouns.
 */
export function findTautologyGroups(
  text: string,
  mode: TautologyMode = 'soft',
  maxAllowed = 2
): TautologyGroup[] {
  if (mode === 'off' || !text || text.length < 15) return [];

  // Unified masking: URLs, emails, handles, code, filenames, SKUs/IDs, and quoted phrases
  const mask = buildNonProseMask(text, { maskQuotes: true });

  const groups = new Map<
    string,
    {
      canonicalWord: string;
      occurrences: TautologyOccurrence[];
    }
  >();

  // Track paragraph index & sequential word index
  const wordRegex = /[А-Яа-яЁё]+(?:-[А-Яа-яЁё]+)*/g;
  let m: RegExpExecArray | null;
  let wordIndex = 0;
  let paragraphIndex = 0;
  let lastScanPos = 0;

  while ((m = wordRegex.exec(text)) !== null) {
    const word = m[0];
    const start = m.index;
    const end = start + word.length;

    // Count newlines since last token to track paragraphs
    for (let p = lastScanPos; p < start; p++) {
      if (text[p] === '\n') paragraphIndex++;
    }
    lastScanPos = end;
    wordIndex++;

    if (mask.isMasked(start, end)) continue;

    const lower = word.toLowerCase();
    if (lower.length < 4) continue;
    // Skip acronyms
    if (word === word.toUpperCase()) continue;
    // Skip proper nouns (capitalized words in the middle of a sentence)
    const firstChar = word[0];
    if (
      firstChar === firstChar.toUpperCase() &&
      firstChar !== firstChar.toLowerCase() &&
      !isSentenceStart(text, start)
    ) {
      continue;
    }
    if (RUSSIAN_STOP_WORDS.has(lower)) continue;

    const stem = stemRussianWord(lower);
    if (stem.length < 4 || RUSSIAN_STOP_WORDS.has(stem)) continue;

    const occ: TautologyOccurrence = {
      word,
      startOffset: start,
      endOffset: end,
      wordIndex,
      paragraphIndex,
    };

    const existing = groups.get(stem);
    if (existing) {
      existing.occurrences.push(occ);
    } else {
      groups.set(stem, {
        canonicalWord: lower,
        occurrences: [occ],
      });
    }
  }

  const repeated: TautologyGroup[] = [];

  for (const [stem, data] of groups.entries()) {
    const occs = data.occurrences;
    if (occs.length <= maxAllowed) continue;

    let flagged: TautologyOccurrence[] = [];

    if (mode === 'strict') {
      flagged = occs.slice(maxAllowed);
    } else {
      // Soft mode: flag an occurrence ONLY when there are >= 2 earlier occurrences
      // within the trailing 45-word sliding window (and within same/adjacent paragraph)
      for (let i = maxAllowed; i < occs.length; i++) {
        const cur = occs[i];
        let nearbyCount = 0;
        for (let j = i - 1; j >= 0; j--) {
          const prev = occs[j];
          const wordGap = cur.wordIndex - prev.wordIndex;
          const paraGap = cur.paragraphIndex - prev.paragraphIndex;
          if (wordGap <= SOFT_WINDOW_WORDS && paraGap <= 1) {
            nearbyCount++;
          } else {
            break;
          }
        }
        if (nearbyCount >= maxAllowed) {
          flagged.push(cur);
        }
      }
    }

    if (flagged.length > 0) {
      repeated.push({
        stem,
        canonicalWord: data.canonicalWord,
        count: occs.length,
        flaggedOccurrences: flagged,
        allForms: Array.from(new Set(occs.map((o) => o.word))),
      });
    }
  }

  return repeated.sort((a, b) => b.count - a.count);
}

function getContextSnippet(text: string, start: number, end: number): string {
  return text.slice(Math.max(0, start - 20), Math.min(text.length, end + 20)).trim();
}

export function buildTautologyIssues(
  text: string,
  mode: TautologyMode = 'soft',
  maxAllowed = 2
): TextIssue[] {
  const groups = findTautologyGroups(text, mode, maxAllowed);
  const issues: TextIssue[] = [];

  for (const group of groups) {
    const timesWord =
      group.count >= 2 && group.count <= 4
        ? `${group.count} раза`
        : `${group.count} раз`;
    const scopeHint = mode === 'soft' ? 'рядом в этом фрагменте' : 'в тексте';

    for (const occ of group.flaggedOccurrences) {
      issues.push({
        id: `msc-local-taut-${group.stem}-${occ.startOffset}`,
        category: 'style',
        originalFragment: occ.word,
        contextSnippet: getContextSnippet(text, occ.startOffset, occ.endOffset),
        replacements: [],
        explanation: `Повтор рядом: слово «${group.canonicalWord}» встречается ${scopeHint} (${timesWord}). Можно заменить синонимом или пропустить, если это важный термин.`,
        startOffset: occ.startOffset,
        endOffset: occ.endOffset,
        source: 'local',
      });
    }
  }

  return issues;
}
