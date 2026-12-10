import type { TextIssue } from '../types';
import type { MaskMatcher } from './textMasking';

interface GlavredRule {
  pattern: string;
  replacements: string[];
  explanation: string;
}

/**
 * Curated high-precision Russian editorial rules (Главред / Орфограммка style):
 * bureaucratic clichés (канцелярит), pleonasms (плеоназмы), and heavy filler phrases.
 * Every rule is unambiguous and runs 100% offline in < 1 ms (0 API tokens).
 */
const GLAVRED_RULES: GlavredRule[] = [
  // Канцелярит и тяжёлые связки
  {
    pattern: 'на сегодняшний день',
    replacements: ['сегодня', 'сейчас'],
    explanation: 'Канцеляризм: проще и живее сказать «сегодня» или «сейчас».',
  },
  {
    pattern: 'в настоящее время',
    replacements: ['сейчас', 'теперь'],
    explanation: 'Канцеляризм: лучше заменить на короткое «сейчас».',
  },
  {
    pattern: 'на данный момент времени',
    replacements: ['сейчас'],
    explanation: 'Канцеляризм и плеоназм: достаточно «сейчас».',
  },
  {
    pattern: 'в данный момент времени',
    replacements: ['сейчас'],
    explanation: 'Канцеляризм и плеоназм: достаточно «сейчас».',
  },
  {
    pattern: 'на текущий момент',
    replacements: ['сейчас'],
    explanation: 'Канцеляризм: проще сказать «сейчас».',
  },
  {
    pattern: 'в рамках данного мероприятия',
    replacements: ['на встрече', 'в этом проекте', 'в этой акции'],
    explanation: 'Тяжёлый канцеляризм: назовите событие конкретно и проще.',
  },
  {
    pattern: 'в рамках данного',
    replacements: ['в этом', 'в ходе'],
    explanation: 'Канцеляризм: «в рамках данного» утяжеляет фразу.',
  },
  {
    pattern: 'в рамках данной',
    replacements: ['в этой', 'по этой'],
    explanation: 'Канцеляризм: «в рамках данной» лучше упростить.',
  },
  {
    pattern: 'с целью выявления',
    replacements: ['чтобы найти', 'чтобы выявить'],
    explanation: 'Канцеляризм (отглагольное существительное): глагол звучит живее.',
  },
  {
    pattern: 'с целью получения',
    replacements: ['чтобы получить'],
    explanation: 'Канцеляризм: глагол «чтобы получить» короче и понятнее.',
  },
  {
    pattern: 'с целью улучшения',
    replacements: ['чтобы улучшить'],
    explanation: 'Канцеляризм: проще написать «чтобы улучшить».',
  },
  {
    pattern: 'с целью повышения',
    replacements: ['чтобы повысить'],
    explanation: 'Канцеляризм: проще написать «чтобы повысить».',
  },
  {
    pattern: 'с целью обеспечения',
    replacements: ['чтобы обеспечить'],
    explanation: 'Канцеляризм: замените на живой глагол «чтобы обеспечить».',
  },
  {
    pattern: 'осуществить проверку',
    replacements: ['проверить'],
    explanation: 'Канцеляризм: расщеплённое сказуемое проще заменить глаголом «проверить».',
  },
  {
    pattern: 'осуществить доставку',
    replacements: ['доставить'],
    explanation: 'Канцеляризм: достаточно одного глагола «доставить».',
  },
  {
    pattern: 'осуществить оплату',
    replacements: ['оплатить'],
    explanation: 'Канцеляризм: проще написать «оплатить».',
  },
  {
    pattern: 'осуществлять контроль',
    replacements: ['контролировать'],
    explanation: 'Канцеляризм: один глагол «контролировать» точнее и короче.',
  },
  {
    pattern: 'произвести оплату',
    replacements: ['оплатить'],
    explanation: 'Канцеляризм: проще и естественнее написать «оплатить».',
  },
  {
    pattern: 'произвести замену',
    replacements: ['заменить'],
    explanation: 'Канцеляризм: достаточно глагола «заменить».',
  },
  {
    pattern: 'произвести возврат',
    replacements: ['вернуть деньги', 'оформить возврат'],
    explanation: 'Канцеляризм: звучит суше, чем «вернуть деньги».',
  },
  {
    pattern: 'произвести расчёт',
    replacements: ['рассчитать', 'посчитать'],
    explanation: 'Канцеляризм: глагол «рассчитать» короче и живее.',
  },
  {
    pattern: 'произвести расчет',
    replacements: ['рассчитать', 'посчитать'],
    explanation: 'Канцеляризм: глагол «рассчитать» короче и живее.',
  },
  {
    pattern: 'оказать содействие',
    replacements: ['помочь'],
    explanation: 'Канцеляризм: простое «помочь» воспринимается теплее и яснее.',
  },
  {
    pattern: 'оказать помощь',
    replacements: ['помочь'],
    explanation: 'Расщеплённое сказуемое: «помочь» звучит естественнее.',
  },
  {
    pattern: 'принять участие',
    replacements: ['поучаствовать', 'участвовать'],
    explanation: 'Можно сделать фразу легче, заменив на глагол «участвовать».',
  },
  {
    pattern: 'является необходимым',
    replacements: ['нужно', 'необходимо'],
    explanation: 'Канцеляризм: достаточно «нужно» или «необходимо».',
  },
  {
    pattern: 'является обязательным',
    replacements: ['обязательно'],
    explanation: 'Канцеляризм: проще написать «обязательно».',
  },
  {
    pattern: 'в обязательном порядке',
    replacements: ['обязательно'],
    explanation: 'Канцеляризм: слово «обязательно» выражает то же самое короче.',
  },
  {
    pattern: 'по причине того, что',
    replacements: ['потому что', 'так как'],
    explanation: 'Громоздкий союз: замените на «потому что».',
  },
  {
    pattern: 'в связи с тем, что',
    replacements: ['потому что', 'так как'],
    explanation: 'Канцелярский союз: «потому что» читается заметно легче.',
  },
  {
    pattern: 'ввиду того, что',
    replacements: ['потому что', 'поскольку'],
    explanation: 'Канцелярский союз: лучше заменить на «потому что».',
  },
  {
    pattern: 'для того, чтобы',
    replacements: ['чтобы'],
    explanation: 'Избыточная конструкция: обычно достаточно просто «чтобы».',
  },
  {
    pattern: 'несмотря на то, что',
    replacements: ['хотя'],
    explanation: 'Часто можно сократить до лаконичного «хотя».',
  },
  {
    pattern: 'в том случае, если',
    replacements: ['если'],
    explanation: 'Избыточный оборот: достаточно просто «если».',
  },
  {
    pattern: 'в случае, если',
    replacements: ['если'],
    explanation: 'Избыточный оборот: достаточно просто «если».',
  },
  {
    pattern: 'довести до сведения',
    replacements: ['сообщить', 'рассказать'],
    explanation: 'Канцеляризм: проще и теплее написать «сообщить».',
  },
  {
    pattern: 'дать ответ',
    replacements: ['ответить'],
    explanation: 'Глагол «ответить» короче и динамичнее.',
  },
  {
    pattern: 'имеет место быть',
    replacements: ['есть', 'бывает', 'случается'],
    explanation: 'Стилистически ошибочный канцелярский штамп: замените на «есть» или «бывает».',
  },
  {
    pattern: 'в кратчайшие сроки',
    replacements: ['как можно скорее', 'быстро'],
    explanation: 'Штамп: живее звучит «как можно скорее» или конкретный срок.',
  },
  {
    pattern: 'на постоянной основе',
    replacements: ['постоянно', 'регулярно'],
    explanation: 'Канцеляризм: слово «постоянно» или «регулярно» короче.',
  },
  {
    pattern: 'данного вопроса',
    replacements: ['этого вопроса'],
    explanation: 'Канцеляризм «данный»: в живой речи естественнее «этот».',
  },
  {
    pattern: 'данная проблема',
    replacements: ['эта проблема'],
    explanation: 'Канцеляризм «данный»: лучше «эта проблема».',
  },
  {
    pattern: 'данную проблему',
    replacements: ['эту проблему'],
    explanation: 'Канцеляризм «данный»: лучше «эту проблему».',
  },
  {
    pattern: 'данной проблемы',
    replacements: ['этой проблемы'],
    explanation: 'Канцеляризм «данный»: лучше «этой проблемы».',
  },
  {
    pattern: 'в свою очередь',
    replacements: ['а мы', 'также'],
    explanation: 'Часто используется как пустая вводная связка: проверьте, нужна ли она здесь.',
  },
  // Плеоназмы и речевая избыточность
  {
    pattern: 'более подробнее',
    replacements: ['подробнее', 'более подробно'],
    explanation: 'Грамматическая ошибка (двойная сравнительная степень): либо «подробнее», либо «более подробно».',
  },
  {
    pattern: 'самый лучший',
    replacements: ['лучший'],
    explanation: 'Плеоназм: «лучший» уже означает высшую степень.',
  },
  {
    pattern: 'памятный сувенир',
    replacements: ['сувенир', 'подарок на память'],
    explanation: 'Плеоназм: сувенир по определению означает вещь на память.',
  },
  {
    pattern: 'своя автобиография',
    replacements: ['автобиография', 'своя биография'],
    explanation: 'Плеоназм: автобиография всегда пишется о себе.',
  },
  {
    pattern: 'свободная вакансия',
    replacements: ['вакансия', 'открытая позиция'],
    explanation: 'Плеоназм: вакансия уже означает свободное рабочее место.',
  },
  {
    pattern: 'прейскурант цен',
    replacements: ['прейскурант', 'прайс-лист'],
    explanation: 'Плеоназм: прейскурант уже означает перечень цен.',
  },
  {
    pattern: 'главный приоритет',
    replacements: ['приоритет', 'главная задача'],
    explanation: 'Плеоназм: приоритет сам по себе означает первостепенность.',
  },
  {
    pattern: 'первая премьера',
    replacements: ['премьера'],
    explanation: 'Плеоназм: премьера уже означает первый показ.',
  },
  {
    pattern: 'совместное сотрудничество',
    replacements: ['сотрудничество', 'совместная работа'],
    explanation: 'Плеоназм: сотрудничество уже предполагает совместную работу.',
  },
  {
    pattern: 'взаимное сотрудничество',
    replacements: ['сотрудничество'],
    explanation: 'Плеоназм: сотрудничество всегда взаимно.',
  },
  {
    pattern: 'внутренний интерьер',
    replacements: ['интерьер'],
    explanation: 'Плеоназм: интерьер уже означает внутреннее пространство.',
  },
  {
    pattern: 'коллега по работе',
    replacements: ['коллега'],
    explanation: 'Плеоназм: коллега уже означает товарища по работе.',
  },
  {
    pattern: 'огромный мегаполис',
    replacements: ['мегаполис', 'огромный город'],
    explanation: 'Плеоназм: мегаполис и так означает очень крупный город.',
  },
  {
    pattern: 'период времени',
    replacements: ['период', 'время'],
    explanation: 'Плеоназм: достаточно «период» или «время».',
  },
  {
    pattern: 'май месяц',
    replacements: ['май'],
    explanation: 'Плеоназм: достаточно просто «май».',
  },
  {
    pattern: 'обратно назад',
    replacements: ['обратно', 'назад'],
    explanation: 'Плеоназм: выберите одно из двух слов.',
  },
  {
    pattern: 'помчался бегом',
    replacements: ['помчался', 'побежал'],
    explanation: 'Плеоназм: глагол «помчался» уже передаёт быстрый бег.',
  },
  {
    pattern: 'заранее предупредить',
    replacements: ['предупредить'],
    explanation: 'Плеоназм: предупреждают всегда заранее.',
  },
  {
    pattern: 'впервые дебютировал',
    replacements: ['дебютировал'],
    explanation: 'Плеоназм: дебют всегда бывает впервые.',
  },
  {
    pattern: 'первый дебют',
    replacements: ['дебют'],
    explanation: 'Плеоназм: дебют всегда первый.',
  },
  {
    pattern: 'полностью завершить',
    replacements: ['завершить'],
    explanation: 'Плеоназм: «завершить» уже означает довести до конца.',
  },
  {
    pattern: 'необычный феномен',
    replacements: ['феномен', 'необычное явление'],
    explanation: 'Плеоназм: феномен уже означает редкое, необычное явление.',
  },
  {
    pattern: 'итоговый результат',
    replacements: ['итог', 'результат'],
    explanation: 'Плеоназм: достаточно «итог» или «результат».',
  },
  {
    pattern: 'конечный итог',
    replacements: ['итог'],
    explanation: 'Плеоназм: итог всегда конечен.',
  },
  {
    pattern: 'промышленная индустрия',
    replacements: ['индустрия', 'промышленность'],
    explanation: 'Плеоназм: индустрия и есть промышленность.',
  },
  {
    pattern: 'личный опыт работы',
    replacements: ['опыт работы', 'личный опыт'],
    explanation: 'Можно сократить для лёгкости: «опыт работы» или «личный опыт».',
  },
  {
    pattern: 'потенциальная возможность',
    replacements: ['возможность'],
    explanation: 'Плеоназм: возможность сама по себе потенциальна.',
  },
  {
    pattern: 'реальная действительность',
    replacements: ['действительность', 'реальность'],
    explanation: 'Плеоназм: достаточно одного слова («реальность» или «действительность»).',
  },
  {
    pattern: 'основная суть',
    replacements: ['суть'],
    explanation: 'Плеоназм: суть уже означает самое основное.',
  },
  {
    pattern: 'главная суть',
    replacements: ['суть'],
    explanation: 'Плеоназм: суть уже означает главное.',
  },
  {
    pattern: 'в конечном итоге',
    replacements: ['в итоге'],
    explanation: 'Плеоназм: достаточно «в итоге».',
  },
  {
    pattern: 'информационное сообщение',
    replacements: ['сообщение', 'уведомление'],
    explanation: 'Канцеляризм: проще написать «сообщение».',
  },
  {
    pattern: 'денежные средства',
    replacements: ['деньги', 'средства'],
    explanation: 'Канцеляризм: в живом общении лучше просто «деньги».',
  },
  {
    pattern: 'приносим свои извинения',
    replacements: ['извините', 'простите'],
    explanation: 'Канцелярский штамп: «извините» или «простите» звучит искреннее.',
  },
  {
    pattern: 'приносим извинения за доставленные неудобства',
    replacements: ['простите за неудобства', 'извините, что так вышло'],
    explanation: 'Заезженный шаблон поддержки: живая формулировка вызывает больше доверия.',
  },
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchInitialCase(source: string, target: string): string {
  if (!source || !target) return target;
  const first = source[0];
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return target[0].toUpperCase() + target.slice(1);
  }
  return target;
}

// Precompile regexes once at module load
const COMPILED_RULES = GLAVRED_RULES.map((rule, idx) => ({
  id: idx,
  rule,
  regex: new RegExp(
    `(?<![А-Яа-яЁёA-Za-z0-9])${escapeRegex(rule.pattern).replace(/ /g, '\\s+')}(?![А-Яа-яЁёA-Za-z0-9])`,
    'gi'
  ),
}));

function findQuotedRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const quoteRe = /«[^»\n]{1,220}»|"[^"\n]{1,220}"/g;
  let m: RegExpExecArray | null;
  while ((m = quoteRe.exec(text)) !== null) {
    ranges.push([m.index, m.index + m[0].length]);
  }
  return ranges;
}

/**
 * Runs offline Glavred-style clarity & bureaucracy filter (0 ms, 0 API tokens).
 * Protects quoted direct speech so client quotes are never flagged.
 */
export function runGlavredCheck(text: string, mask: MaskMatcher): TextIssue[] {
  if (!text || text.length < 8) return [];
  const issues: TextIssue[] = [];
  const quoteRanges = findQuotedRanges(text);

  for (const item of COMPILED_RULES) {
    item.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = item.regex.exec(text)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (mask.isMasked(start, end)) continue;
      if (quoteRanges.some(([qs, qe]) => start >= qs && end <= qe)) continue;

      const overlaps = issues.some((ex) => start < ex.endOffset && ex.startOffset < end);
      if (overlaps) continue;

      const original = m[0];
      const replacements = item.rule.replacements.map((r) => matchInitialCase(original, r));

      issues.push({
        id: `msc-local-glav-${item.id}-${start}`,
        category: 'logic',
        originalFragment: original,
        contextSnippet: text
          .slice(Math.max(0, start - 20), Math.min(text.length, end + 20))
          .trim(),
        replacements,
        explanation: item.rule.explanation,
        startOffset: start,
        endOffset: end,
        source: 'local',
      });
    }
  }

  return issues;
}
