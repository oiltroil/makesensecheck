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

it('отличает пустой ответ от повреждённой схемы и сохраняет валидные замечания при одном битом элементе', () => {
  expect(parseCheckResponseJson('{"issues":[]}').issues).toEqual([]);
  for (const invalid of ['{}', '{"issues":{}}', '{"issues":[{}]}', '{"issues":[null]}', 'not json']) {
    expect(() => parseCheckResponseJson(invalid)).toThrow();
  }
  const partial = parseCheckResponseJson(
    JSON.stringify({
      issues: [
        { category: 'grammar', originalFragment: 'а', replacements: ['б'], explanation: 'Невалидная категория.' },
        {
          category: 'spelling',
          originalFragment: 'ошыбка',
          contextSnippet: 'это ошыбка',
          replacements: ['ошибка'],
          explanation: 'Опечатка в корне.',
        },
      ],
    })
  );
  expect(partial.issues).toHaveLength(1);
  expect(partial.issues[0]).toMatchObject({
    category: 'spelling',
    originalFragment: 'ошыбка',
    replacements: ['ошибка'],
  });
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

it('пропускает исправления опечаток в причастиях, отрицаниях, датах, обещаниях и именах, но блокирует реальную подмену', () => {
  const typoCases: Array<[string, string, string]> = [
    ['Документ был подпиан директором вчера.', 'подпиан', 'подписан'],
    ['Так делать нельза без согласования.', 'нельза', 'нельзя'],
    ['Созвон перенесён на пятнцу.', 'пятнцу', 'пятницу'],
    ['Мы обяательно ответим завтра.', 'обяательно', 'обязательно'],
    ['Передайте письмо Алесандру до вечера.', 'Алесандру', 'Александру'],
  ];
  for (const [text, orig, fix] of typoCases) {
    expect(check(text, orig, [fix], 'spelling')?.replacements).toEqual([fix]);
    expect(rewriteRisk(text, text.replace(orig, fix))).toBeUndefined();
  }

  // Real tampering alongside or instead of a typo must still be rejected
  expect(rewriteRisk('Передайте письмо Алесандру до 18 мая.', 'Передайте письмо Александру до 19 мая.')).toBeTruthy();
  expect(rewriteRisk('Передайте письмо Анне до вечера.', 'Передайте письмо Алине до вечера.')).toBeTruthy();
  expect(rewriteRisk('Передайте письмо Инне до вечера.', 'Передайте письмо Анне до вечера.')).toBeTruthy();
  expect(rewriteRisk('Директор подписал документ вчера.', 'Документ был подписан директором вчера.')).toBeTruthy();
  expect(rewriteRisk('Так делать нельза, мы не успеем.', 'Так делать нельзя, мы успеем.')).toBeTruthy();
});

it('пропускает атрибутивные причастия и снятие риторического «не просто X, а Y» в humanize, сохраняя защиту отрицаний и пассива', () => {
  expect(
    rewriteRisk(
      'Вы опять прислали битый файл! Без нормального акта мы ничего не оплатим до понедельника.',
      'Вы снова прислали повреждённый файл. Без корректного акта мы ничего не оплатим до понедельника.',
      { style: 'soften' }
    )
  ).toBeUndefined();

  expect(
    rewriteRisk(
      'Это не просто инструмент, а настоящий прорыв. Оптимизация процессов обеспечивается данной системой. Было принято решение о запуске.',
      'Это прорывной инструмент. Оптимизация процессов держится на этой системе. Мы уже решили её запускать.',
      { style: 'humanize' }
    )
  ).toBeUndefined();

  // Negative cases: factual negation and real passive voice remain blocked even in humanize
  expect(
    rewriteRisk(
      'Это не просто инструмент, а прорыв. Оплаты нет.',
      'Это прорывной инструмент. Оплата есть.',
      { style: 'humanize' }
    )
  ).toBeTruthy();
  expect(
    rewriteRisk('Это не возврат, а обмен.', 'Это возврат и обмен.', { style: 'humanize' })
  ).toBeTruthy();
  expect(
    rewriteRisk('Мы починили файл.', 'Файл был починен.', { style: 'soften' })
  ).toBeTruthy();
});

it('предпочитает более полную ИИ-правку пунктуации неполной локальной, но не затирает орфографию и равные локальные правки', () => {
  const text = 'Проект который мы запустили приносит прибыль.';
  const localOpen = {
    ...check(text, 'Проект который', ['Проект, который'], 'punctuation')!,
    source: 'local' as const,
    id: 'msc-local-syn-clause-0',
  };
  const localClose = {
    ...check(text, 'запустили приносит', ['запустили, приносит'], 'punctuation')!,
    source: 'local' as const,
    id: 'msc-local-boundary-27',
  };
  const aiBoth = check(text, text, ['Проект, который мы запустили, приносит прибыль.'], 'punctuation')!;

  // AI adds the missing closing comma on top of local opening comma -> AI wins
  expect(mergeReviewedIssues([localOpen], [aiBoth])).toEqual([aiBoth]);

  // Negative 1: when local already supplies both commas, keep local (preserves batch fixability)
  expect(mergeReviewedIssues([localOpen, localClose], [aiBoth])).toEqual([localOpen, localClose]);

  // Negative 2: AI punctuation rewrite that also alters a word must NOT replace local comma
  const aiReword = check(text, text, ['Проект, который мы открыли, приносит прибыль.'], 'punctuation')!;
  expect(mergeReviewedIssues([localOpen], [aiReword])).toEqual([localOpen]);

  // Negative 3: AI punctuation span covering a local spelling error must NOT drop the spelling fix
  const typoText = 'Праект который мы запустили приносит прибыль.';
  const localTypo = {
    ...check(typoText, 'Праект', ['Проект'], 'spelling')!,
    source: 'local' as const,
    id: 'msc-local-sp-known-0',
  };
  const localComma = {
    ...check(typoText, 'Праект который', ['Праект, который'], 'punctuation')!,
    source: 'local' as const,
    id: 'msc-local-syn-clause-0',
  };
  const aiSpan = check(typoText, typoText, ['Праект, который мы запустили, приносит прибыль.'], 'punctuation')!;
  expect(mergeReviewedIssues([localTypo, localComma], [aiSpan])).toEqual([localTypo, localComma]);
});
