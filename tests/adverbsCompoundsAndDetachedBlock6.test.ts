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

describe('Блок 6: неразложимые сочетания, продуктивные наречия, оторванные причастия, сложные прилагательные и орфография', () => {
  const POSITIVE_CASES: Array<{
    family: string;
    label: string;
    input: string;
    expected: string;
    expectBatch?: boolean;
  }> = [
    // --- 1. Неразложимые (цельные) сочетания без запятой ---
    { family: 'цельн-бз', label: 'где нужно и не нужно', input: 'Это слово употребляют, где нужно и не нужно.', expected: 'Это слово употребляют где нужно и не нужно.' },
    { family: 'цельн-бз', label: 'кто во что горазд', input: 'Мастера работали, кто во что горазд.', expected: 'Мастера работали кто во что горазд.' },
    { family: 'цельн-бз', label: 'что есть мочи', input: 'Он бежал, что есть мочи.', expected: 'Он бежал что есть мочи.' },
    { family: 'цельн-бз', label: 'как попало', input: 'Вещи сложили, как попало.', expected: 'Вещи сложили как попало.' },
    { family: 'цельн-бз', label: 'где угодно', input: 'Этот инструмент можно купить, где угодно.', expected: 'Этот инструмент можно купить где угодно.' },
    { family: 'цельн-бз', label: 'куда глаза глядят', input: 'Он пошёл, куда глаза глядят.', expected: 'Он пошёл куда глаза глядят.' },
    { family: 'цельн-бз', label: 'во что бы то ни стало', input: 'Мы решили, во что бы то ни стало, завершить проект.', expected: 'Мы решили во что бы то ни стало завершить проект.' },
    { family: 'цельн-бз', label: 'есть чем заняться', input: 'Нам всегда есть, чем заняться.', expected: 'Нам всегда есть чем заняться.' },
    { family: 'цельн-бз', label: 'не было куда пойти', input: 'Вечером не было, куда пойти.', expected: 'Вечером не было куда пойти.' },
    { family: 'цельн-бз', label: 'нашли где переночевать', input: 'Туристы быстро нашли, где переночевать.', expected: 'Туристы быстро нашли где переночевать.' },
    { family: 'цельн-бз', label: 'есть о чём поговорить', input: 'У нас есть, о чём поговорить.', expected: 'У нас есть о чём поговорить.' },

    // --- 2. Продуктивные наречия (вместо закрытых списков) ---
    { family: 'нареч-прод', label: 'по-турецки', input: 'Он свободно говорит по турецки.', expected: 'Он свободно говорит по-турецки.', expectBatch: true },
    { family: 'нареч-прод', label: 'по-японски', input: 'Надпись сделана по японски.', expected: 'Надпись сделана по-японски.', expectBatch: true },
    { family: 'нареч-прод', label: 'по-братски', input: 'Мы разделили работу по братски.', expected: 'Мы разделили работу по-братски.', expectBatch: true },
    { family: 'нареч-прод', label: 'по-волчьи', input: 'Ветер выл по волчьи.', expected: 'Ветер выл по-волчьи.', expectBatch: true },
    { family: 'нареч-прод', label: 'по-хорошему', input: 'Давайте решим вопрос по хорошему.', expected: 'Давайте решим вопрос по-хорошему.', expectBatch: true },
    { family: 'нареч-прод', label: 'по-другому', input: 'Теперь система работает по другому.', expected: 'Теперь система работает по-другому.', expectBatch: true },
    { family: 'нареч-прод', label: 'по-летнему', input: 'Сегодня на улице по летнему тепло.', expected: 'Сегодня на улице по-летнему тепло.', expectBatch: true },
    { family: 'нареч-прод', label: 'в-четвёртых (с ё)', input: 'В четвертых, нужно проверить сборку.', expected: 'В-четвёртых, нужно проверить сборку.', expectBatch: true },
    { family: 'нареч-прод', label: 'в-пятых', input: 'В пятых, обновите документацию.', expected: 'В-пятых, обновите документацию.', expectBatch: true },
    { family: 'нареч-прод', label: 'кое-какой', input: 'У меня появился кое какой опыт.', expected: 'У меня появился кое-какой опыт.', expectBatch: true },
    { family: 'нареч-прод', label: 'кое-откуда', input: 'Он привёз кое откуда редкие книги.', expected: 'Он привёз кое-откуда редкие книги.', expectBatch: true },

    // --- 3. Оторванные причастные определения ---
    { family: 'прич-оторв', label: 'нач. Покрытая снегом', input: 'Покрытая снегом стояла изба.', expected: 'Покрытая снегом, стояла изба.', expectBatch: true },
    { family: 'прич-оторв', label: 'нач. Засыпанные листвой', input: 'Засыпанные листвой тянулись дорожки.', expected: 'Засыпанные листвой, тянулись дорожки.', expectBatch: true },
    { family: 'прич-оторв', label: 'нач. Уставший после дороги', input: 'Уставший после дороги вернулся отец.', expected: 'Уставший после дороги, вернулся отец.', expectBatch: true },
    { family: 'прич-оторв', label: 'нач. с прил. перед сущ.', input: 'Освещённый солнцем показался старый дом.', expected: 'Освещённый солнцем, показался старый дом.', expectBatch: true },
    { family: 'прич-оторв', label: 'пост-глаг. покрытый пылью', input: 'Солдат шёл по дороге покрытый пылью.', expected: 'Солдат шёл по дороге, покрытый пылью.', expectBatch: true },
    { family: 'прич-оторв', label: 'пост-глаг. промокший', input: 'Путник вошёл в комнату промокший до нитки.', expected: 'Путник вошёл в комнату, промокший до нитки.', expectBatch: true },

    // --- 4. Сложные прилагательные (дефис vs слитно) ---
    { family: 'слож-прил', label: 'темно синий (с ё)', input: 'На нём был темно синий костюм.', expected: 'На нём был тёмно-синий костюм.', expectBatch: true },
    { family: 'слож-прил', label: 'светло зелёный', input: 'Мы выбрали светло зелёный оттенок.', expected: 'Мы выбрали светло-зелёный оттенок.', expectBatch: true },
    { family: 'слож-прил', label: 'ярко красный', input: 'На столе лежал ярко красный конверт.', expected: 'На столе лежал ярко-красный конверт.', expectBatch: true },
    { family: 'слож-прил', label: 'юго восточный', input: 'Дул сильный юго восточный ветер.', expected: 'Дул сильный юго-восточный ветер.', expectBatch: true },
    { family: 'слож-прил', label: 'научно технический', input: 'Это важный научно технический проект.', expected: 'Это важный научно-технический проект.', expectBatch: true },
    { family: 'слож-прил', label: 'социально экономический', input: 'Опубликован социально экономический отчёт.', expected: 'Опубликован социально-экономический отчёт.', expectBatch: true },
    { family: 'слож-прил', label: 'слитно темносиний', input: 'Небо стало темносиним.', expected: 'Небо стало тёмно-синим.' },
    { family: 'слож-прил', label: 'слитно юговосточный', input: 'Дул юговосточный ветер.', expected: 'Дул юго-восточный ветер.' },
    { family: 'слож-прил', label: 'лишн. дефис высоко-качественный', input: 'Это высоко-качественный материал.', expected: 'Это высококачественный материал.', expectBatch: true },
    { family: 'слож-прил', label: 'лишн. дефис обще-доступный', input: 'Мы открыли обще-доступный архив.', expected: 'Мы открыли общедоступный архив.', expectBatch: true },
    { family: 'слож-прил', label: 'лишн. дефис древне-русский', input: 'Учёные изучили древне-русский текст.', expected: 'Учёные изучили древнерусский текст.', expectBatch: true },
    { family: 'слож-прил', label: 'лишн. дефис сельско-хозяйственный', input: 'Завод выпустил сельско-хозяйственный трактор.', expected: 'Завод выпустил сельскохозяйственный трактор.', expectBatch: true },
    { family: 'слож-прил', label: 'лишн. дефис взаимо-выгодный', input: 'Компании заключили взаимо-выгодный договор.', expected: 'Компании заключили взаимовыгодный договор.', expectBatch: true },

    // --- 5. Орфографические генераторы (ы/и после приставок, о/ё после шипящих, суффиксы причастий) ---
    { family: 'орфо-ген', label: 'предистория -> предыстория', input: 'У этой задачи длинная предистория.', expected: 'У этой задачи длинная предыстория.' },
    { family: 'орфо-ген', label: 'подъитожить -> подытожить', input: 'Пора подъитожить результаты встречи.', expected: 'Пора подытожить результаты встречи.' },
    { family: 'орфо-ген', label: 'безидейный -> безыдейный', input: 'Статья показалась безидейной.', expected: 'Статья показалась безыдейной.' },
    { family: 'орфо-ген', label: 'межынститутский -> межинститутский', input: 'Прошёл межынститутский семинар.', expected: 'Прошёл межинститутский семинар.' },
    { family: 'орфо-ген', label: 'медвеженок -> медвежонок', input: 'На поляну вышел медвеженок.', expected: 'На поляну вышел медвежонок.' },
    { family: 'орфо-ген', label: 'крыжевник -> крыжовник', input: 'В саду созрел крыжевник.', expected: 'В саду созрел крыжовник.' },
    { family: 'орфо-ген', label: 'шопот -> шёпот', input: 'В тишине раздался шопот.', expected: 'В тишине раздался шёпот.' },
    { family: 'орфо-ген', label: 'клеющий -> клеящий', input: 'Мастер купил клеющий состав.', expected: 'Мастер купил клеящий состав.' },
    { family: 'орфо-ген', label: 'дышущий -> дышащий', input: 'Спортсмен, тяжело дышущий после забега, остановился.', expected: 'Спортсмен, тяжело дышащий после забега, остановился.' },
    { family: 'орфо-ген', label: 'борящийся -> борющийся', input: 'Атлет, борящийся за победу, ускорился.', expected: 'Атлет, борющийся за победу, ускорился.' },
    { family: 'орфо-ген', label: 'колящий -> колющий', input: 'Ветром принесло колящий снег.', expected: 'Ветром принесло колющий снег.' },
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
    // Чистые цельные сочетания и придаточные
    { label: 'где нужно и не нужно чисто', text: 'Это слово употребляют где нужно и не нужно.' },
    { label: 'есть чем заняться чисто', text: 'Нам всегда есть чем заняться.' },
    { label: 'настоящее придаточное', text: 'Я знаю, где находится архив.' },

    // Чистые предлог + прилагательное / порядковое / кое с предлогом
    { label: 'по новому мосту', text: 'Машины едут по новому мосту.' },
    { label: 'по летнему расписанию', text: 'Поезда ходят по летнему расписанию.' },
    { label: 'по хорошему совету', text: 'Он поступил по хорошему совету друга.' },
    { label: 'по другому пути', text: 'Команда пошла по другому пути.' },
    { label: 'по моему мнению', text: 'По моему мнению это верный шаг.' },
    { label: 'в первых рядах', text: 'Они сидели в первых рядах.' },
    { label: 'в четвёртых классах', text: 'В четвёртых классах прошла олимпиада.' },
    { label: 'в третьих странах', text: 'Товар продаётся в третьих странах.' },
    { label: 'кое с кем (с предлогом)', text: 'Я успел поговорить кое с кем из коллег.' },
    { label: 'кое у кого (с предлогом)', text: 'Кое у кого остались вопросы.' },
    { label: 'по-турецки чисто', text: 'Он свободно говорит по-турецки.' },
    { label: 'в-четвёртых чисто', text: 'В-четвёртых, нужно проверить сборку.' },

    // Чистые причастия (не оторванные и со связкой)
    { label: 'препозиция не оторвана', text: 'Покрытая снегом изба стояла у леса.' },
    { label: 'оторванное уже обособлено', text: 'Покрытая снегом, стояла изба.' },
    { label: 'пост-глаг. уже обособлено', text: 'Солдат шёл по дороге, покрытый пылью.' },
    { label: 'именная связка был уставший', text: 'Отец был уставший после дороги.' },

    // Чистые сложные прилагательные и наречия + причастия
    { label: 'ярко выраженный (раздельно)', text: 'У проекта ярко выраженный акцент.' },
    { label: 'ярко освещённый (раздельно)', text: 'Мы вошли в ярко освещённый зал.' },
    { label: 'светло на улице (наречие)', text: 'Утром было светло и тихо.' },
    { label: 'тёмно-синий чисто', text: 'На нём был тёмно-синий костюм.' },
    { label: 'юго-восточный чисто', text: 'Дул сильный юго-восточный ветер.' },
    { label: 'бизнес-аналитик (валидный дефис)', text: 'К команде присоединился бизнес-аналитик.' },
    { label: 'онлайн-встреча (валидный дефис)', text: 'Завтра пройдёт онлайн-встреча.' },
    { label: 'высококачественный чисто', text: 'Это высококачественный материал.' },

    // Чистые орфографические исключения (меж-, сверх-, дез-, иноязычные)
    { label: 'сверхидея', text: 'У него появилась сверхидея.' },
    { label: 'межинститутский', text: 'Прошёл межинститутский семинар.' },
    { label: 'дезинформация', text: 'В сети появилась дезинформация.' },
    { label: 'взимать', text: 'Банк не будет взимать комиссию.' },
  ];

  for (const tc of CLEAN_CASES) {
    it(`не трогает чистый текст [${tc.label}]: «${tc.text}»`, async () => {
      expect(await checkAll(tc.text)).toEqual([]);
    });
  }
});
