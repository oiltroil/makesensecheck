import type { TextIssue } from '../types';
import type { MaskMatcher } from './textMasking';

// The second count elides the same unit. The comparison must explicitly
// name the first month again. Never infer a base from unrelated numbers.
const month = '(?:январе|феврале|марте|апреле|мае|июне|июле|августе|сентябре|октябре|ноябре|декабре)';
const count = '(?:\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3}){1,3}|\\d{1,12})';
const countVerb = '(?:получили|получено|поступило|пришло|зарегистрировали|обработали|было|зафиксировали)';
const COMPARISON = new RegExp([
  '(?:^|(?<=[.!?\\n]))[ \\t\\u00a0\\u202f]*в', '(' + month + ')', '(?:мы[ \\t\\u00a0\\u202f]+)?' + countVerb,
  '(' + count + ')', '[а-яё]{2,30},', '(?:а[ \\t\\u00a0\\u202f]+)?в', '(' + month + ')', '[—–-]', '(' + count + ')\\.',
  'это', '(на', '(\\d{1,6}(?:[,.]\\d{1,2})?)[ \\t\\u00a0\\u202f]*%', '(больше|меньше)),',
  'чем', 'в', '(' + month + ')(?=[.!]|$)',
].join('[ \\t\\u00a0\\u202f]+'), 'giu');

// Restrict optional shortening to a topic, not stages, duration or ownership.
const TOPIC = /(?<![а-яё])(?:вопрос(?:ы|ов)?|жалоб(?:а|ы)?|обращени[еяй]|запрос(?:ы|ов)?)[ \t]+касал(?:ся|ась|ись|ось)[ \t]+(процесса[ \t]+((?:доставки|обработки|оформления|возврата|оплаты|проверки|рассмотрения|согласования)(?:[ \t]+(?:заказов|заказа|заявок|заявки|обращений|документов|товаров|товара|платежей|платежа))?))(?=[.!]|$)/giu;

export function reportIssues(text: string, mask: MaskMatcher, logic: boolean, style: boolean): TextIssue[] {
  const issues: TextIssue[] = [];
  function suggest(m: RegExpMatchArray, category: 'logic' | 'style', original: string, fix: string, explanation: string) {
    const pos = m.index!;
    if (mask.isMasked(pos, pos + m[0].length)) return;
    const start = pos + m[0].lastIndexOf(original);
    issues.push({
      id: 'msc-local-report-' + category + '-' + start, category, source: 'local',
      startOffset: start, endOffset: start + original.length, originalFragment: original,
      replacements: [fix], contextSnippet: m[0].trim(), explanation,
    });
  }
  if (logic && text.includes('%')) {
    for (const m of text.matchAll(COMPARISON)) {
      const [, first, before, second, after, span, percent, direction, base] = m;
      if (first.toLowerCase() !== base.toLowerCase() || first.toLowerCase() === second.toLowerCase()) continue;
      const a = Number(before.replace(/\s/g, '')), b = Number(after.replace(/\s/g, ''));
      if (!a || a === b) continue;
      const expected = b > a ? 'больше' : 'меньше';
      const ratio = Math.abs(b - a) * 100 / a;
      const stated = Number(percent.replace(',', '.'));
      const precision = percent.split(/[.,]/)[1]?.length ?? 0;
      // Preserve valid rounding and never suggest a zero for a tiny change.
      const rounded = Math.round(ratio * 100) / 100;
      if (!rounded || (expected === direction.toLowerCase() &&
          Math.abs(stated - ratio) <= 0.5 * 10 ** -precision + 1e-9)) continue;
      const value = String(rounded).replace('.', percent.includes('.') ? '.' : ',');
      const replacement = span.replace(percent, value).replace(direction, expected);
      suggest(m, 'logic', span, replacement,
        'Разница между ' + a + ' и ' + b + ' составляет ' + Math.abs(b - a) + '. Это ' +
        (rounded === ratio ? '' : 'примерно ') + value + ' % от ' + a + '. Сверьте числа с отчётом.');
    }
  }
  if (style && /процесса/i.test(text)) {
    for (const m of text.matchAll(TOPIC)) {
      suggest(m, 'style', m[1], m[2],
        'Можно короче. Оставьте «процесса», если важен именно порядок действий.');
    }
  }
  return issues;
}
