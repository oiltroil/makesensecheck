import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { runLocalSpellcheck, type LocalCheckOptions } from '../src/core/localSpellcheck';

const BASE_OPTS: LocalCheckOptions = {
  customDictionary: [],
  enableSpelling: true,
  enablePunctuation: true,
  enableLogic: true,
  enableStyle: true,
  enableYoification: false,
  enableLocalPunctuation: true,
  enableGlavredFilter: false,
  enableHumanizerFilter: false,
  enableLongSentenceHint: false,
  enableLayoutFix: true,
  enableFillerWords: false,
  enableEuphonyCheck: false,
  enableConsistencyCheck: false,
  tautologyMode: 'off',
};

beforeAll(() => {
  const affText = readFileSync(
    resolve(__dirname, '../node_modules/dictionary-ru/index.aff'),
    'utf8'
  );
  const dicText = readFileSync(
    resolve(__dirname, '../node_modules/dictionary-ru/index.dic'),
    'utf8'
  );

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

describe('Offline Russian Syntax Engine (OpenCorpora Az.Morph)', () => {
  it('catches and inflects preposition case government errors', async () => {
    const cases: Array<[string, string]> = [
      ['Мы действуем согласно приказа руководства.', 'согласно приказу'],
      ['Решение приняли вопреки запрета комиссии.', 'вопреки запрету'],
      ['Всё удалось благодаря поддержки команды.', 'благодаря поддержке'],
      ['По приезду в офис мы созвонимся.', 'По приезде'],
      ['По окончанию проекта отправим отчёт.', 'По окончании'],
      ['Мы не примем заявку без документ.', 'без документа'],
      ['Файл нужен для проверка данных.', 'для проверки'],
    ];

    for (const [text, expectedFix] of cases) {
      const issues = await runLocalSpellcheck(text, BASE_OPTS);
      expect(
        issues.some((i) => i.replacements[0]?.toLowerCase() === expectedFix.toLowerCase()),
        `Expected "${expectedFix}" for "${text}", got: ${JSON.stringify(issues.map((i) => [i.originalFragment, i.replacements]))}`
      ).toBe(true);
    }
  });

  it('catches and inflects adjective-noun case, gender, and number agreement errors', async () => {
    const cases: Array<[string, string]> = [
      ['Мы живём в большой городе.', 'большом городе'],
      ['Встреча пройдёт на следующий неделе.', 'следующей неделе'],
      ['Мы ездили туда в прошлый году.', 'прошлом году'],
      ['Поздравляю с новый годом!', 'новым годом'],
      ['Мы решили задачу за короткий время.', 'короткое время'],
      ['Красный машина стоит у входа.', 'Красная машина'],
      ['Красивая дом виден издалека.', 'Красивый дом'],
      ['Новые задача уже в работе.', 'Новая задача'],
    ];

    for (const [text, expectedFix] of cases) {
      const issues = await runLocalSpellcheck(text, BASE_OPTS);
      expect(
        issues.some((i) => i.replacements[0]?.toLowerCase() === expectedFix.toLowerCase()),
        `Expected "${expectedFix}" for "${text}", got: ${JSON.stringify(issues.map((i) => [i.originalFragment, i.replacements]))}`
      ).toBe(true);
    }
  });

  it('catches and inflects subject-verb agreement errors', async () => {
    const cases: Array<[string, string]> = [
      ['Мы сделал отчёт вовремя.', 'сделали'],
      ['Они пошёл домой рано.', 'пошли'],
      ['Он сделали всё правильно.', 'сделал'],
      ['Она написал длинное письмо.', 'написала'],
      ['Мы работает над обновлением.', 'работаем'],
      ['Они работает вместе давно.', 'работают'],
      ['Он работают в офисе.', 'работает'],
    ];

    for (const [text, expectedFix] of cases) {
      const issues = await runLocalSpellcheck(text, BASE_OPTS);
      expect(
        issues.some((i) => i.replacements[0]?.toLowerCase() === expectedFix.toLowerCase()),
        `Expected "${expectedFix}" for "${text}", got: ${JSON.stringify(issues.map((i) => [i.originalFragment, i.replacements]))}`
      ).toBe(true);
    }
  });

  it('sets off postpositive participle phrases with commas', async () => {
    const cases: Array<[string, string]> = [
      ['Книга написанная автором лежит на столе.', 'Книга, написанная автором,'],
      ['Письмо отправленное вчера не дошло до клиента.', 'Письмо, отправленное вчера,'],
      ['Задача поставленная руководителем выполнена в срок.', 'Задача, поставленная руководителем,'],
      ['Документ подписанный директором уже в архиве.', 'Документ, подписанный директором,'],
      ['Мы прочитали статью опубликованную на сайте.', 'статью, опубликованную на сайте'],
    ];

    for (const [text, expectedFix] of cases) {
      const issues = await runLocalSpellcheck(text, BASE_OPTS);
      expect(
        issues.some((i) => i.replacements[0] === expectedFix),
        `Expected "${expectedFix}" for "${text}", got: ${JSON.stringify(issues.map((i) => [i.originalFragment, i.replacements]))}`
      ).toBe(true);
    }
  });

  it('sets off mid-sentence gerund phrases with commas', async () => {
    const cases: Array<[string, string]> = [
      ['Он вышел не закрыв дверь.', 'вышел, не закрыв'],
      ['Она ушла забыв ключи на столе.', 'ушла, забыв'],
      ['Мы продолжили работу не дожидаясь ответа.', 'работу, не дожидаясь'],
      ['Курьер уехал оставив посылку у двери.', 'уехал, оставив'],
    ];

    for (const [text, expectedFix] of cases) {
      const issues = await runLocalSpellcheck(text, BASE_OPTS);
      expect(
        issues.some((i) => i.replacements[0] === expectedFix),
        `Expected "${expectedFix}" for "${text}", got: ${JSON.stringify(issues.map((i) => [i.originalFragment, i.replacements]))}`
      ).toBe(true);
    }
  });

  it('produces zero false positives on clean tricky Russian syntax constructions', async () => {
    const cleanSentences = [
      'Мы живём в большой комнате.',
      'У нас два новых дома и три больших проекта.',
      'Текст кажется сложным читателю.',
      'Мы отправили нужный клиенту файл.',
      'Поздравляю с хорошим другом и новым годом!',
      'Согласно приказу, вопреки запрету и по приезде мы всё проверили.',
      'Написанная автором книга лежит на столе.',
      'Книга написана автором вчера.',
      'Книга, написанная автором, лежит на столе.',
      'Следующий шаг очень простой.',
      'Он шёл молча и смотрел вперёд.',
      'Мы работали не покладая рук.',
      'Он вышел, не закрыв дверь.',
      'Мы сделали отчёт, она написала письмо, а вы сказали правду.',
    ];

    for (const s of cleanSentences) {
      const issues = await runLocalSpellcheck(s, BASE_OPTS);
      expect(issues, `Unexpected FP on "${s}": ${JSON.stringify(issues)}`).toEqual([]);
    }
  });
});
