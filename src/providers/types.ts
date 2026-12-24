import type { ProviderId } from '../types';

export type ProviderErrorCode =
  | 'NO_API_KEY'
  | 'RATE_LIMIT'
  | 'AUTH_ERROR'
  | 'MODEL_NOT_FOUND'
  | 'OLLAMA_OFFLINE'
  | 'OLLAMA_CORS'
  | 'TIMEOUT'
  | 'NETWORK'
  | 'BAD_RESPONSE'
  | 'ABORTED'
  | 'UNKNOWN';

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly provider: ProviderId;
  readonly status?: number;
  readonly retryableForFallback: boolean;
  readonly details?: string;

  constructor(params: {
    message: string;
    code: ProviderErrorCode;
    provider: ProviderId;
    status?: number;
    retryableForFallback?: boolean;
    details?: string;
  }) {
    super(params.message);
    this.name = 'ProviderError';
    this.code = params.code;
    this.provider = params.provider;
    this.status = params.status;
    this.retryableForFallback = params.retryableForFallback ?? params.code !== 'ABORTED';
    this.details = params.details;
  }
}

export interface LlmJsonRequest {
  systemPrompt: string;
  userPrompt: string;
  geminiSchema?: Record<string, unknown>;
  /** Standard JSON Schema (Draft 7) used by Ollama native structured outputs. */
  jsonSchema?: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return (err as { name?: string }).name === 'AbortError';
}
