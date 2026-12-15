import { describe, expect, it } from 'vitest';
import {
  CONFUSABLE_PHRASE_RULES,
  runRussianGrammarCheck,
} from '../src/core/russianGrammarRules';
import { buildNonProseMask } from '../src/core/textMasking';

describe('Декларативные JSON-правила russianPhraseRules.json', () => {
  it('не содержат дублирующихся паттернов и имеют примеры valid/invalid для каждого правила', () => {
    const seen = new Set<string>();
    for (const rule of CONFUSABLE_PHRASE_RULES) {
      const key = rule.pattern.toLowerCase().trim();
      expect(seen.has(key), `Дубль паттерна: "${key}"`).toBe(false);
      seen.add(key);
      expect(rule.replacements.length, `Нет замен у "${key}"`).toBeGreaterThan(0);
      expect(rule.invalid && rule.invalid.length > 0, `Нет invalid примера у "${key}"`).toBe(true);
      expect(rule.valid && rule.valid.length > 0, `Нет valid примера у "${key}"`).toBe(true);
    }
  });

  it('каждое правило срабатывает на своём invalid-примере и молчит на valid-примере', () => {
    const opts = {
      enableSpelling: true,
      enablePunctuation: true,
      enableLogic: true,
      enableStyle: true,
    };

    for (const rule of CONFUSABLE_PHRASE_RULES) {
      const invText = rule.invalid!;
      const invIssues = runRussianGrammarCheck(invText, buildNonProseMask(invText), opts);
      const matched = invIssues.some(
        (iss) =>
          iss.originalFragment.toLowerCase() === rule.pattern.toLowerCase() &&
          iss.replacements.some((r) => r.toLowerCase() === rule.replacements[0].toLowerCase())
      );
      expect(
        matched,
        `Правило "${rule.pattern}" не сработало на "${invText}" (получено: ${JSON.stringify(invIssues.map((i) => i.originalFragment))})`
      ).toBe(true);

      const valText = rule.valid!;
      const valIssues = runRussianGrammarCheck(valText, buildNonProseMask(valText), opts);
      const wrongTrigger = valIssues.some(
        (iss) => iss.originalFragment.toLowerCase() === rule.pattern.toLowerCase()
      );
      expect(
        wrongTrigger,
        `Ложное срабатывание правила "${rule.pattern}" на правильном тексте "${valText}"`
      ).toBe(false);
    }
  });
});
