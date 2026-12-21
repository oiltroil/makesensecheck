import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/core/constants';
import { runLocalSpellcheck } from '../src/core/localSpellcheck';
import { isBatchFixable } from '../src/core/issueRanges';
import { applyBatchIssuesToText, replayFirstSuggestions } from '../src/core/issueApplier';

beforeAll(() => {
  vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => path } });
  vi.stubGlobal('fetch', async (path: string) => {
    if (!/^dictionaries\/ru\.(aff|dic)$/.test(path)) throw Error('Unexpected request');
    return { ok: true, text: async () => readFileSync('node_modules/dictionary-ru/index.' + path.slice(-3), 'utf8') };
  });
});
afterAll(() => vi.unstubAllGlobals());

const options = { ...DEFAULT_SETTINGS, customDictionary: [] as string[], enableSpelling: true,
  enablePunctuation: true, enableLogic: true, enableStyle: true };
const check = (text: string) => runLocalSpellcheck(text, options);

const report = 'В мае мы получили 120 обращений, в июне — 150. Это на 20 % больше, чем в мае. Что бы понять, откуда взялся рост мы разобрали все июньские обращения. Половина вопросов касалась процесса доставки заказов.';
const fixed = 'В мае мы получили 120 обращений, в июне — 150. Это на 25 % больше, чем в мае. Чтобы понять, откуда взялся рост, мы разобрали все июньские обращения. Половина вопросов касалась доставки заказов.';

it('проверяет все четыре фрагмента отчёта, оставляя числа и стиль на усмотрение автора', async () => {
  const issues = await check(report);
  expect(issues.map(i => [i.category, i.originalFragment, i.replacements[0], isBatchFixable(i)])).toEqual([
    ['logic', 'на 20 % больше', 'на 25 % больше', false],
    ['spelling', 'Что бы', 'Чтобы', true],
    ['punctuation', 'рост мы', 'рост, мы', true],
    ['style', 'процесса доставки заказов', 'доставки заказов', false],
  ]);
  expect(applyBatchIssuesToText(report, issues).text).toBe(report.replace('Что бы', 'Чтобы').replace('рост мы', 'рост, мы'));
  expect(replayFirstSuggestions(report, issues).text).toBe(fixed);
  expect(await check(fixed)).toEqual([]);
});

it('уважает категории, даже если в тексте есть все типы подсказок', async () => {
  const run = (off: Partial<typeof options>) => runLocalSpellcheck(report, { ...options, ...off });
  expect((await run({ enableStyle: false, enableLogic: false })).map(i => i.category)).toEqual(['spelling', 'punctuation']);
  expect((await run({ enableSpelling: false, enableLocalPunctuation: false })).map(i => i.category)).toEqual(['logic', 'style']);
});

it.each([
  ['В марте было 160 заказов, в апреле — 100. Это на 60 % меньше, чем в марте.', 'на 37,5 % меньше'],
  ['В июле получили 1 500 писем, а в августе — 2 000. Это на 45% больше, чем в июле.', 'на 33,33% больше'],
  ['В мае поступило 48 заявок, в июне — 36. Это на 25 % больше, чем в мае.', 'на 25 % меньше'],
])('пересчитывает другие значения и направление сравнения — %s', async (text, result) => {
  const issues = await check(text);
  expect(issues.filter(i => i.category === 'logic').map(i => i.replacements[0])).toEqual([result]);
  expect(applyBatchIssuesToText(text, issues).text).toBe(text);
});

it.each([
  'В марте было 30 заявок, в апреле — 40. Это на 33 % больше, чем в марте.',
  'В июне было 100 писем, в июле — 90. Это на 20 % меньше, чем в мае.',
  'В январе было 0 заказов, в феврале — 90. Это на 15 % больше, чем в январе.',
  'В мае было 10 заказов, в июне — 14. Это на 10 % больше, чем в мае прошлого года.',
  'В мае было 100 заказов, в июне — 70 возвратов. Это на 10 % меньше, чем в мае.',
  'В отчёте указано, что число обращений возросло на 20 %.',
  'Вопросы касались каждого этапа процесса доставки заказов.',
  'Вопрос касался процесса доставки заказов и его этапов.',
  'Изменение процесса доставки заказов заняло год.',
  '```' + report + '```',
])('не делает выводов без достаточного контекста — %s', async text => {
  expect((await check(text)).filter(i => i.id.startsWith('msc-local-report-'))).toEqual([]);
});

it.each([
  ['Здравствуйте! Если вам не сложно пришлите пожалуйста чек. Курьер свяжеться с вами вечером.', 'Здравствуйте! Если вам не сложно, пришлите, пожалуйста, чек. Курьер свяжется с вами вечером.'],
  ['Восколько начнётся показ? На сайте пусто. Если хочешь я позвоню.', 'Во сколько начнётся показ? На сайте пусто. Если хочешь, я позвоню.'],
  ['Чтобы уточнить, где находится заказ мы позвонили курьеру.', 'Чтобы уточнить, где находится заказ, мы позвонили курьеру.'],
  ['Пока я искала зонт дождь закончился.', 'Пока я искала зонт, дождь закончился.'],
  ['Когда смена закончилась кассу закрыли.', 'Когда смена закончилась, кассу закрыли.'],
  ['Когда проверка завершилась письмо отправили.', 'Когда проверка завершилась, письмо отправили.'],
  ['Когда склад открылся посылку отправили.', 'Когда склад открылся, посылку отправили.'],
  ['Слушай я оставила ключи в такси.', 'Слушай, я оставила ключи в такси.'],
  ['Кажется мы сели не в тот автобус.', 'Кажется, мы сели не в тот автобус.'],
  ['Ответ придёт в течение неделю.', 'Ответ придёт в течение недели.'],
  ['На столе лежат две книга.', 'На столе лежат две книги.'],
  ['В связи с ремонт вход закрыт.', 'В связи с ремонтом вход закрыт.'],
  ['Давай по пробуем ещё раз завтра.', 'Давай попробуем ещё раз завтра.'],
  ['Извените что ответили поздно.', 'Извините, что ответили поздно.'],
  ['Мы установили что в отчёте есть опечтка.', 'Мы установили, что в отчёте есть опечатка.'],
])('исправляет совместимые ошибки за один проход — %s', async (text, expected) => {
  expect(applyBatchIssuesToText(text, await check(text)).text).toBe(expected);
  expect(await check(expected)).toEqual([]);
});

it.each([
  ['Мы вернём деньги на крату в течение недели.', 'карту'],
  ['На графике указана средня цена сырья.', 'средняя'],
  ['Олег уточните номер заявки.', 'Олег, уточните'],
  ['Да я видела твоё сообщение.', 'Да, я'],
  ['Курьер обещал вернётся к полудню.', 'вернуться'],
  ['В отчёте указано причины задержки.', 'указаны'],
  ['Вера идёт в театр, и я то же иду.', 'тоже'],
  ['Компания представила сотрудникам дополнительный выходной.', 'предоставила'],
  ['Превет Маша! Ты дома?', ', Маша'],
])('оставляет спорный выбор пользователю — %s', async (text, replacement) => {
  const issues = await check(text);
  const target = issues.find(i => i.replacements[0] === replacement);
  expect(target).toBeDefined();
  expect(isBatchFixable(target!)).toBe(false);
  expect(replayFirstSuggestions(text, issues).text).toContain(replacement);
});

it.each([
  'Слушай музыку и отдыхай.', 'Да я же говорил!', 'Олег уточнил номер заявки.',
  'Чтобы выяснить, когда будет готов заказ, мы позвонили в магазин.',
  'Чтобы понять, почему мы опоздали, нужно посмотреть расписание.',
  'Пока я искала зонт, дождь закончился.', 'Что бы ты выбрала?',
  'В отчёте указано несколько причин задержки.', 'В отчёте указано время встречи.',
  'У нас две книги и три тетради.', 'Ответ придёт в течение двух недель.',
  'Давайте по очереди.', 'Курьер обещал, что вернётся к полудню.',
  'Компания представила сотрудникам выходной сигнал.', 'Я представил себе дополнительный выходной.',
  'Компания представила сотрудникам нового директора.', 'Я то же самое видела.',
  'Мы говорили о том же событии.', 'Она читает то же, что и я.',
])('пропускает нормативный вариант — %s', async text => {
  expect(await check(text)).toEqual([]);
});

it('не отрывает дополнение от переходного глагола в придаточной части', async () => {
  const text = 'Когда я прочитала книгу решили обсудить финал.';
  const suggestions = (await check(text)).map(i => i.replacements[0]);
  expect(suggestions).not.toContain('прочитала, книгу');
});
