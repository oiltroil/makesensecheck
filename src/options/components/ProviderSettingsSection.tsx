import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Shield, Wifi } from 'lucide-react';
import type {
  FallbackProviderId,
  MscSettings,
  OllamaModelsResult,
  ProviderId,
  ProviderTestResult,
} from '../../types';
import type { MscMessage } from '../../types/messages';
import { isLocalOnlyProvider } from '../../core/urlSafety';
import { ModelPickerField } from './ModelPickerField';
import { SecretInputField } from './SecretInputField';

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
  { id: 'pollinations', label: 'Pollinations (облако)' },
  { id: 'custom', label: 'Свой OpenAI API' },
  { id: 'gemini', label: 'Gemini (Google API)' },
];

const MODE_CARDS: Array<{
  id: AiModeSelection;
  title: string;
  subtitle: string;
  privacy: string;
}> = [
  {
    id: 'offline',
    title: 'Только офлайн',
    subtitle: 'Орфография, раскладка и базовая пунктуация',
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
    title: 'Pollinations',
    subtitle: 'Облачный шлюз по API-ключу (enter.pollinations.ai)',
    privacy: 'Свой ключ',
  },
  {
    id: 'custom',
    title: 'Свой OpenAI API',
    subtitle: 'DeepSeek, OpenRouter, Groq, Z.AI, прокси',
    privacy: 'Свой ключ',
  },
  {
    id: 'gemini',
    title: 'Google Gemini',
    subtitle: 'Официальный Google AI API со своим ключом',
    privacy: 'Свой ключ',
  },
];

interface ProviderSettingsSectionProps {
  settings: MscSettings;
  onPersist: (next: MscSettings) => void | Promise<void>;
  onPersistDebounced?: (next: MscSettings) => void;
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
  onPersistDebounced,
  sendMsg,
}) => {
  const activeMode = resolveActiveAiMode(settings);
  const [testing, setTesting] = useState<ProviderId | null>(null);
  const [testResults, setTestResults] = useState<Partial<Record<ProviderId, ProviderTestResult>>>({});
  const [modelsList, setModelsList] = useState<Partial<Record<ProviderId, string[]>>>({});
  const [loadingModels, setLoadingModels] = useState<ProviderId | null>(null);
  const [modelsErr, setModelsErr] = useState<Partial<Record<ProviderId, string | null>>>({});

  const selectMode = (mode: AiModeSelection) => {
    if (mode === 'offline') {
      void onPersist({ ...settings, offlineOnly: true });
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
    const save = onPersistDebounced ?? onPersist;
    void save({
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
    const rawConfig = settings.providers[provider] as unknown as Record<string, string>;
    try {
      const result = await sendMsg<ProviderTestResult>({
        type: 'msc:test-provider',
        provider,
        overrideConfig: { ...rawConfig },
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

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Режим проверки и ИИ
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            Словарь работает во всех режимах. Для проверки смысла и стиля можно подключить ИИ.
          </p>
        </div>

        <div className="provider-cards grid">
          {MODE_CARDS.map((card) => {
            const selected = activeMode === card.id;
            return (
              <button
                key={card.id}
                type="button"
                aria-pressed={selected}
                onClick={() => selectMode(card.id)}
                className={`flex flex-col border p-4 text-left transition-colors ${
                  selected
                    ? 'border-brand-600 bg-brand-50/70 text-slate-900 dark:border-brand-400 dark:bg-brand-950/40 dark:text-slate-100'
                    : 'border-slate-200 bg-slate-50/60 text-slate-800 hover:border-slate-300 hover:bg-white dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-200 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-sm font-bold">{card.title}</span>
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                      selected
                        ? 'bg-brand-600 text-white dark:bg-brand-400 dark:text-[#081715]'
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
                className="h-4 w-4 accent-brand-600"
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
            <Shield aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-brand-600 dark:text-brand-400" />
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-brand-700 disabled:opacity-60 dark:bg-brand-400 dark:text-[#081715] dark:hover:bg-brand-300"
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
              <ModelPickerField
                id="msc-ollama-model"
                label="Локальная модель"
                selectAriaLabel="Выбрать установленную модель Ollama"
                value={settings.providers.ollama.model}
                placeholder="qwen2.5:7b"
                models={activeModels}
                loading={loadingModels === 'ollama'}
                loadLabel="Найти установленные модели"
                error={activeModelsErr}
                onLoadModels={() => void handleLoadModels('ollama')}
                onChange={(v) => updateProviderField('ollama', 'model', v)}
              />
            </div>
          )}

          {activeProviderId === 'pollinations' && (
            <div className="space-y-3.5">
              <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                Для стабильной работы Pollinations нужен API-ключ с enter.pollinations.ai (шлюз gen.pollinations.ai). Анонимный доступ без ключа на стороне сервиса ограничен или возвращает ошибку модели.
              </p>
              <SecretInputField
                id="msc-pollinations-key"
                label="API-ключ Pollinations"
                value={settings.providers.pollinations.apiKey}
                placeholder="Ключ с enter.pollinations.ai"
                onChange={(v) => updateProviderField('pollinations', 'apiKey', v)}
              />
              <ModelPickerField
                id="msc-pollinations-model"
                label="Модель"
                selectAriaLabel="Выбрать модель Pollinations"
                value={settings.providers.pollinations.model}
                placeholder="openai"
                models={activeModels}
                loading={loadingModels === 'pollinations'}
                loadLabel="Обновить список моделей"
                error={activeModelsErr}
                onLoadModels={() => void handleLoadModels('pollinations')}
                onChange={(v) => updateProviderField('pollinations', 'model', v)}
              />
            </div>
          )}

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
                          void requestCustomOriginPermission(preset.url);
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
                            ? 'border-brand-600 bg-brand-50 text-brand-800 dark:border-brand-400 dark:bg-brand-950/60 dark:text-brand-300'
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

              <SecretInputField
                id="msc-custom-key"
                label="API-ключ (для локального LM Studio можно оставить пустым)"
                value={settings.providers.custom.apiKey}
                placeholder="sk-..."
                onChange={(v) => updateProviderField('custom', 'apiKey', v)}
              />

              <ModelPickerField
                id="msc-custom-model"
                label="Модель"
                selectAriaLabel="Выбрать модель OpenAI API"
                value={settings.providers.custom.model}
                placeholder="deepseek-chat"
                models={activeModels}
                loading={loadingModels === 'custom'}
                loadLabel="Загрузить доступные модели"
                error={activeModelsErr}
                onLoadModels={() => void handleLoadModels('custom')}
                onChange={(v) => updateProviderField('custom', 'model', v)}
              />
            </div>
          )}

          {activeProviderId === 'gemini' && (
            <div className="space-y-3.5">
              <SecretInputField
                id="msc-gemini-key"
                label="Google Gemini API Key"
                value={settings.providers.gemini.apiKey}
                placeholder="AIza..."
                onChange={(v) => updateProviderField('gemini', 'apiKey', v)}
              />
              <ModelPickerField
                id="msc-gemini-model"
                label="Модель Gemini"
                selectAriaLabel="Выбрать модель Gemini"
                value={settings.providers.gemini.model}
                placeholder="gemini-3.5-flash-lite"
                models={activeModels}
                loading={loadingModels === 'gemini'}
                loadLabel="Загрузить доступные модели"
                error={activeModelsErr}
                onLoadModels={() => void handleLoadModels('gemini')}
                onChange={(v) => updateProviderField('gemini', 'model', v)}
              />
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
