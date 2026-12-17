import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/core/constants';
import { runLocalSpellcheck, type LocalCheckOptions } from '../src/core/localSpellcheck';
import { applyBatchIssuesToText, applySingleIssueToText } from '../src/core/issueApplier';
import { SessionLruCache } from '../src/core/lruCache';
import { anchorIssuesToText } from '../src/core/fragmentMatcher';
import { applyRussianTypograf } from '../src/core/typographyRules';
import { rankByGovernment } from '../src/core/spellingContext';
import { ensureRussianMorphLoaded } from '../src/core/russianMorphAnalyzer';
import { buildNonProseMask } from '../src/core/textMasking';

function check(text: string, opts: Partial<LocalCheckOptions> = {}) {
  return runLocalSpellcheck(text, {
    ...DEFAULT_SETTINGS, customDictionary: [], enableSpelling: true,
    enablePunctuation: true, enableLogic: true, enableStyle: true, ...opts,
  });
}
beforeAll(() => {
  vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => path } });
  vi.stubGlobal('fetch', async (path: string) => {
    if (!/^dictionaries\/ru\.(aff|dic)$/.test(path)) throw Error('Unexpected request');
    return { ok: true, text: async () => readFileSync('node_modules/dictionary-ru/index.' + path.slice(-3), 'utf8') };
  });
});
afterAll(() => vi.unstubAllGlobals());

describe('Локальные рекомендации и границы слов', () => {
  it.each([
    'Человек привит от гриппа.', 'Мы идём по этому уже известному пути.',
    'К кому обратится сотрудник?', 'Он сделал что угодно ради нас.',
    'Он выбирает между залами.', 'Я думаю о том, что мы обсудили.',
    'Они приняли во внимание ваши пожелания.',
    'Стоимость присланных нам материалов выросла.',
    'Как бы узнать точный адрес?', 'К встрече всё готово.',
    'В чате все успели прислать счета.', 'Мы оплатили все счета.',
    'В этом случае все хорошо знакомы друг с другом.',
    'Пример.рф, отчте.pdf, `№132`, https://example.com/№223.',
  ])('не меняет допустимый вариант — %s', async text => {
    const issues = await check(text, {
      enableYoification: true, enableEuphonyCheck: true, enableFillerWords: true,
    });
    expect(issues).toEqual([]);
  });

  it.each([
    ['📬 Я получил уведмление.', 'уведмление', 'уведомление'],
    ['Проверьте пhавила.', 'пhавила', 'правила'],
    ['Мы сообщили о том что приедем.', 'том что', 'том, что'],
    ['Мы помогаем тем кто работает с нами.', 'тем кто', 'тем, кто'],
    ['Он говорил настолько громко что все обернулись.', 'громко что', 'громко, что'],
    ['Срок истёк, по этому пока ждём ответа.', 'по этому', 'поэтому'],
  ])('сохраняет точный фрагмент — %s', async (text, original, fix) => {
    const [match] = (await check(text)).filter(i => i.originalFragment === original);
    expect(match?.startOffset).toBe(text.indexOf(original));
    expect(match?.endOffset).toBe(text.indexOf(original) + original.length);
    expect(match?.replacements[0]).toBe(fix);
  });

  it('не использует вариант из предыдущего пользовательского словаря того же размера', async () => {
    const input = 'фындракс';
    const a = await check(input, { customDictionary: ['финдракс'] });
    const b = await check(input, { customDictionary: ['фындракса'] });
    expect(a[0]?.replacements).toContain('финдракс');
    expect(b.flatMap(i => i.replacements)).not.toContain('финдракс');
    expect(await check('ошыбка', { customDictionary: ['Ошыбка'] })).toEqual([]);
  });

  it('учитывает падеж только после однозначного предлога, не меняет кеш', async () => {
    const morph = (await ensureRussianMorphLoaded())!;
    const candidates = ['офиса', 'офису'];
    expect(rankByGovernment(candidates, 'к', morph)).toEqual(['офису', 'офиса']);
    expect(rankByGovernment(candidates, 'в', morph)).toEqual(['офиса', 'офису']);
  });

  it('не возвращает выключенные категории', async () => {
    expect(await check('ПРивет!!!!', { enableStyle: false, enableSpelling: false })).toEqual([]);
  });

  it('ловит бытовые опечатки и омографы, не пропуская их через просторечные теги OpenCorpora', async () => {
    const cases: Array<[string, string, string]> = [
      ['патом сделаю', 'патом', 'потом'],
      ['я не магу прийти', 'магу', 'могу'],
      ['извените за задержку пажалуста', 'пажалуста', 'пожалуйста'],
      ['помоему это важно', 'помоему', 'по-моему'],
      ['привеееет как дела', 'привеееет', 'привет'],
      ['это полная фииигня', 'фииигня', 'фигня'],
      ['што ты имеешь в виду', 'што', 'что'],
      ['я хачу проверить текст', 'хачу', 'хочу'],
      ['щас посмотрю задачу', 'щас', 'сейчас'],
      ['здрасте, проверьте заказ', 'здрасте', 'здравствуйте'],
      ['почему я такая тупая емае', 'емае', 'ё-моё'],
    ];
    for (const [text, frag, rep] of cases) {
      const found = await check(text);
      expect(
        found.some((i) => i.originalFragment.toLowerCase() === frag && i.replacements[0] === rep),
        `Expected "${frag}" -> "${rep}" in "${text}", got: ${JSON.stringify(found)}`
      ).toBe(true);
    }

    // Chess & fantasy contexts must NOT trigger false positives for "патом" / "магу"
    expect(await check('Шахматная партия закончилась патом.')).toEqual([]);
    expect(await check('Мы помогли великому магу.')).toEqual([]);

    // Obvious keyboard mash should still be flagged even with no close suggestion
    const mash = await check('Написал фываолдж случайно.');
    expect(mash.some((i) => i.originalFragment === 'фываолдж' && i.category === 'spelling')).toBe(true);
  });

  it('ловит сложную русскую грамматику, -тся/-ться, согласование, обращения, дефисы и запятые офлайн', async () => {
    const cases: Array<[string, string, string]> = [
      ['Когда закончиться бесплатный период?', 'закончиться', 'закончится'],
      ['Дым стелиться над водой.', 'стелиться', 'стелется'],
      ['Привычный мне мир рушиться на глазах.', 'рушиться', 'рушится'],
      ['Осталось продержатся ещё две минуты.', 'продержатся', 'продержаться'],
      ['Зачем так с этим заморачиватся?', 'заморачиватся', 'заморачиваться'],
      ['Могу ли я обучатся у вас?', 'обучатся', 'обучаться'],
      ['Яблоки и груши лежит в корзине.', 'лежит', 'лежат'],
      ['Показатели за март оказалась выше прогноза.', 'оказалась', 'оказались'],
      ['Стажёрка готов приступить к работе.', 'готов', 'готова'],
      ['Кнопка входа неактивно уже час.', 'неактивно', 'неактивна'],
      ['Адрес указан неверна.', 'неверна', 'неверно'],
      ['Эти часы показывает точное время.', 'показывает', 'показывают'],
      ['Проблема до сих пор нерешена.', 'нерешена', 'не решена'],
      ['Вложение поврежденно и не открывается.', 'поврежденно', 'повреждено'],
      ['В доме не осталось не одного стула.', 'не', 'ни'],
      ['Соседи позвали на день рождение.', 'день рождение', 'день рождения'],
      ['Чтобы ты выбрал на моём месте?', 'Чтобы', 'Что бы'],
      ['Чтобы мне приготовить на ужин?', 'Чтобы', 'Что бы'],
      ['У нас тут вообще то дефицит.', 'вообще то', 'вообще-то'],
      ['Мелодия получилась довольно таки красивой.', 'довольно таки', 'довольно-таки'],
      ['Если что то такое случится, то напиши.', 'что то', 'что-то'],
      ['По радио передали тоже самое сообщение.', 'тоже самое', 'то же самое'],
      ['Мы заказывали тоже блюдо в прошлый раз.', 'тоже', 'то же'],
      ['Ей не куда было спешить.', 'не куда', 'некуда'],
      ['Ложи ложку рядом с тарелкой.', 'Ложи', 'Клади'],
      ['У нас нет чистых полотенцев.', 'полотенцев', 'полотенец'],
      ['Дети хочут играть во дворе.', 'хочут', 'хотят'],
      ['На этом фоне читать текст посто невозможно.', 'посто', 'просто'],
      ['Босил он меня, вот что.', 'Босил', 'Бросил'],
      ['Это один из самых густонаселённых районов гоорда.', 'гоорда', 'города'],
      ['Но потом будет слишком позно!', 'позно', 'поздно'],
      ['Она тихо спросила «Ты дома?»', 'спросила «Т', 'спросила: «Т'],
      ['Давай, обсудим это вечером.', 'Давай, обсудим', 'Давай обсудим'],
      ['Банк вернул перевод так как не совпали реквизиты.', 'перевод так как', 'перевод, так как'],
      ['Лена ты случайно не видела мои ключи?', 'Лена ты', 'Лена, ты'],
      ['Спасибо за совет Илья!', 'Спасибо за совет Илья', 'Спасибо за совет, Илья'],
      ['Проверив отчёт бухгалтер обнаружил недостачу.', 'отчёт бухгалтер', 'отчёт, бухгалтер'],
      ['А ты как всегда, ничего не знаешь.', 'ты как всегда,', 'ты, как всегда,'],
      ['Проверьте плотно ли вставлен кабель.', 'Проверьте плотно', 'Проверьте, плотно'],
      ['Укажите период за который нужны данные.', 'период за', 'период, за'],
      ['Сам разруливай проблемы которые ты же и учинил.', 'проблемы которые', 'проблемы, которые'],
    ];

    for (const [text, frag, rep] of cases) {
      const found = await check(text);
      expect(
        found.some((i) => i.originalFragment === frag && i.replacements[0] === rep),
        `Expected "${frag}" -> "${rep}" in "${text}", got: ${JSON.stringify(found.map((i) => `${i.originalFragment}->${i.replacements[0]}[${i.id}]`))}`
      ).toBe(true);
    }

    // Clean regression guards
    expect(await check('Эта зима будет самой холодной за последние полстолетия.')).toEqual([]);
    expect(await check('Для того чтобы использовать все функции сайта, вам необходимо зарегистрироваться.')).toEqual([]);
    expect(await check('Если облачный сервер временно недоступен, расширение показывает понятную причину.')).toEqual([]);
    expect(await check('Документы проверяет секретарь.')).toEqual([]);
    expect(await check('Деньги перевёл мой знакомый.')).toEqual([]);
  });

  it('не повреждает отступы, приватные символы, адреса и вложенные маски', () => {
    const src = '  Текст\n\tКод \uE0000\uE001 и https://пример.рф/1.';
    expect(applyRussianTypograf(src, {addNbsp:false})).toBe(src);
    const text = '«слово https://a.ru ещё» конец';
    const mask = buildNonProseMask(text, {maskQuotes:true});
    expect(mask.isMasked(1, 3)).toBe(true);
    expect(mask.isMasked(text.indexOf('ещё'), text.indexOf('ещё')+3)).toBe(true);
    expect(mask.isMasked(text.indexOf('конец'), text.length)).toBe(false);
  });
});

describe('Применение исправлений', () => {
  const issue = { id:'test', category:'spelling' as const, originalFragment:'песок',
    startOffset:0, endOffset:5, replacements:['песочек'], explanation:'Тест' };
  it('отбрасывает замену с устаревшей позицией, включая пакетную', () => {
    const text = 'поток';
    expect(applySingleIssueToText(text,[issue],issue,'песочек').text).toBe(text);
    expect(applyBatchIssuesToText(text,[issue]).appliedCount).toBe(0);
  });
  it('аннулирует пересекающиеся предложения после правки', () => {
    const extra = {...issue, id:'extra', endOffset:3, originalFragment:'пес'};
    expect(applySingleIssueToText('песок',[issue,extra],issue,'песочек').remainingIssues).toEqual([]);
  });
  it('исключает подстроки слов, догадки модели и перенос между предложениями', () => {
    expect(anchorIssuesToText([issue], 'песок песок')).toEqual([]);
    expect(anchorIssuesToText([issue], 'песок. Весна.',7)).toEqual([]);
    expect(anchorIssuesToText([issue], 'лесок')).toEqual([]);
    expect(anchorIssuesToText([issue], 'песокструйный')).toEqual([]);
  });
  it('очистка сессионного кеша сохраняется после завершения фонового чтения', async () => {
    const session = {get: async () => ({k:[['key',{expiresAt:Date.now()+10000,value:1}]]}), remove: async () => {}};
    vi.stubGlobal('chrome', {storage:{session}});
    const cache = new SessionLruCache('k');
    const pending = cache.ensureHydrated();
    cache.clear();
    await pending;
    expect(cache.size).toBe(0);
  });
});
