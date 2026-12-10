import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCheck,
  X,
  ArrowRight,
  EyeOff,
  BookPlus,
  RotateCw,
  Sparkles,
  Undo2,
  Gauge,
  ListTree,
  Wand2,
  Loader2,
  Copy,
  Check,
  AlertCircle,
  BookOpen,
  Volume2,
  Square,
  Feather,
  Type,
} from 'lucide-react';
import type {
  DetectedTone,
  IssueCategory,
  ParaphraseResult,
  StructureAnalysisResult,
  StructureHint,
  TextIssue,
  TextTone,
} from '../../types';
import { CATEGORY_META, TONE_LABELS } from '../../core/constants';
import { detectHarshToneOffline } from '../../core/editorialRules';
import { getRuleCardForIssue } from '../../core/ruleHandbook';
import { computeTextStatistics } from '../../core/textStats';
import { applyRussianTypograf } from '../../core/typographyRules';
import { BrandLogo } from '../../shared/BrandLogo';
import { isRussianSpeechSupported, speakRussianText, stopRussianSpeech } from '../../shared/speech';

interface IssuesDrawerProps {
  fieldRect: DOMRect;
  fieldText: string;
  issues: TextIssue[];
  effectiveTone: TextTone;
  detectedTone?: DetectedTone;
  structureHint?: StructureHint;
  canUndo: boolean;
  isCheckingDeep: boolean;
  onApplyOne: (issue: TextIssue, replacement: string) => void;
  onFixAll: (category?: IssueCategory) => void;
  onUndo: () => void;
  onIgnore: (issue: TextIssue) => void;
  onAddToDictionary: (word: string, issue: TextIssue) => void;
  onFocusIssue: (issue: TextIssue) => void;
  onRecheck: () => void;
  onAnalyzeStructure: () => Promise<StructureAnalysisResult>;
  onHumanizeFullText: () => Promise<ParaphraseResult>;
  onSoftenFullText?: () => Promise<ParaphraseResult>;
  enableAutoDash?: boolean;
  onReplaceFullText: (newText: string, toastMessage: string) => void;
  onClose: () => void;
}

export const IssuesDrawer: React.FC<IssuesDrawerProps> = ({
  fieldRect,
  fieldText,
  issues,
  effectiveTone,
  detectedTone,
  structureHint,
  canUndo,
  isCheckingDeep,
  onApplyOne,
  onFixAll,
  onUndo,
  onIgnore,
  onAddToDictionary,
  onFocusIssue,
  onRecheck,
  onAnalyzeStructure,
  onHumanizeFullText,
  onSoftenFullText,
  enableAutoDash = true,
  onReplaceFullText,
  onClose,
}) => {
  const [filter, setFilter] = useState<IssueCategory | 'all'>('all');
  const [wholeMode, setWholeMode] = useState<'none' | 'structure' | 'humanize' | 'soften'>('none');
  const [wholeLoading, setWholeLoading] = useState(false);
  const [wholeError, setWholeError] = useState<string | null>(null);
  const [structureResult, setStructureResult] = useState<StructureAnalysisResult | null>(null);
  const [humanizeResult, setHumanizeResult] = useState<ParaphraseResult | null>(null);
  const [copiedWhole, setCopiedWhole] = useState(false);
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  useEffect(() => {
    return () => {
      stopRussianSpeech();
    };
  }, []);

  const handleToggleSpeech = () => {
    if (isSpeaking) {
      stopRussianSpeech();
      setIsSpeaking(false);
      return;
    }
    const ok = speakRussianText(fieldText, () => setIsSpeaking(false));
    if (ok) setIsSpeaking(true);
  };

  const handleRunStructure = async () => {
    setWholeMode('structure');
    setWholeLoading(true);
    setWholeError(null);
    setStructureResult(null);
    const res = await onAnalyzeStructure();
    setWholeLoading(false);
    if (res.error || !res.restructured.trim()) {
      setWholeError(res.error ?? 'Не удалось разобрать структуру текста.');
      return;
    }
    setStructureResult(res);
  };

  const handleRunHumanizeAll = async () => {
    setWholeMode('humanize');
    setWholeLoading(true);
    setWholeError(null);
    setHumanizeResult(null);
    const res = await onHumanizeFullText();
    setWholeLoading(false);
    if (res.error || !res.rewritten.trim()) {
      setWholeError(res.error ?? 'Не удалось переписать текст.');
      return;
    }
    setHumanizeResult(res);
  };

  const handleRunSoftenAll = async () => {
    if (!onSoftenFullText) return;
    setWholeMode('soften');
    setWholeLoading(true);
    setWholeError(null);
    setHumanizeResult(null);
    const res = await onSoftenFullText();
    setWholeLoading(false);
    if (res.error || !res.rewritten.trim()) {
      setWholeError(res.error ?? 'Не удалось смягчить тон текста.');
      return;
    }
    setHumanizeResult(res);
  };

  const handleRunTypograf = () => {
    const formatted = applyRussianTypograf(fieldText, { enableAutoDash, addNbsp: true });
    if (formatted !== fieldText) {
      onReplaceFullText(formatted, 'Применена русская типографика (ёлочки, тире, неразрывные пробелы).');
    }
  };

  const harshTone = useMemo(() => detectHarshToneOffline(fieldText), [fieldText]);
  const showSoftenBanner =
    Boolean(onSoftenFullText) && (detectedTone?.sentiment === 'caution' || harshTone.detected);

  const handleCopyWhole = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWhole(true);
      setTimeout(() => setCopiedWhole(false), 1500);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const counts = useMemo(() => {
    const map: Record<IssueCategory, number> = {
      spelling: 0,
      punctuation: 0,
      logic: 0,
      style: 0,
    };
    for (const iss of issues) {
      map[iss.category]++;
    }
    return map;
  }, [issues]);

  const filteredIssues = useMemo(
    () => (filter === 'all' ? issues : issues.filter((i) => i.category === filter)),
    [issues, filter]
  );

  const fixableCount = useMemo(
    () => filteredIssues.filter((i) => i.replacements.length > 0).length,
    [filteredIssues]
  );

  const spellingFixableCount = useMemo(
    () => issues.filter((i) => i.category === 'spelling' && i.replacements.length > 0).length,
    [issues]
  );

  const stats = useMemo(
    () => computeTextStatistics(fieldText, issues),
    [fieldText, issues]
  );

  // Position cleanly right above or below the badge with zero empty gap
  const viewportW = document.documentElement.clientWidth || window.innerWidth;
  const panelWidth = Math.min(420, Math.max(260, viewportW - 20));
  const maxPanelHeight = Math.min(500, window.innerHeight - 72);
  const badgeTop = Math.max(6, Math.min(window.innerHeight - 44, fieldRect.top + 6));
  const right = Math.max(10, viewportW - fieldRect.right + 10);
  const clampedRight = Math.min(right, Math.max(10, viewportW - panelWidth - 10));

  const spaceAbove = Math.max(0, badgeTop - 12);
  const spaceBelow = Math.max(0, window.innerHeight - (badgeTop + 42) - 12);
  // Open upward by default unless the badge sits right near the top edge of the viewport
  const openAbove = spaceAbove >= 220 || spaceAbove >= spaceBelow;

  const positionStyle: React.CSSProperties = openAbove
    ? {
        bottom: `${Math.max(10, window.innerHeight - badgeTop + 8)}px`,
        right: `${clampedRight}px`,
        width: `${panelWidth}px`,
        maxHeight: `${Math.max(180, Math.min(maxPanelHeight, spaceAbove - 8))}px`,
      }
    : {
        top: `${Math.min(window.innerHeight - 160, badgeTop + 42)}px`,
        right: `${clampedRight}px`,
        width: `${panelWidth}px`,
        maxHeight: `${Math.max(180, Math.min(maxPanelHeight, spaceBelow - 8))}px`,
      };

  const tonePillClass =
    detectedTone?.sentiment === 'caution'
      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
      : detectedTone?.sentiment === 'positive'
        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
        : detectedTone?.sentiment === 'formal'
          ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';

  return (
    <div
      style={positionStyle}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className="msc-animate-in pointer-events-auto fixed z-[2147483647] flex flex-col overflow-hidden rounded-[10px] border border-slate-300 bg-white text-[14px] leading-[1.45] text-slate-900 shadow-msc-card dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-[8px] border-b border-slate-200/80 px-[16px] py-[12px] dark:border-slate-800">
        <div className="flex items-center gap-[10px] min-w-0">
          <BrandLogo
            size={26}
            mood={
              isCheckingDeep || wholeLoading
                ? 'thinking'
                : issues.length > 0
                  ? 'alert'
                  : 'happy'
            }
            className="shrink-0"
          />
          <div className="flex items-center gap-[8px] min-w-0">
            <span className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">
              MakeSenseCheck
            </span>
            <span
              title={
                detectedTone
                  ? `Определённый тон: ${detectedTone.label} (целевой: ${TONE_LABELS[effectiveTone].label})`
                  : `Целевой тон: ${TONE_LABELS[effectiveTone].label}`
              }
              className={`truncate rounded-full px-[8px] py-[2px] text-[12px] font-medium ${tonePillClass}`}
            >
              {detectedTone ? detectedTone.label : TONE_LABELS[effectiveTone].label}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-[4px] shrink-0">
          {canUndo && (
            <button
              type="button"
              onClick={onUndo}
              title="Отменить последнюю замену MakeSenseCheck"
              className="inline-flex items-center gap-[4px] rounded-[8px] px-[8px] py-[5px] text-[12.5px] font-semibold text-blue-600 transition-colors hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50"
            >
              <Undo2 className="h-[14px] w-[14px]" />
              Отменить
            </button>
          )}
          {isRussianSpeechSupported() && fieldText.trim().length >= 3 && (
            <button
              type="button"
              onClick={handleToggleSpeech}
              title={isSpeaking ? 'Остановить озвучивание' : 'Послушать, как звучит текст'}
              className={`rounded-[8px] p-[6px] transition-colors ${
                isSpeaking
                  ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-blue-600 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-blue-400'
              }`}
            >
              {isSpeaking ? (
                <Square className="h-[15px] w-[15px]" />
              ) : (
                <Volume2 className="h-[16px] w-[16px]" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onRecheck}
            disabled={isCheckingDeep}
            title="Перепроверить нейросетью (Alt+Shift+R)"
            className="rounded-[8px] p-[6px] text-slate-500 transition-colors hover:bg-slate-100 hover:text-blue-600 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-blue-400"
          >
            <RotateCw className={`h-[16px] w-[16px] ${isCheckingDeep ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть панель"
            className="rounded-[8px] p-[6px] text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-[16px] w-[16px]" />
          </button>
        </div>
      </div>

      {/* Optional tone mismatch / Anti-Toxic soften banner */}
      {(detectedTone?.tip || showSoftenBanner) && (
        <div className="flex items-center justify-between gap-[8px] border-b border-amber-200/70 bg-amber-50/90 px-[14px] py-[7px] text-[12.5px] text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
          <span className="leading-[1.35]">
            {detectedTone?.tip
              ? `Тон «${detectedTone.label}»: ${detectedTone.tip}`
              : harshTone.reason}
          </span>
          {showSoftenBanner && (
            <button
              type="button"
              disabled={wholeLoading}
              onClick={handleRunSoftenAll}
              className="inline-flex shrink-0 items-center gap-[4px] rounded-[8px] bg-amber-600 px-[9px] py-[4px] text-[12px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              <Feather className="h-[12.5px] w-[12.5px]" />
              Смягчить тон
            </button>
          )}
        </div>
      )}

      {/* Optional macro-structure flow hint from deep check */}
      {structureHint && !structureHint.ok && structureHint.summary && wholeMode !== 'structure' && (
        <div className="flex items-center justify-between gap-[8px] border-b border-blue-200/70 bg-blue-50/90 px-[14px] py-[8px] text-[12.5px] text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-200">
          <span className="leading-[1.35]">
            <strong>Логика текста:</strong> {structureHint.summary}
          </span>
          <button
            type="button"
            disabled={wholeLoading}
            onClick={handleRunStructure}
            className="shrink-0 rounded-[8px] bg-blue-600 px-[9px] py-[4px] text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            Выстроить
          </button>
        </div>
      )}

      {/* Whole-text tools: Macro-structure, Full-text Humanizer & 0ms Typograf */}
      {stats.words >= 4 && (
        <div className="flex items-center gap-[6px] border-b border-slate-200/70 bg-slate-50/70 px-[14px] py-[8px] dark:border-slate-800 dark:bg-slate-800/40">
          {stats.words >= 8 && (
            <button
              type="button"
              disabled={wholeLoading}
              onClick={handleRunStructure}
              title="Проверить порядок мыслей, связность абзацев и пересобрать логику всего текста"
              className={`inline-flex flex-1 items-center justify-center gap-[5px] rounded-[9px] border px-[8px] py-[6px] text-[12px] font-semibold transition-colors disabled:opacity-50 ${
                wholeMode === 'structure'
                  ? 'border-blue-500 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500'
              }`}
            >
              <ListTree className="h-[13.5px] w-[13.5px]" />
              Структура
            </button>
          )}
          <button
            type="button"
            disabled={wholeLoading}
            onClick={handleRunHumanizeAll}
            title="Убрать ИИ-шаблоны и канцелярит во всём тексте сразу (с отменой в 1 клик)"
            className={`inline-flex flex-1 items-center justify-center gap-[5px] rounded-[9px] border px-[8px] py-[6px] text-[12px] font-semibold transition-colors disabled:opacity-50 ${
              wholeMode === 'humanize'
                ? 'border-violet-500 bg-violet-600 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:border-violet-400 hover:text-violet-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-violet-500'
            }`}
          >
            <Wand2 className="h-[13.5px] w-[13.5px]" />
            Очеловечить
          </button>
          <button
            type="button"
            onClick={handleRunTypograf}
            title="Русский Типограф (0 мс): кавычки-«ёлочки», тире, неразрывные пробелы и спецзнаки"
            className="inline-flex items-center justify-center gap-[5px] rounded-[9px] border border-slate-200 bg-white px-[9px] py-[6px] text-[12px] font-semibold text-slate-700 transition-colors hover:border-emerald-500 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-emerald-400 dark:hover:text-emerald-300"
          >
            <Type className="h-[13.5px] w-[13.5px]" />
            Типограф
          </button>
        </div>
      )}

      {/* Whole-text analysis / preview panel */}
      {wholeMode !== 'none' && (
        <div className="border-b border-slate-200/80 bg-white px-[14px] py-[12px] dark:border-slate-800 dark:bg-slate-900/95">
          <div className="mb-[8px] flex items-center justify-between gap-[8px]">
            <span className="flex items-center gap-[6px] text-[13px] font-bold text-slate-900 dark:text-white">
              {wholeMode === 'structure' ? (
                <>
                  <ListTree className="h-[15px] w-[15px] text-blue-500" />
                  Структура и связность
                  {structureResult && (
                    <span
                      className={`rounded-full px-[7px] py-[1px] text-[11.5px] font-semibold ${
                        structureResult.flowScore >= 8
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : structureResult.flowScore >= 5
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                      }`}
                    >
                      {structureResult.flowScore}/10
                    </span>
                  )}
                </>
              ) : wholeMode === 'soften' ? (
                <>
                  <Feather className="h-[15px] w-[15px] text-amber-500" />
                  Смягчённый тон (Анти-токсик)
                </>
              ) : (
                <>
                  <Wand2 className="h-[15px] w-[15px] text-violet-500" />
                  Очеловечить весь текст
                </>
              )}
            </span>
            <button
              type="button"
              onClick={() => {
                setWholeMode('none');
                setWholeError(null);
              }}
              className="rounded-[6px] px-[6px] py-[2px] text-[12px] font-medium text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              Скрыть
            </button>
          </div>

          {wholeLoading && (
            <div className="flex items-center gap-[8px] rounded-[10px] bg-slate-100 px-[12px] py-[10px] text-[13px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <Loader2 className="h-[15px] w-[15px] animate-spin text-blue-500" />
              {wholeMode === 'structure'
                ? 'Анализируем логику и порядок мыслей...'
                : 'Переписываем текст в живом стиле...'}
            </div>
          )}

          {wholeError && !wholeLoading && (
            <div className="flex items-start gap-[8px] rounded-[10px] border border-red-200 bg-red-50 px-[10px] py-[8px] text-[12.5px] text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
              <AlertCircle className="mt-[2px] h-[14px] w-[14px] shrink-0" />
              <span>{wholeError}</span>
            </div>
          )}

          {wholeMode === 'structure' && structureResult && !wholeLoading && (
            <div className="space-y-[8px]">
              <p className="text-[12.5px] leading-[1.4] text-slate-600 dark:text-slate-300">
                {structureResult.summary}
              </p>

              {structureResult.problems.length > 0 && (
                <ul className="space-y-[4px] rounded-[10px] border border-slate-200/80 bg-slate-50 px-[10px] py-[8px] text-[12px] leading-[1.4] text-slate-700 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200">
                  {structureResult.problems.map((p, idx) => (
                    <li key={idx}>
                      <span className="font-semibold text-blue-700 dark:text-blue-300">
                        {idx + 1}. {p.problem}
                      </span>
                      {p.advice ? `: ${p.advice}` : ''}
                    </li>
                  ))}
                </ul>
              )}

              <div className="max-h-[140px] overflow-y-auto whitespace-pre-wrap rounded-[10px] border border-blue-200/80 bg-blue-50/50 p-[10px] text-[13px] leading-[1.45] text-slate-800 dark:border-blue-800/60 dark:bg-blue-950/30 dark:text-slate-100">
                {structureResult.restructured}
              </div>

              <div className="flex items-center justify-end gap-[6px]">
                <button
                  type="button"
                  onClick={() => handleCopyWhole(structureResult.restructured)}
                  className="inline-flex items-center gap-[5px] rounded-[8px] border border-slate-200 px-[10px] py-[5px] text-[12.5px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copiedWhole ? (
                    <>
                      <Check className="h-[13px] w-[13px] text-emerald-500" />
                      Скопировано
                    </>
                  ) : (
                    <>
                      <Copy className="h-[13px] w-[13px]" />
                      Копировать
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onReplaceFullText(
                      structureResult.restructured,
                      'Логическая структура текста обновлена.'
                    );
                    setWholeMode('none');
                  }}
                  className="inline-flex items-center gap-[5px] rounded-[8px] bg-blue-600 px-[12px] py-[5px] text-[12.5px] font-semibold text-white hover:bg-blue-700"
                >
                  <Check className="h-[13px] w-[13px]" />
                  Применить структуру
                </button>
              </div>
            </div>
          )}

          {(wholeMode === 'humanize' || wholeMode === 'soften') && humanizeResult && !wholeLoading && (
            <div className="space-y-[8px]">
              {humanizeResult.notes && (
                <p className="text-[12.5px] leading-[1.4] text-slate-600 dark:text-slate-300">
                  {humanizeResult.notes}
                </p>
              )}

              <div className="max-h-[150px] overflow-y-auto whitespace-pre-wrap rounded-[10px] border border-violet-200/80 bg-violet-50/50 p-[10px] text-[13px] leading-[1.45] text-slate-800 dark:border-violet-800/60 dark:bg-violet-950/30 dark:text-slate-100">
                {humanizeResult.rewritten}
              </div>

              <div className="flex items-center justify-end gap-[6px]">
                <button
                  type="button"
                  onClick={() => handleCopyWhole(humanizeResult.rewritten)}
                  className="inline-flex items-center gap-[5px] rounded-[8px] border border-slate-200 px-[10px] py-[5px] text-[12.5px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copiedWhole ? (
                    <>
                      <Check className="h-[13px] w-[13px] text-emerald-500" />
                      Скопировано
                    </>
                  ) : (
                    <>
                      <Copy className="h-[13px] w-[13px]" />
                      Копировать
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onReplaceFullText(
                      humanizeResult.rewritten,
                      'Текст переписан в живом стиле (Humanizer).'
                    );
                    setWholeMode('none');
                  }}
                  className="inline-flex items-center gap-[5px] rounded-[8px] bg-violet-600 px-[12px] py-[5px] text-[12.5px] font-semibold text-white hover:bg-violet-700"
                >
                  <Check className="h-[13px] w-[13px]" />
                  Применить
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Category Filter Pills */}
      {issues.length > 0 && (
        <div className="flex flex-wrap items-center gap-[6px] border-b border-slate-200/70 px-[14px] py-[10px] dark:border-slate-800">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`rounded-[8px] px-[10px] py-[5px] text-[12.5px] font-semibold transition-colors ${
              filter === 'all'
                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            Все ({issues.length})
          </button>
          {(['spelling', 'punctuation', 'logic', 'style'] as IssueCategory[]).map((cat) => {
            if (counts[cat] === 0) return null;
            const meta = CATEGORY_META[cat];
            const active = filter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setFilter(cat)}
                className={`inline-flex items-center gap-[6px] rounded-[8px] px-[10px] py-[5px] text-[12.5px] font-semibold transition-colors ${
                  active
                    ? 'text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
                style={active ? { backgroundColor: meta.color } : undefined}
              >
                <span
                  className="h-[8px] w-[8px] rounded-full"
                  style={{ backgroundColor: active ? '#FFFFFF' : meta.color }}
                />
                {meta.shortLabel} ({counts[cat]})
              </button>
            );
          })}
        </div>
      )}

      {/* Bulk Fix Actions */}
      {fixableCount > 0 && (
        <div className="flex items-center gap-[8px] border-b border-slate-200/70 bg-slate-50/80 px-[14px] py-[10px] dark:border-slate-800 dark:bg-slate-800/50">
          <button
            type="button"
            onClick={() => onFixAll(filter === 'all' ? undefined : filter)}
            className="inline-flex flex-1 items-center justify-center gap-[6px] rounded-[10px] bg-blue-600 px-[14px] py-[8px] text-[13.5px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 active:scale-[0.99]"
          >
            <CheckCheck className="h-[16px] w-[16px]" />
            {filter === 'all'
              ? `Исправить всё (${fixableCount})`
              : `Исправить выбранные (${fixableCount})`}
          </button>

          {filter === 'all' &&
            spellingFixableCount > 0 &&
            spellingFixableCount < fixableCount && (
              <button
                type="button"
                onClick={() => onFixAll('spelling')}
                className="inline-flex items-center gap-[5px] rounded-[10px] border border-red-300/70 bg-red-50 px-[10px] py-[8px] text-[12.5px] font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
              >
                Орфографию ({spellingFixableCount})
              </button>
            )}
        </div>
      )}

      {/* Issues List */}
      <div className="flex-1 space-y-[10px] overflow-y-auto p-[14px]">
        {filteredIssues.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-[8px] py-[20px] text-center">
            <BrandLogo size={62} variant="mascot" mood="happy" />
            <div className="text-[14px] font-semibold text-slate-800 dark:text-slate-100">
              Текст чист, можно отправлять.
            </div>
            <button
              type="button"
              onClick={onRecheck}
              className="mt-[4px] inline-flex items-center gap-[6px] rounded-[8px] bg-slate-100 px-[14px] py-[7px] text-[13px] font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Sparkles className="h-[14px] w-[14px] text-blue-600 dark:text-blue-400" />
              Запустить глубокую проверку
            </button>
          </div>
        ) : (
          filteredIssues.map((issue) => {
            const meta = CATEGORY_META[issue.category];
            const isSingleWord = /^[А-Яа-яЁё-]+$/.test(issue.originalFragment.trim());
            const ruleCard = getRuleCardForIssue(issue);
            const isRuleOpen = expandedRuleId === issue.id;
            return (
              <article
                key={issue.id}
                className="rounded-[8px] border border-slate-200 bg-white p-[12px] transition-colors hover:border-blue-600 dark:border-slate-700 dark:bg-slate-800/80 dark:hover:border-blue-400"
              >
                <div className="mb-[6px] flex items-center justify-between gap-[8px]">
                  <button
                    type="button"
                    onClick={() => onFocusIssue(issue)}
                    className="flex items-center gap-[7px] min-w-0 rounded-[4px] text-left hover:text-blue-600 dark:hover:text-blue-400"
                  >
                    <span
                      className="h-[9px] w-[9px] shrink-0 rounded-full"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span className="truncate text-[13px] font-semibold text-slate-800 dark:text-slate-100">
                      {meta.shortLabel}
                    </span>
                  </button>
                  <div className="flex items-center gap-[4px] shrink-0">
                    {issue.category === 'spelling' && isSingleWord && (
                      <button
                        type="button"
                        title="В личный словарь"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToDictionary(issue.originalFragment.trim(), issue);
                        }}
                        className="rounded-[6px] p-[5px] text-slate-400 hover:bg-slate-100 hover:text-blue-600 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        <BookPlus className="h-[15px] w-[15px]" />
                      </button>
                    )}
                    <button
                      type="button"
                      title="Игнорировать"
                      onClick={(e) => {
                        e.stopPropagation();
                        onIgnore(issue);
                      }}
                      className="rounded-[6px] p-[5px] text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-300 dark:hover:bg-slate-700"
                    >
                      <EyeOff className="h-[15px] w-[15px]" />
                    </button>
                  </div>
                </div>

                <div className="mb-[8px] flex flex-wrap items-center gap-[6px] text-[14px]">
                  <span className="rounded-[6px] bg-red-50 px-[8px] py-[2px] font-medium text-slate-700 line-through decoration-red-400 decoration-2 dark:bg-red-950/50 dark:text-slate-200">
                    {issue.originalFragment}
                  </span>
                  {issue.replacements[0] && (
                    <>
                      <ArrowRight className="h-[14px] w-[14px] shrink-0 text-slate-400" />
                      <span className="rounded-[6px] bg-emerald-50 px-[8px] py-[2px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        {issue.replacements[0]}
                      </span>
                    </>
                  )}
                </div>

                <p className="mb-[8px] text-[13.5px] leading-[1.45] text-slate-600 dark:text-slate-300">
                  {issue.explanation}
                </p>

                {ruleCard && (
                  <div className="mb-[8px]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedRuleId(isRuleOpen ? null : issue.id);
                      }}
                      className="inline-flex items-center gap-[4px] rounded-[6px] bg-slate-100 px-[7px] py-[2px] text-[11.5px] font-semibold text-slate-600 transition-colors hover:bg-blue-50 hover:text-blue-700 dark:bg-slate-700/80 dark:text-slate-300 dark:hover:text-blue-300"
                    >
                      <BookOpen className="h-[11.5px] w-[11.5px]" />
                      {isRuleOpen ? 'Скрыть правило' : 'Почему?'}
                    </button>
                    {isRuleOpen && (
                      <div className="mt-[6px] space-y-[4px] rounded-[8px] border border-slate-200 bg-slate-50 px-[9px] py-[7px] text-[12px] leading-[1.4] text-slate-700 dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-200">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {ruleCard.title}
                        </div>
                        <p>{ruleCard.rule}</p>
                        <p className="text-emerald-700 dark:text-emerald-300">
                          <span className="font-semibold">Пример:</span> {ruleCard.exampleGood}
                        </p>
                        {ruleCard.pitfall && (
                          <p className="text-amber-700 dark:text-amber-300">
                            <span className="font-semibold">Не путать:</span> {ruleCard.pitfall}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {issue.replacements.length > 0 && (
                  <div className="flex flex-wrap gap-[6px]">
                    {issue.replacements.map((rep, idx) => (
                      <button
                        key={`${rep}-${idx}`}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onApplyOne(issue, rep);
                        }}
                        className={
                          idx === 0
                            ? 'rounded-[6px] bg-blue-600 px-[11px] py-[5px] text-[13px] font-semibold text-white hover:bg-blue-700'
                            : 'rounded-[6px] border border-slate-300 bg-slate-50 px-[11px] py-[5px] text-[13px] font-medium text-slate-700 hover:border-blue-600 dark:border-slate-600 dark:bg-slate-700/70 dark:text-slate-100'
                        }
                      >
                        {rep}
                      </button>
                    ))}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>

      {/* Compact Text Statistics + Clarity Score */}
      {stats.words > 0 && (
        <div className="flex items-center justify-between border-t border-slate-200/70 bg-slate-50/70 px-[14px] py-[7px] text-[12px] text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
          <span>
            {stats.words} сл. · {stats.chars} зн. · {stats.readingTimeLabel}
          </span>
          <span
            title="Индекс чистоты текста (от 0 до 10)"
            className={`inline-flex items-center gap-[4px] font-semibold ${
              stats.clarityTone === 'excellent'
                ? 'text-emerald-600 dark:text-emerald-400'
                : stats.clarityTone === 'good'
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            <Gauge className="h-[13px] w-[13px]" />
            Чистота {stats.clarityScore.toFixed(1)}/10
          </span>
        </div>
      )}

      {/* Footer hint */}
      <div className="flex items-center justify-between border-t border-slate-200/70 px-[14px] py-[7px] text-[12px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <span>Alt+←/→ навигация · Alt+↵ принять</span>
        <span>Alt+Shift+R проверить</span>
      </div>
    </div>
  );
};
