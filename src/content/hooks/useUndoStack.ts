import { useCallback, useRef, useState } from 'react';
import {
  type EditableElement,
  getFieldText,
  isTextInputElement,
  replaceTextRange,
  resolveSafeRange,
  restoreFieldTextSnapshot,
} from '../dom/fieldAdapter';

export interface UndoOp {
  start: number;
  originalFragment: string;
  replacement: string;
}

export interface UndoSnapshot {
  text: string;
  cursor?: number;
  ops?: UndoOp[];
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

  const pushUndoSnapshot = useCallback((el: EditableElement, ops?: UndoOp[]) => {
    const snap: UndoSnapshot = {
      text: getFieldText(el),
      cursor: isTextInputElement(el) ? (el.selectionStart ?? undefined) : undefined,
      ops,
    };
    const existing = stackByFieldRef.current.get(el) ?? [];
    stackByFieldRef.current.set(el, [...existing.slice(-4), snap]);
    setCanUndo(true);
  }, []);

  const pushRawSnapshot = useCallback((el: EditableElement, snap: UndoSnapshot) => {
    const existing = stackByFieldRef.current.get(el) ?? [];
    stackByFieldRef.current.set(el, [...existing.slice(-4), snap]);
    setCanUndo(true);
  }, []);

  const popUndoSnapshot = useCallback((el: EditableElement) => {
    const existing = stackByFieldRef.current.get(el);
    if (!existing || existing.length === 0) return;
    const next = existing.slice(0, -1);
    stackByFieldRef.current.set(el, next);
    setCanUndo(next.length > 0);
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

    let restored = false;
    if (snap.ops && snap.ops.length > 0 && !isTextInputElement(el)) {
      let allReversed = true;
      for (let i = snap.ops.length - 1; i >= 0; i--) {
        const op = snap.ops[i];
        const safe = resolveSafeRange(
          getFieldText(el),
          op.start,
          op.start + op.replacement.length,
          op.replacement
        );
        if (!safe || !replaceTextRange(el, safe[0], safe[1], op.originalFragment)) {
          allReversed = false;
          break;
        }
      }
      restored = allReversed && getFieldText(el) === snap.text;
    }
    if (!restored) {
      restored = restoreFieldTextSnapshot(el, snap.text, snap.cursor);
    }
    return restored;
  }, []);

  return {
    canUndo,
    syncCanUndoForField,
    pushUndoSnapshot,
    pushRawSnapshot,
    popUndoSnapshot,
    restoreLatestSnapshot,
  };
}
