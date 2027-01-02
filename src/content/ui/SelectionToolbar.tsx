import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  TextQuote,
  Loader2,
  Check,
  Copy,
  X,
  AlertTriangle,
} from 'lucide-react';
import type {
  ParaphraseResult,
  ParaphraseStyle,
  SynonymsResult,
} from '../../types';
import { PARAPHRASE_STYLES } from '../../core/constants';
import { computeWordDiff } from '../../core/wordDiff';
import { QuillNibIcon } from '../../shared/BrandIcons';

export interface ActiveSelectionState {
  start: number;
  end: number;
  text: string;
  rect: DOMRect;
  mode: 'word' | 'fragment';
}

interface SelectionToolbarProps {
  selection: ActiveSelectionState;
  onRequestSynonyms: (word: string) => Promise<SynonymsResult>;
  onRequestParaphrase: (text: string, style: ParaphraseStyle) => Promise<ParaphraseResult>;
  onReplaceSelection: (replacement: string) => void;
  onClose: () => void;
}

export const SelectionToolbar: React.FC<SelectionToolbarProps> = ({
  selection,
  onRequestSynonyms,
  onRequestParaphrase,
  onReplaceSelection,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [synonyms, setSynonyms] = useState<Array<{ word: string; nuance: string }> | null>(null);
  const [paraphrase, setParaphrase] = useState<ParaphraseResult | null>(null);
  const [paraphraseView, setParaphraseView] = useState<'clean' | 'diff'>('clean');
  const [copied, setCopied] = useState(false);
  const [expandedParaphraseMenu, setExpandedParaphraseMenu] = useState(false);
  const [showAllStyles, setShowAllStyles] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const diffChunks = useMemo(() => {
    if (!paraphrase?.rewritten) return [];
    return computeWordDiff(paraphrase.original.trim(), paraphrase.rewritten.trim());
  }, [paraphrase]);

  const isExpanded =
    synonyms !== null ||
    paraphrase !== null ||
    loading ||
    error !== null ||
    expandedParaphraseMenu;
  const boxWidth = isExpanded
    ? Math.min(360, Math.max(240, window.innerWidth - 20))
    : Math.min(195, Math.max(160, window.innerWidth - 20));

  const primaryStyleIds: ParaphraseStyle[] = ['clearer', 'soften', 'shorter'];
  const visibleParaphraseStyles = showAllStyles
    ? PARAPHRASE_STYLES
    : PARAPHRASE_STYLES.filter(
        (st) => primaryStyleIds.includes(st.id) || paraphrase?.style === st.id
      );

  let left = selection.rect.left + selection.rect.width / 2 - boxWidth / 2;
  if (left < 10) left = 10;
  if (left + boxWidth > window.innerWidth - 10) {
    left = window.innerWidth - boxWidth - 10;
  }

  const spaceAbove = Math.max(0, selection.rect.top - 12);
  const spaceBelow = Math.max(0, window.innerHeight - selection.rect.bottom - 12);
  const placeAbove = spaceAbove >= 120 || spaceAbove >= spaceBelow;
  const maxHeight = Math.max(
    140,
    Math.min(window.innerHeight - 24, (placeAbove ? spaceAbove : spaceBelow) - 8)
  );
  const positionStyle: React.CSSProperties = placeAbove
    ? {
        left: `${left}px`,
        bottom: `${Math.max(10, window.innerHeight - selection.rect.top + 8)}px`,
        width: isExpanded ? `${boxWidth}px` : 'auto',
        maxHeight: `${maxHeight}px`,
      }
    : {
        left: `${left}px`,
        top: `${Math.min(window.innerHeight - 60, selection.rect.bottom + 8)}px`,
        width: isExpanded ? `${boxWidth}px` : 'auto',
        maxHeight: `${maxHeight}px`,
      };

  const handleLoadSynonyms = async () => {
    setLoading(true);
    setError(null);
    setParaphrase(null);
    const res = await onRequestSynonyms(selection.text.trim());
    setLoading(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    if (res.synonyms.length === 0) {
      setError('Подходящих контекстных синонимов не найдено.');
      return;
    }
    setSynonyms(res.synonyms);
  };

  const handleLoadParaphrase = async (style: ParaphraseStyle) => {
    setLoading(true);
    setError(null);
    setSynonyms(null);
    setExpandedParaphraseMenu(true);
    const res = await onRequestParaphrase(selection.text, style);
    setLoading(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    setParaphraseView('clean');
    setParaphrase(res);
  };

  const handleCopy = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopied(false);
      }, 1500);
    } catch {
      setError('Не удалось скопировать текст в буфер обмена.');
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Инструменты выделенного текста"
      style={positionStyle}
      onMouseDown={(e) => {
        if (!(e.target instanceof Element && e.target.closest('[data-msc-paraphrase-view]'))) {
          e.preventDefault();
        }
        e.stopPropagation();
      }}
      className="msc-animate-in msc-paper pointer-events-auto fixed z-[2147483647] flex flex-col overflow-hidden rounded-[12px] border border-line-card text-[13.5px] leading-[1.45] text-slate-900 dark:border-line-darkCard dark:text-slate-100"
    >
      {!isExpanded && selection.mode === 'word' && (
        <div className="flex items-center gap-[4px] p-[5px]">
          <button
            type="button"
            onClick={handleLoadSynonyms}
            className="inline-flex min-h-7 items-center gap-[6px] rounded-[8px] bg-brand-600 px-[11px] py-[5px] text-[12.5px] font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
          >
            <TextQuote className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
            Синонимы
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Скрыть"
            className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] text-slate-600 hover:bg-paper-soft hover:text-slate-900 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-slate-100"
          >
            <X className="h-[14px] w-[14px]" aria-hidden="true" />
          </button>
        </div>
      )}

      {!isExpanded && selection.mode === 'fragment' && (
        <div className="flex items-center gap-[4px] p-[5px]">
          <button
            type="button"
            onClick={() => setExpandedParaphraseMenu(true)}
            className="inline-flex min-h-7 items-center gap-[6px] rounded-[8px] bg-brand-600 px-[11px] py-[5px] text-[12.5px] font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
          >
            <QuillNibIcon className="h-[13.5px] w-[13.5px]" />
            Перефразировать
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Скрыть"
            className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] text-slate-600 hover:bg-paper-soft hover:text-slate-900 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-slate-100"
          >
            <X className="h-[14px] w-[14px]" aria-hidden="true" />
          </button>
        </div>
      )}

      {isExpanded && (
        <div className="overflow-y-auto p-[12px]">
          <div className="mb-[9px] flex items-center justify-between gap-[8px]">
            <span className="flex items-center gap-[6px] text-[13.5px] font-semibold text-slate-900 dark:text-slate-100">
              {selection.mode === 'word' ? (
                <>
                  <TextQuote className="h-[14px] w-[14px] text-fur-accent dark:text-fur-darkAccent" aria-hidden="true" />
                  Синонимы для «{selection.text.trim()}»
                </>
              ) : (
                <>
                  <QuillNibIcon className="h-[14px] w-[14px] text-fur-accent dark:text-fur-darkAccent" />
                  Перефразирование
                </>
              )}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-[8px] text-slate-600 hover:bg-paper-soft hover:text-slate-900 dark:text-slate-300 dark:hover:bg-paper-darkSoft dark:hover:text-slate-100"
            >
              <X className="h-[14px] w-[14px]" aria-hidden="true" />
            </button>
          </div>

          {selection.mode === 'fragment' && (
            <div className="mb-[9px] flex flex-wrap gap-[5px]">
              {visibleParaphraseStyles.map((st) => {
                const isActive = paraphrase?.style === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    disabled={loading}
                    onClick={() => handleLoadParaphrase(st.id)}
                    className={`min-h-7 rounded-full px-[10px] py-[4px] text-[12.5px] font-medium transition-colors ${
                      isActive
                        ? 'bg-brand-600 text-brand-onLight dark:bg-brand-400 dark:text-brand-ink'
                        : 'border border-line-ui bg-paper-soft text-slate-800 hover:border-brand-600 hover:bg-brand-50 hover:text-brand-700 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-200 dark:hover:border-brand-400'
                    }`}
                  >
                    {st.label}
                  </button>
                );
              })}
              {!showAllStyles && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setShowAllStyles(true)}
                  className="min-h-7 rounded-full border border-dashed border-line-ui px-[10px] py-[4px] text-[12px] font-semibold text-slate-600 hover:border-brand-600 hover:text-brand-700 dark:border-line-darkUi dark:text-slate-300 dark:hover:border-brand-400"
                >
                  Ещё стили
                </button>
              )}
            </div>
          )}

          {loading && (
            <div className="flex items-center gap-[8px] rounded-[8px] bg-paper-soft px-[11px] py-[10px] text-[13px] text-slate-700 dark:bg-paper-darkSoft dark:text-slate-200">
              <Loader2 className="h-[15px] w-[15px] animate-spin text-brand-600 dark:text-brand-400" aria-hidden="true" />
              Подбираем варианты…
            </div>
          )}

          {error && !loading && (
            <div className="flex items-start gap-[8px] rounded-[8px] border border-msc-errBorder bg-msc-errBg px-[10px] py-[9px] text-[12.5px] text-msc-errText dark:border-msc-errDarkBorder dark:bg-msc-errDarkBg dark:text-msc-errDarkText">
              <AlertTriangle className="mt-[2px] h-[15px] w-[15px] shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {synonyms && !loading && (
            <div className="space-y-[3px]">
              {synonyms.map((syn, idx) => (
                <button
                  key={`${syn.word}-${idx}`}
                  type="button"
                  onClick={() => onReplaceSelection(syn.word)}
                  className="flex w-full items-center justify-between gap-[10px] rounded-[8px] px-[9px] py-[7px] text-left transition-colors hover:bg-brand-50 dark:hover:bg-paper-darkSoft"
                >
                  <span className="text-[13.5px] font-semibold text-slate-900 dark:text-slate-100">
                    {syn.word}
                  </span>
                  <span className="truncate text-[12px] text-slate-600 dark:text-slate-300">
                    {syn.nuance}
                  </span>
                </button>
              ))}
            </div>
          )}

          {paraphrase && !loading && (
            <div className="space-y-[9px]" data-msc-paraphrase-result="true">
              <div className="flex items-center justify-between gap-[8px]">
                <div
                  role="group"
                  aria-label="Режим просмотра перефразирования"
                  className="inline-flex rounded-[8px] border border-line-ui bg-paper-soft p-[2px] dark:border-line-darkUi dark:bg-paper-darkSoft"
                >
                  <button
                    type="button"
                    aria-pressed={paraphraseView === 'clean'}
                    onClick={() => setParaphraseView('clean')}
                    className={`rounded-[8px] px-[8px] py-[3px] text-[12px] font-semibold transition-colors ${
                      paraphraseView === 'clean'
                        ? 'bg-brand-600 text-brand-onLight dark:bg-brand-400 dark:text-brand-ink'
                        : 'text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-slate-100'
                    }`}
                  >
                    Готовый текст
                  </button>
                  <button
                    type="button"
                    aria-pressed={paraphraseView === 'diff'}
                    onClick={() => setParaphraseView('diff')}
                    className={`rounded-[8px] px-[8px] py-[3px] text-[12px] font-semibold transition-colors ${
                      paraphraseView === 'diff'
                        ? 'bg-brand-600 text-brand-onLight dark:bg-brand-400 dark:text-brand-ink'
                        : 'text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-slate-100'
                    }`}
                  >
                    Сравнение
                  </button>
                </div>
                {paraphraseView === 'diff' && (
                  <span className="text-[11.5px] text-slate-600 dark:text-slate-300">
                    было → стало
                  </span>
                )}
              </div>

              <div
                data-msc-paraphrase-view={paraphraseView}
                className="max-h-[180px] overflow-y-auto whitespace-pre-wrap break-words rounded-[8px] border border-line-card bg-paper-soft p-[10px] text-[13.5px] leading-[1.5] text-slate-900 dark:border-line-darkCard dark:bg-paper-darkSoft dark:text-slate-100"
              >
                {paraphraseView === 'diff'
                  ? diffChunks.map((chunk, idx) => {
                      if (chunk.type === 'remove') {
                        return (
                          <del
                            key={idx}
                            className="rounded-[4px] bg-msc-delBg px-[2px] text-msc-errText line-through decoration-msc-spelling dark:bg-msc-delDarkBg dark:text-msc-errDarkText dark:decoration-msc-spellingDark"
                          >
                            {chunk.text}
                          </del>
                        );
                      }
                      if (chunk.type === 'add') {
                        return (
                          <ins
                            key={idx}
                            className="rounded-[4px] bg-msc-insBg px-[2px] font-medium text-msc-okText underline decoration-msc-clean/70 underline-offset-2 dark:bg-msc-insDarkBg dark:text-msc-okDarkText dark:decoration-msc-cleanDark/70"
                          >
                            {chunk.text}
                          </ins>
                        );
                      }
                      return <React.Fragment key={idx}>{chunk.text}</React.Fragment>;
                    })
                  : paraphrase.rewritten}
              </div>
              {paraphrase.notes && (
                <p className="text-[12px] text-slate-600 dark:text-slate-300">
                  {paraphrase.notes}
                </p>
              )}
              <div className="flex items-center justify-end gap-[7px]">
                <button
                  type="button"
                  onClick={() => handleCopy(paraphrase.rewritten)}
                  className="inline-flex items-center gap-[5px] rounded-[8px] border border-line-ui px-[9px] py-[5px] text-[12.5px] font-medium text-slate-800 hover:bg-paper-soft dark:border-line-darkUi dark:text-slate-200 dark:hover:bg-paper-darkSoft"
                >
                  {copied ? (
                    <>
                      <Check className="h-[13.5px] w-[13.5px] text-msc-okText dark:text-msc-okDarkText" aria-hidden="true" />
                      Скопировано
                    </>
                  ) : (
                    <>
                      <Copy className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
                      Копировать
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onReplaceSelection(paraphrase.rewritten)}
                  className="inline-flex items-center gap-[5px] rounded-[8px] bg-brand-600 px-[11px] py-[5px] text-[12.5px] font-semibold text-brand-onLight shadow-msc-cta hover:bg-brand-700 dark:bg-brand-400 dark:text-brand-ink dark:hover:bg-brand-300"
                >
                  <Check className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
                  Заменить
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
