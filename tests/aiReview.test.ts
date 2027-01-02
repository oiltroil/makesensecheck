import { expect, it } from 'vitest';
import { mergeReviewedIssues } from '../src/core/issueRanges';
import { anchorIssuesToText } from '../src/core/fragmentMatcher';
import { respectFinalPeriod, reviewAiIssue, rewriteRisk } from '../src/core/aiReview';
import { buildDeepCheckSystemPrompt } from '../src/core/prompts';
import { parseCheckResponseJson } from '../src/providers/jsonParser';
import type { IssueCategory } from '../src/types';

function check(text: string, originalFragment: string, replacements: string[],
  category: IssueCategory = 'punctuation', allow = false, explanation = 'Проверьте формулировку.') {
  const [issue] = anchorIssuesToText([{ id: 'ai', category, originalFragment, replacements,
    contextSnippet: text, explanation }], text);
  return issue ? reviewAiIssue(text, issue, allow) : null;
}

it('убирает пустые и совпадающие замечания после привязки к реальному тексту', () => {
  const phrase = 'зависит от того, кто на смене';
  expect(check(phrase, phrase, [], 'style', false, 'Фраза корректна, правка не требуется.')).toBeNull();
  expect(check('жжёный кофе', 'жжёный', ['жжёный'], 'spelling', false, 'Написание верное.')).toBeNull();
  expect(check('жжёный кофе', 'жженый', ['жжёный'], 'spelling')).toBeNull();
  expect(check('Поможем', 'Поможем', ['Поможем', 'Подскажем', 'Подскажем'], 'style')?.replacements)
    .toEqual(['Подскажем']);
  expect(check('Заказ принят', 'Заказ принят', [], 'logic', false, 'Ошибок нет.')).toBeNull();
});

it('не навязывает «что» и не портит устойчивый ответ даже при узком выделении', () => {
  const text = 'Предполагаем, у вас баг с отображением лишнего купона.';
  expect(check(text, 'Предполагаем, у вас баг', ['Предполагаем, что у вас баг'])).toBeNull();
  expect(check(text, 'у вас', ['что у вас'])).toBeNull();
  expect(check('Всегда пожалуйста, уже ждём снова 💙', 'Всегда', ['Всегда,'])).toBeNull();
  expect(check('Уточнили что произошло.', 'Уточнили что', ['Уточнили, что'])).toBeTruthy();
  expect(check('Сообщили нам всё готово', 'Сообщили нам', ['Сообщили нам, что'])).toBeTruthy();
});

it('без точки только в конце всего сообщения, с сохранением других исправлений', () => {
  const text = 'До последней версии и очистить кэш';
  expect(check(text, 'кэш', ['кэш.'])).toBeTruthy();
  expect(check(text, 'кэш', ['кэш.'], 'punctuation', true)).toBeNull();
  expect(check(text + ' 💙  ', 'кэш', ['кэш.'], 'punctuation', true)).toBeNull();
  expect(check(text + '\nЗатем перезайти', 'кэш', ['кэш.'], 'punctuation', true)).toBeTruthy();
  expect(check(text, 'кэш', ['кэш?'], 'punctuation', true)?.replacements).toEqual(['кэш?']);
  expect(check('Знаю что делать', 'Знаю что делать', ['Знаю, что делать.'], 'punctuation', true)?.replacements)
    .toEqual(['Знаю, что делать']);
  expect(respectFinalPeriod('Спасибо.', 'Благодарим.', true)).toBe('Благодарим.');
  expect(respectFinalPeriod('Спасибо', 'Благодарим...', true)).toBe('Благодарим...');
  expect(respectFinalPeriod('Спасибо', 'Благодарим!', true)).toBe('Благодарим!');
});

it('передаёт варианты ИИ автору без жёсткой блокировки эвристиками rewriteRisk', () => {
  expect(
    rewriteRisk(
      'В доме отключили электричество, и я продолжил досматривать кино.',
      'В доме отключили электричество, но я не стал выключать фильм.',
      { style: 'clearer' }
    )
  ).toBeUndefined();
  expect(
    check(
      'В пустыне Сахаре, которая находится в Австралии.',
      'в Австралии',
      ['в Африке'],
      'logic'
    )?.replacements
  ).toEqual(['в Африке']);
  // Empty logic advisory (without auto-replacement) is still preserved
  expect(
    check('Заказ уже оплачен. Заказ ещё не оплачен.', 'Заказ уже оплачен. Заказ ещё не оплачен.', [], 'logic', false, 'Противоречие в статусе оплаты.')?.replacements
  ).toEqual([]);
});

it('отличает пустой ответ от повреждённой схемы и сохраняет валидные замечания при одном битом элементе', () => {
  expect(parseCheckResponseJson('{"issues":[]}').issues).toEqual([]);
  for (const invalid of ['{}', '{"issues":{}}', '{"issues":[{}]}', '{"issues":[null]}', 'not json']) {
    expect(() => parseCheckResponseJson(invalid)).toThrow();
  }
  const partial = parseCheckResponseJson(
    JSON.stringify({
      issues: [
        { category: 'grammar', originalFragment: 'а', replacements: ['б'], explanation: 'Невалидная категория.' },
        {
          category: 'spelling',
          originalFragment: 'ошыбка',
          contextSnippet: 'это ошыбка',
          replacements: ['ошибка'],
          explanation: 'Опечатка в корне.',
        },
      ],
    })
  );
  expect(partial.issues).toHaveLength(1);
  expect(partial.issues[0]).toMatchObject({
    category: 'spelling',
    originalFragment: 'ошыбка',
    replacements: ['ошибка'],
  });
});

it('разрешает конфликт по реальной правке и сохраняет локальную опечатку рядом с запятой', () => {
  const text = 'Пожалуста напишите';
  const typo = { ...check(text, 'Пожалуста', ['Пожалуйста'], 'spelling')!,
    source: 'local' as const, id: 'msc-local-sp-known-0' };
  const comma = check(text, text, ['Пожалуста, напишите'])!;
  const bad = check(text, 'Пожалуста', ['Срочно'], 'style')!;
  expect(mergeReviewedIssues([typo], [bad, comma])).toEqual([typo, comma]);
  const spelling = check(text, 'Пожалуста', ['Пожалуйте'], 'spelling')!;
  expect(mergeReviewedIssues([typo], [spelling])).toEqual([typo]);
  expect(mergeReviewedIssues([{ ...typo, id: 'msc-local-sp-0' }], [spelling])).toEqual([spelling]);
});

it('предпочитает более полную ИИ-правку пунктуации неполной локальной, но не затирает орфографию и равные локальные правки', () => {
  const text = 'Проект который мы запустили приносит прибыль.';
  const localOpen = {
    ...check(text, 'Проект который', ['Проект, который'], 'punctuation')!,
    source: 'local' as const,
    id: 'msc-local-syn-clause-0',
  };
  const localClose = {
    ...check(text, 'запустили приносит', ['запустили, приносит'], 'punctuation')!,
    source: 'local' as const,
    id: 'msc-local-boundary-27',
  };
  const aiBoth = check(text, text, ['Проект, который мы запустили, приносит прибыль.'], 'punctuation')!;

  expect(mergeReviewedIssues([localOpen], [aiBoth])).toEqual([aiBoth]);
  expect(mergeReviewedIssues([localOpen, localClose], [aiBoth])).toEqual([localOpen, localClose]);

  const aiReword = check(text, text, ['Проект, который мы открыли, приносит прибыль.'], 'punctuation')!;
  expect(mergeReviewedIssues([localOpen], [aiReword])).toEqual([localOpen]);

  const typoText = 'Праект который мы запустили приносит прибыль.';
  const localTypo = {
    ...check(typoText, 'Праект', ['Проект'], 'spelling')!,
    source: 'local' as const,
    id: 'msc-local-sp-known-0',
  };
  const localComma = {
    ...check(typoText, 'Праект который', ['Праект, который'], 'punctuation')!,
    source: 'local' as const,
    id: 'msc-local-syn-clause-0',
  };
  const aiSpan = check(typoText, typoText, ['Праект, который мы запустили, приносит прибыль.'], 'punctuation')!;
  expect(mergeReviewedIssues([localTypo, localComma], [aiSpan])).toEqual([localTypo, localComma]);
});

it('восстанавливает валидные замечания из обрезанного массива issues и терпит висячие запятые, но отклоняет мусор', () => {
  const truncated =
    '{"issues":[{"category":"spelling","originalFragment":"круасанами","contextSnippet":"с круасанами","replacements":["круассанами"],"explanation":"Удвоенная с."},{"category":"spelling","originalFragment":"будующее","contextSnippet":"на будующее","replacements":["будущее"],"explanation":"Пишется без ю."},{"category":"logic","originalFragment":"обрезано';
  const recovered = parseCheckResponseJson(truncated);
  expect(recovered.issues).toHaveLength(2);
  expect(recovered.issues.map(i => i.originalFragment)).toEqual(['круасанами', 'будующее']);

  const trailingComma =
    '{"issues":[{"category":"spelling","originalFragment":"ошыбка","contextSnippet":"это ошыбка","replacements":["ошибка",],"explanation":"Опечатка.",},],}';
  expect(parseCheckResponseJson(trailingComma).issues).toHaveLength(1);

  expect(() => parseCheckResponseJson('{"issues":[{"category":"spelling","originalFragment":"cut')).toThrow();
  expect(() => parseCheckResponseJson('{"issues":[{}]}')).toThrow();
});

it('сохраняет заглавную «Вы» в начале предложения при пользовательском правиле строчного «вы», но разрешает строчную в середине', () => {
  // Reproduction: sentence-initial "Вы" after greeting/newline or at index 0 must NOT be lowercased
  const afterGreeting = 'Добрый вечер, Мария!\nВы были правы. В этой пекарне используем миндальное молоко.';
  expect(
    check(
      afterGreeting,
      'Вы были правы.',
      ['вы были правы.'],
      'spelling',
      false,
      'По вашему правилу «вы» пишется со строчной буквы.'
    )
  ).toBeNull();

  expect(
    check('Вы были правы.', 'Вы были правы.', ['вы были правы.'], 'spelling')
  ).toBeNull();

  expect(
    check('Спасибо! «Вы были правы»', '«Вы были правы»', ['«вы были правы»'], 'spelling')
  ).toBeNull();

  // If AI fixed a real typo AND mistakenly lowercased sentence-initial "Вы", keep the typo fix with capital "Вы"
  expect(
    check('Добрый день!\nВы ошыблись в дате.', 'Вы ошыблись', ['вы ошиблись'], 'spelling')?.replacements
  ).toEqual(['Вы ошиблись']);

  // Negative control: mid-sentence "Вы" -> "вы" stays allowed under custom lowercase rule
  expect(
    check('Спасибо, Вы были правы.', 'Вы были правы.', ['вы были правы.'], 'spelling')?.replacements
  ).toEqual(['вы были правы.']);
});

it('системный промпт защищает заглавную в начале предложения и сдерживает лишние правки времени глаголов в style', () => {
  const prompt = buildDeepCheckSystemPrompt(
    'friendly',
    { spelling: true, punctuation: true, logic: true, style: true },
    false,
    'soft',
    true,
    'Пишем «вы» со строчной буквы.'
  );
  expect(prompt).toContain('в начале предложения первое слово всегда пишется с заглавной буквы');
  expect(prompt).toContain('не меняй время/вид грамматически верных глаголов');
  expect(prompt).toContain('минимальная дословная подстрока');
  expect(prompt).toContain('между соседними предложениями [S1]/[S2]');
  expect(prompt).toContain('ни в style, ни в logic');
  expect(prompt).toContain('вариативное дефисное или раздельное написание');
});

it('anchorIssuesToText отбрасывает пустую замену &nbsp; на обычный пробел, но сохраняет реальную правку рядом с &nbsp;', () => {
  const nbspText = 'Мы проверили\u00A0ошыбка в заказе.';
  const noopOnly = anchorIssuesToText(
    [
      {
        id: 'ai-nbsp-noop',
        category: 'punctuation',
        originalFragment: 'проверили ошыбка',
        contextSnippet: 'Мы проверили ошыбка',
        replacements: ['проверили ошыбка'],
        explanation: 'Пробел.',
      },
    ],
    nbspText
  );
  expect(noopOnly).toEqual([]);

  const realFix = anchorIssuesToText(
    [
      {
        id: 'ai-nbsp-real',
        category: 'spelling',
        originalFragment: 'проверили ошыбка',
        contextSnippet: 'Мы проверили ошыбка',
        replacements: ['проверили ошибка'],
        explanation: 'Опечатка.',
      },
    ],
    nbspText
  );
  expect(realFix).toHaveLength(1);
  expect(realFix[0].replacements).toEqual(['проверили ошибка']);
});
