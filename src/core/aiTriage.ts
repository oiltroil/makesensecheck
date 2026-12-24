import type { TextIssue } from '../types';
import type { LocalSpellingHint } from './prompts';
import type { SentenceSpan } from './sentenceSplitter';

const EDGE_EMOJI_RE =
  /^[\s\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]+|[\s\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]+$/gu;

// Exact, properly spelled standalone greetings, sign-offs, and brief acknowledgments.
// Kept intentionally narrow so substantive short sentences (e.g. paronyms like "Одень шапку.")
// are never skipped.
const BOILERPLATE_PHRASES = new Set([
  'привет',
  'здравствуйте',
  'добрый день',
  'доброе утро',
  'добрый вечер',
  'доброго дня',
  'приветствую',
  'ок',
  'окей',
  'хорошо',
  'понял',
  'поняла',
  'понятно',
  'принято',
  'договорились',
  'супер',
  'отлично',
  'да',
  'нет',
  'ладно',
  'спасибо',
  'большое спасибо',
  'спасибо большое',
  'благодарю',
  'понял, спасибо',
  'поняла, спасибо',
  'хорошо, спасибо',
  'хорошего дня',
  'всего доброго',
  'до свидания',
  'до связи',
  'с уважением',
]);

const SIGNOFF_COMMA_PHRASES = new Set(['с уважением']);

const HIGH_CONFIDENCE_LOCAL_HINT_RE =
  /^msc-local-(?:sp-known-|mix-|layout-|yo-)/;

export interface AiTriageOptions {
  allowMissingFinalPeriod: boolean;
  hasCustomStyleGuide: boolean;
}

export interface AiTriageResult {
  toAnalyze: SentenceSpan[];
  skippedClean: SentenceSpan[];
}

/**
 * Returns true only for clean, standalone boilerplate phrases (greetings, sign-offs,
 * brief acknowledgments) with valid punctuation.
 */
export function isTrivialBoilerplateSentence(
  text: string,
  allowMissingFinalPeriod = false
): boolean {
  const stripped = text.replace(EDGE_EMOJI_RE, '').trim();
  if (!stripped || stripped.length > 36) return false;

  const endsWithTerminal = /[.!]$/.test(stripped);
  const endsWithComma = stripped.endsWith(',');
  if (!endsWithTerminal && !endsWithComma && !allowMissingFinalPeriod) {
    return false;
  }

  const core = stripped
    .replace(/[.!,]+$/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

  if (endsWithComma) {
    return SIGNOFF_COMMA_PHRASES.has(core);
  }
  return BOILERPLATE_PHRASES.has(core);
}

/**
 * Smart hybrid triage for deep AI check:
 * - In multi-sentence messages without a custom style guide, skips clean trivial
 *   greetings/sign-offs/acknowledgments so they don't burn tokens or trigger taste nitpicks.
 * - Never skips single-sentence checks or messages where all sentences would be skipped.
 * - Never skips a sentence that already has a local issue.
 */
export function selectSentencesForAi(
  dirtySentences: SentenceSpan[],
  totalSentenceCount: number,
  localIssues: TextIssue[],
  options: AiTriageOptions
): AiTriageResult {
  if (
    dirtySentences.length === 0 ||
    totalSentenceCount < 2 ||
    options.hasCustomStyleGuide
  ) {
    return { toAnalyze: dirtySentences, skippedClean: [] };
  }

  const toAnalyze: SentenceSpan[] = [];
  const skippedClean: SentenceSpan[] = [];

  for (const s of dirtySentences) {
    const hasLocalIssue = localIssues.some(
      (issue) => issue.startOffset < s.endOffset && issue.endOffset > s.startOffset
    );
    if (!hasLocalIssue && isTrivialBoilerplateSentence(s.text, options.allowMissingFinalPeriod)) {
      skippedClean.push(s);
    } else {
      toAnalyze.push(s);
    }
  }

  // If the entire message consists only of boilerplate (e.g. "Привет! Спасибо!"),
  // keep sending it when the user explicitly ran deep check so it never silently no-ops.
  if (toAnalyze.length === 0 && dirtySentences.length === totalSentenceCount) {
    return { toAnalyze: dirtySentences, skippedClean: [] };
  }

  return { toAnalyze, skippedClean };
}

/**
 * Extracts compact hints for unambiguous local spelling/layout/yo fixes inside a batch.
 * Intentionally excludes fuzzy spelling guesses (`msc-local-sp-<offset>`) and all
 * punctuation/syntax/logic/style findings so AI can still override fuzzy guesses or
 * provide more complete punctuation fixes (e.g. closing commas).
 */
export function collectLocalSpellingHints(
  batch: SentenceSpan[],
  localIssues: TextIssue[],
  maxHints = 8
): LocalSpellingHint[] {
  if (!batch.length || !localIssues.length || maxHints <= 0) return [];

  const hints: LocalSpellingHint[] = [];
  const seen = new Set<string>();

  for (const issue of localIssues) {
    if (issue.category !== 'spelling') continue;
    if (!HIGH_CONFIDENCE_LOCAL_HINT_RE.test(issue.id)) continue;
    const replacement = issue.replacements[0]?.trim();
    const original = issue.originalFragment.trim();
    if (!original || !replacement || original === replacement) continue;

    const inBatch = batch.some(
      (s) => issue.startOffset >= s.startOffset && issue.endOffset <= s.endOffset
    );
    if (!inBatch) continue;

    const key = `${original.toLowerCase()}->${replacement.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    hints.push({ original, replacement });
    if (hints.length >= maxHints) break;
  }

  return hints;
}

export function chooseBatchConcurrency(params: {
  isLocalOnly: boolean;
  isAnonymousPollinations: boolean;
  isSlowEndpoint: boolean;
  batchCount: number;
}): number {
  if (
    params.batchCount <= 1 ||
    params.isLocalOnly ||
    params.isAnonymousPollinations ||
    params.isSlowEndpoint
  ) {
    return 1;
  }
  return Math.min(3, params.batchCount);
}
