import React, { useState } from 'react';
import {
  Sparkles,
  Wand2,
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
  const [copied, setCopied] = useState(false);
  const [expandedParaphraseMenu, setExpandedParaphraseMenu] = useState(false);

  const isExpanded =
    synonyms !== null ||
    paraphrase !== null ||
    loading ||
    error !== null ||
    expandedParaphraseMenu;
  const boxWidth = isExpanded ? 380 : 195;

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
      className="msc-animate-in pointer-events-auto fixed z-[2147483647] flex flex-col overflow-hidden rounded-[16px] border border-slate-200 bg-white/95 text-[14px] leading-[1.45] text-slate-900 shadow-msc-card backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100"
    >
      {/* Compact trigger bar when not expanded */}
      {!isExpanded && selection.mode === 'word' && (
        <div className="flex items-center gap-[4px] p-[5px]">
          <button
            type="button"
            onClick={handleLoadSynonyms}
            className="inline-flex items-center gap-[6px] rounded-[12px] bg-violet-600 px-[12px] py-[6px] text-[13px] font-semibold text-white transition-colors hover:bg-violet-700"
          >
            <Sparkles className="h-[14px] w-[14px]" />
            Синонимы
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Скрыть"
            className="rounded-[8px] p-[5px] text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
          >
            <X className="h-[14px] w-[14px]" />
          </button>
        </div>
      )}

      {!isExpanded && selection.mode === 'fragment' && (
        <div className="flex items-center gap-[4px] p-[5px]">
          <button
            type="button"
            onClick={() => setExpandedParaphraseMenu(true)}
            className="inline-flex items-center gap-[6px] rounded-[12px] bg-blue-600 px-[12px] py-[6px] text-[13px] font-semibold text-white transition-colors hover:bg-blue-700"
          >
            <Wand2 className="h-[14px] w-[14px]" />
            Перефразировать
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Скрыть"
            className="rounded-[8px] p-[5px] text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
          >
            <X className="h-[14px] w-[14px]" />
          </button>
        </div>
      )}

      {/* Expanded panel */}
      {isExpanded && (
        <div className="overflow-y-auto p-[14px]">
          <div className="mb-[10px] flex items-center justify-between gap-[8px]">
            <span className="flex items-center gap-[6px] text-[14px] font-semibold text-slate-900 dark:text-white">
              {selection.mode === 'word' ? (
                <>
                  <Sparkles className="h-[15px] w-[15px] text-violet-500" />
                  Синонимы для «{selection.text.trim()}»
                </>
              ) : (
                <>
                  <Wand2 className="h-[15px] w-[15px] text-blue-500" />
                  Перефразирование фрагмента
                </>
              )}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-[8px] p-[4px] text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
            >
              <X className="h-[15px] w-[15px]" />
            </button>
          </div>

          {/* Paraphrase style selector */}
          {selection.mode === 'fragment' && (
            <div className="mb-[10px] flex flex-wrap gap-[6px]">
              {PARAPHRASE_STYLES.map((st) => {
                const isActive = paraphrase?.style === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    disabled={loading}
                    onClick={() => handleLoadParaphrase(st.id)}
                    className={`rounded-[8px] px-[10px] py-[5px] text-[13px] font-medium transition-colors ${
                      isActive
                        ? 'bg-blue-600 text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500'
                    }`}
                  >
                    {st.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Loading state */}
          {loading && (
            <div className="flex items-center gap-[8px] rounded-[10px] bg-slate-100 px-[12px] py-[12px] text-[13.5px] text-slate-600 dark:bg-slate-800/80 dark:text-slate-200">
              <Loader2 className="h-[16px] w-[16px] animate-spin text-blue-500" />
              Подбираем варианты...
            </div>
          )}

          {/* Error state */}
          {error && !loading && (
            <div className="flex items-start gap-[8px] rounded-[10px] border border-red-200 bg-red-50 px-[12px] py-[10px] text-[13px] text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
              <AlertCircle className="mt-[2px] h-[16px] w-[16px] shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Synonyms list */}
          {synonyms && !loading && (
            <div className="space-y-[4px]">
              {synonyms.map((syn, idx) => (
                <button
                  key={`${syn.word}-${idx}`}
                  type="button"
                  onClick={() => onReplaceSelection(syn.word)}
                  className="flex w-full items-center justify-between gap-[10px] rounded-[10px] px-[10px] py-[8px] text-left transition-colors hover:bg-violet-50 dark:hover:bg-violet-950/40"
                >
                  <span className="text-[14px] font-semibold text-slate-900 dark:text-white">
                    {syn.word}
                  </span>
                  <span className="truncate text-[12.5px] text-slate-500 dark:text-slate-400">
                    {syn.nuance}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Paraphrase result */}
          {paraphrase && !loading && (
            <div className="space-y-[10px]">
              <div className="max-h-[180px] overflow-y-auto rounded-[10px] border border-blue-200/80 bg-blue-50/50 p-[10px] text-[14px] leading-[1.45] text-slate-800 dark:border-blue-800/60 dark:bg-blue-950/30 dark:text-slate-100">
                {paraphrase.rewritten}
              </div>
              {paraphrase.notes && (
                <p className="text-[12.5px] text-slate-500 dark:text-slate-400">
                  {paraphrase.notes}
                </p>
              )}
              <div className="flex items-center justify-end gap-[8px]">
                <button
                  type="button"
                  onClick={() => handleCopy(paraphrase.rewritten)}
                  className="inline-flex items-center gap-[5px] rounded-[8px] border border-slate-200 px-[10px] py-[6px] text-[13px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copied ? (
                    <>
                      <Check className="h-[14px] w-[14px] text-emerald-500" />
                      Скопировано
                    </>
                  ) : (
                    <>
                      <Copy className="h-[14px] w-[14px]" />
                      Копировать
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onReplaceSelection(paraphrase.rewritten)}
                  className="inline-flex items-center gap-[5px] rounded-[8px] bg-blue-600 px-[12px] py-[6px] text-[13px] font-semibold text-white hover:bg-blue-700"
                >
                  <Check className="h-[14px] w-[14px]" />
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
