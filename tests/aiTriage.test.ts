import { describe, expect, it } from 'vitest';
import {
  chooseBatchConcurrency,
  collectLocalSpellingHints,
  isTrivialBoilerplateSentence,
  selectSentencesForAi,
} from '../src/core/aiTriage';
import { buildDeepCheckUserPrompt } from '../src/core/prompts';
import { splitIntoSentences } from '../src/core/sentenceSplitter';
import type { TextIssue } from '../src/types';

function makeIssue(overrides: Partial<TextIssue>): TextIssue {
  return {
    id: 'msc-local-sp-known-0',
    category: 'spelling',
    originalFragment: 'ошыбка',
    startOffset: 0,
    endOffset: 6,
    replacements: ['ошибка'],
    explanation: 'Опечатка.',
    source: 'local',
    ...overrides,
  };
}

describe('Умная эскалация (Smart Triage) и передача локальных подсказок в ИИ', () => {
  it('распознаёт чистые шаблонные приветствия/прощания, но не пропускает содержательные короткие фразы', () => {
    expect(isTrivialBoilerplateSentence('Добрый день!')).toBe(true);
    expect(isTrivialBoilerplateSentence('Спасибо!')).toBe(true);
    expect(isTrivialBoilerplateSentence('С уважением,')).toBe(true);
    expect(isTrivialBoilerplateSentence('Хорошего дня! 😊')).toBe(true);
    expect(isTrivialBoilerplateSentence('Понял, спасибо.')).toBe(true);

    // Without terminal punctuation when allowMissingFinalPeriod is false -> NOT skipped
    expect(isTrivialBoilerplateSentence('Добрый день', false)).toBe(false);
    expect(isTrivialBoilerplateSentence('Добрый день', true)).toBe(true);

    // Substantive short sentences with potential paronyms/errors must NEVER be treated as boilerplate
    expect(isTrivialBoilerplateSentence('Одень шапку.')).toBe(false);
    expect(isTrivialBoilerplateSentence('Абонемент недоступен.')).toBe(false);
    expect(isTrivialBoilerplateSentence('Добрый день, Иван!')).toBe(false);
    expect(isTrivialBoilerplateSentence('Здрасте!')).toBe(false);
  });

  it('в многопредложном письме пропускает чистые приветствия/подписи, но оставляет содержательные фразы', () => {
    const text = 'Добрый день!\nПроверил отчёт который вы прислали.\nС уважением,';
    const spans = splitIntoSentences(text);
    const res = selectSentencesForAi(spans, spans.length, [], {
      allowMissingFinalPeriod: false,
      hasCustomStyleGuide: false,
    });

    expect(res.skippedClean.map((s) => s.text)).toEqual(['Добрый день!', 'С уважением,']);
    expect(res.toAnalyze.map((s) => s.text)).toEqual(['Проверил отчёт который вы прислали.']);
  });

  it('НЕ пропускает единственное предложение, текст только из шаблонов, или текст при заданном customStyleGuide', () => {
    const single = splitIntoSentences('Добрый день!');
    expect(
      selectSentencesForAi(single, single.length, [], {
        allowMissingFinalPeriod: false,
        hasCustomStyleGuide: false,
      }).toAnalyze
    ).toHaveLength(1);

    const onlyBoilerplate = splitIntoSentences('Привет! Спасибо!');
    expect(
      selectSentencesForAi(onlyBoilerplate, onlyBoilerplate.length, [], {
        allowMissingFinalPeriod: false,
        hasCustomStyleGuide: false,
      }).toAnalyze
    ).toHaveLength(2);

    const withGuide = splitIntoSentences('Доброго дня!\nОтправил файл.');
    expect(
      selectSentencesForAi(withGuide, withGuide.length, [], {
        allowMissingFinalPeriod: false,
        hasCustomStyleGuide: true,
      }).toAnalyze
    ).toHaveLength(2);
  });

  it('не пропускает фразу, если локальный движок уже нашёл в ней замечание', () => {
    const text = 'Добрый день!\nОтчёт готов.';
    const spans = splitIntoSentences(text);
    const localOnGreeting = makeIssue({
      id: 'msc-local-style-0',
      category: 'style',
      originalFragment: 'Добрый день',
      startOffset: 0,
      endOffset: 11,
      replacements: ['Здравствуйте'],
    });

    const res = selectSentencesForAi(spans, spans.length, [localOnGreeting], {
      allowMissingFinalPeriod: false,
      hasCustomStyleGuide: false,
    });
    expect(res.skippedClean).toEqual([]);
    expect(res.toAnalyze).toHaveLength(2);
  });

  it('собирает только однозначные локальные подсказки орфографии, не скрывая нечёткие догадки и пунктуацию', () => {
    const text = 'Пожалуста проверьте пhавила, проект который мы запустили работает и фываолдж.';
    const spans = splitIntoSentences(text);
    const localIssues: TextIssue[] = [
      makeIssue({
        id: 'msc-local-sp-known-please-0',
        category: 'spelling',
        originalFragment: 'Пожалуста',
        startOffset: 0,
        endOffset: 9,
        replacements: ['Пожалуйста'],
      }),
      makeIssue({
        id: 'msc-local-mix-20',
        category: 'spelling',
        originalFragment: 'пhавила',
        startOffset: 20,
        endOffset: 27,
        replacements: ['правила'],
      }),
      makeIssue({
        id: 'msc-local-sp-68',
        category: 'spelling',
        originalFragment: 'фываолдж',
        startOffset: 68,
        endOffset: 76,
        replacements: ['выводок'],
      }),
      makeIssue({
        id: 'msc-local-syn-clause-29',
        category: 'punctuation',
        originalFragment: 'проект который',
        startOffset: 29,
        endOffset: 43,
        replacements: ['проект, который'],
      }),
    ];

    const hints = collectLocalSpellingHints(spans, localIssues);
    expect(hints).toEqual([
      { original: 'Пожалуста', replacement: 'Пожалуйста' },
      { original: 'пhавила', replacement: 'правила' },
    ]);

    const prompt = buildDeepCheckUserPrompt(
      spans.map((s) => ({ id: s.index + 1, text: s.text })),
      undefined,
      undefined,
      hints
    );
    const hintsHeader = prompt.split('\n')[0];
    expect(hintsHeader).toContain('«Пожалуста» → «Пожалуйста»');
    expect(hintsHeader).toContain('«пhавила» → «правила»');
    expect(hintsHeader).not.toContain('фываолдж');
    expect(hintsHeader).not.toContain('проект который');
  });

  it('адаптивно снижает параллелизм батчей для локальных и медленных провайдеров', () => {
    expect(
      chooseBatchConcurrency({
        isLocalOnly: false,
        isAnonymousPollinations: false,
        isSlowEndpoint: false,
        batchCount: 4,
      })
    ).toBe(3);

    expect(
      chooseBatchConcurrency({
        isLocalOnly: false,
        isAnonymousPollinations: false,
        isSlowEndpoint: true,
        batchCount: 4,
      })
    ).toBe(1);

    expect(
      chooseBatchConcurrency({
        isLocalOnly: true,
        isAnonymousPollinations: false,
        isSlowEndpoint: false,
        batchCount: 4,
      })
    ).toBe(1);
  });
});
