import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { reviewAiIssue } from '../src/core/aiReview';
import { repairAiIssueReplacements, repairAiRussianText } from '../src/core/aiSpellingGuard';
import { buildParaphraseSystemPrompt } from '../src/core/prompts';
import type { TextIssue } from '../src/types';

const affText = fs.readFileSync(
  path.resolve(process.cwd(), 'node_modules/dictionary-ru/index.aff'),
  'utf8'
);
const dicText = fs.readFileSync(
  path.resolve(process.cwd(), 'node_modules/dictionary-ru/index.dic'),
  'utf8'
);

beforeAll(() => {
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      getURL: (p: string) => `chrome-extension://test/${p}`,
    },
  };
  vi.stubGlobal('fetch', async (url: string) => {
    if (String(url).endsWith('ru.aff')) {
      return { ok: true, text: async () => affText };
    }
    return { ok: true, text: async () => dicText };
  });
});

describe('Офлайн-страховка орфографии для ответов ИИ (aiSpellingGuard)', () => {
  it('чинит опечатку ИИ «мераприятие» → «мероприятие» при перефразировании', async () => {
    const original =
      'К сожалению, к завтрашнему дню я категорически не смогу приехать на данное мероприятие по семейным обстоятельствам.';
    const broken =
      'К сожалению, завтра я никак не смогу приехать на это мераприятие по семейным обстоятельствам.';

    const repaired = await repairAiRussianText(original, broken);
    expect(repaired).toBe(
      'К сожалению, завтра я никак не смогу приехать на это мероприятие по семейным обстоятельствам.'
    );
  });

  it('чинит новые фонетические опечатки, латиницу в кириллице и случайные повторы от ИИ', async () => {
    const original = 'Нужно привезти заказ и защитить экран, чтобы всё работало аккуратно.';
    const broken = 'Нужно оплатить достафку и наклеить защытную плёнку, чтобы всё работало чотко.';

    const repaired = await repairAiRussianText(original, broken);
    expect(repaired).toContain('оплатить доставку');
    expect(repaired).toContain('защитную плёнку');
    expect(repaired).toMatch(/работало ч[её]тко\./);

    const mixedLatin = 'Завтра я cмогу приехать на на встречу.';
    const fixedMixed = await repairAiRussianText(
      'Завтра я смогу приехать на встречу.',
      mixedLatin
    );
    expect(fixedMixed).toBe('Завтра я смогу приехать на встречу.');
  });

  it('чинит замены ИИ в глубокой проверке и убирает ложную замену правильного слова на опечатку', async () => {
    const text = 'Мы придём на мероприятие и оплатим даставку.';
    const llmIssues: TextIssue[] = [
      {
        id: 'ai-1',
        category: 'spelling',
        originalFragment: 'мероприятие',
        contextSnippet: 'придём на мероприятие',
        replacements: ['мераприятие'],
        explanation: 'Проверка написания.',
        startOffset: 13,
        endOffset: 24,
        source: 'llm',
      },
      {
        id: 'ai-2',
        category: 'spelling',
        originalFragment: 'даставку',
        contextSnippet: 'оплатим даставку.',
        replacements: ['достафку'],
        explanation: 'Опечатка в слове.',
        startOffset: 35,
        endOffset: 43,
        source: 'llm',
      },
    ];

    const repaired = await repairAiIssueReplacements(text, llmIssues);
    expect(repaired[0].replacements).toEqual(['мероприятие']);
    expect(reviewAiIssue(text, repaired[0], false)).toBeNull();
    expect(repaired[1].replacements).toEqual(['доставку']);
    expect(reviewAiIssue(text, repaired[1], false)?.replacements).toEqual(['доставку']);
  });

  it('не трогает чистый текст, бренды/имена из исходника, пользовательский словарь и латиницу', async () => {
    const cleanOriginal = 'Завтра в Томске закажем айс матча-латте, дрип-кофе и проверим кешбэк.';
    const cleanRewritten = 'Завтра в Томске возьмём айс матча-латте, дрип-кофе и проверим кешбэк.';
    expect(await repairAiRussianText(cleanOriginal, cleanRewritten)).toBe(cleanRewritten);

    // Rare brand/term present in original or context must never be altered
    const brandOriginal = 'Напишите в Дринкит про новый лаф-сироп и промокод.';
    const brandRewritten = 'Сообщите в Дринкит о новом лаф-сиропе и промокоде.';
    expect(
      await repairAiRussianText(brandOriginal, brandRewritten, {
        contextText: 'В меню есть лаф-сироп и флатвайт.',
      })
    ).toBe(brandRewritten);

    // Word in user's custom dictionary must never be altered even if introduced by AI
    const customRewritten = 'Отправим заявку в систему крафтап сразу после звонка.';
    expect(
      await repairAiRussianText('Отправим заявку после звонка.', customRewritten, {
        customDictionary: ['крафтап'],
      })
    ).toBe(customRewritten);

    // Non-Cyrillic text stays untouched
    const english = 'Please check the API response in JSON format.';
    expect(await repairAiRussianText(english, english)).toBe(english);
  });

  it('промпт перефразирования требует строгой русской орфографии', () => {
    const prompt = buildParaphraseSystemPrompt('clearer');
    expect(prompt).toContain('строгую орфографию');
    expect(prompt).toContain('не вноси опечаток');
  });
});
