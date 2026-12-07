import { hashString } from './lruCache';

export interface SentenceSpan {
  index: number;
  text: string;
  startOffset: number;
  endOffset: number;
  hash: string;
}

const RUSSIAN_ABBREVIATIONS = new Set([
  'г',
  'гг',
  'в',
  'вв',
  'ул',
  'пр',
  'пер',
  'д',
  'кв',
  'корп',
  'стр',
  'руб',
  'коп',
  'тыс',
  'млн',
  'млрд',
  'см',
  'ср',
  'им',
  'др',
  'проф',
  'акад',
  'рис',
  'табл',
  'гл',
  'п',
  'пп',
  'ст',
  'т',
  'е',
  'к',
  'н',
  'э',
  'т.д',
  'т.п',
  'т.е',
  'т.к',
  'н.э',
  'и.о',
]);

// Abbreviations that typically introduce a proper noun or number and NEVER end a sentence
// (e.g. "г. Москва", "ул. Ленина", "проф. Смирнов", "им. Ломоносова", "т.е. это")
const NON_TERMINAL_ABBREVIATIONS = new Set([
  'г',
  'ул',
  'пр',
  'пер',
  'д',
  'кв',
  'корп',
  'стр',
  'обл',
  'пос',
  'дер',
  'ст',
  'см',
  'ср',
  'им',
  'проф',
  'акад',
  'рис',
  'табл',
  'гл',
  'п',
  'пп',
  'т',
  'т.е',
  'т.к',
  'и.о',
]);

function getAbbreviationBeforeDot(text: string, dotIndex: number): {
  isAbbr: boolean;
  isNonTerminal: boolean;
  isInitial: boolean;
} {
  let start = dotIndex - 1;
  while (start >= 0 && /[А-Яа-яЁёA-Za-z.]/.test(text[start])) {
    start--;
  }
  const rawToken = text.slice(start + 1, dotIndex);
  const token = rawToken.toLowerCase();
  if (!token) return { isAbbr: false, isNonTerminal: false, isInitial: false };

  if (NON_TERMINAL_ABBREVIATIONS.has(token)) {
    return { isAbbr: true, isNonTerminal: true, isInitial: false };
  }
  if (RUSSIAN_ABBREVIATIONS.has(token)) {
    return { isAbbr: true, isNonTerminal: false, isInitial: false };
  }

  // Single uppercase Cyrillic/Latin initial like "А. С. Пушкин"
  if (/^[А-ЯЁA-Z]$/.test(rawToken)) {
    return { isAbbr: true, isNonTerminal: false, isInitial: true };
  }
  return { isAbbr: false, isNonTerminal: false, isInitial: false };
}

/**
 * Splits Russian text into sentences while preserving exact start/end offsets.
 * Respects abbreviations, initials, decimals, ellipsis, and paragraph breaks.
 */
export function splitIntoSentences(text: string): SentenceSpan[] {
  const spans: SentenceSpan[] = [];
  const len = text.length;
  let segStart = 0;

  const pushSegment = (rawStart: number, rawEnd: number) => {
    let s = rawStart;
    let e = rawEnd;
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    if (e <= s) return;
    const slice = text.slice(s, e);
    spans.push({
      index: spans.length,
      text: slice,
      startOffset: s,
      endOffset: e,
      hash: hashString(slice),
    });
  };

  let i = 0;
  while (i < len) {
    const ch = text[i];

    // Paragraph / hard line break always separates sentences
    if (ch === '\n') {
      pushSegment(segStart, i);
      while (i < len && text[i] === '\n') i++;
      segStart = i;
      continue;
    }

    if (ch === '.' || ch === '!' || ch === '?' || ch === '…') {
      // Skip decimals like 3.14
      if (ch === '.' && i > 0 && i + 1 < len && /\d/.test(text[i - 1]) && /\d/.test(text[i + 1])) {
        i++;
        continue;
      }

      // Advance over consecutive punctuation (..., ?!, !!)
      let endPunct = i;
      while (
        endPunct + 1 < len &&
        (text[endPunct + 1] === '.' ||
          text[endPunct + 1] === '!' ||
          text[endPunct + 1] === '?' ||
          text[endPunct + 1] === '…')
      ) {
        endPunct++;
      }

      // Include closing quotes/brackets immediately following punctuation
      let afterPunct = endPunct + 1;
      while (afterPunct < len && /[»"')\]}]/.test(text[afterPunct])) {
        afterPunct++;
      }

      const isSingleDot = ch === '.' && endPunct === i;
      const nextChar = afterPunct < len ? text[afterPunct] : '';

      // Must be followed by whitespace or end-of-text to split
      if (afterPunct >= len || /\s/.test(nextChar)) {
        if (isSingleDot) {
          const abbr = getAbbreviationBeforeDot(text, i);
          if (abbr.isAbbr) {
            let look = afterPunct;
            while (look < len && text[look] === ' ') look++;
            // Non-terminal abbreviations (г. Москва, ул. Ленина, т.е. ...) never split before another word on the same line
            if (abbr.isNonTerminal && look < len && text[look] !== '\n') {
              i = afterPunct;
              continue;
            }
            // Lowercase or digit continuation -> never split (e.g. "10.5 тыс. руб. за всё")
            if (look < len && /[а-яёa-z0-9]/.test(text[look])) {
              i = afterPunct;
              continue;
            }
            // Single-letter initial followed by uppercase surname/initial ("А. С. Пушкин")
            if (abbr.isInitial && look < len && /[А-ЯЁA-Z]/.test(text[look])) {
              i = afterPunct;
              continue;
            }
          }
        }

        pushSegment(segStart, afterPunct);
        segStart = afterPunct;
        i = afterPunct;
        continue;
      }
    }

    i++;
  }

  if (segStart < len) {
    pushSegment(segStart, len);
  }

  return spans;
}

/**
 * Finds the sentence containing a given character offset (used for synonym context).
 */
export function getSentenceAtOffset(text: string, offset: number): string {
  const sentences = splitIntoSentences(text);
  for (const s of sentences) {
    if (offset >= s.startOffset && offset <= s.endOffset) {
      return s.text;
    }
  }
  const start = Math.max(0, offset - 120);
  const end = Math.min(text.length, offset + 120);
  return text.slice(start, end).trim();
}
