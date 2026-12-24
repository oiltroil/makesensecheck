import React, { useState } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';
import type { IssueCategory, MscSettings, TautologyMode, TextTone } from '../../types';
import { CATEGORY_META, TONE_LABELS } from '../../core/constants';

interface CheckingSettingsSectionProps {
  settings: MscSettings;
  onPersist: (next: MscSettings) => void | Promise<void>;
  onPersistDebounced?: (next: MscSettings) => void;
  onClearCache: () => void | Promise<void>;
  cacheCleared: boolean;
  onOpenProviders?: () => void;
}

export const CheckingSettingsSection: React.FC<CheckingSettingsSectionProps> = ({
  settings,
  onPersist,
  onPersistDebounced,
  onClearCache,
  cacheCleared,
  onOpenProviders,
}) => {
  const [editorialOpen, setEditorialOpen] = useState(false);

  const toggleCategory = (cat: IssueCategory) => {
    void onPersist({
      ...settings,
      categories: {
        ...settings.categories,
        [cat]: !settings.categories[cat],
      },
    });
  };

  const activeEditorialCount = [
    settings.enableGlavredFilter,
    settings.enableHumanizerFilter,
    settings.tautologyMode !== 'off',
    Boolean(settings.enableFillerWords),
    Boolean(settings.enableEuphonyCheck),
    Boolean(settings.enableConsistencyCheck),
    settings.enableLongSentenceHint,
    Boolean(settings.enableAutoDash),
    Boolean(settings.enableTypographyQuotes),
    Boolean(settings.enableSelectionToolbar),
    Boolean(settings.customStyleGuide?.trim()),
  ].filter(Boolean).length;

  const saveDebounced = onPersistDebounced ?? onPersist;

  return (
    <div className="space-y-5">
      {/* BLOCK 1: CORE RULES */}
      <section className="msc-surface space-y-4 rounded-[12px] p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Основные правила
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Тон текста, запуск ИИ и какие типы замечаний показывать.
          </p>
        </div>

        {/* Mode + Tone */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="msc-check-mode"
              className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              Запуск проверки ИИ
            </label>
            <select
              id="msc-check-mode"
              disabled={Boolean(settings.offlineOnly)}
              value={settings.mode}
              onChange={(e) =>
                void onPersist({ ...settings, mode: e.target.value as 'auto' | 'manual' })
              }
              className="w-full rounded-[8px] border border-line-ui bg-paper-soft px-3 py-2 text-sm text-slate-900 disabled:opacity-60 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100"
            >
              <option value="manual">По кнопке (Ctrl+Shift+E или клик по бейджу)</option>
              <option value="auto">Автоматически после паузы в наборе</option>
            </select>
            {settings.offlineOnly && (
              <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                Отключено в режиме «Только офлайн».{' '}
                {onOpenProviders && (
                  <button
                    type="button"
                    onClick={onOpenProviders}
                    className="font-semibold text-brand-700 underline underline-offset-2 hover:text-brand-600 dark:text-brand-400"
                  >
                    Включить ИИ
                  </button>
                )}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="msc-tone"
              className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              Целевой тон текста
            </label>
            <select
              id="msc-tone"
              value={settings.tone}
              onChange={(e) => void onPersist({ ...settings, tone: e.target.value as TextTone })}
              className="w-full rounded-[8px] border border-line-ui bg-paper-soft px-3 py-2 text-sm text-slate-900 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100"
            >
              {(Object.keys(TONE_LABELS) as TextTone[]).map((tone) => (
                <option key={tone} value={tone}>
                  {TONE_LABELS[tone].label} ({TONE_LABELS[tone].hint})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Debounce & Min words */}
        {!settings.offlineOnly && settings.mode === 'auto' && (
          <div className="grid grid-cols-1 gap-4 rounded-[8px] border border-line-card bg-paper-soft p-3.5 sm:grid-cols-2 dark:border-line-darkCard dark:bg-paper-darkSoft">
            <div>
              <label
                htmlFor="msc-debounce"
                className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                <span>Пауза перед проверкой ИИ</span>
                <span className="font-mono tabular-nums text-brand-700 dark:text-brand-400">
                  {settings.debounceMs} мс
                </span>
              </label>
              <input
                id="msc-debounce"
                type="range"
                min={600}
                max={3000}
                step={200}
                value={settings.debounceMs}
                onChange={(e) => void saveDebounced({ ...settings, debounceMs: Number(e.target.value) })}
                className="w-full accent-brand-600 dark:accent-brand-400"
              />
            </div>

            <div>
              <label
                htmlFor="msc-min-words"
                className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                <span>Минимум слов для ИИ</span>
                <span className="font-mono tabular-nums text-brand-700 dark:text-brand-400">
                  {settings.minWordsForDeepCheck}
                </span>
              </label>
              <input
                id="msc-min-words"
                type="range"
                min={2}
                max={15}
                step={1}
                value={settings.minWordsForDeepCheck}
                onChange={(e) =>
                  void saveDebounced({ ...settings, minWordsForDeepCheck: Number(e.target.value) })
                }
                className="w-full accent-brand-600 dark:accent-brand-400"
              />
            </div>
          </div>
        )}

        {/* Core Categories */}
        <div>
          <span className="mb-2 block text-xs font-semibold text-slate-800 dark:text-slate-200">
            Категории замечаний
          </span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(['spelling', 'punctuation', 'logic', 'style'] as IssueCategory[]).map((cat) => {
              const checked = settings.categories[cat];
              return (
                <label
                  key={cat}
                  htmlFor={`msc-cat-${cat}`}
                  className={`flex min-h-10 items-center gap-2.5 rounded-[8px] border px-3 py-2 text-xs transition-colors ${
                    checked
                      ? 'border-brand-600/60 bg-brand-50/85 text-slate-900 dark:border-brand-400/50 dark:bg-brand-950/60 dark:text-slate-100'
                      : 'border-line-ui bg-paper-soft/75 text-slate-700 hover:border-brand-600 dark:border-line-darkUi dark:bg-paper-darkSoft/75 dark:text-slate-300 dark:hover:border-brand-400'
                  }`}
                >
                  <input
                    id={`msc-cat-${cat}`}
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCategory(cat)}
                    className="h-4 w-4 accent-brand-600 dark:accent-brand-400"
                  />
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${CATEGORY_META[cat].dotClass}`}
                    aria-hidden="true"
                  />
                  <span className="font-semibold">{CATEGORY_META[cat].label}</span>
                  {cat === 'logic' && (
                    <span className="ml-auto rounded-full bg-paper-surface px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-inset ring-line-card dark:bg-paper-darkSurface dark:text-slate-300 dark:ring-line-darkCard">
                      ИИ + отчёты
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </div>
      </section>

      {/* BLOCK 2: EDITOR BEHAVIOR */}
      <section className="msc-surface space-y-3 rounded-[12px] p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Поведение в редакторах
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Офлайн-правила, раскладка и защита перед отправкой сообщений.
          </p>
        </div>

        <div className="space-y-2">
          <label
            htmlFor="msc-local-punct"
            className="flex items-start gap-2.5 rounded-[8px] p-1.5 text-xs text-slate-800 hover:bg-paper-soft dark:text-slate-200 dark:hover:bg-paper-darkSoft"
          >
            <input
              id="msc-local-punct"
              type="checkbox"
              checked={settings.enableLocalPunctuation}
              onChange={(e) =>
                void onPersist({ ...settings, enableLocalPunctuation: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 accent-brand-600 dark:accent-brand-400"
            />
            <span>
              <strong className="block font-semibold">Офлайн-пунктуация и пробелы</strong>
              <span className="text-slate-600 dark:text-slate-300">
                Запятые перед «а/но/чтобы», лишние пробелы перед знаками и двойные пробелы.
              </span>
            </span>
          </label>

          <label
            htmlFor="msc-allow-missing-final-period"
            className="flex items-start gap-2.5 rounded-[8px] p-1.5 text-xs text-slate-800 hover:bg-paper-soft dark:text-slate-200 dark:hover:bg-paper-darkSoft"
          >
            <input
              id="msc-allow-missing-final-period"
              type="checkbox"
              checked={settings.allowMissingFinalPeriod ?? false}
              onChange={(e) => void onPersist({ ...settings, allowMissingFinalPeriod: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-brand-600 dark:accent-brand-400"
            />
            <span>
              <strong className="block font-semibold">Разрешить сообщения без точки в конце</strong>
              <span className="text-slate-600 dark:text-slate-300">
                Для чатов и ответов в поддержке. Знаки между предложениями проверяются как обычно.
              </span>
            </span>
          </label>

          <label
            htmlFor="msc-layout-fix"
            className="flex items-start gap-2.5 rounded-[8px] p-1.5 text-xs text-slate-800 hover:bg-paper-soft dark:text-slate-200 dark:hover:bg-paper-darkSoft"
          >
            <input
              id="msc-layout-fix"
              type="checkbox"
              checked={settings.enableLayoutFix}
              onChange={(e) => void onPersist({ ...settings, enableLayoutFix: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-brand-600 dark:accent-brand-400"
            />
            <span>
              <strong className="block font-semibold">Автораспознавание раскладки</strong>
              <span className="text-slate-600 dark:text-slate-300">
                Подсказывает перевод текста, набранного латиницей вместо кириллицы (например, «ghbdtn»).
              </span>
            </span>
          </label>

          <label
            htmlFor="msc-yo"
            className="flex items-start gap-2.5 rounded-[8px] p-1.5 text-xs text-slate-800 hover:bg-paper-soft dark:text-slate-200 dark:hover:bg-paper-darkSoft"
          >
            <input
              id="msc-yo"
              type="checkbox"
              checked={settings.enableYoification}
              onChange={(e) =>
                void onPersist({ ...settings, enableYoification: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 accent-brand-600 dark:accent-brand-400"
            />
            <span>
              <strong className="block font-semibold">Проверять букву «ё»</strong>
              <span className="text-slate-600 dark:text-slate-300">
                Предлагает ставить «ё» в однозначных словах (например, «еще» в «ещё»).
              </span>
            </span>
          </label>

          <label
            htmlFor="msc-suppress-native"
            className="flex items-start gap-2.5 rounded-[8px] p-1.5 text-xs text-slate-800 hover:bg-paper-soft dark:text-slate-200 dark:hover:bg-paper-darkSoft"
          >
            <input
              id="msc-suppress-native"
              type="checkbox"
              checked={settings.suppressNativeSpellcheck !== false}
              onChange={(e) =>
                void onPersist({ ...settings, suppressNativeSpellcheck: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 accent-brand-600 dark:accent-brand-400"
            />
            <span>
              <strong className="block font-semibold">Скрывать системные красные подчёркивания браузера</strong>
              <span className="text-slate-600 dark:text-slate-300">
                Убирает двойное подчёркивание активного поля; при уходе с поля возвращает исходный атрибут.
              </span>
            </span>
          </label>

          <label
            htmlFor="msc-presend-guard"
            className="flex items-start gap-2.5 rounded-[8px] p-1.5 text-xs text-slate-800 hover:bg-paper-soft dark:text-slate-200 dark:hover:bg-paper-darkSoft"
          >
            <input
              id="msc-presend-guard"
              type="checkbox"
              checked={Boolean(settings.enablePreSendGuard)}
              onChange={(e) =>
                void onPersist({ ...settings, enablePreSendGuard: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 accent-brand-600 dark:accent-brand-400"
            />
            <span>
              <strong className="block font-semibold">Предупреждение перед отправкой</strong>
              <span className="text-slate-600 dark:text-slate-300">
                Предупреждает при первом нажатии Enter / Ctrl+Enter, если в тексте осталась опечатка или резкий тон. Повторное нажатие отправляет как есть.
              </span>
            </span>
          </label>

          {settings.enablePreSendGuard && (
            <div className="ml-6 rounded-[8px] border border-line-card bg-paper-soft p-3 dark:border-line-darkCard dark:bg-paper-darkSoft">
              <label
                htmlFor="msc-presend-domains"
                className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                Сайты для предупреждения (через запятую; пусто: на всех сайтах)
              </label>
              <input
                id="msc-presend-domains"
                type="text"
                value={(settings.preSendGuardDomains ?? []).join(', ')}
                onChange={(e) => {
                  const domains = e.target.value
                    .split(',')
                    .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//i, '').replace(/^www\./, '').split('/')[0])
                    .filter(Boolean);
                  void saveDebounced({ ...settings, preSendGuardDomains: domains });
                }}
                placeholder="app.pachca.com, web.telegram.org, mail.yandex.ru"
                className="w-full rounded-[8px] border border-line-ui bg-paper-surface px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-line-darkUi dark:bg-paper-darkSurface dark:text-slate-100"
              />
            </div>
          )}
        </div>
      </section>

      {/* BLOCK 3: APPEARANCE & CACHE */}
      <section className="msc-surface space-y-4 rounded-[12px] p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Внешний вид и кэш
          </h2>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="msc-overlay-theme"
            className="text-xs font-semibold text-slate-800 dark:text-slate-200"
          >
            Тема подсказок на сайтах
          </label>
          <select
            id="msc-overlay-theme"
            value={settings.overlayTheme ?? 'auto'}
            onChange={(e) =>
              void onPersist({
                ...settings,
                overlayTheme: e.target.value as MscSettings['overlayTheme'],
              })
            }
            className="w-full rounded-[8px] border border-line-ui bg-paper-soft px-3 py-1.5 text-xs font-medium text-slate-900 sm:w-56 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100"
          >
            <option value="auto">Авто (подстраивать под сайт)</option>
            <option value="light">Всегда светлая</option>
            <option value="dark">Всегда тёмная</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line-subtle pt-3.5 dark:border-line-darkSubtle">
          <span className="text-xs text-slate-600 dark:text-slate-300">
            Очистите кэш, если хотите перепроверить уже просмотренные предложения заново.
          </span>
          <button
            type="button"
            onClick={() => void onClearCache()}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[8px] border border-line-ui bg-paper-soft px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-brand-600 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100 dark:hover:border-brand-400"
          >
            <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
            {cacheCleared ? 'Кэш очищен' : 'Очистить кэш ИИ'}
          </button>
        </div>
      </section>

      {/* BLOCK 4: EDITORIAL (OFF BY DEFAULT) */}
      <section className="msc-surface rounded-[12px]">
        <button
          type="button"
          aria-expanded={editorialOpen}
          onClick={() => setEditorialOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Редактура (выкл. по умолчанию)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Дополнительные стилистические фильтры, повторы слов и свой стиль-гайд. Включено:{' '}
              {activeEditorialCount}.
            </p>
          </div>
          <ChevronDown
            aria-hidden="true"
            className={`h-5 w-5 shrink-0 text-slate-600 transition-transform dark:text-slate-300 ${
              editorialOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {editorialOpen && (
          <div className="space-y-4 border-t border-line-subtle px-5 py-4 dark:border-line-darkSubtle">
            <div>
              <span className="mb-2 block text-xs font-semibold text-slate-800 dark:text-slate-200">
                Стиль и чистота
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    {
                      id: 'enableGlavredFilter',
                      label: 'Канцелярит и штампы',
                      hint: 'Отмечает канцелярские обороты и словесный мусор.',
                    },
                    {
                      id: 'enableHumanizerFilter',
                      label: 'Шаблонные обороты ИИ',
                      hint: 'Находит типичные ИИ-клише и страдательный залог.',
                    },
                    {
                      id: 'enableFillerWords',
                      label: 'Слова-паразиты',
                      hint: '«Короче», «как бы», «типа», «в принципе».',
                    },
                    {
                      id: 'enableEuphonyCheck',
                      label: 'Благозвучие',
                      hint: 'Стыки гласных и тяжёлые повторы звуков.',
                    },
                    {
                      id: 'enableConsistencyCheck',
                      label: 'Единообразие терминов',
                      hint: 'Разнобой написаний в одном тексте.',
                    },
                    {
                      id: 'enableLongSentenceHint',
                      label: 'Слишком длинные фразы',
                      hint: 'Подсказывает разбить предложения свыше 30 слов.',
                    },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.id}
                    htmlFor={`msc-ed-${item.id}`}
                    className="flex items-start gap-2.5 rounded-[8px] border border-line-card bg-paper-soft/75 p-2.5 text-xs dark:border-line-darkCard dark:bg-paper-darkSoft/75"
                  >
                    <input
                      id={`msc-ed-${item.id}`}
                      type="checkbox"
                      checked={Boolean(settings[item.id])}
                      onChange={(e) => void onPersist({ ...settings, [item.id]: e.target.checked })}
                      className="mt-0.5 h-4 w-4 accent-brand-600 dark:accent-brand-400"
                    />
                    <span>
                      <strong className="block font-semibold text-slate-900 dark:text-slate-100">
                        {item.label}
                      </strong>
                      <span className="text-slate-600 dark:text-slate-300">{item.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-2 block text-xs font-semibold text-slate-800 dark:text-slate-200">
                Типографика и инструменты
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    {
                      id: 'enableAutoDash',
                      label: 'Замена дефиса на тире',
                      hint: 'Подсказывает типографское тире в «слово - слово».',
                    },
                    {
                      id: 'enableTypographyQuotes',
                      label: 'Прямые кавычки в «ёлочки»',
                      hint: 'Предлагает заменить прямые кавычки "..." на русские «...».',
                    },
                    {
                      id: 'enableSelectionToolbar',
                      label: 'Панель при выделении текста',
                      hint: 'Синонимы и перефразирование по выделению фрагмента.',
                    },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.id}
                    htmlFor={`msc-ed-${item.id}`}
                    className="flex items-start gap-2.5 rounded-[8px] border border-line-card bg-paper-soft/75 p-2.5 text-xs dark:border-line-darkCard dark:bg-paper-darkSoft/75"
                  >
                    <input
                      id={`msc-ed-${item.id}`}
                      type="checkbox"
                      checked={Boolean(settings[item.id])}
                      onChange={(e) => void onPersist({ ...settings, [item.id]: e.target.checked })}
                      className="mt-0.5 h-4 w-4 accent-brand-600 dark:accent-brand-400"
                    />
                    <span>
                      <strong className="block font-semibold text-slate-900 dark:text-slate-100">
                        {item.label}
                      </strong>
                      <span className="text-slate-600 dark:text-slate-300">{item.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="msc-tautology"
                className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                Проверка повторов слов (тавтологий)
              </label>
              <select
                id="msc-tautology"
                value={settings.tautologyMode}
                onChange={(e) =>
                  void onPersist({ ...settings, tautologyMode: e.target.value as TautologyMode })
                }
                className="w-full max-w-sm rounded-[8px] border border-line-ui bg-paper-soft px-3 py-2 text-sm text-slate-900 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100"
              >
                <option value="off">Выключена (рекомендуется для чатов)</option>
                <option value="soft">Мягкая (только близкие повторы в одном абзаце)</option>
                <option value="strict">Строгая (3+ повтора по всему тексту)</option>
              </select>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label
                  htmlFor="msc-style-guide"
                  className="text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Персональный стиль-гайд для ИИ
                </label>
                <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {settings.customStyleGuide.length} / 1 200
                </span>
              </div>
              <textarea
                id="msc-style-guide"
                rows={3}
                maxLength={1200}
                value={settings.customStyleGuide}
                onChange={(e) => {
                  void saveDebounced({ ...settings, customStyleGuide: e.target.value });
                }}
                placeholder="Например: пишем «Вы» с маленькой буквы, не используем восклицательные знаки в извинениях."
                className="w-full rounded-[8px] border border-line-ui bg-paper-soft px-3 py-2 text-xs text-slate-900 dark:border-line-darkUi dark:bg-paper-darkSoft dark:text-slate-100"
              />
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
