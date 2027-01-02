import { useCallback, useRef } from 'react';
import type { IssueCategory, MscSettings, TextIssue } from '../../types';
import {
  collectCleanFixedSentences,
  type EditedRange,
  isNitpickOnAcceptedFragment,
  normalizeAcceptedFragment,
} from '../../core/acceptedFixes';
import {
  type AppliedEditMeta,
  computeFinalEditedRanges,
  shiftIssuesAfterEdits,
} from '../../core/issueApplier';
import { chooseEdits, isBatchFixable } from '../../core/issueRanges';
import { convertTextLayout } from '../../core/layoutDetector';
import { resolveEffectiveTone } from '../../core/storage';
import { stemRussianWord } from '../../core/tautologyDetector';
import {
  type EditableElement,
  getFieldSelection,
  getFieldText,
  resolveEditableTarget,
  textsEquivalent,
} from '../dom/fieldAdapter';
import type { ToastItem } from '../ui/Toast';
import { sendRuntimeMessage } from './runtimeClient';
import { applyFieldEdits, replayEdits, type UndoOp, type UndoSnapshot } from './useUndoStack';

function makeIgnoreKey(issue: TextIssue): string {
  return `${issue.category}:${issue.originalFragment.toLowerCase()}:${issue.startOffset}`;
}

function rememberFragment(set: Set<string>, key: string) {
  set.add(key);
  if (set.size > 256) set.delete(set.values().next().value!);
}

interface UseFieldEditingOptions {
  activeFieldRef: React.MutableRefObject<EditableElement | null>;
  settingsRef: React.MutableRefObject<MscSettings>;
  issuesRef: React.MutableRefObject<TextIssue[]>;
  checkedTextRef: React.MutableRefObject<string | null>;
  observedTextRef: React.MutableRefObject<string>;
  composingRef: React.MutableRefObject<boolean>;
  editingRef: React.MutableRefObject<boolean>;
  markExtensionEdit: (el: EditableElement) => () => void;
  refreshAfterEdit: (el: EditableElement, preserveLlm?: boolean) => void;
  scheduleChecksForField: (el: EditableElement) => void;
  pushRawSnapshot: (el: EditableElement, snapshot: UndoSnapshot) => void;
  restoreLatestSnapshot: (el: EditableElement) => Promise<boolean>;
  setIssues: React.Dispatch<React.SetStateAction<TextIssue[]>>;
  setActivePopover: React.Dispatch<
    React.SetStateAction<{
      issue: TextIssue;
      anchorRect: { left: number; top: number; width: number; height: number };
    } | null>
  >;
  setIsDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  showToast: (
    kind: ToastItem['kind'],
    message: string,
    durationMs?: number,
    action?: { label: string; onClick: () => void }
  ) => void;
}

export function useFieldEditing({
  activeFieldRef,
  settingsRef,
  issuesRef,
  checkedTextRef,
  observedTextRef,
  composingRef,
  editingRef,
  markExtensionEdit,
  refreshAfterEdit,
  scheduleChecksForField,
  pushRawSnapshot,
  restoreLatestSnapshot,
  setIssues,
  setActivePopover,
  setIsDrawerOpen,
  showToast,
}: UseFieldEditingOptions) {
  const ignoredByFieldRef = useRef<WeakMap<HTMLElement, Set<string>>>(new WeakMap());
  const ignoredRepeatStemsRef = useRef<WeakMap<HTMLElement, Set<string>>>(new WeakMap());
  const acceptedFragmentsByFieldRef = useRef<WeakMap<HTMLElement, Set<string>>>(new WeakMap());

  const clearAcceptedForField = useCallback((el: EditableElement) => {
    acceptedFragmentsByFieldRef.current.delete(el);
  }, []);

  const clearFieldMemory = useCallback((el: EditableElement) => {
    acceptedFragmentsByFieldRef.current.delete(el);
    ignoredByFieldRef.current.delete(el);
    ignoredRepeatStemsRef.current.delete(el);
  }, []);

  const filterIgnored = useCallback(
    (el: EditableElement, list: TextIssue[], skipAcceptedGuard = false): TextIssue[] => {
      const ignored = ignoredByFieldRef.current.get(el);
      const ignoredStems = ignoredRepeatStemsRef.current.get(el);
      const acceptedFragments = acceptedFragmentsByFieldRef.current.get(el);
      return list.filter((iss) => {
        if (ignored && ignored.has(makeIgnoreKey(iss))) return false;
        if (
          ignoredStems &&
          ignoredStems.size > 0 &&
          iss.category === 'style' &&
          ignoredStems.has(stemRussianWord(iss.originalFragment.trim()))
        ) {
          return false;
        }
        if (!skipAcceptedGuard && isNitpickOnAcceptedFragment(iss, acceptedFragments)) {
          return false;
        }
        return true;
      });
    },
    []
  );

  const recordAcceptedFixes = useCallback(
    (
      el: EditableElement,
      textAfterFix: string,
      editedRanges: EditedRange[],
      remainingIssues: TextIssue[],
      acceptedReplacements: string[]
    ) => {
      let acceptedSet = acceptedFragmentsByFieldRef.current.get(el);
      if (!acceptedSet) {
        acceptedSet = new Set<string>();
        acceptedFragmentsByFieldRef.current.set(el, acceptedSet);
      }
      for (const rep of acceptedReplacements) {
        const norm = normalizeAcceptedFragment(rep);
        if (norm.length >= 3) {
          rememberFragment(acceptedSet, norm);
        }
      }

      const cleanSentences = collectCleanFixedSentences(
        textAfterFix,
        editedRanges,
        remainingIssues
      );
      if (cleanSentences.length > 0) {
        const toneForSite = resolveEffectiveTone(
          settingsRef.current,
          window.location.hostname
        );
        sendRuntimeMessage({
          type: 'msc:mark-sentences-clean',
          sentences: cleanSentences,
          tone: toneForSite,
        }).catch(() => {});
      }
    },
    [settingsRef]
  );

  const handleUndo = useCallback(() => {
    const el = activeFieldRef.current;
    if (!el || !el.isConnected || editingRef.current || composingRef.current ||
        resolveEditableTarget(el) !== el) return;
    const releaseEdit = markExtensionEdit(el);
    acceptedFragmentsByFieldRef.current.delete(el);
    void (async () => {
      try {
        const restored = await restoreLatestSnapshot(el);
        if (activeFieldRef.current !== el || !el.isConnected) return;
        if (!restored) showToast('warning', 'Не удалось отменить правку. Проверьте текущий текст.');
        setIssues([]);
        refreshAfterEdit(el, false);
      } finally {
        releaseEdit();
      }
    })();
  }, [activeFieldRef, composingRef, editingRef, markExtensionEdit, refreshAfterEdit, restoreLatestSnapshot, setIssues, showToast]);

  const applyEdits = useCallback(
    async (el: EditableElement, text: string, ops: UndoOp[]): Promise<UndoOp[] | null> => {
      if (!el.isConnected || activeFieldRef.current !== el || composingRef.current ||
          editingRef.current || resolveEditableTarget(el) !== el) return null;
      const releaseEdit = markExtensionEdit(el);
      try {
        const snapshot = await applyFieldEdits(el, text, ops);
        if (activeFieldRef.current !== el || !el.isConnected) return null;
        if (!snapshot) {
          scheduleChecksForField(el);
          const copyText = ops.length === 1 ? ops[0].replacement : '';
          showToast('warning', 'Редактор отклонил правку. Проверьте текст.', 6000, copyText ? {
            label: 'Копировать',
            onClick: () => { void navigator.clipboard?.writeText(copyText).catch(() => {}); },
          } : undefined);
          return null;
        }
        pushRawSnapshot(el, snapshot);
        refreshAfterEdit(el);
        return snapshot.ops;
      } finally {
        releaseEdit();
      }
    },
    [activeFieldRef, composingRef, editingRef, markExtensionEdit, pushRawSnapshot, refreshAfterEdit, scheduleChecksForField, showToast]
  );

  const applyIssues = useCallback(async (candidates: TextIssue[], singleReplacement?: string): Promise<boolean> => {
    const el = activeFieldRef.current;
    if (!el || !candidates.length || !el.isConnected || editingRef.current) return false;
    const text = getFieldText(el);
    if (text !== checkedTextRef.current) {
      scheduleChecksForField(el);
      return false;
    }

    const chosen = chooseEdits(text, candidates, singleReplacement);
    if (!chosen.size) return false;
    const applied = await applyEdits(el, text, [...chosen.keys()]);
    if (!applied || activeFieldRef.current !== el || !el.isConnected) return false;
    const edits: AppliedEditMeta[] = applied.map(op => ({
      id: chosen.get(op)!.id,
      start: op.start,
      end: op.start + op.originalFragment.length,
      delta: op.replacement.length - op.originalFragment.length,
      replacement: op.replacement,
    }));
    const remaining = shiftIssuesAfterEdits(
      issuesRef.current.filter(i => !edits.some(e => e.start < i.endOffset && i.startOffset < e.end)),
      new Set(edits.map(e => e.id)), edits
    );
    issuesRef.current = remaining;
    setIssues(remaining);
    const expected = replayEdits(text, applied);
    // A framework may revert an edit on the next frame. Never retry after a native undo.
    window.requestAnimationFrame(() => {
      if (
        expected === null ||
        activeFieldRef.current !== el ||
        !el.isConnected ||
        !textsEquivalent(getFieldText(el), expected)
      ) {
        return;
      }
      recordAcceptedFixes(el, expected, computeFinalEditedRanges(edits), remaining,
        edits.map(edit => edit.replacement));
    });
    const message = singleReplacement === undefined
      ? `Исправлено: ${applied.length}`
      : singleReplacement ? `Заменено на «${singleReplacement}»` : 'Фрагмент удалён';
    showToast('success', message, 4500, { label: 'Отменить', onClick: handleUndo });
    return true;
  }, [activeFieldRef, applyEdits, checkedTextRef, editingRef, handleUndo, issuesRef, recordAcceptedFixes, scheduleChecksForField, setIssues, showToast]);

  const handleApplyReplacement = useCallback((issue: TextIssue, replacement: string) => {
    if (!issuesRef.current.some(i => i.id === issue.id && i.startOffset === issue.startOffset &&
        i.originalFragment === issue.originalFragment)) return;
    void applyIssues([issue], replacement);
  }, [applyIssues, issuesRef]);

  const handleFixAll = useCallback((category?: IssueCategory) => {
    const candidates = issuesRef.current.filter(i => (!category || i.category === category) && isBatchFixable(i));
    void applyIssues(candidates).then((ok) => {
      if (ok && !category && !issuesRef.current.length) setIsDrawerOpen(false);
    });
  }, [applyIssues, issuesRef, setIsDrawerOpen]);

  const replaceSelection = useCallback(async (
    el: EditableElement,
    selection: { start: number; end: number; text: string },
    replacement: string
  ): Promise<boolean> => {
    const { start, text: originalFragment } = selection;
    const text = getFieldText(el);
    if (text !== observedTextRef.current ||
        !(await applyEdits(el, text, [{ start, originalFragment, replacement }]))) return false;
    setIssues([]);
    showToast('success', 'Фрагмент заменён', 4500, { label: 'Отменить', onClick: handleUndo });
    return true;
  }, [applyEdits, handleUndo, observedTextRef, setIssues, showToast]);

  const handleQuickLayoutFix = useCallback((): boolean => {
    const el = activeFieldRef.current;
    if (!el || !el.isConnected) return false;
    const layoutIssues = issuesRef.current.filter(i =>
      i.id.startsWith('msc-local-layout-') && i.replacements.length > 0
    );
    if (layoutIssues.length) {
      void applyIssues(layoutIssues);
      return true;
    }
    const sel = getFieldSelection(el);
    const converted = sel?.text.trim() && convertTextLayout(sel.text);
    if (sel && converted) {
      void replaceSelection(el, sel, converted);
      return true;
    }
    return false;
  }, [activeFieldRef, applyIssues, issuesRef, replaceSelection]);

  const handleIgnoreIssue = useCallback((issue: TextIssue) => {
    const el = activeFieldRef.current;
    if (el) {
      let set = ignoredByFieldRef.current.get(el);
      if (!set) {
        set = new Set();
        ignoredByFieldRef.current.set(el, set);
      }
      rememberFragment(set, makeIgnoreKey(issue));
    }
    setActivePopover(null);
    setIssues((prev) => prev.filter((i) => i.id !== issue.id));
  }, [activeFieldRef, setActivePopover, setIssues]);

  const handleIgnoreWordRepeats = useCallback(
    (issue: TextIssue) => {
      const el = activeFieldRef.current;
      const stem = stemRussianWord(issue.originalFragment.trim());
      if (el && stem) {
        let set = ignoredRepeatStemsRef.current.get(el);
        if (!set) {
          set = new Set();
          ignoredRepeatStemsRef.current.set(el, set);
        }
        rememberFragment(set, stem);
      }
      setActivePopover(null);
      setIssues((prev) =>
        prev.filter(
          (i) =>
            !(
              i.category === 'style' &&
              stemRussianWord(i.originalFragment.trim()) === stem
            )
        )
      );
      showToast(
        'info',
        `Повторы слова «${issue.originalFragment.trim()}» пропущены в этом тексте.`,
        3000
      );
    },
    [activeFieldRef, setActivePopover, setIssues, showToast]
  );

  const handleAddToDictionary = useCallback(
    async (word: string, issue: TextIssue) => {
      setActivePopover(null);
      const lower = word.toLowerCase();
      setIssues((prev) =>
        prev.filter(
          (i) =>
            i.id !== issue.id &&
            !(i.category === 'spelling' && i.originalFragment.trim().toLowerCase() === lower)
        )
      );
      try {
        await sendRuntimeMessage({ type: 'msc:add-dictionary-word', word });
        showToast('success', `Слово «${word}» добавлено в личный словарь.`, 3500);
      } catch {
        // Ignore
      }
    },
    [setActivePopover, setIssues, showToast]
  );

  return {
    clearAcceptedForField,
    clearFieldMemory,
    filterIgnored,
    handleUndo,
    handleApplyReplacement,
    handleFixAll,
    replaceSelection,
    handleQuickLayoutFix,
    handleIgnoreIssue,
    handleIgnoreWordRepeats,
    handleAddToDictionary,
  };
}
