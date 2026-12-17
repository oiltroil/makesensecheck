import { useCallback, useRef, useState } from 'react';
import {
  type EditableElement,
  getFieldText,
  isTextInputElement,
  replaceTextRange,
  type EditorSelection,
  captureEditorSelection,
  mapEditorSelection,
  restoreEditorSelection,
} from '../dom/fieldAdapter';

export interface UndoOp {
  start: number;
  originalFragment: string;
  replacement: string;
}

export interface UndoSnapshot {
  text: string;
  selection?: EditorSelection;
  ops: UndoOp[];
}

/** Edits are recorded in application order, with descending offsets. */
export function replayEdits(text: string, ops: UndoOp[]): string | null {
  let end = text.length;
  const parts: string[] = [];
  for (const { start, originalFragment, replacement } of ops) {
    const next = start + originalFragment.length;
    if (!Number.isInteger(start) || start < 0 || next > end ||
        text.slice(start, next) !== originalFragment) return null;
    parts.push(text.slice(next, end), replacement);
    end = start;
  }
  parts.push(text.slice(0, end));
  return parts.reverse().join('');
}

/** One native transaction in plain fields; local patches only for rich text. */
export function applyFieldEdits(el: EditableElement, text: string, ops: UndoOp[]): UndoSnapshot | null {
  const expected = replayEdits(text, ops);
  if (!ops.length || expected === null || expected === text || getFieldText(el) !== text) return null;
  const selection = captureEditorSelection(el);
  if (isTextInputElement(el)) {
    if (!replaceTextRange(el, 0, text.length, expected)) return null;
    if (selection) {
      const next = ops.reduce((sel, op) => mapEditorSelection(
        sel, op.start, op.start + op.originalFragment.length, op.replacement.length
      ), selection);
      restoreEditorSelection(el, next);
    }
    return { text, selection, ops };
  }
  const applied: UndoOp[] = [];
  for (const op of ops) {
    if (!replaceTextRange(el, op.start, op.start + op.originalFragment.length, op.replacement)) {
      if (getFieldText(el) !== replayEdits(text, applied)) return null;
      continue;
    }
    applied.push(op);
  }
  return applied.length ? { text, selection, ops: applied } : null;
}

/**
 * Per-field atomic Undo stack with reverse-ops support so rich contenteditable formatting
 * (<b>, <a>, @mention chips) survives 1-click Undo intact.
 */
export function useUndoStack() {
  const [canUndo, setCanUndo] = useState(false);
  const stackByFieldRef = useRef<WeakMap<HTMLElement, UndoSnapshot[]>>(new WeakMap());

  const syncCanUndoForField = useCallback((el: EditableElement | null) => {
    if (!el) {
      setCanUndo(false);
      return;
    }
    setCanUndo((stackByFieldRef.current.get(el)?.length ?? 0) > 0);
  }, []);

  const pushRawSnapshot = useCallback((el: EditableElement, snap: UndoSnapshot) => {
    const existing = stackByFieldRef.current.get(el) ?? [];
    stackByFieldRef.current.set(el, [...existing.slice(-4), snap]);
    setCanUndo(true);
  }, []);

  const restoreLatestSnapshot = useCallback((el: EditableElement): boolean => {
    const stack = stackByFieldRef.current.get(el);
    if (!stack || stack.length === 0) {
      setCanUndo(false);
      return false;
    }
    const snap = stack[stack.length - 1];
    const remaining = stack.slice(0, -1);
    stackByFieldRef.current.set(el, remaining);
    setCanUndo(remaining.length > 0);

    // Never overwrite later typing or invoke the page's unrelated global undo history.
    const expected = replayEdits(snap.text, snap.ops);
    if (!el.isConnected || expected === null || expected !== getFieldText(el)) {
      stackByFieldRef.current.delete(el);
      setCanUndo(false);
      return false;
    }
    if (isTextInputElement(el)) {
      if (!replaceTextRange(el, 0, expected.length, snap.text)) return false;
    } else {
      for (let i = snap.ops.length - 1; i >= 0; i--) {
        const op = snap.ops[i];
        if (!replaceTextRange(el, op.start, op.start + op.replacement.length, op.originalFragment)) {
          return false;
        }
      }
    }
    if (getFieldText(el) !== snap.text) return false;
    restoreEditorSelection(el, snap.selection);
    return true;
  }, []);

  return {
    canUndo,
    syncCanUndoForField,
    pushRawSnapshot,
    restoreLatestSnapshot,
  };
}
