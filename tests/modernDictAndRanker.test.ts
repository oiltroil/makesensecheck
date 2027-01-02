import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FastRussianDictionary, applyModernRussianVocabulary } from '../src/core/fastRussianDict';
import { runLocalSpellcheck, type LocalCheckOptions } from '../src/core/localSpellcheck';
import { isValidProductiveRussianWord } from '../src/core/russianCompoundDecomposer';
import { russianPhoneticDistance, suggestRussianWord } from '../src/core/russianPhoneticRanker';
import realWorldCases from './fixtures/realWorldLabCorpus.json';

const affText = fs.readFileSync(
  path.resolve(process.cwd(), 'node_modules/dictionary-ru/index.aff'),
  'utf8'
);
const dicText = fs.readFileSync(
  path.resolve(process.cwd(), 'node_modules/dictionary-ru/index.dic'),
  'utf8'
);

const dict = FastRussianDictionary.parse(affText, dicText);
applyModernRussianVocabulary(dict);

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
    return { ok: true, text: async () => dicText };
  });
});

describe('Productive Russian Compound Decomposer & Modern Lexicon', () => {
  it('recognizes modern compounds without dictionary bloat while rejecting glued verbs with не-', () => {
    const exact = (w: string) => dict.correctExact(w);

    expect(isValidProductiveRussianWord('двухфакторную', exact)).toBe(true);
    expect(isValidProductiveRussianWord('кофемашина', exact)).toBe(true);
    expect(isValidProductiveRussianWord('несостыковки', exact)).toBe(true);
    expect(isValidProductiveRussianWord('онлайн-встреча', exact)).toBe(true);
    expect(isValidProductiveRussianWord('веб-интерфейс', exact)).toBe(true);
    expect(isValidProductiveRussianWord('скан-копия', exact)).toBe(true);
    expect(isValidProductiveRussianWord('чак-чак', exact)).toBe(true);

    // Must NOT accept glued "не + verb" or misspelled compounds
    expect(isValidProductiveRussianWord('незнаю', exact)).toBe(false);
    expect(isValidProductiveRussianWord('немогу', exact)).toBe(false);
    expect(isValidProductiveRussianWord('небыло', exact)).toBe(false);
    expect(isValidProductiveRussianWord('неуспел', exact)).toBe(false);
    expect(isValidProductiveRussianWord('какой-нибуть', exact)).toBe(false);
  });

  it('expands modern Russian lemmas into full inflected paradigms via ru.aff models', () => {
    const validWords = [
      'репозиторий', 'репозиторию', 'репозиториях',
      'флешка', 'флешки', 'флешек',
      'лендинг', 'лендинге', 'лендингов',
      'тачпад', 'тачпада',
      'хаб', 'хаба', 'бриф', 'брифа',
      'подтормаживал', 'подтормаживает',
      'ранжировщик', 'ранжировщика',
      'рендеринг', 'рендеринга',
      'научпоп', 'эчпочмаки', 'капс', 'ЙЦУКЕН',
    ];
    for (const w of validWords) {
      expect(dict.correct(w), `Expected "${w}" to be recognized`).toBe(true);
    }
  });

  it('распознаёт актуальные города, кофейную и современную лексику и предлагает заглавную вместо «томик» для «томск»', async () => {
    const validModernAndCities = [
      'Томск', 'Томске', 'Алматы', 'Анталья', 'Анталье', 'Аланья', 'Иннополисе',
      'Шерегеше', 'Дананге', 'Нячанге', 'Фукуоке', 'Хургаде', 'Будве', 'Которе',
      'Шымкенте', 'Санкт-Петербурге', 'Ростове-на-Дону', 'Шэньчжэне', 'Ессентуках',
      'айс', 'матча-латте', 'айс-латте', 'флэт-уайт', 'бамбл', 'пуровере',
      'кемекса', 'аэропрессом', 'декафа', 'спешелти', 'ростерии', 'синнабон',
      'краффин', 'бриошь', 'безглютеновый', 'бескофеиновый', 'евродвушка',
      'лоукостер', 'вайбкодинг',
    ];
    for (const w of validModernAndCities) {
      expect(dict.correct(w), `Expected "${w}" to be recognized`).toBe(true);
    }

    const opts: LocalCheckOptions = {
      customDictionary: [],
      enableSpelling: true,
      enablePunctuation: true,
      enableLogic: true,
      enableStyle: true,
      enableYoification: false,
      enableLocalPunctuation: true,
      enableGlavredFilter: false,
      enableHumanizerFilter: false,
      enableLongSentenceHint: false,
      enableLayoutFix: true,
      tautologyMode: 'off',
    };

    // Reproduction: lowercase city name suggests capitalized city, NEVER "томик"
    const lowerCity = await runLocalSpellcheck('томск', opts);
    expect(lowerCity).toHaveLength(1);
    expect(lowerCity[0].replacements[0]).toBe('Томск');
    expect(lowerCity[0].replacements).not.toContain('томик');

    const lowerHyphenCity = await runLocalSpellcheck('Летим в ростов-на-дону завтра.', opts);
    expect(lowerHyphenCity.find((i) => i.originalFragment === 'ростов-на-дону')?.replacements[0]).toBe(
      'Ростов-на-Дону'
    );

    // Negative control 1: properly capitalized cities + modern coffee sentence stay completely clean
    const cleanCoffee = await runLocalSpellcheck(
      'В Томске и Алматы подают отличный айс матча-латте на миндальном молоке, пуровер и свежий синнабон.',
      opts
    );
    expect(cleanCoffee).toEqual([]);

    // Negative control 2: genuine typos are still caught
    const realTypo = await runLocalSpellcheck('Заказали круасан и безкофеиновый латте.', opts);
    expect(realTypo.some((i) => i.originalFragment === 'круасан')).toBe(true);
    expect(realTypo.some((i) => i.originalFragment === 'безкофеиновый')).toBe(true);
  });
});

describe('Phonetic Ranker: Doubled-letter discount, ё-preference, and Confidence Gate', () => {
  const isExact = (c: string) => dict.correctExact(c);

  it('ranks doubled-consonant typos ahead of random single-letter substitutions', () => {
    expect(russianPhoneticDistance('суботу', 'субботу')).toBeLessThan(
      russianPhoneticDistance('суботу', 'сухоту')
    );
    expect(suggestRussianWord('суботу', isExact, [])[0]).toBe('субботу');
    expect(suggestRussianWord('акуратно', isExact, [])[0]).toBe('аккуратно');
    expect(suggestRussianWord('колектив', isExact, [])[0]).toBe('коллектив');
  });

  it('prefers ё-variant over е-variant for unambiguous ё words', () => {
    expect(suggestRussianWord('самалет', isExact, [])[0]).toBe('самолёт');
    expect(suggestRussianWord('верталет', isExact, [])[0]).toBe('вертолёт');
  });

  it('blocks destructive random-neighbor suggestions for unknown short or unrelated words', () => {
    // Simulate unknown words by rejecting the word itself in a synthetic validator
    const withoutWord = (target: string) => (c: string) =>
      c.toLowerCase() !== target && dict.correctExact(c);

    // Random unrelated 1-letter substitutions on 3-4 char unknown words must return []
    expect(suggestRussianWord('хаб', withoutWord('хаб'), [])).toEqual([]);
    expect(suggestRussianWord('бриф', withoutWord('бриф'), [])).toEqual([]);
    expect(suggestRussianWord('капс', withoutWord('капс'), [])).toEqual([]);

    // Different-first-letter unrelated swap ("флешки" -> "плешки") must not be auto-suggested
    const fleshkiSugs = suggestRussianWord(
      'флешки',
      (c) => !c.startsWith('флеш') && !c.startsWith('флэш') && dict.correctExact(c),
      []
    );
    expect(fleshkiSugs).not.toContain('плешки');

    // Real typos still pass the confidence gate cleanly
    expect(suggestRussianWord('проврека', isExact, [])[0]).toBe('проверка');
    expect(suggestRussianWord('дила', isExact, [])[0]).toBe('дела');
    expect(suggestRussianWord('магу', isExact, [])[0]).toBe('могу');
  });
});

describe('60-Text Real-World Russian Regression Gate', () => {
  const DEFAULT_LOCAL_OPTS: LocalCheckOptions = {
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

  it('achieves >= 98% Recall, >= 98% Top-1, and <= 1 FP across all 60 real-world Russian texts', async () => {
    let totalExpected = 0;
    let totalCaught = 0;
    let totalTop1 = 0;
    let totalFP = 0;

    for (const c of realWorldCases as Array<{
      id: string;
      text: string;
      expected: Array<{ frag: string; top1: string }>;
    }>) {
      const issues = await runLocalSpellcheck(c.text, DEFAULT_LOCAL_OPTS);
      const matchedIdx = new Set<number>();

      for (const exp of c.expected) {
        totalExpected++;
        const idx = issues.findIndex((iss, i) => {
          if (matchedIdx.has(i)) return false;
          const orig = iss.originalFragment.toLowerCase();
          const want = exp.frag.toLowerCase();
          return orig === want || orig.includes(want) || want.includes(orig);
        });
        if (idx !== -1) {
          matchedIdx.add(idx);
          totalCaught++;
          const gotTop1 = (issues[idx].replacements[0] ?? '').toLowerCase();
          const wantTop1 = exp.top1.toLowerCase();
          if (gotTop1 === wantTop1 || gotTop1.includes(wantTop1)) {
            totalTop1++;
          }
        }
      }

      for (let i = 0; i < issues.length; i++) {
        if (!matchedIdx.has(i)) {
          totalFP++;
        }
      }
    }

    const recall = totalCaught / totalExpected;
    const top1 = totalTop1 / totalExpected;

    expect(recall).toBeGreaterThanOrEqual(0.98);
    expect(top1).toBeGreaterThanOrEqual(0.98);
    expect(totalFP).toBeLessThanOrEqual(1);
  });
});
