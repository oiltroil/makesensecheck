import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/core/constants';
import { runLocalSpellcheck } from '../src/core/localSpellcheck';
import { chooseEdits, issueEdit, issueMark } from '../src/core/issueRanges';
import { applyBatchIssuesToText, applySingleIssueToText, replayFirstSuggestions } from '../src/core/issueApplier';
import { replayEdits } from '../src/content/hooks/useUndoStack';

beforeAll(() => {
  vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => path } });
  vi.stubGlobal('fetch', async (path: string) => {
    if (!/^dictionaries\/ru\.(aff|dic)$/.test(path)) throw Error('Unexpected request');
    return { ok: true, text: async () => readFileSync('node_modules/dictionary-ru/index.' + path.slice(-3), 'utf8') };
  });
});
afterAll(() => vi.unstubAllGlobals());

const check = (text: string) => runLocalSpellcheck(text, {
  ...DEFAULT_SETTINGS, customDictionary: [], enableSpelling: true,
  enablePunctuation: true, enableLogic: true, enableStyle: true,
});

it.each([
  ['Клиент пишет что оплата прошла.', 'Клиент пишет, что оплата прошла.'],
  ['Сообщите пришло ли письмо.', 'Сообщите, пришло ли письмо.'],
  ['Проверьте не истёк ли срок действия ключа.', 'Проверьте, не истёк ли срок действия ключа.'],
  ['Скажите можно ли перенести встречу?', 'Скажите, можно ли перенести встречу?'],
  ['Уточните не вы ли меня искали.', 'Уточните, не вы ли меня искали.'],
  ['Мне кажется мы уже встречались.', 'Мне кажется, мы уже встречались.'],
  ['Казалось она спит.', 'Казалось, она спит.'],
  ['Я обещал вам что всё исправлю.', 'Я обещал вам, что всё исправлю.'],
  ['Я слышал как открылась дверь.', 'Я слышал, как открылась дверь.'],
  ['Сделайте то что я просил.', 'Сделайте то, что я просил.'],
  ['Те кто оплатил заказ, получат письмо.', 'Те, кто оплатил заказ, получат письмо.'],
  ['Каждый раз когда идёт дождь, дорогу закрывают.', 'Каждый раз, когда идёт дождь, дорогу закрывают.'],
  ['Мы работаем в субботу а вы отдыхаете.', 'Мы работаем в субботу, а вы отдыхаете.'],
  ['Пришлите копию а не оригинал.', 'Пришлите копию, а не оригинал.'],
  ['Он одел новую куртку.', 'Он надел новую куртку.'],
  ['Одевайте тёплые перчатки.', 'Надевайте тёплые перчатки.'],
  ['Лучше одеть шлем.', 'Лучше надеть шлем.'],
  ['Нажмте на кнопку.', 'Нажмите на кнопку.'],
  ['Сделайте так как я показал.', 'Сделайте так, как я показал.'],
  ['Мы привыкли к чистте.', 'Мы привыкли к чистоте.'],
  ['Вчера мы внедоили обновление.', 'Вчера мы внедрили обновление.'],
  ['Меня нет в спиксе.', 'Меня нет в списке.'],
  ['В сентябре месяце будет тепло.', 'В сентябре будет тепло.'],
  ['Первый дебют состоялся вчера.', 'Дебют состоялся вчера.'],
  ['Уточните данные из прейскуранта цен.', 'Уточните данные из прейскуранта.'],
  ['Мы решили объединить вместе два отдела.', 'Мы решили объединить два отдела.'],
  ['Поясните причину по которой отказали.', 'Поясните причину, по которой отказали.'],
  ['Если файл повреждён загрузите его снова.', 'Если файл повреждён, загрузите его снова.'],
  ['Подскажите на какую почту отправлять документы.', 'Подскажите, на какую почту отправлять документы.'],
  ['Я пришёл поздно поэтому пропустил лекцию.', 'Я пришёл поздно, поэтому пропустил лекцию.'],
  ['Обожаю когда дети смеются.', 'Обожаю, когда дети смеются.'],
  ['Мне непришло уведомление.', 'Мне не пришло уведомление.'],
  ['Пришлите чек напочту.', 'Пришлите чек на почту.'],
  ['Не могу зайти вприложение.', 'Не могу зайти в приложение.'],
  ['Добрыйдень, где мойзаказ?', 'Добрый день, где мой заказ?'],
  ['Как мне связаться споддержкой?', 'Как мне связаться с поддержкой?'],
  ['Спасибо заответ.', 'Спасибо за ответ.'],
  ['Не моглибы вы проверить?', 'Не могли бы вы проверить?'],
  ['Всемпривет!', 'Всем привет!'],
  ['Мне оченьнравится график.', 'Мне очень нравится график.'],
  ['Проверте письмо.', 'Проверьте письмо.'],
  ['📨 Ошыбка,текст.', '📨 Ошибка, текст.'],
])('исправления сохраняют остальное содержимое — %s', async (text, expected) => {
  const issues = await check(text);
  expect(replayFirstSuggestions(text, issues).text).toBe(expected);
  const batch = applyBatchIssuesToText(text, issues);
  // Complete a mixed edit using the actions available on the remaining cards.
  let reviewed = batch;
  for (const issue of [...batch.remainingIssues].reverse()) {
    reviewed = applySingleIssueToText(reviewed.text, reviewed.remainingIssues, issue, issue.replacements[0]);
  }
  expect(reviewed.text).toBe(expected);
  expect(replayEdits(text, [...chooseEdits(text, issues).keys()])).toBe(expected);
});

it.each([
  'Она пишет что угодно.', 'Если есть вопросы, напишите нам.',
  'Он работает только если рядом начальник.', 'Он работает даже если болеет.',
  'Посмотрите на какой-нибудь другой пример.', 'Подскажите в отделе продаж.',
  'До станции идти не более чем десять минут.', 'Жду не дождусь каникул.',
  'Мы пока не получили уведомление.', 'Я не знаю, приедет ли курьер и когда он будет у нас.',
  'Возможно ли изменить адрес?', 'Сделайте это при первой возможности.',
  'Проверьте не только адрес, но и номер телефона.', 'Не вы ли меня искали?',
  'Мне кажется странным его решение.', 'Скажите, не нужно ли повторить заказ?',
  'Ну а я пока подожду.', 'Буква а стоит первой.', 'Витамин А нужен организму.',
  'Мы взяли кофе а ля турка.', 'После того как я ушёл, она позвонила.',
  'Он одел сына в куртку.', 'Одели куклу в платье.', 'Пора одеть детей.',
  'Я знаю что угодно об этом городе.', 'Мне не то что холодно, я замерзаю.',
  'Кто куда, а я домой.', 'Все кто куда разбежались.',
  'Их решили объединить вместе с соседним отделом.', 'В следующем месяце я в отпуске.',
  'Напишите букву а в начале строки.', 'Я знаю, что он придёт.',
  'Я вернулся, так как я забыл ключи.', 'Так как мы опоздали, пришлось ждать.',
  'Провели внеплановую проверку.', 'Внештатный сотрудник уже в Москве.',
  'Решили объединить вместе со всеми филиалами.',
  'За последние полгода мы выросли.', 'Первые полгода прошли быстро.',
  'Какой же ты умница!', 'Он понял смысл сказанного на встрече.',
  'Я осознал масштаб происходящего в городе.', 'Он понял смысл прочитанного в книге.',
  'Нас спас хилер.', 'Мы играем без читов.', 'Они пользовались читами.',
  'Новый фильмец уже вышел.', 'Зумеры и бумеры играют вместе.',
  'Мы недополучили оплату.', 'У меня новый чатик.', 'Посмотрим превью завтра.',
  'Напишите в чат, если приложение зависнет.', 'Я фанатею от картин.',
  'Вечером я проверю, пришло ли письмо.', 'Отправьте запрос по адресу support@пример.рф.',
])('не меняет допустимую конструкцию — %s', async text => {
  expect(await check(text)).toEqual([]);
});

it('учитывает включённые категории и сохраняет контекст вне изменяемого глагола', async () => {
  const text = 'Одень красную шапку. В июле месяце похолодало.';
  const opts = { ...DEFAULT_SETTINGS, customDictionary: [], enableSpelling: false,
    enablePunctuation: false, enableLogic: true, enableStyle: false };
  const logic = await runLocalSpellcheck(text, opts);
  expect(logic).toMatchObject([{ category: 'logic', originalFragment: 'Одень', replacements: ['Надень'] }]);
  const style = await runLocalSpellcheck(text, { ...opts, enableLogic: false, enableStyle: true });
  expect(style).toMatchObject([{ category: 'style', originalFragment: 'В июле месяце', replacements: ['В июле'] }]);
});

it('вставляет ровно один знак между словами, проверяя неизменность всего контекста', async () => {
  const text = '📨 Он сказал что будет дома.';
  const i = (await check(text)).find(x => x.category === 'punctuation')!;
  const start = text.indexOf(' что');
  expect(issueEdit(i)).toEqual({start, originalFragment: '', replacement: ','});
  expect(issueMark(i)).toMatchObject({startOffset: start - 1, endOffset: start, originalFragment: 'л', issue: i});
  const result = applyBatchIssuesToText(text, [i, {...i, id: 'dup'}]);
  expect(result.text).toBe('📨 Он сказал, что будет дома.');
  expect(result.appliedCount).toBe(1);
  expect(result.editedRanges).toEqual([{start, end: start + 1}]);
  expect(applySingleIssueToText(text.replace('что', 'это'), [i], i, i.replacements[0]).appliedCount).toBe(0);
});

it('правка пробела рядом с опечаткой не поглощает слово', async () => {
  const text = 'Ошыбка,текст.';
  const issues = await check(text);
  const first = applyBatchIssuesToText(text, issues, 'punctuation');
  expect(first.text).toBe('Ошыбка, текст.');
  expect(first.remainingIssues).toHaveLength(1);
  expect(applyBatchIssuesToText(first.text, first.remainingIssues).text).toBe('Ошибка, текст.');
});
