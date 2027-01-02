import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  attachSpellcheckSuppression,
  createContentEditableRange,
  mapEditorSelection,
  resolveSafeRange,
  restoreSpellcheckAttribute,
  textsEquivalent,
  walkContentEditableSegments,
} from '../src/content/dom/fieldAdapter';
import { replayEdits } from '../src/content/hooks/useUndoStack';
import { anchorIssuesToText } from '../src/core/fragmentMatcher';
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
  it('не переносит старое исправление на соседний дубликат и не меняет невалидный диапазон', () => {
    expect(resolveSafeRange('там ошыбка и ошыбка', 0, 6, 'ошыбка')).toBeNull();
    expect(resolveSafeRange('тест', 0, 1, '')).toBeNull();
    expect(resolveSafeRange('тест', 0.5, 1.5, 'т')).toBeNull();
    expect(resolveSafeRange('тест', 0, Number.NaN)).toBeNull();
  });

  it('точно воспроизводит правки по UTF-16, включая удаление, и отвергает конфликтующие операции', () => {
    const text = '🙂 один  два';
    const ops = [
      { start: 9, originalFragment: 'два', replacement: 'три' },
      { start: 8, originalFragment: ' ', replacement: '' },
      { start: 3, originalFragment: 'один', replacement: 'раз' },
    ];
    expect(replayEdits(text, ops)).toBe('🙂 раз три');
    expect(replayEdits('🙂 иной  два', ops)).toBeNull();
    expect(replayEdits(text, [...ops, ops[2]])).toBeNull();
    expect(replayEdits(text, [...ops].reverse())).toBeNull();
  });

  it('сохраняет направление выделения и пересчитывает обе границы при вставке и удалении', () => {
    const sel = { start: 10, end: 15, direction: 'backward' as const };
    expect(mapEditorSelection(sel, 5, 8, 6)).toEqual({ ...sel, start: 13, end: 18 });
    expect(mapEditorSelection(sel, 10, 15, 2)).toEqual({ ...sel, end: 12 });
    expect(mapEditorSelection(sel, 13, 16, 0)).toEqual({ ...sel, end: 13 });
    expect(mapEditorSelection(sel, 11, 11, 2)).toEqual({ ...sel, end: 17 });
    expect(mapEditorSelection(sel, 16, 21, 1)).toEqual(sel);
  });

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

  it('anchorIssuesToText отбрасывает галлюцинации ИИ про U+FFFC и @упоминание (регрессия YouGile)', () => {
    const fieldText = '\uFFFC, привет! У гостя была доставка сторонним курьером.';
    const llmHallucinations = [
      {
        id: 'ai-1',
        category: 'spelling' as const,
        originalFragment: '\uFFFC, привет!',
        contextSnippet: '\uFFFC, привет! У гостя',
        replacements: ['Привет!'],
        explanation: 'Перед приветствием стоят лишние служебные символы.',
      },
      {
        id: 'ai-2',
        category: 'punctuation' as const,
        originalFragment: '@упоминание, привет!',
        contextSnippet: '@упоминание, привет!',
        replacements: ['Привет!'],
        explanation: 'Лишний маркер.',
      },
    ];
    expect(anchorIssuesToText(llmHallucinations, fieldText)).toEqual([]);
  });

  it('walkContentEditableSegments и createContentEditableRange игнорируют zero-width (\\u200B), не сдвигают границы узлов и не захватывают чип U+FFFC (регрессия Pachca и YouGile)', () => {
    // Minimal Node/Range harness for ProseMirror/TipTap DOM shape without external jsdom
    (globalThis as unknown as { Node: { TEXT_NODE: number; ELEMENT_NODE: number } }).Node = {
      TEXT_NODE: 3,
      ELEMENT_NODE: 1,
    };

    const makeTextNode = (nodeValue: string) => ({
      nodeType: 3,
      nodeValue,
      childNodes: [],
    });

    const t1 = makeTextNode('чего писа\u200Bла ');
    const chip = {
      nodeType: 1,
      tagName: 'SPAN',
      childNodes: [makeTextNode('@Эллиночка')],
      getAttribute: (name: string) => (name === 'contenteditable' ? 'false' : null),
    };
    const t2 = makeTextNode(' такого');

    const root = {
      nodeType: 1,
      tagName: 'DIV',
      childNodes: [t1, chip, t2],
      getAttribute: () => null,
      ownerDocument: {
        createRange: () => {
          let sNode: unknown = null;
          let sOff = 0;
          let eNode: unknown = null;
          let eOff = 0;
          return {
            setStart(n: unknown, o: number) {
              sNode = n;
              sOff = o;
            },
            setEnd(n: unknown, o: number) {
              eNode = n;
              eOff = o;
            },
            get startContainer() {
              return sNode;
            },
            get startOffset() {
              return sOff;
            },
            get endContainer() {
              return eNode;
            },
            get endOffset() {
              return eOff;
            },
            toString() {
              if (sNode === eNode && sNode && typeof (sNode as { nodeValue?: string }).nodeValue === 'string') {
                return (sNode as { nodeValue: string }).nodeValue.slice(sOff, eOff);
              }
              return '';
            },
          };
        },
      },
    } as unknown as HTMLElement;

    const { fullText } = walkContentEditableSegments(root);
    // Zero-width space stripped cleanly so "писала" is contiguous; chip represented as U+FFFC
    expect(fullText).toBe('чего писала \uFFFC такого');

    // Word "писала" spans across the hidden \u200B inside t1 -> Range covers exact DOM indices [5..12]
    const wordStart = fullText.indexOf('писала');
    const wordRange = createContentEditableRange(root, wordStart, wordStart + 'писала'.length);
    expect(wordRange).not.toBeNull();
    expect(wordRange!.startContainer).toBe(t1);
    expect(wordRange!.startOffset).toBe(5);
    expect(wordRange!.endOffset).toBe(12);
    expect(wordRange!.toString().replace(/\u200B/g, '')).toBe('писала');

    // Word "такого" starts right after the chip boundary -> MUST anchor on t2 (never trailing end of t1!)
    const afterStart = fullText.indexOf('такого');
    const afterRange = createContentEditableRange(root, afterStart, afterStart + 'такого'.length);
    expect(afterRange).not.toBeNull();
    expect(afterRange!.startContainer).toBe(t2);
    expect(afterRange!.toString()).toBe('такого');

    // Any range overlapping the U+FFFC chip MUST return null so chips are never underlined or deleted
    const chipIdx = fullText.indexOf('\uFFFC');
    expect(createContentEditableRange(root, chipIdx, chipIdx + 2)).toBeNull();
    expect(createContentEditableRange(root, 0, fullText.length)).toBeNull();
    expect(createContentEditableRange(root, -1, 1)).toBeNull();
    expect(createContentEditableRange(root, 1, fullText.length + 1)).toBeNull();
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

  it('подавление нативного spellcheck восстанавливает исходный атрибут на detach', () => {
    const attrs = new Map<string, string>();
    const fakeEl = {
      getAttribute: (k: string) => attrs.get(k) ?? null,
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      removeAttribute: (k: string) => attrs.delete(k),
    } as unknown as HTMLElement;

    // Without initial attribute -> sets false, then removes on detach
    attachSpellcheckSuppression(fakeEl);
    expect(fakeEl.getAttribute('spellcheck')).toBe('false');
    restoreSpellcheckAttribute(fakeEl);
    expect(fakeEl.getAttribute('spellcheck')).toBeNull();

    // With initial spellcheck="true" -> sets false, then restores "true" on detach
    attrs.set('spellcheck', 'true');
    attachSpellcheckSuppression(fakeEl);
    expect(fakeEl.getAttribute('spellcheck')).toBe('false');
    restoreSpellcheckAttribute(fakeEl);
    expect(fakeEl.getAttribute('spellcheck')).toBe('true');
  });

  it('textsEquivalent допускает подмену обычного пробела на &nbsp; (\\u00A0), но отличает реальные расхождения', () => {
    expect(textsEquivalent('провели с нами 💙', 'провели с\u00A0нами\u00A0💙')).toBe(true);
    expect(textsEquivalent('провели с нами 💙', 'провели с вами 💙')).toBe(false);
    expect(textsEquivalent('строка 1\nстрока 2', 'строка 1 строка 2')).toBe(false);
  });
});
