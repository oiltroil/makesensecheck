import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { applyBatchIssuesToText, replayFirstSuggestions } from '../src/core/issueApplier';
import { runLocalSpellcheck, type LocalCheckOptions } from '../src/core/localSpellcheck';

const affText = fs.readFileSync(
  path.resolve(process.cwd(), 'node_modules/dictionary-ru/index.aff'),
  'utf8'
);
const dicText = fs.readFileSync(
  path.resolve(process.cwd(), 'node_modules/dictionary-ru/index.dic'),
  'utf8'
);

const OPTS: LocalCheckOptions = {
  customDictionary: [],
  enableSpelling: true,
  enablePunctuation: true,
  enableLogic: true,
  enableStyle: true,
  enableYoification: false,
  enableLocalPunctuation: true,
  enableAutoDash: false,
  enableTypographyQuotes: false,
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
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      getURL: (p: string) => `chrome-extension://test/${p}`,
    },
  };
  vi.stubGlobal('fetch', async (url: string) => {
    if (String(url).endsWith('ru.aff')) {
      return { ok: true, text: async () => affText };
    }
    if (String(url).endsWith('ru.dic')) {
      return { ok: true, text: async () => dicText };
    }
    throw new Error(`Unexpected fetch: ${String(url)}`);
  });
});

async function checkAll(text: string) {
  return runLocalSpellcheck(text, OPTS);
}

describe('Блок 5: склонение числительных и пунктуация однородных придаточных / ССП с общим членом', () => {
  const POSITIVE_CASES: Array<{
    family: string;
    label: string;
    input: string;
    expected: string;
    expectBatch?: boolean;
  }> = [
    // --- 1. Искажённые формы числительных ---
    { family: 'числ-форма', label: 'двухстами', input: 'Мы справились с двухстами задачами.', expected: 'Мы справились с двумястами задачами.', expectBatch: true },
    { family: 'числ-форма', label: 'пятистами', input: 'Они договорились с пятистами клиентами.', expected: 'Они договорились с пятьюстами клиентами.', expectBatch: true },
    { family: 'числ-форма', label: 'трёхстами', input: 'С трёхстами рублями далеко не уедешь.', expected: 'С тремястами рублями далеко не уедешь.', expectBatch: true },
    { family: 'числ-форма', label: 'четырёхстами', input: 'Отель с четырёхстами номерами.', expected: 'Отель с четырьмястами номерами.', expectBatch: true },
    { family: 'числ-форма', label: 'пятидесятью', input: 'Мы встретились с пятидесятью гостями.', expected: 'Мы встретились с пятьюдесятью гостями.', expectBatch: true },
    { family: 'числ-форма', label: 'двухста', input: 'Зал вмещает более двухста человек.', expected: 'Зал вмещает более двухсот человек.', expectBatch: true },
    { family: 'числ-форма', label: 'полуторах', input: 'Дом стоит в полуторах километрах от реки.', expected: 'Дом стоит в полутора километрах от реки.', expectBatch: true },
    { family: 'числ-форма', label: 'полуторам', input: 'Дело шло к полуторам часам.', expected: 'Дело шло к полутора часам.', expectBatch: true },
    { family: 'числ-форма', label: 'полуторастах', input: 'Речь идёт о полуторастах страницах.', expected: 'Речь идёт о полутораста страницах.', expectBatch: true },
    { family: 'числ-форма', label: 'девяностах', input: 'В девяностах процентах случаев это работает.', expected: 'В девяноста процентах случаев это работает.', expectBatch: true },
    { family: 'числ-форма', label: 'сороками + сущ.', input: 'Он ушёл с сороками рублями в кармане.', expected: 'Он ушёл с сорока рублями в кармане.', expectBatch: true },

    // --- 2. Род «полтора/полторы» и «оба/обе» ---
    { family: 'числ-род', label: 'полторы часа', input: 'Встреча длилась полторы часа.', expected: 'Встреча длилась полтора часа.', expectBatch: true },
    { family: 'числ-род', label: 'полтора недели', input: 'До отпуска осталось полтора недели.', expected: 'До отпуска осталось полторы недели.', expectBatch: true },
    { family: 'числ-род', label: 'полтора тонны', input: 'Грузовик перевёз полтора тонны песка.', expected: 'Грузовик перевёз полторы тонны песка.', expectBatch: true },
    { family: 'числ-род', label: 'полторы года', input: 'Проект длился полторы года.', expected: 'Проект длился полтора года.', expectBatch: true },
    { family: 'числ-род', label: 'обоими руками', input: 'Он держал коробку обоими руками.', expected: 'Он держал коробку обеими руками.', expectBatch: true },
    { family: 'числ-род', label: 'обоих девушек', input: 'Мы поздравили обоих девушек с победой.', expected: 'Мы поздравили обеих девушек с победой.', expectBatch: true },
    { family: 'числ-род', label: 'обеих братьев', input: 'Я давно не видел обеих братьев.', expected: 'Я давно не видел обоих братьев.', expectBatch: true },
    { family: 'числ-род', label: 'обоим сторонам', input: 'Документ отправили обоим сторонам.', expected: 'Документ отправили обеим сторонам.', expectBatch: true },

    // --- 3. Падежное склонение «полтора / полторы / полтораста» ---
    { family: 'числ-полтора', label: 'более полтора часов', input: 'Дорога заняла более полтора часов.', expected: 'Дорога заняла более полутора часов.', expectBatch: true },
    { family: 'числ-полтора', label: 'около полторы недель', input: 'Проверка длилась около полторы недель.', expected: 'Проверка длилась около полутора недель.', expectBatch: true },
    { family: 'числ-полтора', label: 'около полтора часа (и сущ.)', input: 'Мы ждали около полтора часа.', expected: 'Мы ждали около полутора часов.', expectBatch: true },
    { family: 'числ-полтора', label: 'около полутора часа (сущ.)', input: 'Мы ждали около полутора часа.', expected: 'Мы ждали около полутора часов.', expectBatch: true },
    { family: 'числ-полтора', label: 'в полтора километрах', input: 'Станция находится в полтора километрах отсюда.', expected: 'Станция находится в полутора километрах отсюда.', expectBatch: true },
    { family: 'числ-полтора', label: 'к полтора часам', input: 'Встречу перенесли к полтора часам.', expected: 'Встречу перенесли к полутора часам.', expectBatch: true },
    { family: 'числ-полтора', label: 'около полтораста километров', input: 'До моря осталось около полтораста километров.', expected: 'До моря осталось около полутораста километров.', expectBatch: true },
    { family: 'числ-полтора', label: 'с полтораста гостями', input: 'Зал справился с полтораста гостями.', expected: 'Зал справился с полутораста гостями.', expectBatch: true },

    // --- 4. Склонение простых и составных количественных числительных ---
    { family: 'числ-падеж', label: 'более пятьсот', input: 'На конференцию пришли более пятьсот человек.', expected: 'На конференцию пришли более пятисот человек.', expectBatch: true },
    { family: 'числ-падеж', label: 'свыше триста (с ё)', input: 'В турнире участвовали свыше триста спортсменов.', expected: 'В турнире участвовали свыше трёхсот спортсменов.', expectBatch: true },
    { family: 'числ-падеж', label: 'около четыреста (с ё)', input: 'В архиве хранится около четыреста папок.', expected: 'В архиве хранится около четырёхсот папок.', expectBatch: true },
    { family: 'числ-падеж', label: 'составное род.п.', input: 'Сумма составила более двести пятьдесят рублей.', expected: 'Сумма составила более двухсот пятидесяти рублей.', expectBatch: true },
    { family: 'числ-падеж', label: 'частично несклонённое род.п.', input: 'Сумма составила более двухсот пятьдесят рублей.', expected: 'Сумма составила более двухсот пятидесяти рублей.', expectBatch: true },
    { family: 'числ-падеж', label: 'к триста рублям (с ё)', input: 'К триста рублям прибавили комиссию.', expected: 'К трёмстам рублям прибавили комиссию.', expectBatch: true },
    { family: 'числ-падеж', label: 'к пятьсот участникам', input: 'Организаторы обратились к пятьсот участникам.', expected: 'Организаторы обратились к пятистам участникам.', expectBatch: true },
    { family: 'числ-падеж', label: 'с двести рублями', input: 'Он пришёл с двести рублями в кармане.', expected: 'Он пришёл с двумястами рублями в кармане.', expectBatch: true },
    { family: 'числ-падеж', label: 'составное твор.п.', input: 'Мы работаем с двести пятьдесят клиентами.', expected: 'Мы работаем с двумястами пятьюдесятью клиентами.', expectBatch: true },
    { family: 'числ-падеж', label: 'в пятьсот метрах', input: 'Вход расположен в пятьсот метрах от моста.', expected: 'Вход расположен в пятистах метрах от моста.', expectBatch: true },
    { family: 'числ-падеж', label: 'на триста страницах (с ё)', input: 'Отчёт изложен на триста страницах.', expected: 'Отчёт изложен на трёхстах страницах.', expectBatch: true },
    { family: 'числ-падеж', label: 'о четыреста книгах (с ё)', input: 'Речь идёт о четыреста книгах.', expected: 'Речь идёт о четырёхстах книгах.', expectBatch: true },
    { family: 'числ-падеж', label: 'в девяносто процентах', input: 'В девяносто процентах случаев тест проходит.', expected: 'В девяноста процентах случаев тест проходит.', expectBatch: true },
    { family: 'числ-падеж', label: 'около сорок минут', input: 'Поездка заняла около сорок минут.', expected: 'Поездка заняла около сорока минут.', expectBatch: true },
    { family: 'числ-падеж', label: 'более сто лет', input: 'Этому зданию более сто лет.', expected: 'Этому зданию более ста лет.', expectBatch: true },
    { family: 'числ-падеж', label: 'диапазон от ... до ...', input: 'Цена колеблется от двести до триста рублей.', expected: 'Цена колеблется от двухсот до трёхсот рублей.', expectBatch: true },

    // --- 5. Однородные придаточные с одиночным «и / или» ---
    { family: 'однор-прид', label: 'что ... и что', input: 'Он сказал, что придёт вовремя, и что принесёт документы.', expected: 'Он сказал, что придёт вовремя и что принесёт документы.' },
    { family: 'однор-прид', label: 'как ... и как', input: 'Я помню, как мы гуляли в парке, и как начался дождь.', expected: 'Я помню, как мы гуляли в парке и как начался дождь.' },
    { family: 'однор-прид', label: 'когда ... и когда', input: 'Спросите, когда откроется зал, и когда начнётся встреча.', expected: 'Спросите, когда откроется зал и когда начнётся встреча.' },
    { family: 'однор-прид', label: 'если ... и если', input: 'Если пойдёт дождь, и если станет холодно, мы останемся дома.', expected: 'Если пойдёт дождь и если станет холодно, мы останемся дома.' },
    { family: 'однор-прид', label: 'чтобы ... и чтобы', input: 'Нужно, чтобы код работал быстро, и чтобы тесты проходили.', expected: 'Нужно, чтобы код работал быстро и чтобы тесты проходили.' },

    // --- 6. ССП с общим второстепенным членом ---
    { family: 'ссп-общ', label: 'Утром', input: 'Утром прошёл дождь, и воздух стал свежим.', expected: 'Утром прошёл дождь и воздух стал свежим.' },
    { family: 'ссп-общ', label: 'В лесу', input: 'В лесу пели птицы, и шумели сосны.', expected: 'В лесу пели птицы и шумели сосны.' },
    { family: 'ссп-общ', label: 'За окном', input: 'За окном дул ветер, и падал снег.', expected: 'За окном дул ветер и падал снег.' },
    { family: 'ссп-общ', label: 'К вечеру', input: 'К вечеру тучи рассеялись, и небо прояснилось.', expected: 'К вечеру тучи рассеялись и небо прояснилось.' },
    { family: 'ссп-общ', label: 'В этом году', input: 'В этом году вырос спрос, и цены поднялись.', expected: 'В этом году вырос спрос и цены поднялись.' },
  ];

  for (const tc of POSITIVE_CASES) {
    it(`исправляет [${tc.family}/${tc.label}]: «${tc.input}» → «${tc.expected}»`, async () => {
      const issues = await checkAll(tc.input);
      const fixed = replayFirstSuggestions(tc.input, issues).text;
      expect(fixed).toBe(tc.expected);
      if (tc.expectBatch) {
        expect(applyBatchIssuesToText(tc.input, issues).text).toBe(tc.expected);
      }
      expect(await checkAll(fixed)).toEqual([]);
    });
  }

  const CLEAN_CASES: Array<{ label: string; text: string }> = [
    // Чистые числительные (включая винительный падеж, порядковые, СТО, сорока)
    { label: 'в полтора раза (вин.п.)', text: 'Скорость выросла в полтора раза.' },
    { label: 'на двести рублей (вин.п.)', text: 'Цена снизилась на двести рублей.' },
    { label: 'в сто раз (вин.п.)', text: 'Этот способ в сто раз быстрее.' },
    { label: 'на сто процентов (вин.п.)', text: 'Мы уверены на сто процентов.' },
    { label: 'в пятьдесят лет (вин.п.)', text: 'Он переехал в пятьдесят лет.' },
    { label: 'по пятьсот рублей (распр.)', text: 'Билеты продавали по пятьсот рублей.' },
    { label: 'порядковое год', text: 'Это случилось в тысяча девятьсот девяносто пятом году.' },
    { label: 'порядковое две тысячи', text: 'К две тысячи двадцать пятому году проект завершили.' },
    { label: 'аббревиатура СТО', text: 'Машину отвезли на СТО рядом с домом.' },
    { label: 'птица сорока', text: 'В книге рассказали о сороках и воронах.' },
    { label: 'полтора часа верно', text: 'Встреча длилась полтора часа.' },
    { label: 'полторы недели верно', text: 'До отпуска осталось полторы недели.' },
    { label: 'полутора часов верно', text: 'Дорога заняла более полутора часов.' },
    { label: 'трёхсот верно', text: 'В зале было более трёхсот человек.' },
    { label: 'трехсот без ё (допустимо)', text: 'В зале было более трехсот человек.' },
    { label: 'восьмьюстами (вариант)', text: 'Мы работаем с восьмьюстами клиентами.' },
    { label: 'восемьюдесятью (вариант)', text: 'С восемьюдесятью рублями далеко не уйдёшь.' },
    { label: 'общий род обоих коллег', text: 'Мы поблагодарили обоих коллег.' },
    { label: 'обеими руками верно', text: 'Он держал коробку обеими руками.' },
    { label: 'обоих братьев верно', text: 'Я давно не видел обоих братьев.' },
    { label: 'приблизительное с полтора метра', text: 'Глубина там с полтора метра.' },

    // Чистые однородные придаточные и ССП
    { label: 'повторяющийся и что ..., и что', text: 'Он сказал и что придёт, и что принесёт документы.' },
    { label: 'три придаточных с и', text: 'Он сказал, что устал, и что уедет, и что вернётся позже.' },
    { label: 'внутренняя запятая до и что', text: 'Он сказал, что придёт, конечно, и что принесёт документы.' },
    { label: 'чистые однородные придаточные', text: 'Он сказал, что придёт вовремя и что принесёт документы.' },
    { label: 'ССП без общего члена', text: 'Прошёл дождь, и воздух стал свежим.' },
    { label: 'ССП с потом во 2-й части', text: 'Утром прошёл дождь, и потом выглянуло солнце.' },
    { label: 'ССП с поэтому во 2-й части', text: 'Утром прошёл дождь, и поэтому дороги мокрые.' },
    { label: 'ССП с разными обстоят. времени', text: 'Утром прошёл дождь, и вечером похолодало.' },
    { label: 'ССП с вводным в начале', text: 'К сожалению, дождь не прекратился, и встречу отменили.' },
    { label: 'ССП причинно-следств. с личн. местоим.', text: 'Утром пришёл курьер, и я подписал акт.' },
    { label: 'чистое ССП с общим членом', text: 'Утром прошёл дождь и воздух стал свежим.' },
  ];

  for (const tc of CLEAN_CASES) {
    it(`не трогает чистый текст [${tc.label}]: «${tc.text}»`, async () => {
      expect(await checkAll(tc.text)).toEqual([]);
    });
  }
});
