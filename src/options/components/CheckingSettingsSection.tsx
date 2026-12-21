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
}

export const CheckingSettingsSection: React.FC<CheckingSettingsSectionProps> = ({
  settings,
  onPersist,
  onPersistDebounced,
  onClearCache,
  cacheCleared,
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

  return (
    <div className="space-y-5">
      {/* BLOCK 1: BASE (LOW NOISE) */}
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            База (без шума)
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Основные параметры ежедневной проверки: орфография, пунктуация, раскладка и запуск ИИ.
          </p>
        </div>

        {/* Mode + Tone */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="msc-check-mode"
              className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              Запуск глубокой ИИ-проверки
            </label>
            <select
              id="msc-check-mode"
              disabled={Boolean(settings.offlineOnly)}
              value={settings.mode}
              onChange={(e) =>
                void onPersist({ ...settings, mode: e.target.value as 'auto' | 'manual' })
              }
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="manual">Вручную (Ctrl+Shift+E или клик по бейджу)</option>
              <option value="auto">Автоматически после паузы в наборе</option>
            </select>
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
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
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
          <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-800/40">
            <div>
              <label
                htmlFor="msc-debounce"
                className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                <span>Пауза перед ИИ-проверкой</span>
                <span className="font-mono text-teal-700 dark:text-teal-400">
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
                onChange={(e) => void onPersist({ ...settings, debounceMs: Number(e.target.value) })}
                className="w-full accent-teal-700"
              />
            </div>

            <div>
              <label
                htmlFor="msc-min-words"
                className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                <span>Минимум слов для ИИ</span>
                <span className="font-mono text-teal-700 dark:text-teal-400">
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
                  void onPersist({ ...settings, minWordsForDeepCheck: Number(e.target.value) })
                }
                className="w-full accent-teal-700"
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
                  className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-xs transition-colors ${
                    checked
                      ? 'border-teal-700/60 bg-teal-50/50 text-slate-900 dark:border-teal-500/60 dark:bg-teal-950/30 dark:text-slate-100'
                      : 'border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  <input
                    id={`msc-cat-${cat}`}
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCategory(cat)}
                    className="h-4 w-4 accent-teal-700"
                  />
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: CATEGORY_META[cat].color }}
                    aria-hidden="true"
                  />
                  <span className="font-semibold">{CATEGORY_META[cat].label}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Core offline toggles */}
        <div className="space-y-2 border-t border-slate-200 pt-3.5 dark:border-slate-800">
          <label
            htmlFor="msc-local-punct"
            className="flex items-start gap-2.5 rounded-lg p-1.5 text-xs text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/50"
          >
            <input
              id="msc-local-punct"
              type="checkbox"
              checked={settings.enableLocalPunctuation}
              onChange={(e) =>
                void onPersist({ ...settings, enableLocalPunctuation: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 accent-teal-700"
            />
            <span>
              <strong className="block font-semibold">Офлайн-пунктуация и пробелы</strong>
              <span className="text-slate-600 dark:text-slate-400">
                Запятые перед «а/но/чтобы», лишние пробелы перед знаками и двойные пробелы.
              </span>
            </span>
          </label>

          <label
            htmlFor="msc-allow-missing-final-period"
            className="flex items-start gap-2.5 rounded-lg p-1.5 text-xs text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/50"
          >
            <input
              id="msc-allow-missing-final-period"
              type="checkbox"
              checked={settings.allowMissingFinalPeriod ?? false}
              onChange={(e) => void onPersist({ ...settings, allowMissingFinalPeriod: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-teal-700"
            />
            <span>
              <strong className="block font-semibold">Разрешить сообщения без точки в конце</strong>
              <span className="text-slate-600 dark:text-slate-400">
                Для чатов и ответов в поддержке. ИИ не предложит дописать точку в конце сообщения.
                Запятые и знаки между предложениями проверяются как обычно.
              </span>
            </span>
          </label>

          <label
            htmlFor="msc-layout-fix"
            className="flex items-start gap-2.5 rounded-lg p-1.5 text-xs text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/50"
          >
            <input
              id="msc-layout-fix"
              type="checkbox"
              checked={settings.enableLayoutFix}
              onChange={(e) => void onPersist({ ...settings, enableLayoutFix: e.target.checked })}
              className="mt-0.5 h-4 w-4 accent-teal-700"
            />
            <span>
              <strong className="block font-semibold">Автораспознавание раскладки</strong>
              <span className="text-slate-600 dark:text-slate-400">
                Подсказывает перевод текста, набранного латиницей вместо кириллицы (например, «ghbdtn»).
              </span>
            </span>
          </label>

          <label
            htmlFor="msc-yo"
            className="flex items-start gap-2.5 rounded-lg p-1.5 text-xs text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/50"
          >
            <input
              id="msc-yo"
              type="checkbox"
              checked={settings.enableYoification}
              onChange={(e) =>
                void onPersist({ ...settings, enableYoification: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 accent-brand-600"
            />
            <span>
              <strong className="block font-semibold">Обязательная ёфикация</strong>
              <span className="text-slate-600 dark:text-slate-400">
                Предлагает ставить «ё» в однозначных словах (например, «еще» в «ещё»).
              </span>
            </span>
          </label>

          <label
            htmlFor="msc-suppress-native"
            className="flex items-start gap-2.5 rounded-lg p-1.5 text-xs text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/50"
          >
            <input
              id="msc-suppress-native"
              type="checkbox"
              checked={settings.suppressNativeSpellcheck !== false}
              onChange={(e) =>
                void onPersist({ ...settings, suppressNativeSpellcheck: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 accent-brand-600"
            />
            <span>
              <strong className="block font-semibold">Скрывать системные красные подчёркивания браузера</strong>
              <span className="text-slate-600 dark:text-slate-400">
                Убирает двойное подчёркивание активного поля; при уходе с поля возвращает исходный атрибут.
              </span>
            </span>
          </label>

          <label
            htmlFor="msc-presend-guard"
            className="flex items-start gap-2.5 rounded-lg p-1.5 text-xs text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/50"
          >
            <input
              id="msc-presend-guard"
              type="checkbox"
              checked={Boolean(settings.enablePreSendGuard)}
              onChange={(e) =>
                void onPersist({ ...settings, enablePreSendGuard: e.target.checked })
              }
              className="mt-0.5 h-4 w-4 accent-brand-600"
            />
            <span>
              <strong className="block font-semibold">Защита перед отправкой (Pre-Send Guard)</strong>
              <span className="text-slate-600 dark:text-slate-400">
                Предупреждает при первом нажатии Enter / Ctrl+Enter, если в тексте осталась опечатка или резкий тон. Повторное нажатие отправляет как есть.
              </span>
            </span>
          </label>

          {settings.enablePreSendGuard && (
            <div className="ml-6 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
              <label
                htmlFor="msc-presend-domains"
                className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                Сайты для Pre-Send Guard (через запятую; пусто: на всех сайтах)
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
                  const save = onPersistDebounced ?? onPersist;
                  void save({ ...settings, preSendGuardDomains: domains });
                }}
                placeholder="app.pachca.com, web.telegram.org, mail.yandex.ru"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <label
              htmlFor="msc-overlay-theme"
              className="text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              Тема плашек на сайтах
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
              className="w-56 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="auto">Авто (подстраивать под сайт)</option>
              <option value="light">Всегда светлая</option>
              <option value="dark">Всегда тёмная</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-3.5 dark:border-slate-800">
          <span className="text-xs text-slate-600 dark:text-slate-400">
            Очистите кэш, если хотите перепроверить уже просмотренные предложения заново.
          </span>
          <button
            type="button"
            onClick={() => void onClearCache()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
            {cacheCleared ? 'Кэш очищен' : 'Очистить кэш ИИ'}
          </button>
        </div>
      </section>

      {/* BLOCK 2: EDITORIAL (OFF BY DEFAULT) */}
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          aria-expanded={editorialOpen}
          onClick={() => setEditorialOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
        >
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Редактура (выкл. по умолчанию)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Дополнительные стилистические фильтры, тавтологии и свой стиль-гайд. Включено:{' '}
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
          <div className="space-y-4 border-t border-slate-200 px-5 py-4 dark:border-slate-800">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(
                [
                  {
                    id: 'enableGlavredFilter',
                    label: 'Фильтр Главред',
                    hint: 'Канцелярит, штампы и стоп-слова.',
                  },
                  {
                    id: 'enableHumanizerFilter',
                    label: 'Фильтр Хуманайзер',
                    hint: 'Шаблоны ИИ-текстов и страдательный залог.',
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
                    hint: 'Синонимы и перефразирование по выделению мышью.',
                  },
                ] as const
              ).map((item) => (
                <label
                  key={item.id}
                  htmlFor={`msc-ed-${item.id}`}
                  className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-2.5 text-xs dark:border-slate-800"
                >
                  <input
                    id={`msc-ed-${item.id}`}
                    type="checkbox"
                    checked={Boolean(settings[item.id])}
                    onChange={(e) => void onPersist({ ...settings, [item.id]: e.target.checked })}
                    className="mt-0.5 h-4 w-4 accent-teal-700"
                  />
                  <span>
                    <strong className="block font-semibold text-slate-900 dark:text-slate-100">
                      {item.label}
                    </strong>
                    <span className="text-slate-600 dark:text-slate-400">{item.hint}</span>
                  </span>
                </label>
              ))}
            </div>

            <div>
              <label
                htmlFor="msc-tautology"
                className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                Проверка тавтологий (повторов слов)
              </label>
              <select
                id="msc-tautology"
                value={settings.tautologyMode}
                onChange={(e) =>
                  void onPersist({ ...settings, tautologyMode: e.target.value as TautologyMode })
                }
                className="w-full max-w-sm rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="off">Выключена (рекомендуется для чатов)</option>
                <option value="soft">Мягкая (только близкие повторы в одном абзаце)</option>
                <option value="strict">Строгая (3+ повтора по всему тексту)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="msc-style-guide"
                className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
              >
                Персональный стиль-гайд для ИИ (до 1 200 символов)
              </label>
              <textarea
                id="msc-style-guide"
                rows={3}
                maxLength={1200}
                value={settings.customStyleGuide}
                onChange={(e) => {
                  const save = onPersistDebounced ?? onPersist;
                  void save({ ...settings, customStyleGuide: e.target.value });
                }}
                placeholder="Например: пишем «Вы» с маленькой буквы, не используем восклицательные знаки в извинениях."
                className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
