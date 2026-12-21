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
  offlineOnly: true,
  mode: 'manual',
  cloudConsentGranted: false,
  debounceMs: 1200,
  minWordsForDeepCheck: 3,
  theme: 'auto',
  overlayTheme: 'auto',
  tone: 'neutral',
  siteTones: {},
  primaryProvider: 'ollama',
  fallbackProvider: 'none',
  categories: {
    spelling: true,
    punctuation: true,
    logic: true,
    style: true,
  },
  enableYoification: false,
  enableLocalPunctuation: true,
  allowMissingFinalPeriod: false,
  enableAutoDash: false,
  enableTypographyQuotes: false,
  enableGlavredFilter: false,
  enableHumanizerFilter: false,
  enableLongSentenceHint: false,
  enableLayoutFix: true,
  enableFillerWords: false,
  enableEuphonyCheck: false,
  enableConsistencyCheck: false,
  enableSelectionToolbar: false,
  suppressNativeSpellcheck: true,
  enablePreSendGuard: false,
  preSendGuardDomains: [],
  teamStopWords: [],
  tautologyMode: 'off',
  customStyleGuide: '',
  providers: {
    pollinations: {
      apiKey: '',
      model: 'openai',
    },
    zai: {
      apiKey: '',
      model: 'glm-4.5-flash',
    },
    github: {
      apiKey: '',
      model: 'openai/gpt-4.1-mini',
    },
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
      model: 'qwen/qwen3-14b:free',
    },
    groq: {
      apiKey: '',
      model: 'openai/gpt-oss-120b',
    },
    custom: {
      baseUrl: 'http://localhost:1234/v1',
      apiKey: '',
      model: 'local-model',
      label: 'LM Studio / Кастомный API',
    },
  },
};

export const PROVIDER_ORDER: ProviderId[] = [
  'pollinations',
  'zai',
  'ollama',
  'gemini',
  'groq',
  'github',
  'openrouter',
  'custom',
];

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
    color: '#DC2626',
    bgLight: '#FEF2F2',
    bgDark: 'rgba(248, 113, 113, 0.16)',
    borderColor: '#FCA5A5',
  },
  punctuation: {
    id: 'punctuation',
    label: 'Пунктуация и грамматика',
    shortLabel: 'Пунктуация',
    description: 'Запятые, причастные и деепричастные обороты, вводные слова, согласование по Розенталю и Лопатину',
    color: '#C2410C',
    bgLight: '#FFF7ED',
    bgDark: 'rgba(251, 146, 60, 0.16)',
    borderColor: '#FDBA74',
  },
  logic: {
    id: 'logic',
    label: 'Логика, смысл и структура',
    shortLabel: 'Логика и смысл',
    description: 'Нарушение логики, неестественный порядок слов, противоречия, канцелярит, плеоназмы и тавтологии',
    color: '#1D4ED8',
    bgLight: '#EFF6FF',
    bgDark: 'rgba(96, 165, 250, 0.16)',
    borderColor: '#93C5FD',
  },
  style: {
    id: 'style',
    label: 'Стилистика и замена слов',
    shortLabel: 'Стилистика',
    description: 'Точные синонимы, устранение повторов в соседних предложениях, улучшение ритма и читаемости',
    color: '#6D28D9',
    bgLight: '#F5F3FF',
    bgDark: 'rgba(192, 132, 252, 0.16)',
    borderColor: '#C4B5FD',
  },
};

export interface ProviderMeta {
  id: ProviderId;
  name: string;
  shortName: string;
  badge: string;
  vpnRequired: boolean;
  vpnLabel: string;
  russianRating: 1 | 2 | 3 | 4 | 5;
  russianQualityLabel: string;
  recommendedModel: string;
  description: string;
  requiresKey: boolean;
  defaultModels: Array<{ id: string; label: string }>;
}

export const PROVIDER_META: Record<ProviderId, ProviderMeta> = {
  pollinations: {
    id: 'pollinations',
    name: 'Pollinations (по API-ключу)',
    shortName: 'Pollinations',
    badge: 'Нужен API-ключ',
    vpnRequired: false,
    vpnLabel: 'Без VPN · нужен ключ',
    russianRating: 4,
    russianQualityLabel: 'Зависит от модели',
    recommendedModel: 'openai',
    description: 'Облачный шлюз Pollinations (gen.pollinations.ai). Нужен API-ключ с enter.pollinations.ai: анонимный доступ без ключа на стороне сервиса ограничен или возвращает ошибку модели.',
    requiresKey: true,
    defaultModels: [
      { id: 'openai', label: 'openai (Автовыбор модели, по API-ключу)' },
      { id: 'openai/gpt-5.4-nano', label: 'openai/gpt-5.4-nano (Быстрая, по API-ключу)' },
    ],
  },
  zai: {
    id: 'zai',
    name: 'Z.ai (GLM-Flash · Free)',
    shortName: 'Z.ai',
    badge: 'Без VPN · Бесплатно',
    vpnRequired: false,
    vpnLabel: 'Без VPN · Бесплатно',
    russianRating: 4,
    russianQualityLabel: 'Русский 4/5 (GLM-Flash)',
    recommendedModel: 'glm-4.5-flash',
    description: 'Официальный API Zhipu / Z.ai: модели линейки Flash бесплатны без привязки карты и работают в РФ без VPN.',
    requiresKey: true,
    defaultModels: [
      { id: 'glm-4.5-flash', label: 'glm-4.5-flash (Русский 4/5 · Бесплатно без VPN)' },
      { id: 'glm-4.7-flash', label: 'glm-4.7-flash (Русский 4/5 · Новая бесплатная)' },
      { id: 'glm-4-flash', label: 'glm-4-flash (Русский 4/5 · Быстрая бесплатная)' },
    ],
  },
  ollama: {
    id: 'ollama',
    name: 'Ollama (Локально)',
    shortName: 'Ollama',
    badge: 'Локально · 0 лимитов',
    vpnRequired: false,
    vpnLabel: 'Локально · без VPN',
    russianRating: 4,
    russianQualityLabel: 'Русский 4/5 (Qwen 2.5 7B)',
    recommendedModel: 'qwen2.5:7b',
    description: 'Локальная нейросеть на вашем компьютере. Текст никуда не отправляется, VPN и интернет не нужны.',
    requiresKey: false,
    defaultModels: [
      { id: 'qwen2.5:7b', label: 'qwen2.5:7b (Русский 4/5 · Оптимально для 6+ ГБ VRAM)' },
      { id: 'qwen2.5:3b', label: 'qwen2.5:3b (Русский 3/5 · Лёгкая для слабых ПК)' },
      { id: 'gemma3:4b', label: 'gemma3:4b (Русский 4/5 · Компактная)' },
      { id: 'gemma2:9b', label: 'gemma2:9b (Русский 4/5 · Требует 8+ ГБ VRAM)' },
      { id: 'llama3.1:8b', label: 'llama3.1:8b (Русский 3/5)' },
    ],
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini (Free Tier)',
    shortName: 'Gemini',
    badge: 'Нужен VPN (РФ)',
    vpnRequired: true,
    vpnLabel: 'Нужен VPN (РФ)',
    russianRating: 5,
    russianQualityLabel: 'Русский 5/5 (Топ с VPN)',
    recommendedModel: 'gemini-3.5-flash-lite',
    description: 'Модели Gemini Flash через Google AI Studio: сильная пунктуация и логика на русском, но в РФ нужен VPN.',
    requiresKey: true,
    defaultModels: [
      { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite (Русский 5/5 · Макс. лимиты)' },
      { id: 'gemini-3.5-flash', label: 'gemini-3.5-flash (Русский 5/5 · Глубокий анализ)' },
      { id: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Русский 5/5)' },
    ],
  },
  groq: {
    id: 'groq',
    name: 'Groq (Free Tier)',
    shortName: 'Groq',
    badge: 'Нужен VPN (РФ)',
    vpnRequired: true,
    vpnLabel: 'Нужен VPN (РФ)',
    russianRating: 5,
    russianQualityLabel: 'Русский 5/5 (Очень быстрый)',
    recommendedModel: 'openai/gpt-oss-120b',
    description: 'Очень быстрый бесплатный API для GPT-OSS, Qwen и Llama, но в РФ требует VPN.',
    requiresKey: true,
    defaultModels: [
      { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B (Русский 5/5 · Топ в Groq)' },
      { id: 'qwen/qwen3-32b', label: 'Qwen 3 32B (Русский 4/5)' },
      { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile (Русский 4/5)' },
      { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B (Русский 4/5 · Самая быстрая)' },
    ],
  },
  github: {
    id: 'github',
    name: 'GitHub Models (Free)',
    shortName: 'GitHub',
    badge: 'Нужен VPN (РФ)',
    vpnRequired: true,
    vpnLabel: 'Нужен VPN (РФ)',
    russianRating: 5,
    russianQualityLabel: 'Русский 5/5 (GPT-4.1)',
    recommendedModel: 'openai/gpt-4.1-mini',
    description: 'Бесплатный доступ к GPT-4.1 mini, GPT-4o mini, Llama и Mistral по токену GitHub (в РФ нужен VPN).',
    requiresKey: true,
    defaultModels: [
      { id: 'openai/gpt-4.1-mini', label: 'openai/gpt-4.1-mini (Русский 5/5 · Топ с VPN)' },
      { id: 'openai/gpt-4o-mini', label: 'openai/gpt-4o-mini (Русский 5/5 · Быстрая)' },
      { id: 'meta/Llama-3.3-70B-Instruct', label: 'Llama 3.3 70B (Русский 4/5)' },
      { id: 'mistral-ai/mistral-small-2503', label: 'Mistral Small (Русский 4/5)' },
    ],
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter (:free)',
    shortName: 'OpenRouter',
    badge: 'Нужен VPN (РФ)',
    vpnRequired: true,
    vpnLabel: 'Нужен VPN (РФ)',
    russianRating: 4,
    russianQualityLabel: 'Русский 4/5 (Qwen / Gemma)',
    recommendedModel: 'qwen/qwen3-14b:free',
    description: 'Агрегатор с бесплатными моделями :free (Qwen, Gemma, Mistral, Llama); для POST-запросов из РФ нужен VPN.',
    requiresKey: true,
    defaultModels: [
      { id: 'qwen/qwen3-14b:free', label: 'Qwen 3 14B (:free · Русский 4/5)' },
      { id: 'google/gemma-3-27b-it:free', label: 'Gemma 3 27B (:free · Русский 4/5)' },
      { id: 'mistralai/mistral-small-3.1-24b-instruct:free', label: 'Mistral Small 3.1 (:free · Русский 4/5)' },
      { id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Llama 3.3 70B (:free · Русский 4/5)' },
    ],
  },
  custom: {
    id: 'custom',
    name: 'Кастомный OpenAI API',
    shortName: 'Кастомный',
    badge: 'DeepSeek / LM Studio / Свой',
    vpnRequired: false,
    vpnLabel: 'Зависит от сервера',
    russianRating: 4,
    russianQualityLabel: 'Зависит от модели',
    recommendedModel: 'local-model',
    description: 'Любой OpenAI-совместимый адрес: DeepSeek API и SambaNova (работают без VPN), LM Studio, vLLM или свой прокси.',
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
  { id: 'soften', label: 'Смягчить тон', shortLabel: 'Смягчить' },
  { id: 'clearer', label: 'Яснее и проще', shortLabel: 'Яснее' },
  { id: 'fix_logic', label: 'Исправить логику', shortLabel: 'Логика' },
  { id: 'shorter', label: 'Короче', shortLabel: 'Короче' },
  { id: 'formal', label: 'Деловой', shortLabel: 'Деловой' },
  { id: 'friendly', label: 'Дружелюбный', shortLabel: 'Дружелюбно' },
];
