import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/core/constants';
import { runLocalSpellcheck, type LocalCheckOptions } from '../src/core/localSpellcheck';

/**
 * Mirrors DEFAULT_SETTINGS offline mode (calm, low-noise proofreading).
 */
const DEFAULT_OFFLINE_OPTS: LocalCheckOptions = {
  customDictionary: [],
  enableSpelling: DEFAULT_SETTINGS.categories.spelling,
  enablePunctuation: DEFAULT_SETTINGS.categories.punctuation,
  enableLogic: DEFAULT_SETTINGS.categories.logic,
  enableStyle: DEFAULT_SETTINGS.categories.style,
  enableYoification: DEFAULT_SETTINGS.enableYoification,
  enableLocalPunctuation: DEFAULT_SETTINGS.enableLocalPunctuation,
  enableAutoDash: DEFAULT_SETTINGS.enableAutoDash,
  enableGlavredFilter: DEFAULT_SETTINGS.enableGlavredFilter,
  enableHumanizerFilter: DEFAULT_SETTINGS.enableHumanizerFilter,
  enableLongSentenceHint: DEFAULT_SETTINGS.enableLongSentenceHint,
  enableLayoutFix: DEFAULT_SETTINGS.enableLayoutFix,
  enableFillerWords: DEFAULT_SETTINGS.enableFillerWords,
  enableEuphonyCheck: DEFAULT_SETTINGS.enableEuphonyCheck,
  enableConsistencyCheck: DEFAULT_SETTINGS.enableConsistencyCheck,
  tautologyMode: DEFAULT_SETTINGS.tautologyMode,
};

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
    if (String(url).endsWith('ru.aff')) return { ok: true, text: async () => affText };
    if (String(url).endsWith('ru.dic')) return { ok: true, text: async () => dicText };
    return { ok: false, text: async () => '' };
  });
});

const REAL_WORLD_CLEAN_MESSAGES: string[] = [
  // Exact real-world messages from user bug recordings (UseDesk, YouGile, Pachca)
  'Добрый вечер! Команда маркетинга начислит акции в среду, срок до конца дня. Если этого не произойдёт, пожалуйста, сообщите нам.',
  'Здравствуйте, Никита! Тщательно проверили заказ: капучино приготовили верно, ошибок не нашли. Эспрессо было в стандарте, кастомизацию учли.',
  '\uFFFC, привет! У гостя была доставка сторонним курьером, отдали только одну позицию с ШИК. Это так?',
  'Эллиночка, привет! Посмотри, пожалуйста, обращение клиента из Астаны.',
  'Привет! Вышли фото/видео, пожалуйста, передам в техподдержку СДЭК, решим вопрос с баллами.',
  // Support replies
  'Здравствуйте! Мы проверили ваш заказ и уже оформили возврат на карту. Деньги обычно поступают в течение двух рабочих дней.',
  'Добрый день! Передали информацию в кофейню, бариста перепроверит рецепт латте и рафа.',
  'Спасибо за обращение! Бонусы начислим в течение часа, они появятся в личном кабинете приложения.',
  'Проверили оплату: платёж прошёл успешно, чек отправили на почту client@example.com.',
  'Подскажите, пожалуйста, номер заказа или прикрепите скриншот чека, чтобы мы быстрее помогли.',
  'К сожалению, промокод уже истёк, но мы можем начислить 200 баллов на ваш баланс.',
  'Курьер немного задерживается из-за пробок, ориентировочное время доставки — 15 минут.',
  'Мы передали заявку в отдел логистики, вернёмся с ответом до 18:00.',
  'Заказ № 48291 уже собран и ждёт выдачи на стойке самовывоза.',
  'Если ситуация повторится, напишите нам прямо в этот чат — сразу разберёмся.',
  // Work chats & messengers
  'Коллеги, созвон перенесли на 15:30, ссылка в календаре актуальна.',
  'Привет, Никита! Глянешь задачу в Юджайле, когда освободишься?',
  'Отписал в Пачку ребятам из бэкенда, ждём фикс до релиза.',
  'Все правки по макету залили, можно проверять на тестовом сервере.',
  'Окей, норм вариант, давай зафиксируем это в документе и пойдём дальше.',
  'По видео видно, что кнопка не срабатывает с первого клика, сейчас перепроверю.',
  'Скинь, пожалуйста, актуальный прайс и список позиций на следующую неделю.',
  'Карина утвердила задачу, можно отправлять ответ гостю.',
  'Я уже закоммитил изменения и обновил релизный архив, посмотри при случае.',
  'Завтра работаю на удалёнке, на связи в телеграме с 10 утра.',
  // Work emails & everyday Russian
  'Добрый день, коллеги! Направляю отчёт за неделю. Основные показатели выросли на 12 процентов.',
  'Прошу согласовать договор до пятницы, чтобы мы успели оплатить счёт в этом месяце.',
  'Мы обновили инструкцию по онбордингу новых сотрудников и добавили чек-лист.',
  'Встреча прошла продуктивно: договорились запустить тест в понедельник и собрать фидбэк.',
  'Напомню, что дедлайн по презентации — четверг, 14:00 по Москве.',
  'У нас отвалилась синхронизация с базой, сейчас валидируем данные и подгрузим остатки.',
  'По этому маршруту ехать быстрее, а по новому мосту вообще нет пробок.',
  'Дверь легко открывается, интерфейс приятно смотрится, а инструкция понятно читается.',
  'Что бы приготовить на ужин? Не знаю, что бы посмотреть вечером.',
  'Мы поделились опытом, обменялись контактами и воспользовались скидкой.',
  'Небо словно зеркало, на улице тепло и тихо.',
  'Когда я увидел то сообщение, сразу перезвонил менеджеру.',
  'Отель небольшой, а до моря идти всего пять минут.',
  'Коллеги, проверьте, пожалуйста, таблицу и отметьте свои задачи.',
  'Мы уже перечислили оплату подрядчику, закрывающие документы пришлют завтра.',
];

const REAL_WORLD_ERROR_CASES: Array<{ text: string; mustCatchFragment: string }> = [
  { text: 'Мы проверили ошыбка в заказе клиента.', mustCatchFragment: 'ошыбка' },
  { text: 'Нужно разобратся с этим вопросом сегодня.', mustCatchFragment: 'разобратся' },
  { text: 'Он учиться работать с новой программой.', mustCatchFragment: 'учиться' },
  { text: 'Пожалуйста ,проверьте адрес доставки.', mustCatchFragment: ' ,п' },
  { text: 'Привет,как дела с заказом?', mustCatchFragment: 'т,к' },
  { text: 'Если мы успеем вовремя то сразу напишем.', mustCatchFragment: 'вовремя то' },
  { text: 'Мы спешили, что бы успеть до закрытия.', mustCatchFragment: 'что бы' },
  { text: 'ghbdtn коллеги, проверьте отчёт.', mustCatchFragment: 'ghbdtn' },
  { text: 'Нужно одевать куртку, на улице холодно.', mustCatchFragment: 'одевать куртку' },
  { text: 'В тексте привeт затесалась латинская буква.', mustCatchFragment: 'привeт' },
  { text: 'Мы уже уже отправили письмо клиенту.', mustCatchFragment: 'уже уже' },
  { text: 'По этому мы решили перенести встречу.', mustCatchFragment: 'По этому' },
  { text: 'Оплата прошла в  два этапа.', mustCatchFragment: 'в  д' },
  { text: 'Стоимость доставки 500руб до подъезда.', mustCatchFragment: '500руб' },
  { text: 'Нам важны две вещи а именно: скорость и точность.', mustCatchFragment: 'вещи а именно' },
];

describe('Бенчмарк качества офлайн-проверки (шум vs точность на живых текстах)', () => {
  it('уровень ложных срабатываний на 40 живых чистых сообщениях < 2% (цель: 0)', async () => {
    const falsePositives: Array<{ sentence: string; issues: string[] }> = [];

    for (const sentence of REAL_WORLD_CLEAN_MESSAGES) {
      const issues = await runLocalSpellcheck(sentence, DEFAULT_OFFLINE_OPTS);
      if (issues.length > 0) {
        falsePositives.push({
          sentence,
          issues: issues.map((i) => `${i.category}:${i.originalFragment}->${i.replacements[0] ?? ''}`),
        });
      }
    }

    const fpRate = falsePositives.length / REAL_WORLD_CLEAN_MESSAGES.length;
    expect(
      fpRate,
      `Слишком много ложных срабатываний (${(fpRate * 100).toFixed(1)}%): ${JSON.stringify(falsePositives, null, 2)}`
    ).toBeLessThanOrEqual(0.02);
  });

  it('ловит >= 90% реальных русских ошибок (опечатки, раскладка, пробелы, -тся/-ться, запятые)', async () => {
    let caught = 0;
    const missed: string[] = [];

    for (const item of REAL_WORLD_ERROR_CASES) {
      const issues = await runLocalSpellcheck(item.text, DEFAULT_OFFLINE_OPTS);
      const hit = issues.some(
        (i) =>
          i.originalFragment.includes(item.mustCatchFragment) ||
          item.mustCatchFragment.includes(i.originalFragment)
      );
      if (hit) {
        caught++;
      } else {
        missed.push(`${item.mustCatchFragment} in "${item.text}"`);
      }
    }

    const recall = caught / REAL_WORLD_ERROR_CASES.length;
    expect(
      recall,
      `Низкая полнота (${(recall * 100).toFixed(1)}%), пропущено: ${missed.join('; ')}`
    ).toBeGreaterThanOrEqual(0.9);
  });
});
