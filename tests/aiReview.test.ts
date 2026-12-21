import { beforeAll, expect, it } from 'vitest';
import { mergeReviewedIssues } from '../src/core/issueRanges';
import { anchorIssuesToText } from '../src/core/fragmentMatcher';
import { ensureRussianMorphLoaded } from '../src/core/russianMorphAnalyzer';
import { respectFinalPeriod, reviewAiIssue, rewriteRisk } from '../src/core/aiReview';
import { parseCheckResponseJson } from '../src/providers/jsonParser';
import type { IssueCategory } from '../src/types';

beforeAll(async () => { expect(await ensureRussianMorphLoaded()).toBeTruthy(); });

function check(text: string, originalFragment: string, replacements: string[],
  category: IssueCategory = 'punctuation', allow = false, explanation = 'Проверьте формулировку.') {
  const [issue] = anchorIssuesToText([{ id: 'ai', category, originalFragment, replacements,
    contextSnippet: text, explanation }], text);
  return issue ? reviewAiIssue(text, issue, allow) : null;
}

it('убирает пустые и совпадающие замечания после привязки к реальному тексту', () => {
  const phrase = 'зависит от того, кто на смене';
  expect(check(phrase, phrase, [], 'style', false, 'Фраза корректна, правка не требуется.')).toBeNull();
  expect(check('жжёный кофе', 'жжёный', ['жжёный'], 'spelling', false, 'Написание верное.')).toBeNull();
  expect(check('жжёный кофе', 'жженый', ['жжёный'], 'spelling')).toBeNull();
  expect(check('Поможем', 'Поможем', ['Поможем', 'Подскажем', 'Подскажем'], 'style')?.replacements)
    .toEqual(['Подскажем']);
  expect(check('Заказ принят', 'Заказ принят', [], 'logic', false, 'Ошибок нет.')).toBeNull();
});

it('сохраняет активный залог и пропускает осмысленную активную альтернативу', () => {
  const text = 'Уже начислили акцию';
  expect(check(text, text, ['Акция уже начислена'], 'style')).toBeNull();
  expect(check(text, text, ['Акция уже начислена', 'Уже добавили акцию'], 'style')?.replacements)
    .toEqual(['Уже добавили акцию']);
  expect(rewriteRisk('Мы отправили чек', 'Чек отправлен')).toBeTruthy();
  expect(rewriteRisk('Мы приняли решение', 'Было принято решение')).toBeTruthy();
  expect(rewriteRisk('Начисляем бонусы', 'Бонусы начисляются')).toBeTruthy();
  expect(rewriteRisk('Мы вернулись', 'Мы договорились')).toBeUndefined();
  expect(rewriteRisk('Чек отправлен нами', 'Мы отправили чек')).toBeUndefined();
});

it('не навязывает «что» и не портит устойчивый ответ даже при узком выделении', () => {
  const text = 'Предполагаем, у вас баг с отображением лишнего купона.';
  expect(check(text, 'Предполагаем, у вас баг', ['Предполагаем, что у вас баг'])).toBeNull();
  expect(check(text, 'у вас', ['что у вас'])).toBeNull();
  expect(check('Всегда пожалуйста, уже ждём снова 💙', 'Всегда', ['Всегда,'])).toBeNull();
  expect(check('Уточнили что произошло.', 'Уточнили что', ['Уточнили, что'])).toBeTruthy();
  expect(check('Сообщили нам всё готово', 'Сообщили нам', ['Сообщили нам, что'])).toBeTruthy();
});

it('без точки только в конце всего сообщения, с сохранением других исправлений', () => {
  const text = 'До последней версии и очистить кэш';
  expect(check(text, 'кэш', ['кэш.'])).toBeTruthy();
  expect(check(text, 'кэш', ['кэш.'], 'punctuation', true)).toBeNull();
  expect(check(text + ' 💙  ', 'кэш', ['кэш.'], 'punctuation', true)).toBeNull();
  expect(check(text + '\nЗатем перезайти', 'кэш', ['кэш.'], 'punctuation', true)).toBeTruthy();
  expect(check(text, 'кэш', ['кэш?'], 'punctuation', true)?.replacements).toEqual(['кэш?']);
  expect(check('Знаю что делать', 'Знаю что делать', ['Знаю, что делать.'], 'punctuation', true)?.replacements)
    .toEqual(['Знаю, что делать']);
  expect(respectFinalPeriod('Спасибо.', 'Благодарим.', true)).toBe('Благодарим.');
  expect(respectFinalPeriod('Спасибо', 'Благодарим...', true)).toBe('Благодарим...');
  expect(respectFinalPeriod('Спасибо', 'Благодарим!', true)).toBe('Благодарим!');
});

const source = 'Анна не согласовала возврат 1 270 ₽ по заказу АБ-42 до 18 мая.';
it.each([
  ['1 270 ₽', '1 720 ₽'], ['1 270 ₽', '1 270 €'], ['18 мая', '19 мая'], ['18 мая', '18 июня'],
  ['Анна', 'Алина'], ['АБ-42', 'АБ-24'], ['АБ-42', 'АВ-42'], ['не согласовала', 'согласовала'],
  ['не согласовала', 'гарантирует'], ['согласовала', 'обещала'],
])('не пропускает подмену «%s» на «%s»', (before, after) => {
  const replacement = source.replace(before, after);
  expect(rewriteRisk(source, replacement)).toBeTruthy();
  expect(check(source, source, [replacement], 'style')).toBeNull();
});

it('учитывает статус, распределение сумм и перенос целого обстоятельства', () => {
  expect(rewriteRisk('Одобрили возврат', 'Отклонили возврат')).toBeTruthy();
  expect(rewriteRisk('Списали 200 ₽, вернули 100 ₽', 'Списали 100 ₽, вернули 200 ₽')).toBeTruthy();
  expect(rewriteRisk(source, 'До 18 мая Анна не согласовала возврат 1 270 ₽ по заказу АБ-42.')).toBeUndefined();
  expect(rewriteRisk('Вернём 1 270 ₽', 'Вернём 1270 рублей')).toBeUndefined();
});

it('оставляет предупреждение о противоречии без автоматического выбора статуса', () => {
  const pair = 'Заказ уже оплачен. Заказ ещё не оплачен.';
  for (const fixes of [[], ['Заказ оплачен.']]) {
    expect(check(pair, pair, fixes, 'logic', false, 'Противоречие в статусе оплаты.')?.replacements).toEqual([]);
  }
});

it('отличает пустой ответ от повреждённой схемы', () => {
  expect(parseCheckResponseJson('{"issues":[]}').issues).toEqual([]);
  for (const invalid of ['{}', '{"issues":{}}', '{"issues":[{}]}', '{"issues":[null]}']) {
    expect(() => parseCheckResponseJson(invalid)).toThrow();
  }
});

it('разрешает конфликт по реальной правке и сохраняет локальную опечатку рядом с запятой', () => {
  const text = 'Пожалуста напишите';
  const typo = { ...check(text, 'Пожалуста', ['Пожалуйста'], 'spelling')!,
    source: 'local' as const, id: 'msc-local-sp-known-0' };
  const comma = check(text, text, ['Пожалуста, напишите'])!;
  const bad = check(text, 'Пожалуста', ['Срочно'], 'style')!;
  expect(mergeReviewedIssues([typo], [bad, comma])).toEqual([typo, comma]);
  const spelling = check(text, 'Пожалуста', ['Пожалуйте'], 'spelling')!;
  expect(mergeReviewedIssues([typo], [spelling])).toEqual([typo]);
  expect(mergeReviewedIssues([{ ...typo, id: 'msc-local-sp-0' }], [spelling])).toEqual([spelling]);
});
