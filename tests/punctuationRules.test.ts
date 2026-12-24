import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/core/constants';
import { applySingleIssueToText } from '../src/core/issueApplier';
import { runLocalSpellcheck, type LocalCheckOptions } from '../src/core/localSpellcheck';
import { applyRussianTypograf } from '../src/core/typographyRules';

function check(text: string, opts: Partial<LocalCheckOptions> = {}) {
  return runLocalSpellcheck(text, {
    ...DEFAULT_SETTINGS,
    customDictionary: [],
    enableSpelling: true,
    enablePunctuation: true,
    enableLogic: true,
    enableStyle: true,
    ...opts,
  });
}

function applyAll(text: string, issues: Awaited<ReturnType<typeof check>>): string {
  let cur = text;
  let remaining = issues;
  for (let step = 0; step < 12; step++) {
    const next = remaining.find((i) => i.replacements.length > 0);
    if (!next) break;
    const res = applySingleIssueToText(cur, remaining, next, next.replacements[0]);
    if (res.text === cur) break;
    cur = res.text;
    remaining = res.remainingIssues;
  }
  return cur;
}

beforeAll(() => {
  vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => path } });
  vi.stubGlobal('fetch', async (path: string) => {
    if (!/^dictionaries\/ru\.(aff|dic)$/.test(path)) throw Error('Unexpected request');
    return {
      ok: true,
      text: async () => readFileSync('node_modules/dictionary-ru/index.' + path.slice(-3), 'utf8'),
    };
  });
});
afterAll(() => vi.unstubAllGlobals());

describe('Системные правила русской пунктуации: обращения, вводные, союзы и тире', () => {
  it.each([
    // Sentence-final vocatives (names, kinship, collective address nouns)
    ['Ты тут не живёшь мама!', 'Ты тут не живёшь, мама!'],
    ['Как твои дела Соня?', 'Как твои дела, Соня?'],
    ['Как дела Соня?', 'Как дела, Соня?'],
    ['Где ты сейчас Аня?', 'Где ты сейчас, Аня?'],
    ['Перезвони мне Дима!', 'Перезвони мне, Дима!'],
    ['Не переживай папа.', 'Не переживай, папа.'],
    ['Что думаете коллеги?', 'Что думаете, коллеги?'],
    ['Подождите секунду ребята!', 'Подождите секунду, ребята!'],
    ['Привет мама!', 'Привет, мама!'],
    ['Спасибо коллеги!', 'Спасибо, коллеги!'],
    ['Добрый день друзья!', 'Добрый день, друзья!'],
    ['Я уже еду мама!', 'Я уже еду, мама!'],
    ['Мы всё успеем ребята!', 'Мы всё успеем, ребята!'],
    ['Спасибо дорогая мама!', 'Спасибо, дорогая мама!'],
    // Sentence-initial vocatives
    ['Мама ты где?', 'Мама, ты где?'],
    ['Папа помоги пожалуйста!', 'Папа, помоги, пожалуйста!'],
    ['Соня как дела?', 'Соня, как дела?'],
    ['Коллеги вы видели письмо?', 'Коллеги, вы видели письмо?'],
    ['Дорогая мама спасибо за помощь!', 'Дорогая мама, спасибо за помощь!'],
    // Mid-sentence vocatives
    ['Привет, Соня как дела?', 'Привет, Соня, как дела?'],
    ['Слушай, Дима ты успеешь?', 'Слушай, Дима, ты успеешь?'],
    ['Извини, мама я опоздаю.', 'Извини, мама, я опоздаю.'],
    ['Привет Соня, как дела?', 'Привет, Соня, как дела?'],
    ['Привет Соня как дела?', 'Привет, Соня, как дела?'],
    ['Слушай Дима ты успеешь?', 'Слушай, Дима, ты успеешь?'],
  ])('выделяет обращение запятыми: %s -> %s', async (input, expected) => {
    const issues = await check(input);
    expect(applyAll(input, issues)).toBe(expected);
  });

  it.each([
    // Unambiguous sentence-initial & mid-sentence parentheticals
    ['К сожалению мы не успеем.', 'К сожалению, мы не успеем.'],
    ['К счастью всё обошлось.', 'К счастью, всё обошлось.'],
    ['Во-первых нужно проверить файл.', 'Во-первых, нужно проверить файл.'],
    ['Честно говоря я сомневаюсь.', 'Честно говоря, я сомневаюсь.'],
    ['Кроме того мы обновили тариф.', 'Кроме того, мы обновили тариф.'],
    ['Как правило это занимает час.', 'Как правило, это занимает час.'],
    ['По-моему это удобный вариант.', 'По-моему, это удобный вариант.'],
    ['Мы к сожалению не успели.', 'Мы, к сожалению, не успели.'],
    ['Он по-моему уже ушёл.', 'Он, по-моему, уже ушёл.'],
    ['Это к счастью не ошибка.', 'Это, к счастью, не ошибка.'],
    ['Заказ как правило приходит вовремя.', 'Заказ, как правило, приходит вовремя.'],
    // Compound subordinating conjunctions
    ['Мы вышли несмотря на то что шёл дождь.', 'Мы вышли, несмотря на то что шёл дождь.'],
    ['Заказ задержали ввиду того что сменился адрес.', 'Заказ задержали, ввиду того что сменился адрес.'],
  ])('выделяет вводные слова и составные союзы: %s -> %s', async (input, expected) => {
    const issues = await check(input);
    expect(applyAll(input, issues)).toBe(expected);
  });

  it('предлагает длинное тире вместо дефиса после @упоминания, латиницы, кавычек и при -- при включённом enableAutoDash', async () => {
    const supportMsg =
      'Пожалуйста, напишите нам в Телеграм @ExampleSupport_bot - разберёмся детальнее и поможем';
    const issues = await check(supportMsg, { enableAutoDash: true });
    expect(issues.some((i) => i.id.startsWith('msc-local-p-dash-') && i.replacements[0] === ' — ')).toBe(true);
    expect(applyAll(supportMsg, issues)).toBe(
      'Пожалуйста, напишите нам в Телеграм @ExampleSupport_bot — разберёмся детальнее и поможем'
    );
    expect(await check(supportMsg, { enableAutoDash: false })).toEqual([]);

    const latinBrand = 'Telegram - удобный мессенджер, а VPN -- полезный инструмент.';
    expect(applyAll(latinBrand, await check(latinBrand, { enableAutoDash: true }))).toBe(
      'Telegram — удобный мессенджер, а VPN — полезный инструмент.'
    );

    const consecutive = 'Первый шаг - проверка, второй шаг - отправка.';
    expect(applyAll(consecutive, await check(consecutive, { enableAutoDash: true }))).toBe(
      'Первый шаг — проверка, второй шаг — отправка.'
    );

    expect(
      applyRussianTypograf('Напишите @ExampleSupport_bot - поможем', {
        enableAutoDash: true,
        addNbsp: false,
      })
    ).toBe('Напишите @ExampleSupport_bot — поможем');
  });

  it.each([
    // Inverted subjects & equatives (NOT vocatives!)
    'Приехала мама!',
    'Звонила Соня?',
    'Мне звонила Соня.',
    'Тебе написала мама?',
    'Нам ответили коллеги.',
    'Вас ждёт Илья.',
    'Это твоя мама?',
    'Её зовут Соня.',
    'Где твоя мама?',
    'Как там мама?',
    'Мама пришла домой.',
    'Коллеги отправили отчёт.',
    'Ребята закончили работу.',
    'Пришли папа и мама.',
    'Я написал, мама обрадовалась.',
    // Non-parenthetical uses of similar phrases
    'Это верный путь к счастью.',
    'Сделай по-моему в этот раз.',
    'По моему мнению, этот вариант лучше.',
    'Мы приняли это как правило.',
    // Arithmetic, inline code, pure English CLI (NOT Russian em-dash even with enableAutoDash: true!)
    'Разница составила 10 - 5 пунктов.',
    'Используйте `a - b` для вычитания.',
    'Запустите команду `git commit - m` в терминале.',
  ])('не даёт ложных срабатываний на правильной фразе: %s', async (clean) => {
    const issues = await check(clean, { enableAutoDash: true });
    expect(issues).toEqual([]);
  });
});
