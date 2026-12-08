import type {
  IssueCategory,
  MscSettings,
  ParaphraseStyle,
  ProviderId,
  TextTone,
} from '../types';

export const MSC_STORAGE_KEYS = {
  SETTINGS: 'msc_settings',
  CUSTOM_DICTIONARY: 'msc_custom_dictionary',
  DISABLED_DOMAINS: 'msc_disabled_domains',
  UPDATE_STATE: 'msc_update_state',
  ONBOARDING_DONE: 'msc_onboarding_done',
} as const;

export const MSC_SHADOW_HOST_ID = 'msc-shadow-host';

export const MSC_EVENTS = {
  TRIGGER_DEEP_CHECK: 'msc:trigger-deep-check',
} as const;

export const DEFAULT_SETTINGS: MscSettings = {
  enabled: true,
  mode: 'auto',
  debounceMs: 1200,
  minWordsForDeepCheck: 3,
  theme: 'auto',
  tone: 'neutral',
  siteTones: {},
  primaryProvider: 'gemini',
  fallbackProvider: 'ollama',
  categories: {
    spelling: true,
    punctuation: true,
    logic: true,
    style: true,
  },
  enableYoification: false,
  enableLocalPunctuation: true,
  enableGlavredFilter: true,
  enableHumanizerFilter: true,
  enableLayoutFix: true,
  tautologyMode: 'soft',
  providers: {
    gemini: {
      apiKey: '',
      model: 'gemini-3.5-flash-lite',
    },
    ollama: {
      baseUrl: 'http://localhost:11434',
      model: 'qwen2.5:7b',
    },
    openrouter: {
      apiKey: '',
      model: 'google/gemma-3-27b-it:free',
    },
    groq: {
      apiKey: '',
      model: 'llama-3.3-70b-versatile',
    },
    custom: {
      baseUrl: 'http://localhost:1234/v1',
      apiKey: '',
      model: 'local-model',
      label: 'LM Studio / Кастомный API',
    },
  },
};

export interface CategoryMeta {
  id: IssueCategory;
  label: string;
  shortLabel: string;
  description: string;
  color: string;
  bgLight: string;
  bgDark: string;
  borderColor: string;
}

export const CATEGORY_META: Record<IssueCategory, CategoryMeta> = {
  spelling: {
    id: 'spelling',
    label: 'Орфография и опечатки',
    shortLabel: 'Орфография',
    description: 'Ошибки написания, опечатки, слитное/раздельное/дефисное написание, ёфикация',
    color: '#EF4444',
    bgLight: '#FEF2F2',
    bgDark: 'rgba(239, 68, 68, 0.16)',
    borderColor: '#FCA5A5',
  },
  punctuation: {
    id: 'punctuation',
    label: 'Пунктуация и грамматика',
    shortLabel: 'Пунктуация',
    description: 'Запятые, причастные и деепричастные обороты, вводные слова, согласование по Розенталю и Лопатину',
    color: '#F97316',
    bgLight: '#FFF7ED',
    bgDark: 'rgba(249, 115, 22, 0.16)',
    borderColor: '#FDBA74',
  },
  logic: {
    id: 'logic',
    label: 'Логика, смысл и структура',
    shortLabel: 'Логика и смысл',
    description: 'Нарушение логики, неестественный порядок слов, противоречия, канцелярит, плеоназмы и тавтологии',
    color: '#3B82F6',
    bgLight: '#EFF6FF',
    bgDark: 'rgba(59, 130, 246, 0.16)',
    borderColor: '#93C5FD',
  },
  style: {
    id: 'style',
    label: 'Стилистика и замена слов',
    shortLabel: 'Стилистика',
    description: 'Точные синонимы, устранение повторов в соседних предложениях, улучшение ритма и читаемости',
    color: '#8B5CF6',
    bgLight: '#F5F3FF',
    bgDark: 'rgba(139, 92, 246, 0.16)',
    borderColor: '#C4B5FD',
  },
};

export interface ProviderMeta {
  id: ProviderId;
  name: string;
  shortName: string;
  badge: string;
  description: string;
  requiresKey: boolean;
  defaultModels: Array<{ id: string; label: string }>;
}

export const PROVIDER_META: Record<ProviderId, ProviderMeta> = {
  gemini: {
    id: 'gemini',
    name: 'Google Gemini (Free Tier)',
    shortName: 'Gemini',
    badge: 'Бесплатный ключ',
    description: 'Модели Gemini Flash через Google AI Studio, хорошо работают с русским языком.',
    requiresKey: true,
    defaultModels: [
      { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (Рекомендуется · Макс. лимиты)' },
      { id: 'gemini-3.5-flash', label: 'gemini-3.5-flash (Глубокий анализ)' },
      { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash' },
    ],
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama (Локально)',
    shortName: 'Ollama',
    badge: '100% приватно · 0 лимитов',
    description: 'Локальная нейросеть на вашем компьютере. Текст никуда не отправляется, без ограничений.',
    requiresKey: false,
    defaultModels: [
      { id: 'qwen2.5:7b', label: 'qwen2.5:7b (Хороший русский)' },
      { id: 'qwen2.5:3b', label: 'qwen2.5:3b (Лёгкая и быстрая)' },
      { id: 'gemma3:4b', label: 'gemma3:4b' },
      { id: 'gemma2:9b', label: 'gemma2:9b' },
      { id: 'llama3.1:8b', label: 'llama3.1:8b' },
    ],
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter (:free)',
    shortName: 'OpenRouter',
    badge: 'Бесплатные модели',
    description: 'Агрегатор с бесплатными моделями с суффиксом :free (Gemma, Qwen, Llama).',
    requiresKey: true,
    defaultModels: [
      { id: 'google/gemma-3-27b-it:free', label: 'Gemma 3 27B (:free)' },
      { id: 'qwen/qwen3-14b:free', label: 'Qwen 3 14B (:free)' },
      { id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Llama 3.3 70B (:free)' },
      { id: 'mistralai/mistral-small-3.1-24b-instruct:free', label: 'Mistral Small 3.1 (:free)' },
    ],
  },
  groq: {
    id: 'groq',
    name: 'Groq (Free Tier)',
    shortName: 'Groq',
    badge: 'Быстрый API',
    description: 'Быстрый бесплатный API для открытых моделей Llama, Qwen и GPT-OSS.',
    requiresKey: true,
    defaultModels: [
      { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B (Сильный русский)' },
      { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B (Быстрая)' },
      { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile' },
      { id: 'qwen/qwen3-32b', label: 'Qwen 3 32B' },
    ],
  },
  custom: {
    id: 'custom',
    name: 'Кастомный OpenAI API',
    shortName: 'Кастомный',
    badge: 'LM Studio / Свой сервер',
    description: 'Любой OpenAI-совместимый endpoint: LM Studio, vLLM, LocalAI или сторонние бесплатные API.',
    requiresKey: false,
    defaultModels: [
      { id: 'local-model', label: 'local-model' },
    ],
  },
};

export const TONE_LABELS: Record<TextTone, { label: string; hint: string }> = {
  neutral: { label: 'Нейтральный', hint: 'Обычный спокойный русский язык' },
  formal: { label: 'Деловой', hint: 'Сдержанный, чёткий, без разговорных слов' },
  friendly: { label: 'Дружелюбный', hint: 'Живой, тёплый и понятный' },
  academic: { label: 'Научный / учебный', hint: 'Точная терминология и строгая логика' },
  journalistic: { label: 'Публицистический', hint: 'Выразительный, ритмичный, без канцелярита' },
};

export const PARAPHRASE_STYLES: Array<{
  id: ParaphraseStyle;
  label: string;
  shortLabel: string;
}> = [
  { id: 'humanize', label: 'Очеловечить', shortLabel: 'Очеловечить' },
  { id: 'clearer', label: 'Яснее и проще', shortLabel: 'Яснее' },
  { id: 'fix_logic', label: 'Исправить логику', shortLabel: 'Логика' },
  { id: 'shorter', label: 'Короче', shortLabel: 'Короче' },
  { id: 'formal', label: 'Деловой', shortLabel: 'Деловой' },
  { id: 'friendly', label: 'Дружелюбный', shortLabel: 'Дружелюбно' },
];
