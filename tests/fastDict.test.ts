import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import nspell from 'nspell';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/core/constants';
import {
  applyModernRussianVocabulary,
  FastRussianDictionary,
} from '../src/core/fastRussianDict';
import {
  isFullSpellcheckerLoaded,
  runLocalSpellcheck,
  type LocalCheckOptions,
} from '../src/core/localSpellcheck';

const affText = readFileSync(
  resolve(__dirname, '../node_modules/dictionary-ru/index.aff'),
  'utf8'
);
const dicText = readFileSync(
  resolve(__dirname, '../node_modules/dictionary-ru/index.dic'),
  'utf8'
);

const BASE_OPTS: LocalCheckOptions = {
  customDictionary: [],
  enableSpelling: true,
  enablePunctuation: true,
  enableLogic: false,
  enableStyle: false,
  enableYoification: false,
  enableLocalPunctuation: true,
  enableAutoDash: DEFAULT_SETTINGS.enableAutoDash,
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
      getURL: (path: string) => `chrome-extension://test/${path}`,
    },
  };
  vi.stubGlobal('fetch', async (url: string) => {
    if (String(url).endsWith('ru.aff')) return { ok: true, text: async () => affText };
    if (String(url).endsWith('ru.dic')) return { ok: true, text: async () => dicText };
    return { ok: false, text: async () => '' };
  });
});

describe('Tier-1 FastRussianDictionary: холодный старт < 200 мс и паритет с nspell', () => {
  it('парсит полный русский словарь быстрее 200 мс', () => {
    const t0 = performance.now();
    const fast = FastRussianDictionary.parse(affText, dicText);
    applyModernRussianVocabulary(fast);
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(200);
    expect(fast.correct('привет')).toBe(true);
    expect(fast.correct('начислит')).toBe(true);
    expect(fast.correct('кастомизацию')).toBe(true);
    expect(fast.correct('ошыбка')).toBe(false);
  });

  it('проверяет чистый текст и обычные опечатки без загрузки тяжёлого nspell', async () => {
    const cleanIssues = await runLocalSpellcheck(
      'Команда маркетинга начислит акции в среду, срок до конца дня.',
      BASE_OPTS
    );
    expect(cleanIssues).toHaveLength(0);
    expect(isFullSpellcheckerLoaded()).toBe(false);

    const typoIssues = await runLocalSpellcheck(
      'Мы проверили ошыбка и проврека в заказе клиента.',
      BASE_OPTS
    );
    expect(typoIssues.some((i) => i.originalFragment === 'ошыбка' && i.replacements[0] === 'ошибка')).toBe(true);
    expect(typoIssues.some((i) => i.originalFragment === 'проврека' && i.replacements[0] === 'проверка')).toBe(true);
    expect(isFullSpellcheckerLoaded()).toBe(false);
  });

  it('полностью совпадает с nspell.correct() на выборке словоформ и опечаток', () => {
    const fast = FastRussianDictionary.parse(affText, dicText);
    applyModernRussianVocabulary(fast);
    const full = nspell(affText, dicText);
    applyModernRussianVocabulary(full);

    const sampleWords = [
      'привет',
      'Привет',
      'ПРИВЕТ',
      'Москва',
      'МОСКВА',
      'заказ',
      'заказами',
      'заказов',
      'начислит',
      'начислили',
      'начислим',
      'засчитались',
      'кастомизацию',
      'эспрессо',
      'дедлайнов',
      'скриншотами',
      'разобраться',
      'получается',
      'будущее',
      'программой',
      'ошыбка',
      'разобратся',
      'проврека',
      'зделал',
      'абракадабрафыв',
    ];

    for (const w of sampleWords) {
      expect(fast.correct(w), `mismatch for "${w}"`).toBe(full.correct(w));
    }
  });
});
