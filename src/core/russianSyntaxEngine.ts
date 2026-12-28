import { clauseCommas } from './clauseBoundaries';
import type { IssueCategory, TextIssue } from '../types';
import type { MaskMatcher } from './textMasking';
import type { RussianMorphAnalyzer } from './russianMorphAnalyzer';
import {
  allowsObjectCase,
  ctx,
  governedCase,
  type RussianSyntaxOptions,
  tokenizeRussianSyntax,
} from './syntax/syntaxHelpers';
import {
  checkEarlyTokenAgreement,
  checkGovernmentAndAgreement,
} from './syntax/agreementRules';
import {
  checkClauseIntroPunctuation,
  checkParticipleAndGerundPunctuation,
} from './syntax/clausePunctuationRules';
import { resolveTsyaClauseIssue } from './syntax/tsyaClauseRules';
import { checkVocativePunctuation } from './syntax/vocativeRules';
import { checkHomophoneConjunctions } from './syntax/homophoneRules';
import { checkProductiveMorphology } from './syntax/productiveMorphRules';
import { checkParticipleAgreement } from './syntax/participleAgreementRules';
import { checkLeftAndPrepositionGovernment } from './syntax/governmentRules';
import { checkNegationRules } from './syntax/negationRules';
import { checkNumeralRules } from './syntax/numeralRules';
import {
  checkComplexPunctuation,
  checkPhraseologicalAndIdiomCommas,
} from './syntax/complexPunctuationRules';

export { allowsObjectCase, governedCase, type RussianSyntaxOptions };

/**
 * Runs offline OpenCorpora-powered Russian syntax, agreement, preposition government,
 * and participle/gerund punctuation checks (0 external calls, ~1-2 ms per paragraph).
 */
export function runRussianSyntaxCheck(
  text: string,
  mask: MaskMatcher,
  morph: RussianMorphAnalyzer,
  options: RussianSyntaxOptions
): TextIssue[] {
  if (!text || text.length < 6 || !/[А-Яа-яЁё]/.test(text)) return [];
  if (!options.enableSpelling && !options.enablePunctuation && !options.enableLogic) return [];

  const tokens = tokenizeRussianSyntax(text, mask, morph);
  if (tokens.length < 2) return [];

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

  if (options.enablePunctuation) {
    checkPhraseologicalAndIdiomCommas(text, pushIssue);
  }

  for (let i = 0; i < tokens.length; i++) {
    const t0 = tokens[i];
    if (t0.kind !== 'word') continue;

    checkProductiveMorphology(tokens, i, text, morph, options, pushIssue);

    if (options.enableSpelling) {
      checkHomophoneConjunctions(tokens, i, text, pushIssue);
      checkNegationRules(tokens, i, text, morph, options, pushIssue);
      checkNumeralRules(tokens, i, text, pushIssue);
      checkParticipleAgreement(tokens, i, pushIssue);
      checkLeftAndPrepositionGovernment(tokens, i, text, pushIssue);
      checkEarlyTokenAgreement(tokens, i, text, morph, pushIssue);
    }

    if (options.enablePunctuation) {
      checkClauseIntroPunctuation(tokens, i, text, pushIssue);
      checkComplexPunctuation(tokens, i, text, pushIssue);
    }

    if (options.enableSpelling) {
      if (checkGovernmentAndAgreement(tokens, i, text, morph, pushIssue)) {
        continue;
      }
    }

    if (options.enablePunctuation) {
      checkParticipleAndGerundPunctuation(tokens, i, text, pushIssue);
    }

    if (options.enableSpelling && (t0.lower.endsWith('тся') || t0.lower.endsWith('ться'))) {
      const tsyaFix = resolveTsyaClauseIssue(tokens, i, morph);
      if (tsyaFix) {
        pushIssue(
          `msc-local-syn-tsya-${t0.start}`,
          'spelling',
          t0.start,
          t0.end,
          t0.text,
          tsyaFix.replacements,
          tsyaFix.explanation
        );
      }
    }
  }

  if (options.enablePunctuation) {
    checkVocativePunctuation(tokens, text, pushIssue);
    issues.push(...clauseCommas(text, tokens));
  }
  return issues;
}
