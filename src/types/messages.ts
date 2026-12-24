import type {
  CheckResult,
  DetectedTone,
  OllamaModelsResult,
  ParaphraseResult,
  ParaphraseStyle,
  ProviderId,
  ProviderTestResult,
  SynonymsResult,
  TextIssue,
  TextTone,
  UpdateCheckResult,
} from './index';

export type MscMessage =
  | {
      type: 'msc:local-check';
      requestId: string;
      text: string;
    }
  | {
      type: 'msc:deep-check';
      requestId: string;
      fieldId: string;
      text: string;
      tone?: TextTone;
      forceRefresh?: boolean;
    }
  | {
      type: 'msc:deep-check-progress';
      requestId: string;
      fieldId: string;
      completedBatches: number;
      totalBatches: number;
      issues: TextIssue[];
      detectedTone?: DetectedTone;
    }
  | {
      type: 'msc:cancel-check';
      fieldId: string;
    }
  | {
      type: 'msc:synonyms';
      requestId: string;
      word: string;
      sentenceContext: string;
    }
  | {
      type: 'msc:paraphrase';
      requestId: string;
      text: string;
      style: ParaphraseStyle;
      fullContext?: string;
    }
  | {
      type: 'msc:test-provider';
      provider: ProviderId;
      overrideConfig?: Record<string, string>;
    }
  | {
      type: 'msc:ollama-models';
      baseUrl: string;
    }
  | {
      type: 'msc:gemini-models';
      apiKey: string;
    }
  | {
      type: 'msc:openai-models';
      provider: 'pollinations' | 'custom';
      baseUrl: string;
      apiKey: string;
    }
  | {
      type: 'msc:add-dictionary-word';
      word: string;
    }
  | {
      type: 'msc:clear-cache';
    }
  | {
      type: 'msc:open-options';
    }
  | {
      type: 'msc:switch-provider';
      provider: ProviderId;
    }
  | {
      type: 'msc:trigger-deep-check';
    }
  | {
      type: 'msc:context-check';
      text: string;
    }
  | {
      type: 'msc:check-update';
      force?: boolean;
    }
  | {
      type: 'msc:dismiss-update';
      version: string;
    }
  | {
      type: 'msc:set-cloud-consent';
      granted: boolean;
    }
  | {
      type: 'msc:mark-sentences-clean';
      sentences: string[];
      tone?: TextTone;
    };

export interface MscResponseMap {
  'msc:local-check': CheckResult;
  'msc:deep-check': CheckResult;
  'msc:cancel-check': { ok: boolean };
  'msc:synonyms': SynonymsResult;
  'msc:paraphrase': ParaphraseResult;
  'msc:test-provider': ProviderTestResult;
  'msc:ollama-models': OllamaModelsResult;
  'msc:gemini-models': OllamaModelsResult;
  'msc:openai-models': OllamaModelsResult;
  'msc:add-dictionary-word': { ok: boolean; dictionary: string[] };
  'msc:clear-cache': { ok: boolean };
  'msc:open-options': { ok: boolean };
  'msc:switch-provider': { ok: boolean; error?: string };
  'msc:trigger-deep-check': { ok: boolean };
  'msc:context-check': { ok: boolean };
  'msc:mark-sentences-clean': { ok: boolean; cached: number };
  'msc:check-update': UpdateCheckResult;
  'msc:dismiss-update': { ok: boolean };
  'msc:set-cloud-consent': { ok: boolean; cloudConsentGranted: boolean; offlineOnly?: boolean };
}
