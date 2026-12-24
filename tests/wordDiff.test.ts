import { describe, expect, it } from 'vitest';
import { computeWordDiff } from '../src/core/wordDiff';

function reconstructBefore(chunks: ReturnType<typeof computeWordDiff>): string {
  return chunks
    .filter((c) => c.type !== 'add')
    .map((c) => c.text)
    .join('');
}

function reconstructAfter(chunks: ReturnType<typeof computeWordDiff>): string {
  return chunks
    .filter((c) => c.type !== 'remove')
    .map((c) => c.text)
    .join('');
}

describe('Пословный diff «было → стало» (wordDiff)', () => {
  it('выделяет заменённые слова и сохраняет неизменные имена, числа и даты как equal', () => {
    const before = 'Вы опять прислали кривой отчёт! Без акта до пятницы мы не переведём 45 000 ₽.';
    const after = 'Вы снова прислали отчёт с замечаниями. Без акта до пятницы мы не переведём 45 000 ₽.';
    const chunks = computeWordDiff(before, after);

    expect(reconstructBefore(chunks)).toBe(before);
    expect(reconstructAfter(chunks)).toBe(after);

    expect(chunks.some((c) => c.type === 'remove' && c.text.includes('опять'))).toBe(true);
    expect(chunks.some((c) => c.type === 'add' && c.text.includes('снова'))).toBe(true);
    expect(
      chunks.some(
        (c) =>
          c.type === 'equal' &&
          c.text.includes('Без акта до пятницы мы не переведём 45 000 ₽.')
      )
    ).toBe(true);
  });

  it('корректно обрабатывает равные строки, пустые строки и точечную замену одного слова', () => {
    expect(computeWordDiff('', '')).toEqual([]);
    expect(computeWordDiff('Тест.', 'Тест.')).toEqual([{ type: 'equal', text: 'Тест.' }]);
    expect(computeWordDiff('', 'Новый текст')).toEqual([{ type: 'add', text: 'Новый текст' }]);
    expect(computeWordDiff('Старый текст', '')).toEqual([{ type: 'remove', text: 'Старый текст' }]);

    const single = computeWordDiff('Заказ АБ-42 готов завтра.', 'Заказ АБ-42 готов сегодня.');
    expect(single).toEqual([
      { type: 'equal', text: 'Заказ АБ-42 готов ' },
      { type: 'remove', text: 'завтра' },
      { type: 'add', text: 'сегодня' },
      { type: 'equal', text: '.' },
    ]);
  });

  it('сохраняет точную реконструкцию и не зависает на очень длинном фрагменте', () => {
    const before = Array.from({ length: 320 }, (_, i) => `слово${i}`).join(' ');
    const after = Array.from({ length: 320 }, (_, i) => (i % 2 === 0 ? `слово${i}` : `форма${i}`)).join(' ');
    const t0 = performance.now();
    const chunks = computeWordDiff(before, after);
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(200);
    expect(reconstructBefore(chunks)).toBe(before);
    expect(reconstructAfter(chunks)).toBe(after);
  });
});
