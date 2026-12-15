export type IssueCategory = 'spelling' | 'punctuation' | 'logic' | 'style';

export type IssueSource = 'local' | 'llm';

export type ProviderId =
  | 'pollinations'
  | 'zai'
  | 'ollama'
  | 'gemini'
  | 'groq'
  | 'github'
  | 'openrouter'
  | 'custom';

export type FallbackProviderId = ProviderId | 'none';

export type CheckMode = 'auto' | 'manual';

export type TautologyMode = 'off' | 'soft' | 'strict';

export type ThemeMode = 'auto' | 'light' | 'dark';

export type TextTone =
  | 'neutral'
  | 'formal'
  | 'friendly'
  | 'academic'
  | 'journalistic';

export type ParaphraseStyle =
  | 'humanize'
  | 'soften'
  | 'clearer'
  | 'fix_logic'
  | 'shorter'
  | 'formal'
  | 'friendly';

export interface RawLlmIssue {
  id: string;
  category: IssueCategory;
  originalFragment: string;
  contextSnippet: string;
  replacements: string[];
  explanation: string;
}

export interface TextIssue extends RawLlmIssue {
  startOffset: number;
  endOffset: number;
  source: IssueSource;
  sentenceHash?: string;
}

export interface GeminiConfig {
  apiKey: string;
  model: string;
}

export interface OllamaConfig {
  baseUrl: string;
  model: string;
}

export interface OpenRouterConfig {
  apiKey: string;
  model: string;
}

export interface GroqConfig {
  apiKey: string;
  model: string;
}

export interface PollinationsConfig {
  apiKey: string;
  model: string;
}

export interface GithubModelsConfig {
  apiKey: string;
  model: string;
}

export interface ZaiConfig {
  apiKey: string;
  model: string;
}

export interface CustomProviderConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  label: string;
}

export interface EnabledCategories {
  spelling: boolean;
  punctuation: boolean;
  logic: boolean;
  style: boolean;
}

export interface MscSettings {
  enabled: boolean;
  offlineOnly?: boolean;
  mode: CheckMode;
  cloudConsentGranted: boolean;
  debounceMs: number;
  minWordsForDeepCheck: number;
  theme: ThemeMode;
  tone: TextTone;
  siteTones: Record<string, TextTone>;
  primaryProvider: ProviderId;
  fallbackProvider: FallbackProviderId;
  categories: EnabledCategories;
  enableYoification: boolean;
  enableLocalPunctuation: boolean;
  enableAutoDash?: boolean;
  enableGlavredFilter: boolean;
  enableHumanizerFilter: boolean;
  enableLongSentenceHint: boolean;
  enableLayoutFix: boolean;
  enableFillerWords?: boolean;
  enableEuphonyCheck?: boolean;
  enableConsistencyCheck?: boolean;
  enableSelectionToolbar?: boolean;
  teamStopWords?: Array<{ word: string; replacement?: string }>;
  tautologyMode: TautologyMode;
  customStyleGuide: string;
  providers: {
    pollinations: PollinationsConfig;
    zai: ZaiConfig;
    github: GithubModelsConfig;
    gemini: GeminiConfig;
    ollama: OllamaConfig;
    openrouter: OpenRouterConfig;
    groq: GroqConfig;
    custom: CustomProviderConfig;
  };
}

export interface FallbackNotice {
  fromProvider: ProviderId;
  toProvider: ProviderId;
  reason: string;
}

export interface DetectedTone {
  label: string;
  sentiment: 'positive' | 'neutral' | 'formal' | 'caution';
  tip?: string;
}

export interface StructureHint {
  ok: boolean;
  summary: string;
}

export interface StructureIssueItem {
  problem: string;
  advice: string;
}

export interface StructureAnalysisResult {
  original: string;
  flowScore: number;
  summary: string;
  problems: StructureIssueItem[];
  restructured: string;
  providerUsed?: ProviderId;
  fallbackNotice?: FallbackNotice;
  error?: string;
}

export interface CheckResult {
  issues: TextIssue[];
  detectedTone?: DetectedTone;
  structureHint?: StructureHint;
  providerUsed?: ProviderId;
  fallbackNotice?: FallbackNotice;
  cachedSentences?: number;
  analyzedSentences?: number;
  durationMs: number;
  error?: string;
  errorCode?: string;
}

export interface SynonymsResult {
  word: string;
  synonyms: Array<{
    word: string;
    nuance: string;
  }>;
  providerUsed?: ProviderId;
  fallbackNotice?: FallbackNotice;
  error?: string;
}

export interface ParaphraseResult {
  original: string;
  rewritten: string;
  notes?: string;
  style: ParaphraseStyle;
  providerUsed?: ProviderId;
  fallbackNotice?: FallbackNotice;
  error?: string;
}

export interface ProviderTestResult {
  ok: boolean;
  provider: ProviderId;
  latencyMs: number;
  message: string;
  details?: string;
}

export interface OllamaModelsResult {
  ok: boolean;
  models: string[];
  error?: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  sizeFormatted?: string;
  updatedAt?: string;
  downloadUrl: string;
  releaseUrl: string;
  installGuideUrl: string;
  checkedAt: number;
  dismissedVersion?: string;
  error?: string;
}

export interface WeeklyStats {
  weekKey: string;
  fixesApplied: number;
  cleanChecks: number;
  charsChecked?: number;
  byCategory: Record<IssueCategory, number>;
}

export interface CheckHistoryEntry {
  id: string;
  createdAt: number;
  originalText: string;
  fixedText?: string;
  issuesCount: number;
  mode: 'local' | 'deep';
}
