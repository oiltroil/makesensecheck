import type { TextIssue } from '../types';
import { chooseEdits, isBatchFixable } from './issueRanges';
import { runLocalSpellcheck } from './localSpellcheck';
import { russianPhoneticDistance } from './russianPhoneticRanker';

const WORD_TOKEN_RE = /[А-Яа-яЁёA-Za-z]+(?:-[А-Яа-яЁёA-Za-z]+)*/g;

export interface AiSpellingRepairOptions {
  customDictionary?: string[];
  /** Additional trusted source text (e.g. full paragraph or document) whose tokens must never be altered. */
  contextText?: string;
}

function collectSourceWords(originalText: string, contextText?: string): Set<string> {
  const words = new Set<string>();
  const scan = (input?: string) => {
    if (!input) return;
    let match: RegExpExecArray | null;
    WORD_TOKEN_RE.lastIndex = 0;
    while ((match = WORD_TOKEN_RE.exec(input)) !== null) {
      words.add(match[0].toLowerCase());
    }
  };
  scan(originalText);
  scan(contextText);
  return words;
}

function isSwap(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let k = 0;
  while (k < a.length && a[k] === b[k]) k++;
  return k + 1 < a.length && a[k] === b[k + 1] && a[k + 1] === b[k] && a.slice(k + 2) === b.slice(k + 2);
}

function oneEditAway(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let k = 0;
  while (k < a.length && a[k] === b[k]) k++;
  if (a.length < b.length) return a.slice(k) === b.slice(k + 1);
  if (a.length > b.length) return a.slice(k + 1) === b.slice(k);
  return a.slice(k + 1) === b.slice(k + 1) || isSwap(a, b);
}

function isUniqueRussianPhoneticMatch(origLower: string, replacements: string[]): boolean {
  if (replacements.length === 0) return false;
  const first = replacements[0].toLowerCase();
  if (!/^[а-яё]+$/u.test(first) || !oneEditAway(origLower, first)) return false;
  if (russianPhoneticDistance(origLower, first) > 0.4) return false;
  const firstNoYo = first.replace(/ё/g, 'е');
  return replacements.slice(1).every((other) => {
    const otherLower = other.toLowerCase();
    if (otherLower.replace(/ё/g, 'е') === firstNoYo) return true;
    if (!oneEditAway(origLower, otherLower)) return true;
    return russianPhoneticDistance(origLower, otherLower) >= 0.85;
  });
}

function pickSafeAiSpellingRepair(
  issue: TextIssue,
  sourceWords: Set<string>,
  customSet: Set<string>,
  originalLower: string,
  contextLower: string
): string | null {
  if (issue.category !== 'spelling' || issue.source !== 'local' || issue.replacements.length === 0) {
    return null;
  }
  const orig = issue.originalFragment;
  if (!orig || /[\r\n\uFFFC]/.test(orig)) return null;

  const origLower = orig.toLowerCase();
  const isSingleWord = !/\s/.test(orig);
  if (isSingleWord) {
    if (sourceWords.has(origLower) || customSet.has(origLower)) return null;
  } else if (originalLower.includes(origLower) || (contextLower && contextLower.includes(origLower))) {
    return null;
  }

  // Priority 1: If the LLM corrupted a word that existed verbatim in the original/context text
  // (e.g. "мероприятие" -> "мераприятие", "чётко" -> "чотко"), restore that exact word.
  if (isSingleWord && origLower.length >= 4) {
    for (const rep of issue.replacements) {
      if (!rep || /\s/.test(rep) || /[\r\n\uFFFC]/.test(rep)) continue;
      const repLower = rep.toLowerCase();
      if (
        sourceWords.has(repLower) &&
        (rep === issue.replacements[0] || oneEditAway(origLower, repLower))
      ) {
        return rep;
      }
    }
  }

  // Priority 2: High-precision unambiguous offline spelling fix (known typos, mixed Cyrillic/Latin,
  // duplicated words, or unique 1-edit Russian dictionary match).
  if (isBatchFixable(issue)) {
    return issue.replacements[0];
  }

  // Priority 3: Unambiguous Russian phonetic typo introduced by the LLM
  // (e.g. "достафку" -> "доставку", "чотко" -> "чётко", where the top candidate is a pure
  // Russian phonetic confusion <= 0.4 and no competing non-е/ё candidate is close).
  if (
    isSingleWord &&
    issue.id.startsWith('msc-local-sp-') &&
    origLower.length >= 5 &&
    /^[а-яё]+$/u.test(origLower) &&
    isUniqueRussianPhoneticMatch(origLower, issue.replacements)
  ) {
    return issue.replacements[0];
  }

  return null;
}

/**
 * Automatically repairs obvious Russian spelling typos introduced by an LLM
 * (e.g. "мераприятие" -> "мероприятие", "достафку" -> "доставку", mixed Latin/Cyrillic letters)
 * while strictly preserving words from the user's original text, context, and custom dictionary.
 */
export async function repairAiRussianText(
  originalText: string,
  candidateText: string,
  options: AiSpellingRepairOptions = {}
): Promise<string> {
  if (!candidateText.trim() || !/[А-Яа-яЁё]/.test(candidateText)) {
    return candidateText;
  }

  const customDictionary = options.customDictionary ?? [];
  let issues: TextIssue[];
  try {
    issues = await runLocalSpellcheck(candidateText, {
      customDictionary,
      enableSpelling: true,
      enablePunctuation: false,
      enableLogic: false,
      enableStyle: false,
      enableYoification: false,
      enableLocalPunctuation: false,
      enableAutoDash: false,
      enableTypographyQuotes: false,
      enableGlavredFilter: false,
      enableHumanizerFilter: false,
      enableLongSentenceHint: false,
      enableLayoutFix: true,
      enableFillerWords: false,
      enableEuphonyCheck: false,
      enableConsistencyCheck: false,
      tautologyMode: 'off',
      teamStopWords: [],
    });
  } catch {
    return candidateText;
  }

  if (issues.length === 0) return candidateText;

  const sourceWords = collectSourceWords(originalText, options.contextText);
  const customSet = new Set(customDictionary.map((w) => w.toLowerCase()));
  const originalLower = originalText.toLowerCase();
  const contextLower = (options.contextText ?? '').toLowerCase();

  const repairs: TextIssue[] = [];
  for (const issue of issues) {
    const replacement = pickSafeAiSpellingRepair(
      issue,
      sourceWords,
      customSet,
      originalLower,
      contextLower
    );
    if (replacement && replacement !== issue.originalFragment) {
      repairs.push({ ...issue, replacements: [replacement] });
    }
  }

  if (repairs.length === 0) return candidateText;

  const chosen = chooseEdits(candidateText, repairs);
  if (chosen.size === 0) return candidateText;

  let repaired = candidateText;
  for (const edit of chosen.keys()) {
    repaired =
      repaired.slice(0, edit.start) +
      edit.replacement +
      repaired.slice(edit.start + edit.originalFragment.length);
  }
  return repaired;
}

/**
 * Repairs LLM-introduced spelling typos inside deep-check replacement suggestions.
 * If a replacement collapses back to originalFragment after repair (meaning the LLM only
 * suggested a misspelled version of the original word), that replacement is dropped.
 */
export async function repairAiIssueReplacements(
  fullText: string,
  issues: TextIssue[],
  customDictionary: string[] = []
): Promise<TextIssue[]> {
  if (issues.length === 0) return issues;

  const result: TextIssue[] = [];
  for (const issue of issues) {
    if (issue.source !== 'llm' || issue.replacements.length === 0) {
      result.push(issue);
      continue;
    }

    let changed = false;
    const repairedList: string[] = [];
    const seen = new Set<string>();
    for (const rawRep of issue.replacements) {
      const fixed = await repairAiRussianText(issue.originalFragment, rawRep, {
        customDictionary,
        contextText: fullText,
      });
      if (fixed !== rawRep) changed = true;
      if (!fixed || seen.has(fixed)) continue;
      seen.add(fixed);
      repairedList.push(fixed);
    }

    result.push(changed ? { ...issue, replacements: repairedList } : issue);
  }
  return result;
}
