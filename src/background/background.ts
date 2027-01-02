import type {
  CheckResult,
  DetectedTone,
  FallbackNotice,
  MscSettings,
  ParaphraseResult,
  ProviderId,
  RawLlmIssue,
  SynonymsResult,
  TextIssue,
  TextTone,
} from '../types';
import type { MscMessage } from '../types/messages';
import { respectFinalPeriod, reviewAiIssue } from '../core/aiReview';
import { repairAiIssueReplacements, repairAiRussianText } from '../core/aiSpellingGuard';
import {
  chooseBatchConcurrency,
  collectLocalSpellingHints,
  selectSentencesForAi,
} from '../core/aiTriage';
import { anchorIssuesToText } from '../core/fragmentMatcher';
import {
  getFastDictLoadStats,
  getFastRussianDictionary,
  isFastRussianDictionaryLoaded,
  runLocalSpellcheck,
} from '../core/localSpellcheck';
import {
  ensureRussianMorphLoaded,
  getLoadedRussianMorph,
  getMorphLoadMs,
} from '../core/russianMorphAnalyzer';
import { mergeReviewedIssues } from '../core/issueRanges';
import { hashString, SessionLruCache } from '../core/lruCache';
import {
  buildDeepCheckSystemPrompt,
  buildDeepCheckUserPrompt,
  buildParaphraseSystemPrompt,
  buildParaphraseUserPrompt,
  buildSynonymsSystemPrompt,
  buildSynonymsUserPrompt,
  GEMINI_CHECK_SCHEMA,
  GEMINI_PARAPHRASE_SCHEMA,
  GEMINI_SYNONYMS_SCHEMA,
  OLLAMA_CHECK_SCHEMA,
  OLLAMA_PARAPHRASE_SCHEMA,
  OLLAMA_SYNONYMS_SCHEMA,
} from '../core/prompts';
import { splitIntoSentences } from '../core/sentenceSplitter';
import { findTautologyGroups } from '../core/tautologyDetector';
import {
  addWordToCustomDictionary,
  getCustomDictionary,
  getDisabledDomains,
  getSettings,
  isDomainInList,
  updateSettings,
} from '../core/storage';
import { MSC_STORAGE_KEYS, PROVIDER_META, PROVIDER_ORDER } from '../core/constants';
import {
  applyPrivacyGateToSettings,
  containsSensitiveSecret,
  isExtensionUiSender,
  isLocalOnlyProvider,
  sanitizeMentionsForLlm,
} from '../core/urlSafety';
import { checkForExtensionUpdate, dismissUpdateVersion } from '../core/updateChecker';
import {
  parseCheckResponseJson,
  parseParaphraseJson,
  parseSynonymsJson,
} from '../providers/jsonParser';
import { fetchGeminiModels } from '../providers/geminiProvider';
import { clearOllamaCompatCache, fetchOllamaModels } from '../providers/ollamaProvider';
import {
  clearOpenAiCompatHintsCache,
  fetchOpenAiCompatModels,
} from '../providers/openaiCompatProvider';
import {
  clearProviderLatencyCache,
  executeWithFallback,
  isProviderEndpointSlow,
  testProviderConnection,
} from '../providers/providerManager';
import { isAbortError, ProviderError } from '../providers/types';

// Hybrid MV3 caches (RAM + chrome.storage.session) so cached sentences survive SW idle termination
type CachedIssue = RawLlmIssue & { includesNext?: boolean };
const sentenceLruCache = new SessionLruCache<CachedIssue[]>(
  'msc_cache_sentences',
  600,
  45 * 60 * 1000,
  300
);
const synonymsLruCache = new SessionLruCache<Array<{ word: string; nuance: string }>>(
  'msc_cache_synonyms',
  250,
  30 * 60 * 1000,
  150
);
const toneLruCache = new SessionLruCache<DetectedTone>(
  'msc_cache_tones',
  150,
  30 * 60 * 1000,
  100
);

// Active AbortControllers per tab+field so outdated requests are canceled immediately
const activeFieldControllers = new Map<string, AbortController>();

// In-memory SW cache for hot local-check config (invalidated immediately on storage changes)
let cachedSettings: MscSettings | null = null;
let cachedCustomDict: string[] | null = null;
let cachedDisabledDomains: string[] | null = null;

chrome.storage?.onChanged?.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (changes[MSC_STORAGE_KEYS.SETTINGS]) cachedSettings = null;
  if (changes[MSC_STORAGE_KEYS.CUSTOM_DICTIONARY]) cachedCustomDict = null;
  if (changes[MSC_STORAGE_KEYS.DISABLED_DOMAINS]) cachedDisabledDomains = null;
});

async function getCachedSettings(): Promise<MscSettings> {
  if (cachedSettings) return cachedSettings;
  const s = await getSettings();
  cachedSettings = s;
  return s;
}

async function getCachedCustomDictionary(): Promise<string[]> {
  if (cachedCustomDict) return cachedCustomDict;
  const d = await getCustomDictionary();
  cachedCustomDict = d;
  return d;
}

async function getCachedDisabledDomains(): Promise<string[]> {
  if (cachedDisabledDomains) return cachedDisabledDomains;
  const d = await getDisabledDomains();
  cachedDisabledDomains = d;
  return d;
}

function buildProviderModelKey(settings: MscSettings): string {
  const p = settings.primaryProvider;
  const model = settings.providers[p].model;
  return `${p}:${model}`;
}

function buildSentenceCacheKey(
  sentenceHash: string,
  tone: TextTone,
  settings: MscSettings
): string {
  const cats = [
    settings.categories.spelling ? '1' : '0',
    settings.categories.punctuation ? '1' : '0',
    settings.categories.logic ? '1' : '0',
    settings.categories.style ? '1' : '0',
    settings.enableYoification ? 'y' : 'n',
    settings.allowMissingFinalPeriod ? 'p' : 'x',
    (settings.enableHumanizerFilter ?? false) ? 'h' : 'x',
    settings.tautologyMode ?? 'off',
  ].join('');
  const guideHash = settings.customStyleGuide?.trim()
    ? hashString(settings.customStyleGuide.trim())
    : '0';
  return `${sentenceHash}|${tone}|${cats}|${guideHash}|${buildProviderModelKey(settings)}`;
}

// A successful request is not evidence that the model examined each typo.
// Only a concrete, safe spelling alternative can displace a fuzzy dictionary guess.
function mergeAndFilterIssues(
  text: string,
  localIssues: TextIssue[],
  llmIssues: TextIssue[],
  settings: MscSettings,
  customDictionary: string[],
  llmVerifiedRanges: Array<[number, number]> = []
): TextIssue[] {
  const customSet = new Set(customDictionary.map((w) => w.toLowerCase()));
  const reviewed: TextIssue[] = [];

  const isInsideLlmVerified = (start: number, end: number): boolean =>
    llmVerifiedRanges.some(([rs, re]) => start >= rs && end <= re);

  const isAllowed = (issue: TextIssue): boolean => {
    if (!settings.categories[issue.category]) return false;
    if (
      issue.category === 'spelling' &&
      customSet.has(issue.originalFragment.trim().toLowerCase())
    ) {
      return false;
    }
    if (issue.endOffset <= issue.startOffset || issue.startOffset < 0 || issue.endOffset > text.length) {
      return false;
    }
    // Never flag or offer to delete non-editable inline mention chips / attachments (U+FFFC)
    if (
      issue.originalFragment.includes('\uFFFC') ||
      text.slice(issue.startOffset, issue.endOffset).includes('\uFFFC')
    ) {
      return false;
    }
    return true;
  };

  const local = localIssues.filter(i => isAllowed(i) &&
    !(settings.tautologyMode === 'soft' && i.id.startsWith('msc-local-taut-') &&
      isInsideLlmVerified(i.startOffset, i.endOffset)));
  for (const raw of llmIssues) {
    if (!isAllowed(raw)) continue;
    const issue = reviewAiIssue(text, raw, !!settings.allowMissingFinalPeriod);
    if (issue) reviewed.push(issue);
  }
  return mergeReviewedIssues(local, reviewed);
}

function buildLocalCheckOptions(
  settings: MscSettings,
  customDictionary: string[],
  toneOverride?: TextTone
) {
  return {
    customDictionary,
    enableSpelling: settings.categories.spelling,
    enablePunctuation: settings.categories.punctuation,
    enableLogic: settings.categories.logic,
    enableStyle: settings.categories.style,
    enableYoification: settings.enableYoification,
    enableLocalPunctuation: settings.enableLocalPunctuation,
    enableAutoDash: settings.enableAutoDash ?? false,
    enableTypographyQuotes: settings.enableTypographyQuotes ?? false,
    enableGlavredFilter: settings.enableGlavredFilter ?? false,
    enableHumanizerFilter: settings.enableHumanizerFilter ?? false,
    enableLongSentenceHint: settings.enableLongSentenceHint ?? false,
    enableLayoutFix: settings.enableLayoutFix ?? true,
    enableFillerWords: settings.enableFillerWords ?? false,
    enableEuphonyCheck: settings.enableEuphonyCheck ?? false,
    enableConsistencyCheck: settings.enableConsistencyCheck ?? false,
    tone: toneOverride ?? settings.tone,
    teamStopWords: settings.teamStopWords ?? [],
    tautologyMode: settings.tautologyMode ?? 'off',
  };
}

async function handleMarkSentencesClean(
  sentences: string[],
  toneOverride?: TextTone
): Promise<{ ok: boolean; cached: number }> {
  if (!Array.isArray(sentences) || sentences.length === 0) {
    return { ok: true, cached: 0 };
  }
  await sentenceLruCache.ensureHydrated();
  const settings = await getSettings();
  const tone = toneOverride ?? settings.tone;
  let cached = 0;

  for (const raw of sentences) {
    const trimmed = raw.trim();
    if (trimmed.length < 3 || !/[А-Яа-яЁё]/.test(trimmed)) continue;
    const cacheKey = buildSentenceCacheKey(hashString(trimmed), tone, settings);
    sentenceLruCache.set(cacheKey, []);
    cached++;
  }

  return { ok: true, cached };
}

async function handleLocalCheck(text: string): Promise<CheckResult> {
  const startedAt = performance.now();
  try {
    const dictCold = !isFastRussianDictionaryLoaded();
    const morphCold = getLoadedRussianMorph() === null;
    const tSettings0 = performance.now();
    const [settings, customDictionary] = await Promise.all([
      getCachedSettings(),
      getCachedCustomDictionary(),
    ]);
    const settingsMs = Math.round((performance.now() - tSettings0) * 10) / 10;
    const tDict0 = performance.now();
    if (/[А-Яа-яЁё]/.test(text)) {
      await Promise.all([
        settings.categories.spelling ? getFastRussianDictionary() : Promise.resolve(null),
        settings.categories.spelling || settings.categories.punctuation || settings.categories.logic
          ? ensureRussianMorphLoaded()
          : Promise.resolve(null),
      ]);
    }
    const waitReadyMs = Math.round((performance.now() - tDict0) * 10) / 10;
    const tEngine0 = performance.now();
    const issues = await runLocalSpellcheck(
      text,
      buildLocalCheckOptions(settings, customDictionary)
    );
    const engineMs = Math.round((performance.now() - tEngine0) * 10) / 10;
    const dictStats = getFastDictLoadStats();
    const morphMs = getMorphLoadMs() ?? 0;
    return {
      issues,
      durationMs: Math.round(performance.now() - startedAt),
      timing: {
        settingsMs,
        dictMs: dictCold ? waitReadyMs : (dictStats?.totalMs ?? 0),
        morphMs,
        engineMs,
        dictCold,
        morphCold,
      },
    };
  } catch (err) {
    return {
      issues: [],
      durationMs: Math.round(performance.now() - startedAt),
      error: err instanceof Error ? err.message : 'Ошибка локальной проверки орфографии.',
    };
  }
}

interface DeepCheckProgressTarget {
  tabId: number;
  frameId?: number;
  requestId: string;
  fieldId: string;
}

async function handleDeepCheck(
  tabKey: string,
  text: string,
  toneOverride?: TextTone,
  forceRefresh = false,
  progressTarget?: DeepCheckProgressTarget
): Promise<CheckResult> {
  const startedAt = performance.now();

  // Cancel any outdated in-flight check for the same field
  const prevController = activeFieldControllers.get(tabKey);
  if (prevController) {
    prevController.abort();
  }
  const controller = new AbortController();
  activeFieldControllers.set(tabKey, controller);
  let localIssuesPromise: Promise<TextIssue[]> | null = null;

  try {
    await Promise.all([
      sentenceLruCache.ensureHydrated(),
      toneLruCache.ensureHydrated(),
    ]);
    const [settings, customDictionary] = await Promise.all([
      getSettings(),
      getCustomDictionary(),
    ]);
    const tone = toneOverride ?? settings.tone;

    // Start Level 1 offline check in parallel with LLM request so it doesn't delay TTFT
    localIssuesPromise = runLocalSpellcheck(
      text,
      buildLocalCheckOptions(settings, customDictionary, tone)
    );

    const trimmed = text.trim();
    if (trimmed.length < 3) {
      return {
        issues: await localIssuesPromise,
        cachedSentences: 0,
        analyzedSentences: 0,
        durationMs: Math.round(performance.now() - startedAt),
      };
    }

    const hasAnyCategory =
      settings.categories.spelling ||
      settings.categories.punctuation ||
      settings.categories.logic ||
      settings.categories.style;

    if (!hasAnyCategory) {
      return {
        issues: [],
        cachedSentences: 0,
        analyzedSentences: 0,
        durationMs: Math.round(performance.now() - startedAt),
      };
    }

    // Privacy Gate: never transmit user text to a cloud LLM without explicit consent
    const privacyGate = applyPrivacyGateToSettings(settings);
    if (!privacyGate.allowed) {
      const localIssues = await localIssuesPromise;
      if (privacyGate.reason === 'OFFLINE_ONLY') {
        return {
          issues: localIssues,
          cachedSentences: 0,
          analyzedSentences: 0,
          durationMs: Math.round(performance.now() - startedAt),
          errorCode: 'OFFLINE_ONLY',
        };
      }
      const providerName = PROVIDER_META[settings.primaryProvider].shortName;
      return {
        issues: localIssues,
        cachedSentences: 0,
        analyzedSentences: 0,
        durationMs: Math.round(performance.now() - startedAt),
        errorCode: 'CONSENT_REQUIRED',
        error: `Офлайн-проверка выполнена локально. Чтобы отправлять текст в облачный ИИ (${providerName}), разрешите отправку в настройках или выберите локальную Ollama.`,
      };
    }
    const effectiveSettings = privacyGate.effectiveSettings;

    // Detect tautologies according to user's tautologyMode ('off' | 'soft' | 'strict')
    const tautologyMode = effectiveSettings.tautologyMode ?? 'off';
    const tautologyGroups =
      effectiveSettings.categories.style && tautologyMode !== 'off'
        ? findTautologyGroups(text, tautologyMode, 2)
        : [];
    const tautologyTargetOffsets = tautologyGroups.flatMap((g) =>
      g.flaggedOccurrences.map((o) => o.startOffset)
    );
    const tautologyHints = tautologyGroups.map((g) => ({
      word: g.canonicalWord,
      count: g.count,
      forms: g.allForms,
    }));

    const isCloudProvider =
      !isLocalOnlyProvider(effectiveSettings.primaryProvider, effectiveSettings) ||
      (effectiveSettings.fallbackProvider !== 'none' &&
        !isLocalOnlyProvider(effectiveSettings.fallbackProvider, effectiveSettings));

    // Split text into sentences and check sentence LRU cache
    const sentences = splitIntoSentences(text);
    const cachedLlmIssues: TextIssue[] = [];
    const dirtySentences: typeof sentences = [];
    const secretSkippedIndices = new Set<number>();
    const cacheKeys = new Map<number, string>();
    const contextKey = (index: number) => {
      if (!effectiveSettings.categories.logic || sentences.length === 1) return '';
      return `|ctx:${sentences[index - 1]?.hash ?? '-'}:${sentences[index + 1]?.hash ?? '-'}`;
    };
    let cachedCount = 0;

    for (const s of sentences) {
      // Very short non-Russian/numeric fragments don't need LLM tokens
      if (s.text.length < 3 || !/[А-Яа-яЁё]/.test(s.text)) {
        continue;
      }
      // Security: never transmit raw private keys, API tokens, or payment card numbers to cloud LLMs
      if (isCloudProvider && containsSensitiveSecret(s.text)) {
        secretSkippedIndices.add(s.index);
        continue;
      }
      const hasWholeTextTautology = tautologyTargetOffsets.some(
        (off) => off >= s.startOffset && off < s.endOffset
      );
      const tautSig = hasWholeTextTautology
        ? `|t:${tautologyHints.map((h) => `${h.word}${h.count}`).join(',')}`
        : '';
      const cacheKey = buildSentenceCacheKey(s.hash, tone, effectiveSettings) + tautSig + contextKey(s.index);
      cacheKeys.set(s.index, cacheKey);
      const cached = !forceRefresh ? sentenceLruCache.get(cacheKey) : undefined;
      if (cached !== undefined) {
        cachedCount++;
        for (const raw of cached) {
          // A cached pair is tied to both neighbours. Never expand a lookup
          // into an unverified sentence just because a fragment is ambiguous.
          const end = raw.includesNext ? sentences[s.index + 1]?.endOffset : s.endOffset;
          if (end === undefined) continue;
          const [issue] = anchorIssuesToText([raw], text, s.startOffset, end, s.hash);
          if (issue && issue.startOffset < s.endOffset) cachedLlmIssues.push(issue);
        }
      } else {
        dirtySentences.push(s);
      }
    }

    const guideHash = effectiveSettings.customStyleGuide?.trim()
      ? hashString(effectiveSettings.customStyleGuide.trim())
      : '0';
    const textToneCacheKey = `${hashString(trimmed)}|${tone}|${guideHash}|${buildProviderModelKey(effectiveSettings)}`;
    let detectedTone: DetectedTone | undefined = !forceRefresh
      ? toneLruCache.get(textToneCacheKey)
      : undefined;

    const localIssues = await localIssuesPromise;
    const triage = selectSentencesForAi(dirtySentences, sentences.length, localIssues, {
      allowMissingFinalPeriod: !!effectiveSettings.allowMissingFinalPeriod,
      hasCustomStyleGuide: Boolean(effectiveSettings.customStyleGuide?.trim()),
    });
    const sentencesToAnalyze = triage.toAnalyze;

    let freshLlmIssues: TextIssue[] = [];
    let providerUsed: ProviderId | undefined;
    let fallbackNotice: FallbackNotice | undefined;
    let partialError: string | undefined;
    let partialErrorCode: CheckResult['errorCode'];
    const verifiedSentences: typeof sentences = sentences.filter(
      (s) =>
        s.text.length >= 3 &&
        /[А-Яа-яЁё]/.test(s.text) &&
        !secretSkippedIndices.has(s.index) &&
        !sentencesToAnalyze.includes(s)
    );

    if (sentencesToAnalyze.length > 0) {
      // Split dirty sentences into bounded batches (<= 8 sentences or <= 1800 chars)
      // so long texts never truncate JSON mid-response and drop trailing checks!
      const batches: Array<typeof sentencesToAnalyze> = [];
      let currentBatch: typeof sentencesToAnalyze = [];
      let currentBatchChars = 0;
      for (const s of sentencesToAnalyze) {
        if (
          currentBatch.length > 0 &&
          (currentBatch.length >= 8 || currentBatchChars + s.text.length > 1800)
        ) {
          batches.push(currentBatch);
          currentBatch = [];
          currentBatchChars = 0;
        }
        currentBatch.push(s);
        currentBatchChars += s.text.length;
      }
      if (currentBatch.length > 0) {
        batches.push(currentBatch);
      }

      const systemPrompt = buildDeepCheckSystemPrompt(
        tone,
        effectiveSettings.categories,
        effectiveSettings.enableYoification,
        tautologyMode,
        effectiveSettings.enableHumanizerFilter ?? false,
        effectiveSettings.customStyleGuide ?? '',
        !!effectiveSettings.allowMissingFinalPeriod
      );

      const isAnonymousPollinations =
        effectiveSettings.primaryProvider === 'pollinations' &&
        !effectiveSettings.providers.pollinations.apiKey.trim();
      const maxBatchConcurrency = chooseBatchConcurrency({
        isLocalOnly: isLocalOnlyProvider(effectiveSettings.primaryProvider, effectiveSettings),
        isAnonymousPollinations,
        isSlowEndpoint: isProviderEndpointSlow(
          effectiveSettings.primaryProvider,
          effectiveSettings
        ),
        batchCount: batches.length,
      });

      type BatchOutcome =
        | {
            ok: true;
            batch: typeof sentencesToAnalyze;
            managed: Awaited<ReturnType<typeof executeWithFallback>>;
            parsedCheck: ReturnType<typeof parseCheckResponseJson>;
          }
        | {
            ok: false;
            batch: typeof sentencesToAnalyze;
            error: unknown;
          };

      const runBatch = async (batch: typeof sentencesToAnalyze): Promise<BatchOutcome> => {
        if (controller.signal.aborted) {
          return { ok: false, batch, error: new DOMException('Aborted', 'AbortError') };
        }

        let surroundingContext: string | undefined;
        if (batch.length < sentences.length) {
          const firstDirtyIdx = batch[0].index;
          const neighborParts: string[] = [];
          if (firstDirtyIdx > 0) {
            const prevText = sentences[firstDirtyIdx - 1].text;
            if (!isCloudProvider || !containsSensitiveSecret(prevText)) {
              neighborParts.push(prevText);
            }
          }
          const lastDirtyIdx = batch[batch.length - 1].index;
          if (lastDirtyIdx + 1 < sentences.length) {
            const nextText = sentences[lastDirtyIdx + 1].text;
            if (!isCloudProvider || !containsSensitiveSecret(nextText)) {
              neighborParts.push(nextText);
            }
          }
          if (neighborParts.length > 0) {
            surroundingContext = neighborParts.join(' ');
          }
        }

        const localSpellingHints = collectLocalSpellingHints(batch, localIssues);
        const userPrompt = buildDeepCheckUserPrompt(
          batch.map((s) => ({ id: s.index + 1, text: sanitizeMentionsForLlm(s.text) })),
          surroundingContext ? sanitizeMentionsForLlm(surroundingContext) : undefined,
          tautologyHints,
          localSpellingHints
        );
        const batchChars = batch.reduce((sum, s) => sum + s.text.length, 0);
        const maxTokens = Math.min(3600, Math.max(1024, Math.ceil(batchChars * 4) + 600));

        try {
          let parsedCheck: ReturnType<typeof parseCheckResponseJson> | undefined;
          const managed = await executeWithFallback(
            effectiveSettings,
            {
              systemPrompt,
              userPrompt,
              geminiSchema: GEMINI_CHECK_SCHEMA,
              jsonSchema: OLLAMA_CHECK_SCHEMA,
              temperature: 0,
              maxTokens,
              signal: controller.signal,
            },
            (rawText) => {
              parsedCheck = parseCheckResponseJson(rawText);
            }
          );
          return {
            ok: true,
            batch,
            managed,
            parsedCheck: parsedCheck ?? parseCheckResponseJson(managed.rawText),
          };
        } catch (batchErr) {
          return { ok: false, batch, error: batchErr };
        }
      };

      let nextIdx = 0;
      let stopScheduling = false;
      let completedBatches = 0;
      let firstBatchErr: unknown = null;
      let abortedError: unknown = null;

      const emitProgress = async (doneCount: number) => {
        if (!progressTarget || batches.length <= 1 || controller.signal.aborted) return;
        const partialVerifiedRanges: Array<[number, number]> = verifiedSentences.map((s) => [
          s.startOffset,
          s.endOffset,
        ]);
        if (cachedLlmIssues.length || freshLlmIssues.length) {
          await ensureRussianMorphLoaded();
        }
        const repairedPartialLlm = await repairAiIssueReplacements(
          text,
          [...cachedLlmIssues, ...freshLlmIssues],
          customDictionary
        );
        if (controller.signal.aborted) return;
        const partialMerged = mergeAndFilterIssues(
          text,
          localIssues,
          repairedPartialLlm,
          effectiveSettings,
          customDictionary,
          partialVerifiedRanges
        );
        const msg: MscMessage = {
          type: 'msc:deep-check-progress',
          requestId: progressTarget.requestId,
          fieldId: progressTarget.fieldId,
          completedBatches: doneCount,
          totalBatches: batches.length,
          issues: partialMerged,
          detectedTone,
        };
        try {
          if (typeof progressTarget.frameId === 'number') {
            chrome.tabs.sendMessage(progressTarget.tabId, msg, { frameId: progressTarget.frameId }).catch(() => {});
          } else {
            chrome.tabs.sendMessage(progressTarget.tabId, msg).catch(() => {});
          }
        } catch {
          // Tab closed or frame navigated away
        }
      };

      const commitSuccessfulBatch = (outcome: Extract<BatchOutcome, { ok: true }>) => {
        const { batch, managed, parsedCheck } = outcome;
        providerUsed = managed.providerUsed;
        if (managed.fallbackNotice) {
          fallbackNotice = managed.fallbackNotice;
        }

        const rawIssues = parsedCheck.issues;
        if (parsedCheck.detectedTone && !detectedTone) {
          detectedTone = parsedCheck.detectedTone;
          toneLruCache.set(textToneCacheKey, detectedTone);
        }

        const bucketedBySentence = new Map<number, CachedIssue[]>();
        for (const s of batch) {
          bucketedBySentence.set(s.index, []);
        }

        for (const raw of rawIssues) {
          // Resolve against the batch once so a repeated fragment in an earlier
          // sentence cannot win over an exact context in a later one.
          const [issue] = anchorIssuesToText([raw], text, batch[0].startOffset, batch[batch.length - 1].endOffset);
          if (!issue) continue;
          const owner = batch.find(s => issue.startOffset >= s.startOffset && issue.startOffset < s.endOffset);
          if (!owner) continue;
          const includesNext = issue.endOffset > owner.endOffset;
          if (includesNext) {
            // Only join consecutive, submitted neighbours, never a skipped,
            // cached or sensitive sentence in the middle of a batch.
            const next = batch.find(s => s.index === owner.index + 1);
            if (!effectiveSettings.categories.logic || issue.category !== 'logic' ||
                !next || issue.endOffset <= next.startOffset || issue.endOffset > next.endOffset) continue;
          }
          freshLlmIssues.push({ ...issue, sentenceHash: owner.hash });
          bucketedBySentence.get(owner.index)?.push({ ...raw, includesNext });
        }

        for (const s of batch) {
          verifiedSentences.push(s);
          sentenceLruCache.set(cacheKeys.get(s.index)!, bucketedBySentence.get(s.index) ?? []);
        }
      };

      if (batches.length > 1) {
        void emitProgress(0);
      }

      const worker = async () => {
        while (!stopScheduling && !controller.signal.aborted) {
          const idx = nextIdx++;
          if (idx >= batches.length) break;
          const outcome = await runBatch(batches[idx]);
          if (!outcome.ok) {
            if (controller.signal.aborted || isAbortError(outcome.error)) {
              if (!abortedError) abortedError = outcome.error;
              stopScheduling = true;
              continue;
            }
            if (!firstBatchErr) {
              firstBatchErr = outcome.error;
            }
            const pErr = outcome.error instanceof ProviderError ? outcome.error : null;
            // On rate limit or auth error, avoid hammering the provider with remaining batches
            if (
              pErr?.code === 'RATE_LIMIT' ||
              pErr?.code === 'AUTH_ERROR' ||
              pErr?.code === 'NO_API_KEY'
            ) {
              stopScheduling = true;
            }
            continue;
          }

          commitSuccessfulBatch(outcome);
          completedBatches++;
          if (batches.length > 1 && completedBatches < batches.length) {
            await emitProgress(completedBatches);
          }
        }
      };

      await Promise.all(Array.from({ length: maxBatchConcurrency }, () => worker()));

      if (abortedError) {
        throw abortedError;
      }

      if (firstBatchErr) {
        if (freshLlmIssues.length > 0 || cachedLlmIssues.length > 0 || verifiedSentences.length > 0) {
          const pErr = firstBatchErr instanceof ProviderError ? firstBatchErr : null;
          partialError =
            firstBatchErr instanceof Error
              ? firstBatchErr.message
              : 'Часть предложений не удалось проверить через ИИ.';
          partialErrorCode = pErr?.code ?? 'UNKNOWN';
        } else {
          throw firstBatchErr;
        }
      }
    }

    const llmVerifiedRanges: Array<[number, number]> = verifiedSentences.map((s) => [
      s.startOffset,
      s.endOffset,
    ]);

    if (cachedLlmIssues.length || freshLlmIssues.length) await ensureRussianMorphLoaded();
    const repairedLlmIssues = await repairAiIssueReplacements(
      text,
      [...cachedLlmIssues, ...freshLlmIssues],
      customDictionary
    );
    const merged = mergeAndFilterIssues(
      text,
      localIssues,
      repairedLlmIssues,
      effectiveSettings,
      customDictionary,
      llmVerifiedRanges
    );

    return {
      issues: merged,
      detectedTone,
      providerUsed,
      fallbackNotice,
      cachedSentences: cachedCount,
      analyzedSentences: sentencesToAnalyze.length,
      durationMs: Math.round(performance.now() - startedAt),
      ...(partialError ? { error: partialError, errorCode: partialErrorCode } : {}),
    };
  } catch (err) {
    if (controller.signal.aborted || isAbortError(err)) {
      return {
        issues: [],
        durationMs: Math.round(performance.now() - startedAt),
        errorCode: 'ABORTED',
      };
    }

    // Even when LLM fails, keep Level 1 local issues available without running spellcheck twice!
    let localFallbackIssues: TextIssue[];
    if (localIssuesPromise !== null) {
      localFallbackIssues = await localIssuesPromise.catch(() => []);
    } else {
      const [settings, customDictionary] = await Promise.all([
        getSettings(),
        getCustomDictionary(),
      ]);
      localFallbackIssues = await runLocalSpellcheck(
        text,
        buildLocalCheckOptions(settings, customDictionary)
      ).catch(() => []);
    }

    const providerErr = err instanceof ProviderError ? err : null;
    return {
      issues: localFallbackIssues,
      durationMs: Math.round(performance.now() - startedAt),
      error:
        err instanceof Error
          ? err.message
          : 'Не удалось выполнить глубокую проверку MakeSenseCheck.',
      errorCode: providerErr?.code ?? 'UNKNOWN',
    };
  } finally {
    if (activeFieldControllers.get(tabKey) === controller) {
      activeFieldControllers.delete(tabKey);
    }
  }
}

async function handleSynonyms(
  word: string,
  sentenceContext: string
): Promise<SynonymsResult> {
  await synonymsLruCache.ensureHydrated();
  const cleanWord = word.trim();
  const cacheKey = hashString(`${cleanWord.toLowerCase()}|${sentenceContext.trim()}`);
  const cached = synonymsLruCache.get(cacheKey);
  if (cached) {
    return { word: cleanWord, synonyms: cached };
  }

  try {
    const settings = await getSettings();
    const privacyGate = applyPrivacyGateToSettings(settings);
    if (!privacyGate.allowed) {
      return {
        word: cleanWord,
        synonyms: [],
        error:
          privacyGate.reason === 'OFFLINE_ONLY'
            ? 'Включён режим «Только офлайн». Чтобы подбирать синонимы через ИИ, выберите провайдер в настройках.'
            : `Для подбора синонимов через ${PROVIDER_META[settings.primaryProvider].shortName} разрешите отправку текста в облачный ИИ или выберите локальную Ollama.`,
      };
    }
    const effectiveSettings = privacyGate.effectiveSettings;
    const isCloud =
      !isLocalOnlyProvider(effectiveSettings.primaryProvider, effectiveSettings) ||
      (effectiveSettings.fallbackProvider !== 'none' &&
        !isLocalOnlyProvider(effectiveSettings.fallbackProvider, effectiveSettings));
    if (isCloud && (containsSensitiveSecret(cleanWord) || containsSensitiveSecret(sentenceContext))) {
      return {
        word: cleanWord,
        synonyms: [],
        error:
          'Обнаружен приватный ключ, API-токен или номер карты: запрос не отправлен во внешний ИИ ради безопасности.',
      };
    }
    const managed = await executeWithFallback(
      effectiveSettings,
      {
        systemPrompt: buildSynonymsSystemPrompt(),
        userPrompt: buildSynonymsUserPrompt(cleanWord, sanitizeMentionsForLlm(sentenceContext)),
        geminiSchema: GEMINI_SYNONYMS_SCHEMA,
        jsonSchema: OLLAMA_SYNONYMS_SCHEMA,
        temperature: 0.25,
        maxTokens: 512,
      },
      (rawText) => {
        parseSynonymsJson(rawText);
      }
    );
    const customDictionary = await getCachedCustomDictionary();
    const rawSynonyms = parseSynonymsJson(managed.rawText);
    const seen = new Set<string>([cleanWord.toLowerCase()]);
    const synonyms: Array<{ word: string; nuance: string }> = [];
    for (const s of rawSynonyms) {
      const repairedWord = await repairAiRussianText(cleanWord, s.word, {
        customDictionary,
        contextText: sentenceContext,
      });
      const wordKey = repairedWord.trim().toLowerCase();
      if (!wordKey || seen.has(wordKey)) continue;
      seen.add(wordKey);
      const repairedNuance = await repairAiRussianText(cleanWord, s.nuance, {
        customDictionary,
        contextText: sentenceContext,
      });
      synonyms.push({ word: repairedWord, nuance: repairedNuance });
    }
    if (synonyms.length > 0) {
      synonymsLruCache.set(cacheKey, synonyms);
    }
    return {
      word: cleanWord,
      synonyms,
      providerUsed: managed.providerUsed,
      fallbackNotice: managed.fallbackNotice,
    };
  } catch (err) {
    return {
      word: cleanWord,
      synonyms: [],
      error: err instanceof Error ? err.message : 'Не удалось подобрать синонимы.',
    };
  }
}

async function handleParaphrase(
  text: string,
  style: Extract<MscMessage, { type: 'msc:paraphrase' }>['style'],
  fullContext?: string
): Promise<ParaphraseResult> {
  try {
    const settings = await getSettings();
    const privacyGate = applyPrivacyGateToSettings(settings);
    if (!privacyGate.allowed) {
      return {
        original: text,
        rewritten: '',
        style,
        error:
          privacyGate.reason === 'OFFLINE_ONLY'
            ? 'Включён режим «Только офлайн». Чтобы перефразировать текст через ИИ, выберите провайдер в настройках.'
            : `Для перефразирования через ${PROVIDER_META[settings.primaryProvider].shortName} разрешите отправку текста в облачный ИИ или выберите локальную Ollama.`,
      };
    }
    const effectiveSettings = privacyGate.effectiveSettings;
    const isCloud =
      !isLocalOnlyProvider(effectiveSettings.primaryProvider, effectiveSettings) ||
      (effectiveSettings.fallbackProvider !== 'none' &&
        !isLocalOnlyProvider(effectiveSettings.fallbackProvider, effectiveSettings));
    if (isCloud && (containsSensitiveSecret(text) || containsSensitiveSecret(fullContext ?? ''))) {
      return {
        original: text,
        rewritten: '',
        style,
        error:
          'Обнаружен приватный ключ, API-токен или номер банковской карты: текст не отправлен во внешний ИИ ради безопасности. Используйте локальную Ollama или уберите секретные данные.',
      };
    }
    const allowMissingPeriod = !!effectiveSettings.allowMissingFinalPeriod &&
      (!fullContext || fullContext.trimEnd().endsWith(text.trimEnd()));
    const paraphraseTemperature =
      style === 'clearer' || style === 'fix_logic' || style === 'shorter' || style === 'formal'
        ? 0.15
        : 0.25;
    const managed = await executeWithFallback(
      effectiveSettings,
      {
        systemPrompt: buildParaphraseSystemPrompt(style, effectiveSettings.customStyleGuide ?? '', allowMissingPeriod),
        userPrompt: buildParaphraseUserPrompt(
          sanitizeMentionsForLlm(text),
          fullContext ? sanitizeMentionsForLlm(fullContext) : undefined
        ),
        geminiSchema: GEMINI_PARAPHRASE_SCHEMA,
        jsonSchema: OLLAMA_PARAPHRASE_SCHEMA,
        temperature: paraphraseTemperature,
        maxTokens: style === 'humanize' ? 2400 : 1400,
      },
      (rawText) => {
        parseParaphraseJson(rawText);
      }
    );
    const parsed = parseParaphraseJson(managed.rawText);
    const customDictionary = await getCachedCustomDictionary();
    const repairedRewritten = await repairAiRussianText(text, parsed.rewritten, {
      customDictionary,
      contextText: fullContext,
    });
    const rewritten = respectFinalPeriod(text, repairedRewritten, allowMissingPeriod);
    const notes = parsed.notes
      ? await repairAiRussianText(text, parsed.notes, {
          customDictionary,
          contextText: fullContext,
        })
      : undefined;
    if (!rewritten || rewritten === text.trim()) throw new Error('ИИ не предложил изменений.');
    return {
      original: text,
      rewritten,
      notes,
      style,
      providerUsed: managed.providerUsed,
      fallbackNotice: managed.fallbackNotice,
    };
  } catch (err) {
    return {
      original: text,
      rewritten: '',
      style,
      error: err instanceof Error ? err.message : 'Не удалось перефразировать фрагмент.',
    };
  }
}

function isOwnUiSender(sender: chrome.runtime.MessageSender): boolean {
  return isExtensionUiSender(sender, chrome.runtime.id, chrome.runtime.getURL(''));
}

async function isSenderTabDisabled(sender: chrome.runtime.MessageSender): Promise<boolean> {
  const tabUrl = sender.tab?.url;
  if (!tabUrl) return false;
  try {
    const hostname = new URL(tabUrl).hostname;
    const disabled = await getCachedDisabledDomains();
    return isDomainInList(hostname, disabled);
  } catch {
    return false;
  }
}

// Chrome Runtime Message Router (all network & heavy dictionary work runs here)
chrome.runtime.onMessage.addListener((rawMsg: MscMessage, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    return false;
  }
  const tabId = sender.tab?.id ?? 'popup';

  const run = async (): Promise<unknown> => {
    switch (rawMsg.type) {
      case 'msc:local-check':
        if (await isSenderTabDisabled(sender)) return { issues: [], durationMs: 0 };
        return handleLocalCheck(rawMsg.text);

      case 'msc:deep-check':
        if (await isSenderTabDisabled(sender)) return { issues: [], durationMs: 0 };
        return handleDeepCheck(
          `${tabId}:${rawMsg.fieldId}`,
          rawMsg.text,
          rawMsg.tone,
          rawMsg.forceRefresh,
          typeof sender.tab?.id === 'number'
            ? {
                tabId: sender.tab.id,
                frameId: sender.frameId,
                requestId: rawMsg.requestId,
                fieldId: rawMsg.fieldId,
              }
            : undefined
        );

      case 'msc:cancel-check': {
        const key = `${tabId}:${rawMsg.fieldId}`;
        const ctrl = activeFieldControllers.get(key);
        if (ctrl) {
          ctrl.abort();
          activeFieldControllers.delete(key);
        }
        return { ok: true };
      }

      case 'msc:synonyms':
        if (await isSenderTabDisabled(sender)) {
          return { word: rawMsg.word, synonyms: [] };
        }
        return handleSynonyms(rawMsg.word, rawMsg.sentenceContext);

      case 'msc:paraphrase':
        if (await isSenderTabDisabled(sender)) {
          return { original: rawMsg.text, rewritten: '', style: rawMsg.style };
        }
        return handleParaphrase(rawMsg.text, rawMsg.style, rawMsg.fullContext);

      case 'msc:test-provider': {
        if (!isOwnUiSender(sender)) {
          return { ok: false, provider: rawMsg.provider, latencyMs: 0, message: 'Доступно только со страницы настроек.' };
        }
        const settings = await getSettings();
        return testProviderConnection(rawMsg.provider, settings, rawMsg.overrideConfig);
      }

      case 'msc:ollama-models':
        if (!isOwnUiSender(sender)) return { ok: false, models: [], error: 'Доступ запрещён.' };
        return fetchOllamaModels(rawMsg.baseUrl);

      case 'msc:gemini-models':
        if (!isOwnUiSender(sender)) return { ok: false, models: [], error: 'Доступ запрещён.' };
        return fetchGeminiModels(rawMsg.apiKey);

      case 'msc:openai-models':
        if (!isOwnUiSender(sender)) return { ok: false, models: [], error: 'Доступ запрещён.' };
        return fetchOpenAiCompatModels(rawMsg.provider, rawMsg.baseUrl, rawMsg.apiKey);

      case 'msc:add-dictionary-word': {
        const dictionary = await addWordToCustomDictionary(rawMsg.word);
        return { ok: true, dictionary };
      }

      case 'msc:clear-cache':
        if (!isOwnUiSender(sender)) return { ok: false };
        sentenceLruCache.clear();
        synonymsLruCache.clear();
        toneLruCache.clear();
        clearOpenAiCompatHintsCache();
        clearOllamaCompatCache();
        clearProviderLatencyCache();
        return { ok: true };

      case 'msc:open-options':
        await chrome.runtime.openOptionsPage();
        return { ok: true };

      case 'msc:switch-provider': {
        if (
          typeof rawMsg.provider !== 'string' ||
          !PROVIDER_ORDER.includes(rawMsg.provider as ProviderId)
        ) {
          return { ok: false, error: 'Некорректный провайдер.' };
        }
        await updateSettings({ primaryProvider: rawMsg.provider as ProviderId });
        return { ok: true };
      }

      case 'msc:check-update':
        return checkForExtensionUpdate(Boolean(rawMsg.force));

      case 'msc:dismiss-update':
        if (!isOwnUiSender(sender)) return { ok: false };
        await dismissUpdateVersion(rawMsg.version);
        return { ok: true };

      case 'msc:set-cloud-consent': {
        const granted = Boolean(rawMsg.granted);
        const patch: Partial<MscSettings> = { cloudConsentGranted: granted };
        if (granted) {
          patch.offlineOnly = false;
        }
        const updated = await updateSettings(patch);
        return {
          ok: true,
          cloudConsentGranted: updated.cloudConsentGranted,
          offlineOnly: Boolean(updated.offlineOnly),
        };
      }

      case 'msc:mark-sentences-clean':
        if (await isSenderTabDisabled(sender)) return { ok: false, cached: 0 };
        return handleMarkSentencesClean(rawMsg.sentences, rawMsg.tone);

      default:
        return { ok: false };
    }
  };

  run()
    .then(sendResponse)
    .catch((err) => {
      sendResponse({
        error: err instanceof Error ? err.message : 'Внутренняя ошибка MakeSenseCheck.',
      });
    });

  return true; // Keep message channel open for async response
});

// Hotkey command Ctrl+Shift+E -> trigger deep check on active tab
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'msc-deep-check') return;
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (activeTab?.id !== undefined) {
    chrome.tabs.sendMessage(activeTab.id, { type: 'msc:trigger-deep-check' }).catch(() => {
      // Ignore pages where content script cannot run (e.g. chrome://)
    });
  }
});

// Context menus: check selected text + open Chrome Side Panel (useful for Google Docs / Yandex Docs / PDF)
const MSC_CONTEXT_MENU_ID = 'msc-check-selection';
const MSC_SIDE_PANEL_MENU_ID = 'msc-open-side-panel';

function registerContextMenu(): void {
  try {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create(
        {
          id: MSC_CONTEXT_MENU_ID,
          title: 'Проверить в MakeSenseCheck',
          contexts: ['selection'],
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
      chrome.contextMenus.create(
        {
          id: MSC_SIDE_PANEL_MENU_ID,
          title: 'Открыть боковую панель MakeSenseCheck',
          contexts: ['page', 'selection', 'editable'],
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    });
  } catch {
    // Ignore if contextMenus unavailable
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  registerContextMenu();

  if (details.reason === 'install') {
    chrome.storage.local
      .get(MSC_STORAGE_KEYS.ONBOARDING_DONE)
      .then((data) => {
        if (!data[MSC_STORAGE_KEYS.ONBOARDING_DONE]) {
          return chrome.tabs.create({
            url: chrome.runtime.getURL('options.html?welcome=1'),
          });
        }
        return undefined;
      })
      .catch(() => {});
  }
});

chrome.runtime.onStartup.addListener(() => {
  registerContextMenu();
});

// Pre-warm Tier-1 fast offline Russian dictionary + OpenCorpora morph analyzer on SW boot
// so the user's first keystroke responds immediately without cold-start latency.
void getFastRussianDictionary().catch(() => {});
void ensureRussianMorphLoaded().catch(() => {});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MSC_SIDE_PANEL_MENU_ID && tab?.windowId !== undefined) {
    try {
      const sp = (chrome as unknown as { sidePanel?: { open?: (opts: { windowId: number }) => Promise<void> } }).sidePanel;
      void sp?.open?.({ windowId: tab.windowId })?.catch(() => {});
    } catch {
      // Ignore if sidePanel unavailable (e.g. older Chromium)
    }
    return;
  }

  if (info.menuItemId !== MSC_CONTEXT_MENU_ID) return;
  const selectedText = (info.selectionText ?? '').trim();
  if (!selectedText || tab?.id === undefined) return;

  chrome.tabs
    .sendMessage(tab.id, {
      type: 'msc:context-check',
      text: selectedText,
    } satisfies MscMessage)
    .catch(() => {
      // Page doesn't allow content scripts (e.g. chrome:// or Chrome Web Store)
    });
});
