import { issueMark } from '../../core/issueRanges';
import type { IssueCategory, TextIssue } from '../../types';
import {
  createContentEditableRanges,
  type EditableElement,
  isTextInputElement,
  textsEquivalent,
} from './fieldAdapter';
import type { IssueRect } from './geometry';

const HIGHLIGHT_NAMES: Record<IssueCategory, string> = {
  spelling: 'msc-spelling',
  punctuation: 'msc-punctuation',
  logic: 'msc-logic',
  style: 'msc-style',
};

const STYLE_ELEMENT_ID = 'msc-highlight-styles';

interface CachedHighlightRange {
  issue: TextIssue;
  range: Range;
}

let cachedField: HTMLElement | null = null;
let cachedRanges: CachedHighlightRange[] = [];

/**
 * Returns true if the native CSS Custom Highlight API can render underlines directly
 * inside the given editable element (supported on Chromium 105+ for document-level contenteditable).
 * Shadow-DOM contenteditable elements fall back to the overlay because document ::highlight()
 * rules do not pierce shadow boundaries uniformly.
 */
export function supportsCssHighlightsForField(el: EditableElement): boolean {
  if (isTextInputElement(el)) return false;
  if (typeof CSS === 'undefined' || !('highlights' in CSS) || typeof Highlight === 'undefined') {
    return false;
  }
  const root = el.getRootNode?.();
  if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) {
    return false;
  }
  return true;
}

function ensureHighlightStylesheet(doc: Document, isDarkSurface: boolean): void {
  let styleEl = doc.getElementById(STYLE_ELEMENT_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = doc.createElement('style');
    styleEl.id = STYLE_ELEMENT_ID;
    (doc.head || doc.documentElement).appendChild(styleEl);
  }

  const mode = isDarkSurface ? 'dark' : 'light';
  if (styleEl.dataset.mscTheme === mode) return;
  styleEl.dataset.mscTheme = mode;

  const colors = isDarkSurface
    ? {
        spellingLine: '#FA7E64',
        spellingBg: 'rgba(250, 126, 100, 0.14)',
        punctuationLine: '#F1B553',
        punctuationBg: 'rgba(241, 181, 83, 0.14)',
        logicLine: '#A4C7E4',
        logicBg: 'rgba(164, 199, 228, 0.14)',
        styleLine: '#D4ACD7',
        styleBg: 'rgba(212, 172, 215, 0.14)',
      }
    : {
        spellingLine: '#BF3827',
        spellingBg: 'rgba(191, 56, 39, 0.09)',
        punctuationLine: '#B54B0D',
        punctuationBg: 'rgba(181, 75, 13, 0.09)',
        logicLine: '#386EAC',
        logicBg: 'rgba(56, 110, 172, 0.09)',
        styleLine: '#70468B',
        styleBg: 'rgba(112, 70, 139, 0.09)',
      };

  styleEl.textContent = [
    `::highlight(msc-spelling){text-decoration:underline wavy ${colors.spellingLine} 1.5px;text-underline-offset:2px;background-color:${colors.spellingBg};}`,
    `::highlight(msc-punctuation){text-decoration:underline solid ${colors.punctuationLine} 2px;text-underline-offset:2px;background-color:${colors.punctuationBg};}`,
    `::highlight(msc-logic){text-decoration:underline solid ${colors.logicLine} 2px;text-underline-offset:2px;background-color:${colors.logicBg};}`,
    `::highlight(msc-style){text-decoration:underline dashed ${colors.styleLine} 1.5px;text-underline-offset:2px;background-color:${colors.styleBg};}`,
  ].join('\n');
}

export function clearCssHighlights(): void {
  cachedField = null;
  cachedRanges = [];
  if (typeof CSS === 'undefined' || !('highlights' in CSS)) return;
  for (const name of Object.values(HIGHLIGHT_NAMES)) {
    CSS.highlights.delete(name);
  }
}

/**
 * Registers browser-native CSS.highlights ranges for a contenteditable element.
 * Returns true if CSS.highlights rendered the field, false if caller should fall back to overlay rects.
 */
export function syncCssHighlights(
  el: EditableElement,
  issues: TextIssue[],
  isDarkSurface: boolean
): boolean {
  if (!supportsCssHighlightsForField(el)) {
    clearCssHighlights();
    return false;
  }

  const doc = el.ownerDocument || document;
  ensureHighlightStylesheet(doc, isDarkSurface);

  if (issues.length === 0 || !el.isConnected) {
    clearCssHighlights();
    return true;
  }

  const buckets: Record<IssueCategory, Range[]> = {
    spelling: [],
    punctuation: [],
    logic: [],
    style: [],
  };

  const built = createContentEditableRanges(el, issues.map(issueMark));
  const nextCached: CachedHighlightRange[] = [];

  for (const { item, range } of built) {
    const rangePlain = range.toString().replace(/[\u200B-\u200D\uFEFF]/g, '');
    if (
      item.originalFragment &&
      !textsEquivalent(rangePlain, item.originalFragment) &&
      !textsEquivalent(rangePlain.replace(/\r?\n/g, '\n'), item.originalFragment)
    ) {
      continue;
    }
    buckets[item.issue.category].push(range);
    nextCached.push({ issue: item.issue, range });
  }

  cachedField = el;
  cachedRanges = nextCached;

  (Object.keys(HIGHLIGHT_NAMES) as IssueCategory[]).forEach((cat) => {
    const ranges = buckets[cat];
    const name = HIGHLIGHT_NAMES[cat];
    if (ranges.length > 0) {
      CSS.highlights.set(name, new Highlight(...ranges));
    } else {
      CSS.highlights.delete(name);
    }
  });

  return true;
}

/**
 * Hit-tests cached CSS.highlights ranges for pointer hover/click inside a contenteditable element.
 */
export function findHighlightIssueAtPoint(
  el: EditableElement,
  x: number,
  y: number
): { issue: TextIssue; rect: IssueRect } | null {
  if (cachedField !== el || cachedRanges.length === 0 || !el.isConnected) {
    return null;
  }
  const elRect = el.getBoundingClientRect();
  if (
    x < elRect.left - 4 ||
    x > elRect.right + 4 ||
    y < elRect.top - 4 ||
    y > elRect.bottom + 4
  ) {
    return null;
  }

  for (const { issue, range } of cachedRanges) {
    const clientRects = range.getClientRects();
    for (let i = 0; i < clientRects.length; i++) {
      const r = clientRects[i];
      if (r.width < 1 || r.height < 1) continue;
      if (
        x >= r.left - 2 &&
        x <= r.left + r.width + 2 &&
        y >= r.top - 2 &&
        y <= r.top + r.height + 5
      ) {
        return {
          issue,
          rect: {
            issueId: issue.id,
            category: issue.category,
            left: r.left,
            top: r.top,
            width: r.width,
            height: r.height,
          },
        };
      }
    }
  }
  return null;
}

export function getHighlightAnchorRect(
  el: EditableElement,
  issueId: string
): IssueRect | null {
  if (cachedField !== el || !el.isConnected) return null;
  const entry = cachedRanges.find((r) => r.issue.id === issueId);
  if (!entry) return null;
  const first = entry.range.getClientRects()[0];
  if (!first || first.width < 1 || first.height < 1) return null;
  return {
    issueId: entry.issue.id,
    category: entry.issue.category,
    left: first.left,
    top: first.top,
    width: first.width,
    height: first.height,
  };
}
