import type { TextIssue } from '../types';
import { splitIntoSentences } from './sentenceSplitter';

export interface TextStatistics {
  chars: number;
  charsNoSpaces: number;
  words: number;
  sentences: number;
  avgWordsPerSentence: number;
  readingTimeLabel: string;
  clarityScore: number; // 0.0 .. 10.0 (Glavred-like clarity index)
  clarityTone: 'excellent' | 'good' | 'fair';
}

/**
 * Computes instant offline text metrics and a 0-10 clarity index.
 */
export function computeTextStatistics(
  text: string,
  issues: TextIssue[]
): TextStatistics {
  const trimmed = text.trim();
  const chars = text.length;
  const charsNoSpaces = text.replace(/\s+/g, '').length;
  const wordMatches = trimmed ? trimmed.match(/[А-Яа-яЁёA-Za-z0-9-]+/g) : null;
  const words = wordMatches ? wordMatches.length : 0;
  const sentenceCount = trimmed ? Math.max(1, splitIntoSentences(trimmed).length) : 0;
  const avgWordsPerSentence = sentenceCount > 0 ? Math.round((words / sentenceCount) * 10) / 10 : 0;

  // Average Russian reading speed: ~180 words/minute
  const seconds = Math.max(1, Math.round((words / 180) * 60));
  const readingTimeLabel =
    words === 0
      ? '0 сек'
      : seconds < 60
        ? `~${seconds} сек`
        : `~${Math.ceil(seconds / 60)} мин`;

  // Clarity index (10.0 minus weighted penalty per word count)
  let penalty = 0;
  for (const iss of issues) {
    if (iss.category === 'spelling') penalty += 0.9;
    else if (iss.category === 'punctuation') penalty += 0.7;
    else if (iss.category === 'logic') penalty += 0.8;
    else penalty += 0.45;
  }

  const denominator = Math.max(12, words);
  const normalizedPenalty = (penalty / denominator) * 18;
  const rawScore = Math.max(1.0, Math.min(10.0, 10.0 - normalizedPenalty));
  const clarityScore = Math.round(rawScore * 10) / 10;

  const clarityTone: TextStatistics['clarityTone'] =
    clarityScore >= 8.5 ? 'excellent' : clarityScore >= 6.5 ? 'good' : 'fair';

  return {
    chars,
    charsNoSpaces,
    words,
    sentences: sentenceCount,
    avgWordsPerSentence,
    readingTimeLabel,
    clarityScore,
    clarityTone,
  };
}
