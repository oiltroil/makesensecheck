import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { resolveSafeRange } from '../src/content/dom/fieldAdapter';
import { runLocalSpellcheck, type LocalCheckOptions } from '../src/core/localSpellcheck';

const BASE_OPTS: LocalCheckOptions = {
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
  tautologyMode: 'soft',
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

describe('Надёжность редактора: безопасные смещения, @упоминания (U+FFFC) и обратимость правок', () => {
  it('resolveSafeRange точно находит исходный фрагмент и мягко сдвигается при правке текста пользователем', () => {
    const exact = 'Мы проверили ошыбка в письме.';
    expect(resolveSafeRange(exact, 13, 19, 'ошыбка')).toEqual([13, 19]);

    // User inserted "срочно " before the typo while popover was open -> offset shifted by +7
    const shifted = 'Мы срочно проверили ошыбка в письме.';
    expect(resolveSafeRange(shifted, 13, 19, 'ошыбка')).toEqual([20, 26]);

    // User already fixed or deleted the typo -> returns null instead of slicing an unrelated word!
    const alreadyFixed = 'Мы проверили ошибку в письме.';
    expect(resolveSafeRange(alreadyFixed, 13, 19, 'ошыбка')).toBeNull();
  });

  it('sentinel-символ U+FFFC на месте не-редактируемых @упоминаний не вызывает ложных двойных пробелов и ошибок', async () => {
    // Mirrors walkContentEditableSegments output for: "Привет <span contenteditable='false'>@Иван</span> проверь файл."
    const textWithMention = 'Привет \uFFFC проверь файл, пожалуйста.';
    const issues = await runLocalSpellcheck(textWithMention, BASE_OPTS);
    expect(issues.some((i) => i.id.startsWith('msc-local-p-dblsp-'))).toBe(false);
    expect(issues.some((i) => i.originalFragment.includes('\uFFFC'))).toBe(false);
  });

  it('гранулярная обратная отмена (reverse-ops Undo) точно восстанавливает исходный текст после серии правок разной длины', () => {
    const original = 'Привет, миня завут соня и нужно разобратся с ошыбка.';
    // Simulate descending-offset batch application (like handleFixAll)
    const edits = [
      { start: 45, end: 51, orig: 'ошыбка', rep: 'ошибкой' },
      { start: 32, end: 42, orig: 'разобратся', rep: 'разобраться' },
      { start: 19, end: 23, orig: 'соня', rep: 'Соня' },
      { start: 13, end: 18, orig: 'завут', rep: 'зовут' },
      { start: 8, end: 12, orig: 'миня', rep: 'меня' },
    ];

    let text = original;
    const undoOps: Array<{ start: number; originalFragment: string; replacement: string }> = [];
    for (const e of edits) {
      const safe = resolveSafeRange(text, e.start, e.end, e.orig);
      expect(safe).not.toBeNull();
      text = text.slice(0, safe![0]) + e.rep + text.slice(safe![1]);
      undoOps.push({ start: safe![0], originalFragment: e.orig, replacement: e.rep });
    }
    expect(text).toBe('Привет, меня зовут Соня и нужно разобраться с ошибкой.');

    // Reverse-ops Undo (exact mirror of ContentApp handleUndo)
    for (let i = undoOps.length - 1; i >= 0; i--) {
      const op = undoOps[i];
      const safe = resolveSafeRange(text, op.start, op.start + op.replacement.length, op.replacement);
      expect(safe).not.toBeNull();
      text = text.slice(0, safe![0]) + op.originalFragment + text.slice(safe![1]);
    }
    expect(text).toBe(original);
  });
});
