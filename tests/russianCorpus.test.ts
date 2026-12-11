import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { TextIssue } from '../src/types';
import { runLocalSpellcheck, type LocalCheckOptions } from '../src/core/localSpellcheck';
import { applyRussianTypograf } from '../src/core/typographyRules';

const STRICT_LOCAL_OPTS: LocalCheckOptions = {
  customDictionary: [],
  enableSpelling: true,
  enablePunctuation: true,
  enableLogic: true,
  enableStyle: true,
  enableYoification: false,
  enableLocalPunctuation: true,
  enableGlavredFilter: true,
  enableHumanizerFilter: true,
  enableLongSentenceHint: true,
  enableLayoutFix: true,
  enableFillerWords: true,
  enableEuphonyCheck: true,
  enableConsistencyCheck: true,
  tautologyMode: 'soft',
};

function applyBatchFixes(text: string, issues: TextIssue[]): string {
  const candidates = [...issues]
    .filter((i) => i.replacements.length > 0)
    .sort((a, b) => b.startOffset - a.startOffset);

  const nonOverlapping: TextIssue[] = [];
  let lastStart = Infinity;
  for (const iss of candidates) {
    if (iss.endOffset <= lastStart) {
      nonOverlapping.push(iss);
      lastStart = iss.startOffset;
    }
  }

  let out = text;
  for (const iss of nonOverlapping) {
    out = out.slice(0, iss.startOffset) + iss.replacements[0] + out.slice(iss.endOffset);
  }
  return out;
}

beforeAll(() => {
  const affText = readFileSync(
    resolve(__dirname, '../node_modules/dictionary-ru/index.aff'),
    'utf8'
  );
  const dicText = readFileSync(
    resolve(__dirname, '../node_modules/dictionary-ru/index.dic'),
    'utf8'
  );

  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: {
      getURL: (path: string) => `chrome-extension://test/${path}`,
    },
  };

  vi.stubGlobal('fetch', async (url: string) => {
    if (String(url).endsWith('ru.aff')) {
      return { ok: true, text: async () => affText };
    }
    if (String(url).endsWith('ru.dic')) {
      return { ok: true, text: async () => dicText };
    }
    return { ok: false, text: async () => '' };
  });
});

describe('Корпус русского языка: правильные тексты (0 ложных срабатываний)', () => {
  const CLEAN_SENTENCES: Array<[string, string]> = [
    [
      'Наречие + глагол на -тся (не путать с инфинитивом)',
      'Дверь легко открывается, сайт приятно смотрится, а книга интересно читается.',
    ],
    [
      'Трудно/сложно + возвратный глагол 3-го лица',
      'Ткань легко стирается, пятно трудно отстирывается, а задача сложно решается.',
    ],
    [
      '«По этому» и «по новому» с дательным падежом',
      'Мы гуляли по этому парку, шли по этому мосту и ехали по новому району.',
    ],
    [
      '«По этому» с несклоняемым существительным',
      'По этому фото и по новому видео сразу понятно, где вход.',
    ],
    [
      'Буквальное слово «пол» (напольное покрытие и анкета)',
      'Пол очистили от пыли и помыли. Пол указан в анкете, а мыть пол одной тряпкой неудобно.',
    ],
    [
      'Вопросительное и косвенно-вопросительное «что бы»',
      'Что бы купить на ужин? Не знаю, что бы сделать на выходные. Подскажите, что бы посмотреть.',
    ],
    [
      '«Не-» с прилагательным перед новой частью предложения «, а ...»',
      'Отель небольшой, а рядом море. Задача несложная, а мы уже устали. Кофе недорогой, а вкус отличный.',
    ],
    [
      'Сравнительное сказуемое с «словно / будто» (запятая не нужна)',
      'Небо словно зеркало. Обновление выглядит словно новое и звучит будто шутка.',
    ],
    [
      'Указательное местоимение «то» внутри «если / когда»',
      'Когда я увидел то письмо, я удивился. Если на то пошло, давайте обсудим детали.',
    ],
    [
      'Буквальные «к счастью», «кстати» и «по-моему» (не вводные)',
      'Путь к счастью лежит через труд. Это пришлось как нельзя кстати в тот день. Всё вышло по-моему без споров.',
    ],
    [
      'Устойчивые выражения «что угодно», «ой ли», «нет чтобы», «хотя бы»',
      'Скажу что угодно ради результата. Ой ли, неужели всё готово? Нет чтобы помочь, он ушёл. Проверим хотя бы один этап.',
    ],
    [
      'Русские сокращения с точкой в середине предложения',
      'Зам. директора подписал приказ 15 мин. назад. Зав. кафедрой ответил вчера.',
    ],
    [
      'Скобки для рода и числа в анкетах и шаблонах',
      'Уважаемый(ая) клиент(ы), документ(ы) уже готов(ы).',
    ],
    [
      'Активные возвратные глаголы с творительным падежом (не пассив)',
      'Он расплатился картой и ошиблась номером. Мы поделились опытом, обменялись контактами и воспользовались скидкой, а встреча закончилась успехом.',
    ],
    [
      'Одно случайное слово с «ё» не флагает красным «е» при выключенной ёфикации',
      'Всё прошло хорошо: мы проверили зеленый и надежный вариант без задержек.',
    ],
    [
      'Живой ответ службы поддержки (деловой, чистый русский)',
      'Здравствуйте! Мы проверили заказ и вернули оплату на карту. Обычно деньги приходят за два рабочих дня. Если понадобится помощь, напишите нам в этот чат.',
    ],
    [
      'Живой пост для Telegram-канала',
      'Сегодня мы обновили поиск: он стал работать быстрее и точнее. Если заметите неточность, присылайте скриншот в комментарии.',
    ],
    [
      'Чистое деловое письмо руководителю',
      'Добрый день, коллеги! Отправляю итоговый отчёт за квартал. Основные метрики выросли, но в апреле стоит усилить поддержку.',
    ],
    [
      'Фразеологизмы с «как» и «не более чем»',
      'Новость свалилась как снег на голову. Коллеги проверили отчёт за не более чем десять минут.',
    ],
    [
      'Обращение и правильные двойные союзы',
      'Коллеги, прошу проверить таблицу. Это удобно не только для редакторов, но и для разработчиков.',
    ],
  ];

  for (const [label, sentence] of CLEAN_SENTENCES) {
    it(`не портит правильный текст: ${label}`, async () => {
      const issues = await runLocalSpellcheck(sentence, STRICT_LOCAL_OPTS);
      expect(issues, `Ложные срабатывания на "${sentence}": ${JSON.stringify(issues)}`).toEqual([]);
    });
  }

  it('не вставляет ложную запятую после «что» в «Учитывая что мы...»', async () => {
    const issues = await runLocalSpellcheck(
      'Учитывая что мы уже проверили заказ, ответ готов.',
      STRICT_LOCAL_OPTS
    );
    expect(issues.some((i) => i.replacements.some((r) => r.includes('что, мы')))).toBe(false);
  });
});

describe('Корпус русского языка: реальные ошибки и точность автоисправлений', () => {
  it('точно исправляет омофоны, дефисы, чередования, «надеть» и -тся/-ться целиком без порчи контекста', async () => {
    const source =
      'Я думаю также, как ты: мы спешили, что бы успеть, по этому мы работаем по новому. Купили поларбуза и пол Москвы объехали. Нужно одевать куртку и разобратся с задачей, а он учиться каждый день.';
    const issues = await runLocalSpellcheck(source, STRICT_LOCAL_OPTS);
    const fixed = applyBatchFixes(source, issues);

    expect(fixed).toContain('так же, как ты');
    expect(fixed).toContain('чтобы успеть');
    expect(fixed).toContain('поэтому мы работаем по-новому');
    expect(fixed).toContain('пол-арбуза');
    expect(fixed).toContain('пол-Москвы');
    expect(fixed).toContain('надевать куртку');
    expect(fixed).toContain('разобраться с задачей');
    expect(fixed).toContain('он учится каждый день');
  });

  it('ловит реальную пунктуацию (если ... то, словно, а именно, обращения) и корректно исправляет', async () => {
    const source =
      'Если мы успеем вовремя то сразу напишем. Он молчал словно ждал ответа. Нам важны две вещи а именно: скорость и точность. Уважаемый Иван прошу посмотреть файл.';
    const issues = await runLocalSpellcheck(source, STRICT_LOCAL_OPTS);
    const fixed = applyBatchFixes(source, issues);

    expect(fixed).toContain('Если мы успеем вовремя, то сразу напишем.');
    expect(fixed).toContain('Он молчал, словно ждал ответа.');
    expect(fixed).toContain('две вещи, а именно: скорость');
    expect(fixed).toContain('Уважаемый Иван, прошу посмотреть файл.');
  });

  it('Типограф корректно привязывает частицы же/ли/бы к предыдущему слову и не пропускает двойные предлоги', () => {
    const input = 'Тот же человек вряд ли пошёл бы и в дом за 15 кг (c) https://example.com/a-b';
    const out = applyRussianTypograf(input, { enableAutoDash: true, addNbsp: true });

    expect(out).toContain('Тот\u00A0же');
    expect(out).toContain('вряд\u00A0ли');
    expect(out).toContain('пошёл\u00A0бы');
    expect(out).toContain('и\u00A0в\u00A0дом');
    expect(out).toContain('15\u00A0кг');
    expect(out).toContain('©');
    expect(out).toContain('https://example.com/a-b');
  });

  it('при 2+ разных словах с «ё» мягко предлагает единообразие как style (не красная орфография)', async () => {
    const text = 'Всё прошло хорошо, и мы ещё проверили зеленый и надежный вариант.';
    const issues = await runLocalSpellcheck(text, STRICT_LOCAL_OPTS);
    const yoConsist = issues.filter((i) => i.id.startsWith('msc-local-edit-yoconsist-'));

    expect(yoConsist.length).toBeGreaterThanOrEqual(2);
    expect(yoConsist.every((i) => i.category === 'style')).toBe(true);
    expect(yoConsist.some((i) => i.originalFragment === 'зеленый' && i.replacements[0] === 'зелёный')).toBe(true);
  });
});
