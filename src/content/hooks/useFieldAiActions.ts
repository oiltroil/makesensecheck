import { useCallback } from 'react';
import type {
  CheckResult,
  FallbackNotice,
  MscSettings,
  ParaphraseResult,
  ParaphraseStyle,
  ProviderId,
  SynonymsResult,
  TextIssue,
} from '../../types';
import { PROVIDER_META } from '../../core/constants';
import { getSentenceAtOffset, splitIntoSentences } from '../../core/sentenceSplitter';
import { resolveEffectiveTone } from '../../core/storage';
import { type EditableElement, getFieldText } from '../dom/fieldAdapter';
import type { ActiveSelectionState } from '../ui/SelectionToolbar';
import type { ToastItem } from '../ui/Toast';
import {
  CONTEXT_INVALIDATED_MSG,
  isContextInvalidatedError,
  sendRuntimeMessage,
} from './runtimeClient';

interface UseFieldAiActionsOptions {
  activeFieldRef: React.MutableRefObject<EditableElement | null>;
  settingsRef: React.MutableRefObject<MscSettings>;
  requestSeqRef: React.MutableRefObject<number>;
  selectionState: ActiveSelectionState | null;
  setSettings: React.Dispatch<React.SetStateAction<MscSettings>>;
  setIssues: React.Dispatch<React.SetStateAction<TextIssue[]>>;
  setActivePopover: React.Dispatch<
    React.SetStateAction<{
      issue: TextIssue;
      anchorRect: { left: number; top: number; width: number; height: number };
    } | null>
  >;
  setLastError: React.Dispatch<React.SetStateAction<string | null>>;
  setLastErrorCode: React.Dispatch<React.SetStateAction<string | null>>;
  setIsContextInvalidated: React.Dispatch<React.SetStateAction<boolean>>;
  runDeepCheck: (el: EditableElement, forceRefresh?: boolean) => Promise<void>;
  showToast: (
    kind: ToastItem['kind'],
    message: string,
    durationMs?: number,
    action?: { label: string; onClick: () => void }
  ) => void;
  showFallbackNotice: (notice?: FallbackNotice) => void;
}

export function useFieldAiActions({
  activeFieldRef,
  settingsRef,
  requestSeqRef,
  selectionState,
  setSettings,
  setIssues,
  setActivePopover,
  setLastError,
  setLastErrorCode,
  setIsContextInvalidated,
  runDeepCheck,
  showToast,
  showFallbackNotice,
}: UseFieldAiActionsOptions) {
  const handleQuickSwitchProvider = useCallback(
    async (provider: ProviderId) => {
      const field = activeFieldRef.current;
      const text = field && getFieldText(field);
      try {
        await sendRuntimeMessage({ type: 'msc:switch-provider', provider });
        showToast(
          'info',
          `Провайдер переключён на ${PROVIDER_META[provider].shortName}. Повторяем проверку...`,
          3500
        );
        if (field && field === activeFieldRef.current && getFieldText(field) === text) {
          runDeepCheck(field, true);
        }
      } catch (err) {
        if (isContextInvalidatedError(err)) {
          setIsContextInvalidated(true);
          setLastError(CONTEXT_INVALIDATED_MSG);
        } else {
          showToast(
            'warning',
            `Не удалось переключиться на ${PROVIDER_META[provider].shortName}. Попробуйте открыть настройки через иконку расширения.`,
            4500
          );
        }
      }
    },
    [activeFieldRef, runDeepCheck, setIsContextInvalidated, setLastError, showToast]
  );

  const handleGrantCloudConsent = useCallback(
    async (retryActiveField: boolean) => {
      // The selection modal retries its own text. It never authorizes checking a separate draft.
      const field = retryActiveField ? activeFieldRef.current : null;
      const text = field && getFieldText(field);
      try {
        await sendRuntimeMessage({ type: 'msc:set-cloud-consent', granted: true });
        settingsRef.current = {
          ...settingsRef.current,
          cloudConsentGranted: true,
          offlineOnly: false,
        };
        setSettings((prev) => ({
          ...prev,
          cloudConsentGranted: true,
          offlineOnly: false,
        }));
        setLastError(null);
        setLastErrorCode(null);
        showToast(
          'success',
          `Отправка текста в ${PROVIDER_META[settingsRef.current.primaryProvider].shortName} разрешена.`,
          3500
        );
        if (field && field === activeFieldRef.current && getFieldText(field) === text) {
          runDeepCheck(field, true);
        }
      } catch (err) {
        if (isContextInvalidatedError(err)) {
          setIsContextInvalidated(true);
          setLastError(CONTEXT_INVALIDATED_MSG);
        }
      }
    },
    [
      activeFieldRef,
      runDeepCheck,
      setIsContextInvalidated,
      setLastError,
      setLastErrorCode,
      setSettings,
      settingsRef,
      showToast,
    ]
  );

  const handleOpenOptions = useCallback(() => {
    sendRuntimeMessage({ type: 'msc:open-options' }).catch((err) => {
      if (isContextInvalidatedError(err)) {
        setIsContextInvalidated(true);
        setLastError(CONTEXT_INVALIDATED_MSG);
      } else {
        showToast(
          'info',
          'Откройте настройки через значок MakeSenseCheck на панели браузера.',
          4000
        );
      }
    });
  }, [setIsContextInvalidated, setLastError, showToast]);

  const handleFetchSynonymsForIssue = useCallback(
    async (issue: TextIssue): Promise<SynonymsResult> => {
      const el = activeFieldRef.current;
      const fullText = el ? getFieldText(el) : issue.originalFragment;
      const sentenceContext = getSentenceAtOffset(fullText, issue.startOffset);
      const res = await sendRuntimeMessage<SynonymsResult>({
        type: 'msc:synonyms',
        requestId: String(++requestSeqRef.current),
        word: issue.originalFragment.trim(),
        sentenceContext,
      });
      if (res.fallbackNotice) showFallbackNotice(res.fallbackNotice);
      if (
        el &&
        activeFieldRef.current === el &&
        el.isConnected &&
        getFieldText(el) === fullText &&
        res.synonyms.length > 0
      ) {
        const reps = res.synonyms.map((s) => s.word).slice(0, 4);
        setIssues((prev) =>
          prev.map((i) => (i.id === issue.id ? { ...i, replacements: reps } : i))
        );
      }
      return res;
    },
    [activeFieldRef, requestSeqRef, setIssues, showFallbackNotice]
  );

  const handleSimplifyIssue = useCallback(
    async (issue: TextIssue): Promise<ParaphraseResult> => {
      const el = activeFieldRef.current;
      const fullContext = el ? getFieldText(el) : undefined;
      const isPassive = issue.id.startsWith('msc-local-hum-passive-');
      const isContrast = issue.id.startsWith('msc-local-hum-not-x-but-y-');

      const sentenceSpan =
        isPassive && fullContext
          ? splitIntoSentences(fullContext).find(
              (s) => issue.startOffset >= s.startOffset && issue.startOffset < s.endOffset
            )
          : undefined;

      const textToRewrite = sentenceSpan ? sentenceSpan.text : issue.originalFragment;
      const res = await sendRuntimeMessage<ParaphraseResult>({
        type: 'msc:paraphrase',
        requestId: String(++requestSeqRef.current),
        text: textToRewrite,
        style: isPassive || isContrast ? 'humanize' : 'clearer',
        fullContext,
      });
      if (res.fallbackNotice) showFallbackNotice(res.fallbackNotice);
      if (
        el &&
        activeFieldRef.current === el &&
        el.isConnected &&
        getFieldText(el) === fullContext &&
        res.rewritten.trim()
      ) {
        const rep = res.rewritten.trim();
        const updatedIssue: TextIssue = sentenceSpan
          ? {
              ...issue,
              originalFragment: sentenceSpan.text,
              startOffset: sentenceSpan.startOffset,
              endOffset: sentenceSpan.endOffset,
              replacements: [rep],
            }
          : { ...issue, replacements: [rep] };
        setIssues((prev) =>
          prev.map((i) => (i.id === issue.id ? updatedIssue : i))
        );
        setActivePopover((prev) =>
          prev && prev.issue.id === issue.id ? { ...prev, issue: updatedIssue } : prev
        );
      }
      return res;
    },
    [activeFieldRef, requestSeqRef, setActivePopover, setIssues, showFallbackNotice]
  );

  const handleRequestSynonyms = useCallback(
    async (word: string): Promise<SynonymsResult> => {
      const el = activeFieldRef.current;
      const fullText = el ? getFieldText(el) : word;
      const sentenceContext = selectionState
        ? getSentenceAtOffset(fullText, selectionState.start)
        : fullText.slice(0, 240);
      const res = await sendRuntimeMessage<SynonymsResult>({
        type: 'msc:synonyms',
        requestId: String(++requestSeqRef.current),
        word,
        sentenceContext,
      });
      if (res.fallbackNotice) showFallbackNotice(res.fallbackNotice);
      return res;
    },
    [activeFieldRef, requestSeqRef, selectionState, showFallbackNotice]
  );

  const handleRequestParaphrase = useCallback(
    async (text: string, style: ParaphraseStyle): Promise<ParaphraseResult> => {
      const el = activeFieldRef.current;
      const fullContext = el ? getFieldText(el) : undefined;
      const res = await sendRuntimeMessage<ParaphraseResult>({
        type: 'msc:paraphrase',
        requestId: String(++requestSeqRef.current),
        text,
        style,
        fullContext,
      });
      if (res.fallbackNotice) showFallbackNotice(res.fallbackNotice);
      return res;
    },
    [activeFieldRef, requestSeqRef, showFallbackNotice]
  );

  const handleRunContextCheck = useCallback(
    async (text: string): Promise<CheckResult> => {
      if (settingsRef.current.offlineOnly) {
        const res = await sendRuntimeMessage<CheckResult>({
          type: 'msc:local-check',
          requestId: String(++requestSeqRef.current),
          text,
        });
        return { ...res, errorCode: res.error ? res.errorCode : 'OFFLINE_ONLY' };
      }
      const toneForSite = resolveEffectiveTone(
        settingsRef.current,
        window.location.hostname
      );
      return sendRuntimeMessage<CheckResult>({
        type: 'msc:deep-check',
        requestId: String(++requestSeqRef.current),
        fieldId: 'msc-context-modal',
        text,
        tone: toneForSite,
      });
    },
    [requestSeqRef, settingsRef]
  );

  return {
    handleQuickSwitchProvider,
    handleGrantCloudConsent,
    handleOpenOptions,
    handleFetchSynonymsForIssue,
    handleSimplifyIssue,
    handleRequestSynonyms,
    handleRequestParaphrase,
    handleRunContextCheck,
  };
}
