import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/core/constants';
import { runLocalSpellcheck } from '../src/core/localSpellcheck';
import { isBatchFixable } from '../src/core/issueRanges';
import { applyBatchIssuesToText, applySingleIssueToText } from '../src/core/issueApplier';
import type { TextIssue } from '../src/types';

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

it.each([
  ['Подскажите пожалуйста когда будет готов заказ?', 'Подскажите, пожалуйста, когда будет готов заказ?'],
  ['Коллеги пришлите отчёт до пятницы.', 'Коллеги, пришлите отчёт до пятницы.'],
  ['Проверьте пожалуста мой адрес.', 'Проверьте, пожалуйста, мой адрес.'],
  ['Покажите пажалуста, куда идти.', 'Покажите, пожалуйста, куда идти.'],
  ['Во вложении квитанцыя за август.', 'Во вложении квитанция за август.'],
  ['Скажите пожалуйста как пройти к метро?', 'Скажите, пожалуйста, как пройти к метро?'],
  ['Подскажите, пожалуйста где мой заказ?', 'Подскажите, пожалуйста, где мой заказ?'],
  ['Уточните пожалуйста, сохранился ли чек.', 'Уточните, пожалуйста, сохранился ли чек.'],
  ['Я оплачу заказ как только получу счёт.', 'Я оплачу заказ, как только получу счёт.'],
  ['Перезвоним как только приедем.', 'Перезвоним, как только приедем.'],
  ['Пока ты читал я успела приготовить ужин.', 'Пока ты читал, я успела приготовить ужин.'],
  ['Если вам не сложно пришлите пожалуйста чек.', 'Если вам не сложно, пришлите, пожалуйста, чек.'],
  ['Если хочешь я позвоню.', 'Если хочешь, я позвоню.'],
  ['Подождите пока индикатор не перестанет мигать.', 'Подождите, пока индикатор не перестанет мигать.'],
  ['Мы пришли к выводу что придётся искать другую площадку.', 'Мы пришли к выводу, что придётся искать другую площадку.'],
  ['Я незнаю что делать.', 'Я не знаю, что делать.'],
  ['Я уврен что дети уже дома.', 'Я уверен, что дети уже дома.'],
  ['Восколько начнётся показ?', 'Во сколько начнётся показ?'],
  ['Утром я заметил чьито следы.', 'Утром я заметил чьи-то следы.'],
  ['Попробуй ещёраз набрать номер.', 'Попробуй ещё раз набрать номер.'],
  ['Он пытаеться вынудить нас согласиться на его условия.', 'Он пытается вынудить нас согласиться на его условия.'],
  ['Мне кажеться, я забыл выключить утюг.', 'Мне кажется, я забыл выключить утюг.'],
  ['Как отказатся от рассылки?', 'Как отказаться от рассылки?'],
  ['Наш юрист неуспел ознакомиться с материалами дела.', 'Наш юрист не успел ознакомиться с материалами дела.'],
  ['ГИБДД сообщил о перекрытии дороги.', 'ГИБДД сообщила о перекрытии дороги.'],
  ['МЧС предупредил жителей о грозе.', 'МЧС предупредило жителей о грозе.'],
  ['У нас нет возможности изменит состав набора.', 'У нас нет возможности изменить состав набора.'],
  ['Пёс спряталься под кроватью.', 'Пёс спрятался под кроватью.'],
])('исправляет за один раз, не отменяет правку при повторе — %s', async (src, expected) => {
  const result = applyBatchIssuesToText(src, await check(src));
  expect(result.text).toBe(expected);
  expect(applyBatchIssuesToText(expected, await check(expected)).text).toBe(expected);
});

it.each([
  'Друг за другом гасли свечи.', 'Друг за другом идут машины.',
  'Подскажите, пожалуйста, куда идти?', 'Мне кажется, я забыл выключить утюг.',
  'Мне всегда кажется, что времени слишком мало.', 'Затраты на оборонку выросли.',
  'Нам кажется, всё готово.', 'Как отказаться от рекламной рассылки по почте?',
  'Он пытается вынудить нас согласиться на его условия.',
  'Я хочу познакомиться с вашими коллегами.',
  'Не могу с этим согласиться.', 'Она не успела ознакомиться с инструкцией.',
  'Нужно привести документы в соответствие с законом.',
  'Он решил вмешаться в следствие.', 'На столько дней мы не рассчитывали.',
  'Как только придёт письмо, напишите мне.', 'Я знаю, что делать.',
  'Отправлю счёт, как только получу документы.',
  'Мэри не должна заставлять себя есть, если не хочет.',
  'МЧС предупредило жителей о грозе.', 'ГИБДД сообщила о перекрытии дороги.',
  'Когда лучше прокладывать кабель-канал, а когда штробу?',
  'Не знаю, что именно он выбрал.', 'Встречаемся то здесь, то там.',
  'Я то работаю, то отдыхаю.', 'У нас есть возможность изменить состав набора.',
  'Пожалуйста, нажмите кнопку «Далее».', 'Они сидят друг за другом.',
  'Проверьте код `Подскажите пожалуйста` и ссылку https://example.com/abc.',
])('не беспокоит автора — %s', async text => {
  expect(await check(text)).toEqual([]);
});

it('ИИ, логика, стиль и неоднозначное слово требуют выбора даже при фильтре категории', async () => {
  const text = 'Ошыбка в письме.';
  const [base] = await check(text);
  for (const issue of [
    { ...base, source: 'llm' as const }, { ...base, category: 'logic' as const },
    { ...base, category: 'style' as const },
    { ...base, id: 'msc-local-sp-0', replacements: ['Ошибка', 'Ошибки'] },
    { ...base, category: 'punctuation' as const, replacements: ['Заказ'] },
    { ...base, replacements: [] },
  ]) {
    expect(isBatchFixable(issue)).toBe(false);
    expect(applyBatchIssuesToText(text, [issue], issue.category).text).toBe(text);
  }
  const llm: TextIssue = { ...base, source: 'llm' };
  expect(applySingleIssueToText(text, [llm], llm, 'Ошибка').text).toBe('Ошибка в письме.');
});

it('сохраняет смещённый совет для ручной правки после исправления опечатки', async () => {
  const src = 'Наш програмист работает. В июле месяце запустим проект.';
  const batch = applyBatchIssuesToText(src, await check(src));
  expect(batch.text).toBe('Наш программист работает. В июле месяце запустим проект.');
  expect(batch.remainingIssues).toHaveLength(1);
  const [advice] = batch.remainingIssues;
  expect(advice.category).toBe('style');
  const manual = applySingleIssueToText(batch.text, batch.remainingIssues, advice, advice.replacements[0]);
  expect(manual.text).toBe('Наш программист работает. В июле запустим проект.');
});

it('не подменяет исполнителя в советах о пассивном залоге', async () => {
  for (const text of ['В этом месяце бонусы начисляются банком.', 'Вчера бонусы начислились автоматически.']) {
    const issues = await runLocalSpellcheck(text, { ...options, enableHumanizerFilter: true });
    expect(applyBatchIssuesToText(text, issues).text).toBe(text);
    if (text.includes('банком')) expect(issues.flatMap(i => i.replacements).join(' ')).not.toContain('мы начисляем');
  }
});

it('не выполняет зависимую правку через маску, словарь или отключённую категорию', async () => {
  const src = 'Я незнаю что делать.';
  const disabled = await runLocalSpellcheck(src, { ...options, enablePunctuation: false });
  expect(applyBatchIssuesToText(src, disabled).text).toBe('Я не знаю что делать.');
  const personal = await runLocalSpellcheck(src, { ...options, customDictionary: ['незнаю'] });
  expect(personal).toEqual([]);
  expect(await check('Я `незнаю что делать`.')).toEqual([]);
});

it.each([
  'Всегда пожалуйста, уже ждём снова 💙',
  'Всегда пожалуйста!',
  'Спасибо! Всегда пожалуйста, будем рады видеть вас снова.',
  'Предполагаем, у вас баг с отображением лишнего купона.',
  'Обновите приложение до последней версии и очистите кэш',
  'Простите за жжёный кофе, это не дело.',
  'Ответ зависит от того, кто на смене.',
])('не мешает ответить в чате — %s', async text => {
  expect(await check(text)).toEqual([]);
});

it.each([
  ['Пришилите фото повреждённой упаковки.', 'Пришлите', 'Пришибите'],
  ['Сотруднки проверили остатки на складе.', 'Сотрудники', 'Сотрудник'],
  ['Сотруднки отправили письмо.', 'Сотрудники', 'Сотрудник'],
])('оставляет спорный выбор человеку — %s', async (text, expected, unsafe) => {
  const issues = await check(text);
  const [issue] = issues;
  expect(issue.replacements[0]).toBe(expected);
  expect(issue.replacements).toContain(unsafe);
  expect(isBatchFixable({ ...issue, replacements: [unsafe, expected] })).toBe(false);
  expect(applyBatchIssuesToText(text, issues).text).toBe(text);
  expect(applySingleIssueToText(text, issues, issue, expected).text)
    .toBe(text.replace(issue.originalFragment, expected));
});

it('в смешанном сообщении исправляет явную ошибку, пропускает спорную и сохраняет смещения', async () => {
  const text = 'Пожалуста, проверьте чек. Пришилите фото упаковки.';
  const batch = applyBatchIssuesToText(text, await check(text));
  expect(batch.text).toBe('Пожалуйста, проверьте чек. Пришилите фото упаковки.');
  expect(batch.remainingIssues).toHaveLength(1);
  expect(batch.remainingIssues[0].startOffset).toBe(batch.text.indexOf('Пришилите'));
});

it('не путает ответ на благодарность с просьбой после наречия', async () => {
  const text = 'Пишите всегда пожалуйста, если возникнут вопросы.';
  expect(applyBatchIssuesToText(text, await check(text)).text)
    .toBe('Пишите всегда, пожалуйста, если возникнут вопросы.');
});
