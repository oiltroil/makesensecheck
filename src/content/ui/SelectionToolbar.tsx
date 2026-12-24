import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  SlidersHorizontal,
  Loader2,
  Check,
  Copy,
  X,
  AlertCircle,
} from 'lucide-react';
import type {
  ParaphraseResult,
  ParaphraseStyle,
  SynonymsResult,
} from '../../types';
import { PARAPHRASE_STYLES } from '../../core/constants';
import { computeWordDiff } from '../../core/wordDiff';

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
  const [paraphraseView, setParaphraseView] = useState<'diff' | 'clean'>('diff');
  const [copied, setCopied] = useState(false);
  const [expandedParaphraseMenu, setExpandedParaphraseMenu] = useState(false);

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
  const boxWidth = isExpanded ? 360 : 195;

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
    setParaphraseView('diff');
    setParaphrase(res);
  };

  const handleCopy = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked on insecure context
    }
  };

  return (
    <div
      style={positionStyle}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className="msc-animate-in pointer-events-auto fixed z-[2147483647] flex flex-col overflow-hidden rounded-[10px] border border-slate-300 bg-white text-[13.5px] leading-[1.45] text-slate-900 shadow-msc-card dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      {!isExpanded && selection.mode === 'word' && (
        <div className="flex items-center gap-[4px] p-[5px]">
          <button
            type="button"
            onClick={handleLoadSynonyms}
            className="inline-flex items-center gap-[6px] rounded-[7px] bg-[#6D28D9] px-[11px] py-[5px] text-[12.5px] font-semibold text-white transition-colors hover:bg-[#5B21B6]"
          >
            <BookOpen className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
            Синонимы
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Скрыть"
            className="rounded-[6px] p-[5px] text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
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
            className="inline-flex items-center gap-[6px] rounded-[7px] bg-brand-600 px-[11px] py-[5px] text-[12.5px] font-semibold text-white transition-colors hover:bg-brand-700 dark:bg-brand-400 dark:text-[#081715] dark:hover:bg-brand-300"
          >
            <SlidersHorizontal className="h-[13.5px] w-[13.5px]" aria-hidden="true" />
            Перефразировать
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Скрыть"
            className="rounded-[6px] p-[5px] text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-[14px] w-[14px]" aria-hidden="true" />
          </button>
        </div>
      )}

      {isExpanded && (
        <div className="overflow-y-auto p-[12px]">
          <div className="mb-[9px] flex items-center justify-between gap-[8px]">
            <span className="flex items-center gap-[6px] text-[13.5px] font-semibold text-slate-900 dark:text-white">
              {selection.mode === 'word' ? (
                <>
                  <BookOpen className="h-[14px] w-[14px] text-[#6D28D9] dark:text-violet-400" aria-hidden="true" />
                  Синонимы для «{selection.text.trim()}»
                </>
              ) : (
                <>
                  <SlidersHorizontal className="h-[14px] w-[14px] text-brand-600 dark:text-brand-400" aria-hidden="true" />
                  Перефразирование
                </>
              )}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Закрыть"
              className="rounded-[6px] p-[4px] text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-[14px] w-[14px]" aria-hidden="true" />
            </button>
          </div>

          {selection.mode === 'fragment' && (
            <div className="mb-[9px] flex flex-wrap gap-[5px]">
              {PARAPHRASE_STYLES.map((st) => {
                const isActive = paraphrase?.style === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    disabled={loading}
                    onClick={() => handleLoadParaphrase(st.id)}
                    className={`rounded-[6px] px-[9px] py-[4px] text-[12.5px] font-medium transition-colors ${
                      isActive
                        ? 'bg-brand-600 text-white dark:bg-brand-400 dark:text-[#081715]'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-brand-600 hover:bg-brand-50 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-brand-400'
                    }`}
                  >
                    {st.label}
                  </button>
                );
              })}
            </div>
          )}

          {loading && (
            <div className="flex items-center gap-[8px] rounded-[8px] bg-slate-100 px-[11px] py-[10px] text-[13px] text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Loader2 className="h-[15px] w-[15px] animate-spin text-brand-600 dark:text-brand-400" aria-hidden="true" />
              Подбираем варианты...
            </div>
          )}

          {error && !loading && (
            <div className="flex items-start gap-[8px] rounded-[8px] border border-red-200 bg-red-50 px-[10px] py-[9px] text-[12.5px] text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-200">
              <AlertCircle className="mt-[2px] h-[15px] w-[15px] shrink-0" aria-hidden="true" />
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
                  className="flex w-full items-center justify-between gap-[10px] rounded-[7px] px-[9px] py-[7px] text-left transition-colors hover:bg-violet-50 dark:hover:bg-violet-950/50"
                >
                  <span className="text-[13.5px] font-semibold text-slate-900 dark:text-white">
                    {syn.word}
                  </span>
                  <span className="truncate text-[12px] text-slate-600 dark:text-slate-400">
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
                  className="inline-flex rounded-[7px] border border-slate-200 bg-slate-100 p-[2px] dark:border-slate-700 dark:bg-slate-800"
                >
                  <button
                    type="button"
                    aria-pressed={paraphraseView === 'diff'}
                    onClick={() => setParaphraseView('diff')}
                    className={`rounded-[5px] px-[8px] py-[3px] text-[12px] font-semibold transition-colors ${
                      paraphraseView === 'diff'
                        ? 'bg-brand-600 text-white dark:bg-brand-400 dark:text-[#081715]'
                        : 'text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white'
                    }`}
                  >
                    Сравнение
                  </button>
                  <button
                    type="button"
                    aria-pressed={paraphraseView === 'clean'}
                    onClick={() => setParaphraseView('clean')}
                    className={`rounded-[5px] px-[8px] py-[3px] text-[12px] font-semibold transition-colors ${
                      paraphraseView === 'clean'
                        ? 'bg-brand-600 text-white dark:bg-brand-400 dark:text-[#081715]'
                        : 'text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white'
                    }`}
                  >
                    Готовый текст
                  </button>
                </div>
                {paraphraseView === 'diff' && (
                  <span className="text-[11.5px] text-slate-600 dark:text-slate-400">
                    было → стало
                  </span>
                )}
              </div>

              <div
                data-msc-paraphrase-view={paraphraseView}
                className="max-h-[180px] overflow-y-auto whitespace-pre-wrap break-words rounded-[8px] border border-brand-200 bg-brand-50/60 p-[10px] text-[13.5px] leading-[1.5] text-slate-900 dark:border-brand-800 dark:bg-brand-950/40 dark:text-slate-100"
              >
                {paraphraseView === 'diff'
                  ? diffChunks.map((chunk, idx) => {
                      if (chunk.type === 'remove') {
                        return (
                          <del
                            key={idx}
                            className="rounded-[3px] bg-red-100 px-[2px] text-red-800 line-through decoration-red-700 dark:bg-red-950 dark:text-red-300 dark:decoration-red-400"
                          >
                            {chunk.text}
                          </del>
                        );
                      }
                      if (chunk.type === 'add') {
                        return (
                          <ins
                            key={idx}
                            className="rounded-[3px] bg-green-100 px-[2px] font-medium text-green-800 underline decoration-green-700/70 underline-offset-2 dark:bg-green-950 dark:text-green-300 dark:decoration-green-400/70"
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
                <p className="text-[12px] text-slate-600 dark:text-slate-400">
                  {paraphrase.notes}
                </p>
              )}
              <div className="flex items-center justify-end gap-[7px]">
                <button
                  type="button"
                  onClick={() => handleCopy(paraphrase.rewritten)}
                  className="inline-flex items-center gap-[5px] rounded-[6px] border border-slate-300 px-[9px] py-[5px] text-[12.5px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copied ? (
                    <>
                      <Check className="h-[13.5px] w-[13.5px] text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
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
                  className="inline-flex items-center gap-[5px] rounded-[6px] bg-brand-600 px-[11px] py-[5px] text-[12.5px] font-semibold text-white hover:bg-brand-700 dark:bg-brand-400 dark:text-[#081715] dark:hover:bg-brand-300"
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
