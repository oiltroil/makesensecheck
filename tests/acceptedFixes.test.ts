import { describe, expect, it } from 'vitest';
import {
  collectCleanFixedSentences,
  isNitpickOnAcceptedFragment,
  normalizeAcceptedFragment,
} from '../src/core/acceptedFixes';
import { buildDeepCheckSystemPrompt } from '../src/core/prompts';

describe('acceptedFixes: защита от повторной оценки после «Исправить всё»', () => {
  it('возвращает только исправленные предложения без оставшихся замечаний', () => {
    const textAfterFix =
      'Привет, как дела? Мы уже отправили отчёт клиенту. Третье предложение не трогали.';
    const firstEnd = 'Привет, как дела?'.length;
    const secondStart = textAfterFix.indexOf('Мы уже');
    const secondEnd = secondStart + 'Мы уже отправили отчёт клиенту.'.length;

    const clean = collectCleanFixedSentences(
      textAfterFix,
      [
        { start: 6, end: 8 }, // comma fixed in sentence 1
        { start: secondStart + 17, end: secondStart + 22 }, // "отчёт" fixed in sentence 2
      ],
      [
        // Suppose sentence 2 still has an unfixed issue
        { startOffset: secondStart, endOffset: secondEnd - 5 },
      ]
    );

    expect(clean).toEqual(['Привет, как дела?']);
    expect(firstEnd).toBeGreaterThan(0);
  });

  it('возвращает все исправленные предложения после полного «Исправить всё»', () => {
    const textAfterFix = 'Заказ уже готов. Мы передали его курьеру.';
    const clean = collectCleanFixedSentences(
      textAfterFix,
      [
        { start: 0, end: 5 },
        { start: 20, end: 28 },
      ],
      []
    );
    expect(clean).toEqual(['Заказ уже готов.', 'Мы передали его курьеру.']);
  });

  it('блокирует повторные стилистические и логические придирки к принятой замене, но не скрывает орфографию и пунктуацию', () => {
    const accepted = new Set([
      normalizeAcceptedFragment('Мы уже проверили заказ и передали его в доставку'),
    ]);

    expect(
      isNitpickOnAcceptedFragment(
        {
          source: 'llm',
          category: 'style',
          originalFragment: 'передали его в доставку',
        },
        accepted
      )
    ).toBe(true);

    expect(
      isNitpickOnAcceptedFragment(
        {
          source: 'llm',
          category: 'logic',
          originalFragment: 'Мы уже проверили заказ и передали его в доставку',
        },
        accepted
      )
    ).toBe(true);

    // Must NOT suppress real spelling or punctuation issues
    expect(
      isNitpickOnAcceptedFragment(
        {
          source: 'llm',
          category: 'punctuation',
          originalFragment: 'передали его в доставку',
        },
        accepted
      )
    ).toBe(false);

    expect(
      isNitpickOnAcceptedFragment(
        {
          source: 'llm',
          category: 'spelling',
          originalFragment: 'проверили',
        },
        accepted
      )
    ).toBe(false);

    // Must NOT suppress local deterministic checks
    expect(
      isNitpickOnAcceptedFragment(
        {
          source: 'local',
          category: 'style',
          originalFragment: 'передали его в доставку',
        },
        accepted
      )
    ).toBe(false);
  });

  it('системный промпт требует окончательный первый вариант и запрещает вкусовые переформулировки', () => {
    const prompt = buildDeepCheckSystemPrompt(
      'neutral',
      { spelling: true, punctuation: true, logic: true, style: true },
      false
    );
    expect(prompt).toContain('не предлагай вкусовые переформулировки');
    expect(prompt).toContain('replacements[0]');
    expect(prompt).toContain('не требовало повторных правок');
  });
});
