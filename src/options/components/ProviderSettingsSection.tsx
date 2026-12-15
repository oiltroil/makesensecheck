import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Shield,
  Wifi,
} from 'lucide-react';
import type {
  FallbackProviderId,
  MscSettings,
  OllamaModelsResult,
  ProviderId,
  ProviderTestResult,
} from '../../types';
import type { MscMessage } from '../../types/messages';
import { isLocalOnlyProvider } from '../../core/urlSafety';

export type AiModeSelection = 'offline' | 'ollama' | 'pollinations' | 'custom' | 'gemini';

interface OpenAiPreset {
  label: string;
  url: string;
  model: string;
}

const OPENAI_PRESETS: OpenAiPreset[] = [
  { label: 'DeepSeek', url: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1-mini' },
  { label: 'Groq', url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b' },
  { label: 'Z.AI', url: 'https://api.z.ai/api/paas/v4', model: 'glm-4.5-flash' },
  { label: 'GitHub Models', url: 'https://models.github.ai/inference', model: 'gpt-4o-mini' },
  { label: 'VseGPT', url: 'https://api.vsegpt.ru/v1', model: 'openai/gpt-4.1-mini' },
  { label: 'ProxyAPI', url: 'https://api.proxyapi.ru/openrouter/v1', model: 'openai/gpt-4.1-mini' },
  { label: 'LM Studio', url: 'http://localhost:1234/v1', model: 'local-model' },
];

const FALLBACK_OPTIONS: Array<{ id: FallbackProviderId; label: string }> = [
  { id: 'none', label: 'Без резерва' },
  { id: 'ollama', label: 'Ollama (локально)' },
  { id: 'pollinations', label: 'Pollinations (бесплатное облако)' },
  { id: 'custom', label: 'Свой OpenAI API' },
  { id: 'gemini', label: 'Gemini (Google API)' },
];

interface ProviderSettingsSectionProps {
  settings: MscSettings;
  onPersist: (next: MscSettings) => void | Promise<void>;
  sendMsg: <T>(msg: MscMessage) => Promise<T>;
}

export function resolveActiveAiMode(settings: MscSettings): AiModeSelection {
  if (settings.offlineOnly) return 'offline';
  if (settings.primaryProvider === 'ollama') return 'ollama';
  if (settings.primaryProvider === 'pollinations') return 'pollinations';
  if (settings.primaryProvider === 'gemini') return 'gemini';
  return 'custom';
}

export const ProviderSettingsSection: React.FC<ProviderSettingsSectionProps> = ({
  settings,
  onPersist,
  sendMsg,
}) => {
  const activeMode = resolveActiveAiMode(settings);
  const [showKey, setShowKey] = useState<Record<string, boolean>>({});
  const [testing, setTesting] = useState<ProviderId | null>(null);
  const [testResults, setTestResults] = useState<Partial<Record<ProviderId, ProviderTestResult>>>({});
  const [modelsList, setModelsList] = useState<Partial<Record<ProviderId, string[]>>>({});
  const [loadingModels, setLoadingModels] = useState<ProviderId | null>(null);
  const [modelsErr, setModelsErr] = useState<Partial<Record<ProviderId, string | null>>>({});

  const selectMode = (mode: AiModeSelection) => {
    if (mode === 'offline') {
      void onPersist({
        ...settings,
        offlineOnly: true,
        mode: 'manual',
      });
      return;
    }
    void onPersist({
      ...settings,
      offlineOnly: false,
      primaryProvider: mode,
      fallbackProvider: settings.fallbackProvider === mode ? 'none' : settings.fallbackProvider,
    });
  };

  const updateProviderField = <P extends ProviderId>(
    provider: P,
    field: keyof MscSettings['providers'][P],
    value: string
  ) => {
    void onPersist({
      ...settings,
      providers: {
        ...settings.providers,
        [provider]: {
          ...settings.providers[provider],
          [field]: value,
        },
      },
    });
  };

  const requestCustomOriginPermission = async (baseUrl: string) => {
    try {
      const parsed = new URL(baseUrl);
      await chrome.permissions.request({ origins: [`${parsed.origin}/*`] }).catch(() => false);
    } catch {
      // Invalid URL will be reported by validation in background
    }
  };

  const handleTest = async (provider: ProviderId) => {
    setTesting(provider);
    if (provider === 'custom' && settings.providers.custom.baseUrl.trim()) {
      await requestCustomOriginPermission(settings.providers.custom.baseUrl.trim());
    }
    try {
      const result = await sendMsg<ProviderTestResult>({
        type: 'msc:test-provider',
        provider,
      });
      setTestResults((prev) => ({ ...prev, [provider]: result }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [provider]: {
          ok: false,
          provider,
          latencyMs: 0,
          message: err instanceof Error ? err.message : 'Ошибка проверки подключения.',
        },
      }));
    } finally {
      setTesting(null);
    }
  };

  const handleLoadModels = async (provider: 'ollama' | 'pollinations' | 'custom' | 'gemini') => {
    setLoadingModels(provider);
    setModelsErr((prev) => ({ ...prev, [provider]: null }));
    try {
      let res: OllamaModelsResult;
      if (provider === 'ollama') {
        res = await sendMsg<OllamaModelsResult>({
          type: 'msc:ollama-models',
          baseUrl: settings.providers.ollama.baseUrl,
        });
      } else if (provider === 'gemini') {
        res = await sendMsg<OllamaModelsResult>({
          type: 'msc:gemini-models',
          apiKey: settings.providers.gemini.apiKey,
        });
      } else if (provider === 'pollinations') {
        res = await sendMsg<OllamaModelsResult>({
          type: 'msc:openai-models',
          provider: 'pollinations',
          baseUrl: 'https://text.pollinations.ai',
          apiKey: settings.providers.pollinations.apiKey,
        });
      } else {
        const baseUrl = settings.providers.custom.baseUrl.trim();
        if (!baseUrl) {
          setModelsErr((prev) => ({ ...prev, custom: 'Сначала укажите Base URL.' }));
          return;
        }
        await requestCustomOriginPermission(baseUrl);
        res = await sendMsg<OllamaModelsResult>({
          type: 'msc:openai-models',
          provider: 'custom',
          baseUrl,
          apiKey: settings.providers.custom.apiKey,
        });
      }

      if (res.ok && res.models.length > 0) {
        setModelsList((prev) => ({ ...prev, [provider]: res.models }));
        const currentModel = settings.providers[provider].model;
        if (!res.models.includes(currentModel)) {
          updateProviderField(provider, 'model', res.models[0]);
        }
      } else {
        setModelsErr((prev) => ({
          ...prev,
          [provider]:
            res.error ??
            (provider === 'ollama'
              ? 'Ollama отвечает, но моделей пока нет. Выполните: ollama pull qwen2.5:7b'
              : 'Список моделей пуст или недоступен. Можно ввести название вручную.'),
        }));
      }
    } catch (err) {
      setModelsErr((prev) => ({
        ...prev,
        [provider]: err instanceof Error ? err.message : 'Не удалось загрузить список моделей.',
      }));
    } finally {
      setLoadingModels(null);
    }
  };

  const activeProviderId: ProviderId | null = activeMode === 'offline' ? null : activeMode;
  const activeIsLocal = activeProviderId ? isLocalOnlyProvider(activeProviderId, settings) : true;
  const activeTestResult = activeProviderId ? testResults[activeProviderId] : undefined;
  const activeModels = activeProviderId ? (modelsList[activeProviderId] ?? []) : [];
  const activeModelsErr = activeProviderId ? modelsErr[activeProviderId] : null;

  const modeCards: Array<{
    id: AiModeSelection;
    title: string;
    subtitle: string;
    privacy: string;
  }> = [
    {
      id: 'offline',
      title: 'Только офлайн',
      subtitle: 'Орфография, раскладка, базовая пунктуация',
      privacy: 'Без сети',
    },
    {
      id: 'ollama',
      title: 'Ollama (локально)',
      subtitle: 'Глубокая проверка на вашем компьютере',
      privacy: 'Локально',
    },
    {
      id: 'pollinations',
      title: 'Бесплатное облако',
      subtitle: 'Pollinations, работает без API-ключа',
      privacy: 'Облако',
    },
    {
      id: 'custom',
      title: 'Свой OpenAI API',
      subtitle: 'DeepSeek, OpenRouter, Groq, Z.AI, прокси',
      privacy: 'Свой ключ',
    },
  ];

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Режим проверки и ИИ
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Офлайн-словарь работает всегда. Выберите, нужен ли второй уровень проверки через ИИ.
            </p>
          </div>
          <button
            type="button"
            onClick={() => selectMode('gemini')}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeMode === 'gemini'
                ? 'border-teal-700 bg-teal-50 text-teal-900 dark:border-teal-400 dark:bg-teal-950/60 dark:text-teal-200'
                : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            {activeMode === 'gemini' ? 'Выбран: Gemini (Google API)' : 'Использовать Gemini (Google API)'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {modeCards.map((card) => {
            const selected = activeMode === card.id;
            return (
              <button
                key={card.id}
                type="button"
                aria-pressed={selected}
                onClick={() => selectMode(card.id)}
                className={`flex flex-col rounded-xl border p-3.5 text-left transition-colors ${
                  selected
                    ? 'border-teal-700 bg-teal-50/70 text-slate-900 dark:border-teal-400 dark:bg-teal-950/40 dark:text-slate-100'
                    : 'border-slate-200 bg-slate-50/60 text-slate-800 hover:border-slate-300 hover:bg-white dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-200 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-sm font-bold">{card.title}</span>
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                      selected
                        ? 'bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950'
                        : 'bg-slate-200/80 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {card.privacy}
                  </span>
                </div>
                <span className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  {card.subtitle}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Privacy & Cloud Consent Gate */}
      {activeMode !== 'offline' && !activeIsLocal && (
        <section
          className={`rounded-xl border p-4 ${
            settings.cloudConsentGranted
              ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-900/70 dark:bg-emerald-950/30'
              : 'border-amber-300 bg-amber-50/80 dark:border-amber-800/70 dark:bg-amber-950/30'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Shield
                aria-hidden="true"
                className={`mt-0.5 h-4 w-4 shrink-0 ${
                  settings.cloudConsentGranted
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              />
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  {settings.cloudConsentGranted
                    ? 'Отправка текста в облачный ИИ разрешена'
                    : 'Требуется согласие на отправку текста в облако'}
                </div>
                <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-300">
                  {settings.cloudConsentGranted
                    ? 'Проверяемые предложения отправляются выбранному провайдеру. API-ключи, приватные ключи и номера карт автоматически отфильтровываются.'
                    : 'Пока согласие не включено, расширение проверяет текст только офлайн и не делает сетевых запросов.'}
                </p>
              </div>
            </div>
            <label
              htmlFor="msc-cloud-consent"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <input
                id="msc-cloud-consent"
                type="checkbox"
                checked={settings.cloudConsentGranted}
                onChange={(e) =>
                  void onPersist({ ...settings, cloudConsentGranted: e.target.checked })
                }
                className="h-4 w-4 accent-teal-700"
              />
              Разрешить облако
            </label>
          </div>
        </section>
      )}

      {/* Offline summary */}
      {activeMode === 'offline' && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-start gap-3">
            <Shield aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-teal-700 dark:text-teal-400" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Полностью офлайн-режим активен
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                Расширение использует только встроенный русский словарь (146 000 основ), проверку
                раскладки, повторов слов и базовой пунктуации. Ваши тексты не покидают браузер, а
                сохранённые API-ключи остаются на месте на случай, если вы позже включите ИИ.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Provider configuration card */}
      {activeProviderId && (
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {activeProviderId === 'ollama' && 'Настройки Ollama (локально)'}
              {activeProviderId === 'pollinations' && 'Настройки Pollinations'}
              {activeProviderId === 'custom' && 'Настройки OpenAI-совместимого API'}
              {activeProviderId === 'gemini' && 'Настройки Gemini (Google API)'}
            </h3>
            <button
              type="button"
              disabled={testing === activeProviderId}
              onClick={() => void handleTest(activeProviderId)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              {testing === activeProviderId ? (
                <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wifi aria-hidden="true" className="h-3.5 w-3.5" />
              )}
              {testing === activeProviderId ? 'Проверяем...' : 'Проверить подключение'}
            </button>
          </div>

          {activeTestResult && (
            <div
              role="status"
              className={`flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
                activeTestResult.ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
              }`}
            >
              {activeTestResult.ok ? (
                <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <div>
                <span className="font-semibold">
                  {activeTestResult.ok ? 'Подключение работает.' : 'Ошибка подключения.'}
                </span>{' '}
                {activeTestResult.message}
                {activeTestResult.latencyMs > 0 ? ` (${activeTestResult.latencyMs} мс)` : ''}
              </div>
            </div>
          )}

          {/* OLLAMA */}
          {activeProviderId === 'ollama' && (
            <div className="space-y-3.5">
              <div>
                <label
                  htmlFor="msc-ollama-url"
                  className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Адрес сервера Ollama
                </label>
                <input
                  id="msc-ollama-url"
                  type="text"
                  value={settings.providers.ollama.baseUrl}
                  onChange={(e) => updateProviderField('ollama', 'baseUrl', e.target.value)}
                  placeholder="http://localhost:11434"
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor="msc-ollama-model"
                    className="text-xs font-semibold text-slate-800 dark:text-slate-200"
                  >
                    Локальная модель
                  </label>
                  <button
                    type="button"
                    disabled={loadingModels === 'ollama'}
                    onClick={() => void handleLoadModels('ollama')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    <RefreshCw
                      aria-hidden="true"
                      className={`h-3 w-3 ${loadingModels === 'ollama' ? 'animate-spin' : ''}`}
                    />
                    {loadingModels === 'ollama' ? 'Загружаем...' : 'Найти установленные модели'}
                  </button>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  {activeModels.length > 0 && (
                    <select
                      aria-label="Выбрать установленную модель Ollama"
                      value={
                        activeModels.includes(settings.providers.ollama.model)
                          ? settings.providers.ollama.model
                          : '__other__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__other__') {
                          updateProviderField('ollama', 'model', e.target.value);
                        }
                      }}
                      className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      {activeModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                      <option value="__other__">Другая модель...</option>
                    </select>
                  )}
                  <input
                    id="msc-ollama-model"
                    type="text"
                    value={settings.providers.ollama.model}
                    onChange={(e) => updateProviderField('ollama', 'model', e.target.value)}
                    placeholder="qwen2.5:7b"
                    className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                {activeModelsErr && (
                  <p className="mt-1.5 text-xs text-amber-800 dark:text-amber-300">
                    {activeModelsErr}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* POLLINATIONS */}
          {activeProviderId === 'pollinations' && (
            <div className="space-y-3.5">
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor="msc-pollinations-model"
                    className="text-xs font-semibold text-slate-800 dark:text-slate-200"
                  >
                    Модель
                  </label>
                  <button
                    type="button"
                    disabled={loadingModels === 'pollinations'}
                    onClick={() => void handleLoadModels('pollinations')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    <RefreshCw
                      aria-hidden="true"
                      className={`h-3 w-3 ${loadingModels === 'pollinations' ? 'animate-spin' : ''}`}
                    />
                    {loadingModels === 'pollinations' ? 'Загружаем...' : 'Обновить список моделей'}
                  </button>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  {activeModels.length > 0 && (
                    <select
                      aria-label="Выбрать модель Pollinations"
                      value={
                        activeModels.includes(settings.providers.pollinations.model)
                          ? settings.providers.pollinations.model
                          : '__other__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__other__') {
                          updateProviderField('pollinations', 'model', e.target.value);
                        }
                      }}
                      className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      {activeModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                      <option value="__other__">Другая модель...</option>
                    </select>
                  )}
                  <input
                    id="msc-pollinations-model"
                    type="text"
                    value={settings.providers.pollinations.model}
                    onChange={(e) => updateProviderField('pollinations', 'model', e.target.value)}
                    placeholder="openai-fast"
                    className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                {activeModelsErr && (
                  <p className="mt-1.5 text-xs text-amber-800 dark:text-amber-300">
                    {activeModelsErr}
                  </p>
                )}
              </div>
              <div>
                <label
                  htmlFor="msc-pollinations-key"
                  className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  API-ключ (необязательно)
                </label>
                <div className="relative">
                  <input
                    id="msc-pollinations-key"
                    type={showKey.pollinations ? 'text' : 'password'}
                    value={settings.providers.pollinations.apiKey}
                    onChange={(e) => updateProviderField('pollinations', 'apiKey', e.target.value)}
                    placeholder="Оставьте пустым для бесплатного доступа"
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 pr-10 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    aria-label={showKey.pollinations ? 'Скрыть ключ' : 'Показать ключ'}
                    onClick={() => setShowKey((p) => ({ ...p, pollinations: !p.pollinations }))}
                    className="absolute right-2.5 top-2.5 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  >
                    {showKey.pollinations ? (
                      <EyeOff aria-hidden="true" className="h-4 w-4" />
                    ) : (
                      <Eye aria-hidden="true" className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* CUSTOM OPENAI-COMPATIBLE */}
          {activeProviderId === 'custom' && (
            <div className="space-y-3.5">
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Быстрый выбор сервиса (заполняет Base URL и модель)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {OPENAI_PRESETS.map((preset) => {
                    const isMatch =
                      settings.providers.custom.baseUrl.trim().replace(/\/+$/, '') ===
                      preset.url.replace(/\/+$/, '');
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setModelsList((prev) => ({ ...prev, custom: [] }));
                          setModelsErr((prev) => ({ ...prev, custom: null }));
                          void onPersist({
                            ...settings,
                            providers: {
                              ...settings.providers,
                              custom: {
                                ...settings.providers.custom,
                                baseUrl: preset.url,
                                model: preset.model,
                                label: preset.label,
                              },
                            },
                          });
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                          isMatch
                            ? 'border-teal-700 bg-teal-50 text-teal-900 dark:border-teal-400 dark:bg-teal-950/60 dark:text-teal-200'
                            : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="msc-custom-url"
                  className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Base URL (OpenAI-совместимый адрес)
                </label>
                <input
                  id="msc-custom-url"
                  type="text"
                  value={settings.providers.custom.baseUrl}
                  onChange={(e) => updateProviderField('custom', 'baseUrl', e.target.value)}
                  placeholder="https://api.deepseek.com/v1"
                  className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="msc-custom-key"
                  className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  API-ключ (для локального LM Studio можно оставить пустым)
                </label>
                <div className="relative">
                  <input
                    id="msc-custom-key"
                    type={showKey.custom ? 'text' : 'password'}
                    value={settings.providers.custom.apiKey}
                    onChange={(e) => updateProviderField('custom', 'apiKey', e.target.value)}
                    placeholder="sk-..."
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 pr-10 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    aria-label={showKey.custom ? 'Скрыть ключ' : 'Показать ключ'}
                    onClick={() => setShowKey((p) => ({ ...p, custom: !p.custom }))}
                    className="absolute right-2.5 top-2.5 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  >
                    {showKey.custom ? (
                      <EyeOff aria-hidden="true" className="h-4 w-4" />
                    ) : (
                      <Eye aria-hidden="true" className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor="msc-custom-model"
                    className="text-xs font-semibold text-slate-800 dark:text-slate-200"
                  >
                    Модель
                  </label>
                  <button
                    type="button"
                    disabled={loadingModels === 'custom'}
                    onClick={() => void handleLoadModels('custom')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    <RefreshCw
                      aria-hidden="true"
                      className={`h-3 w-3 ${loadingModels === 'custom' ? 'animate-spin' : ''}`}
                    />
                    {loadingModels === 'custom' ? 'Загружаем...' : 'Загрузить доступные модели'}
                  </button>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  {activeModels.length > 0 && (
                    <select
                      aria-label="Выбрать модель OpenAI API"
                      value={
                        activeModels.includes(settings.providers.custom.model)
                          ? settings.providers.custom.model
                          : '__other__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__other__') {
                          updateProviderField('custom', 'model', e.target.value);
                        }
                      }}
                      className="max-w-[260px] rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      {activeModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                      <option value="__other__">Другая модель...</option>
                    </select>
                  )}
                  <input
                    id="msc-custom-model"
                    type="text"
                    value={settings.providers.custom.model}
                    onChange={(e) => updateProviderField('custom', 'model', e.target.value)}
                    placeholder="deepseek-chat"
                    className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                {activeModelsErr && (
                  <p className="mt-1.5 text-xs text-amber-800 dark:text-amber-300">
                    {activeModelsErr}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* GEMINI */}
          {activeProviderId === 'gemini' && (
            <div className="space-y-3.5">
              <div>
                <label
                  htmlFor="msc-gemini-key"
                  className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Google Gemini API Key
                </label>
                <div className="relative">
                  <input
                    id="msc-gemini-key"
                    type={showKey.gemini ? 'text' : 'password'}
                    value={settings.providers.gemini.apiKey}
                    onChange={(e) => updateProviderField('gemini', 'apiKey', e.target.value)}
                    placeholder="AIza..."
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 pr-10 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    aria-label={showKey.gemini ? 'Скрыть ключ' : 'Показать ключ'}
                    onClick={() => setShowKey((p) => ({ ...p, gemini: !p.gemini }))}
                    className="absolute right-2.5 top-2.5 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  >
                    {showKey.gemini ? (
                      <EyeOff aria-hidden="true" className="h-4 w-4" />
                    ) : (
                      <Eye aria-hidden="true" className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor="msc-gemini-model"
                    className="text-xs font-semibold text-slate-800 dark:text-slate-200"
                  >
                    Модель Gemini
                  </label>
                  <button
                    type="button"
                    disabled={loadingModels === 'gemini'}
                    onClick={() => void handleLoadModels('gemini')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                  >
                    <RefreshCw
                      aria-hidden="true"
                      className={`h-3 w-3 ${loadingModels === 'gemini' ? 'animate-spin' : ''}`}
                    />
                    {loadingModels === 'gemini' ? 'Загружаем...' : 'Загрузить доступные модели'}
                  </button>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  {activeModels.length > 0 && (
                    <select
                      aria-label="Выбрать модель Gemini"
                      value={
                        activeModels.includes(settings.providers.gemini.model)
                          ? settings.providers.gemini.model
                          : '__other__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__other__') {
                          updateProviderField('gemini', 'model', e.target.value);
                        }
                      }}
                      className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    >
                      {activeModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                      <option value="__other__">Другая модель...</option>
                    </select>
                  )}
                  <input
                    id="msc-gemini-model"
                    type="text"
                    value={settings.providers.gemini.model}
                    onChange={(e) => updateProviderField('gemini', 'model', e.target.value)}
                    placeholder="gemini-3.5-flash-lite"
                    className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                {activeModelsErr && (
                  <p className="mt-1.5 text-xs text-amber-800 dark:text-amber-300">
                    {activeModelsErr}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Fallback selector */}
          <div className="border-t border-slate-200 pt-3.5 dark:border-slate-800">
            <label
              htmlFor="msc-fallback-provider"
              className="mb-1 block text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              Резервный провайдер (если основной недоступен)
            </label>
            <select
              id="msc-fallback-provider"
              value={settings.fallbackProvider}
              onChange={(e) =>
                void onPersist({
                  ...settings,
                  fallbackProvider: e.target.value as FallbackProviderId,
                })
              }
              className="w-full max-w-sm rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {FALLBACK_OPTIONS.filter((o) => o.id !== activeProviderId).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </section>
      )}
    </div>
  );
};
