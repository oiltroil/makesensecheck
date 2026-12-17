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
