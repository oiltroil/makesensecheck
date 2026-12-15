import type {
  CheckResult,
  DetectedTone,
  FallbackNotice,
  MscSettings,
  ParaphraseResult,
  ProviderId,
  RawLlmIssue,
  StructureAnalysisResult,
  StructureHint,
  SynonymsResult,
  TextIssue,
  TextTone,
} from '../types';
import type { MscMessage } from '../types/messages';
import { anchorIssuesToText } from '../core/fragmentMatcher';
import { getRussianSpellchecker, runLocalSpellcheck } from '../core/localSpellcheck';
import { hashString, SessionLruCache } from '../core/lruCache';
import {
  buildDeepCheckSystemPrompt,
  buildDeepCheckUserPrompt,
  buildParaphraseSystemPrompt,
  buildParaphraseUserPrompt,
  buildStructureSystemPrompt,
  buildStructureUserPrompt,
  buildSynonymsSystemPrompt,
  buildSynonymsUserPrompt,
  GEMINI_CHECK_SCHEMA,
  GEMINI_PARAPHRASE_SCHEMA,
  GEMINI_STRUCTURE_SCHEMA,
  GEMINI_SYNONYMS_SCHEMA,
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
import { MSC_STORAGE_KEYS, PROVIDER_META } from '../core/constants';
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
  parseStructureJson,
  parseSynonymsJson,
} from '../providers/jsonParser';
import { fetchGeminiModels } from '../providers/geminiProvider';
import { fetchOllamaModels } from '../providers/ollamaProvider';
import { fetchOpenAiCompatModels } from '../providers/openaiCompatProvider';
import {
  executeWithFallback,
  testProviderConnection,
} from '../providers/providerManager';
import { isAbortError, ProviderError } from '../providers/types';

// Hybrid MV3 caches (RAM + chrome.storage.session) so cached sentences survive SW idle termination
const sentenceLruCache = new SessionLruCache<RawLlmIssue[]>(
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
const structureHintLruCache = new SessionLruCache<StructureHint>(
  'msc_cache_structure_hints',
  150,
  30 * 60 * 1000,
  100
);

// Active AbortControllers per tab+field so outdated requests are canceled immediately
const activeFieldControllers = new Map<string, AbortController>();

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
    (settings.enableHumanizerFilter ?? false) ? 'h' : 'x',
    settings.tautologyMode ?? 'off',
  ].join('');
  const guideHash = settings.customStyleGuide?.trim()
    ? hashString(settings.customStyleGuide.trim())
    : '0';
  return `${sentenceHash}|${tone}|${cats}|${guideHash}|${buildProviderModelKey(settings)}`;
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Merges Level 1 (local nspell + offline typography) and Level 2 (LLM) issues without duplicates.
 * For sentences successfully verified by the LLM, trusts the LLM for vocabulary/spelling
 * (avoiding false positives from the older offline Hunspell dictionary on modern Russian words),
 * while still preserving deterministic Level-1 checks (mixed layout, double words, yoification, offline punctuation).
 */
function mergeAndFilterIssues(
  text: string,
  localIssues: TextIssue[],
  llmIssues: TextIssue[],
  settings: MscSettings,
  customDictionary: string[],
  llmVerifiedRanges: Array<[number, number]> = []
): TextIssue[] {
  const customSet = new Set(customDictionary.map((w) => w.toLowerCase()));
  const merged: TextIssue[] = [];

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

  // Add LLM issues first (higher contextual precision)
  for (const issue of llmIssues) {
    if (!isAllowed(issue)) continue;
    const duplicate = merged.some(
      (existing) =>
        existing.startOffset === issue.startOffset &&
        existing.endOffset === issue.endOffset &&
        existing.category === issue.category
    );
    if (!duplicate) {
      merged.push(issue);
    }
  }

  // Add Level 1 local issues not already covered by an LLM issue
  for (const local of localIssues) {
    if (!isAllowed(local)) continue;
    // Skip Hunspell unknown-word guesses inside sentences already verified by the LLM
    if (
      local.id.startsWith('msc-local-sp-') &&
      isInsideLlmVerified(local.startOffset, local.endOffset)
    ) {
      continue;
    }
    // In soft tautology mode, trust the LLM if it judged a repeated word to be an acceptable domain term
    if (
      settings.tautologyMode === 'soft' &&
      local.id.startsWith('msc-local-taut-') &&
      isInsideLlmVerified(local.startOffset, local.endOffset)
    ) {
      continue;
    }
    const coveredByLlm = merged.some((llm) =>
      overlaps(local.startOffset, local.endOffset, llm.startOffset, llm.endOffset)
    );
    if (!coveredByLlm) {
      merged.push(local);
    }
  }

  return merged.sort((a, b) => a.startOffset - b.startOffset || a.endOffset - b.endOffset);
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
    enableAutoDash: settings.enableAutoDash ?? true,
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
    await Promise.all([
      sentenceLruCache.ensureHydrated(),
      toneLruCache.ensureHydrated(),
      structureHintLruCache.ensureHydrated(),
    ]);
    const [settings, customDictionary] = await Promise.all([
      getSettings(),
      getCustomDictionary(),
    ]);
    const issues = await runLocalSpellcheck(
      text,
      buildLocalCheckOptions(settings, customDictionary)
    );
    return {
      issues,
      durationMs: Math.round(performance.now() - startedAt),
    };
  } catch (err) {
    return {
      issues: [],
      durationMs: Math.round(performance.now() - startedAt),
      error: err instanceof Error ? err.message : 'Ошибка локальной проверки орфографии.',
    };
  }
}

async function handleDeepCheck(
  tabKey: string,
  text: string,
  toneOverride?: TextTone,
  forceRefresh = false
): Promise<CheckResult> {
  const startedAt = performance.now();

  // Cancel any outdated in-flight check for the same field
  const prevController = activeFieldControllers.get(tabKey);
  if (prevController) {
    prevController.abort();
  }
  const controller = new AbortController();
  activeFieldControllers.set(tabKey, controller);

  try {
    await Promise.all([
      sentenceLruCache.ensureHydrated(),
      toneLruCache.ensureHydrated(),
      structureHintLruCache.ensureHydrated(),
    ]);
    const [settings, customDictionary] = await Promise.all([
      getSettings(),
      getCustomDictionary(),
    ]);
    const tone = toneOverride ?? settings.tone;

    // Run Level 1 offline check first (fast, 0 API requests)
    const localIssues = await runLocalSpellcheck(
      text,
      buildLocalCheckOptions(settings, customDictionary, tone)
    );

    const trimmed = text.trim();
    if (trimmed.length < 3) {
      return {
        issues: localIssues,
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
    let cachedCount = 0;

    for (const s of sentences) {
      // Very short non-Russian/numeric fragments don't need LLM tokens
      if (s.text.length < 3 || !/[А-Яа-яЁё]/.test(s.text)) {
        continue;
      }
      // Security: never transmit raw private keys, API tokens, or payment card numbers to cloud LLMs
      if (isCloudProvider && containsSensitiveSecret(s.text)) {
        continue;
      }
      const hasWholeTextTautology = tautologyTargetOffsets.some(
        (off) => off >= s.startOffset && off < s.endOffset
      );
      const tautSig = hasWholeTextTautology
        ? `|t:${tautologyHints.map((h) => `${h.word}${h.count}`).join(',')}`
        : '';
      const cacheKey = buildSentenceCacheKey(s.hash, tone, settings) + tautSig;
      const cached = !forceRefresh ? sentenceLruCache.get(cacheKey) : undefined;
      if (cached !== undefined) {
        cachedCount++;
        const anchored = anchorIssuesToText(cached, text, s.startOffset, s.endOffset, s.hash);
        cachedLlmIssues.push(...anchored);
      } else {
        dirtySentences.push(s);
      }
    }

    const guideHash = settings.customStyleGuide?.trim()
      ? hashString(settings.customStyleGuide.trim())
      : '0';
    const textToneCacheKey = `${hashString(trimmed)}|${tone}|${guideHash}|${buildProviderModelKey(settings)}`;
    let detectedTone: DetectedTone | undefined = !forceRefresh
      ? toneLruCache.get(textToneCacheKey)
      : undefined;
    let structureHint: StructureHint | undefined = !forceRefresh
      ? structureHintLruCache.get(textToneCacheKey)
      : undefined;

    let freshLlmIssues: TextIssue[] = [];
    let providerUsed: ProviderId | undefined;
    let fallbackNotice: FallbackNotice | undefined;
    let partialError: string | undefined;
    let partialErrorCode: CheckResult['errorCode'];
    const verifiedSentences: typeof sentences = sentences.filter(
      (s) =>
        s.text.length >= 3 &&
        /[А-Яа-яЁё]/.test(s.text) &&
        !dirtySentences.includes(s)
    );

    if (dirtySentences.length > 0) {
      // Split dirty sentences into bounded batches (<= 8 sentences or <= 1800 chars)
      // so long texts never truncate JSON mid-response and drop trailing checks!
      const batches: Array<typeof dirtySentences> = [];
      let currentBatch: typeof dirtySentences = [];
      let currentBatchChars = 0;
      for (const s of dirtySentences) {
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
        effectiveSettings.customStyleGuide ?? ''
      );

      for (const batch of batches) {
        if (controller.signal.aborted) break;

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

        const userPrompt = buildDeepCheckUserPrompt(
          batch.map((s) => ({ id: s.index + 1, text: sanitizeMentionsForLlm(s.text) })),
          surroundingContext ? sanitizeMentionsForLlm(surroundingContext) : undefined,
          tautologyHints
        );

        let managed: Awaited<ReturnType<typeof executeWithFallback>>;
        try {
          managed = await executeWithFallback(
            effectiveSettings,
            {
              systemPrompt,
              userPrompt,
              geminiSchema: GEMINI_CHECK_SCHEMA,
              temperature: 0,
              maxTokens: 2500,
              signal: controller.signal,
            },
            (rawText) => {
              parseCheckResponseJson(rawText);
            }
          );
        } catch (batchErr) {
          if (controller.signal.aborted || isAbortError(batchErr)) {
            throw batchErr;
          }
          // Preserve already-completed batches & cached sentences instead of discarding them!
          if (freshLlmIssues.length > 0 || cachedLlmIssues.length > 0) {
            const pErr = batchErr instanceof ProviderError ? batchErr : null;
            partialError =
              batchErr instanceof Error
                ? batchErr.message
                : 'Часть предложений не удалось проверить через ИИ.';
            partialErrorCode = pErr?.code ?? 'UNKNOWN';
            break;
          }
          throw batchErr;
        }

        providerUsed = managed.providerUsed;
        if (managed.fallbackNotice) {
          fallbackNotice = managed.fallbackNotice;
        }

        const parsedCheck = parseCheckResponseJson(managed.rawText);
        const rawIssues = parsedCheck.issues;
        if (parsedCheck.detectedTone && !detectedTone) {
          detectedTone = parsedCheck.detectedTone;
          toneLruCache.set(textToneCacheKey, detectedTone);
        }
        // Only trust structureHint when batch spans >= 3 sentences (prevents 1-sentence distortion)
        if (parsedCheck.structureHint && (batch.length >= 3 || sentences.length <= 3)) {
          structureHint = parsedCheck.structureHint;
          structureHintLruCache.set(textToneCacheKey, structureHint);
        }

        const bucketedBySentence = new Map<number, RawLlmIssue[]>();
        for (const s of batch) {
          bucketedBySentence.set(s.index, []);
        }

        for (const raw of rawIssues) {
          let matchedSentence: (typeof batch)[number] | null = null;
          let anchoredList: TextIssue[] = [];

          for (const s of batch) {
            const attempt = anchorIssuesToText([raw], text, s.startOffset, s.endOffset, s.hash);
            if (
              attempt.length > 0 &&
              attempt[0].startOffset >= s.startOffset &&
              attempt[0].endOffset <= s.endOffset
            ) {
              matchedSentence = s;
              anchoredList = attempt;
              break;
            }
          }

          if (matchedSentence && anchoredList.length > 0) {
            freshLlmIssues.push(...anchoredList);
            bucketedBySentence.get(matchedSentence.index)?.push(raw);
          } else {
            const globalAttempt = anchorIssuesToText([raw], text);
            if (globalAttempt.length > 0) {
              freshLlmIssues.push(...globalAttempt);
              const owner = batch.find((s) =>
                overlaps(
                  globalAttempt[0].startOffset,
                  globalAttempt[0].endOffset,
                  s.startOffset,
                  s.endOffset
                )
              );
              if (owner) {
                bucketedBySentence.get(owner.index)?.push(raw);
              }
            }
          }
        }

        // Store each analyzed batch sentence in LRU cache & mark verified
        for (const s of batch) {
          verifiedSentences.push(s);
          const hasWholeTextTautology = tautologyTargetOffsets.some(
            (off) => off >= s.startOffset && off < s.endOffset
          );
          const tautSig = hasWholeTextTautology
            ? `|t:${tautologyHints.map((h) => `${h.word}${h.count}`).join(',')}`
            : '';
          const cacheKey = buildSentenceCacheKey(s.hash, tone, settings) + tautSig;
          sentenceLruCache.set(cacheKey, bucketedBySentence.get(s.index) ?? []);
        }
      }
    }

    const llmVerifiedRanges: Array<[number, number]> = verifiedSentences.map((s) => [
      s.startOffset,
      s.endOffset,
    ]);

    const merged = mergeAndFilterIssues(
      text,
      localIssues,
      [...cachedLlmIssues, ...freshLlmIssues],
      effectiveSettings,
      customDictionary,
      llmVerifiedRanges
    );

    return {
      issues: merged,
      detectedTone,
      structureHint,
      providerUsed,
      fallbackNotice,
      cachedSentences: cachedCount,
      analyzedSentences: dirtySentences.length,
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

    // Even when LLM fails, keep Level 1 local issues available!
    const [settings, customDictionary] = await Promise.all([
      getSettings(),
      getCustomDictionary(),
    ]);
    const localFallbackIssues = await runLocalSpellcheck(
      text,
      buildLocalCheckOptions(settings, customDictionary)
    ).catch(() => []);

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
        error: `Для подбора синонимов через ${PROVIDER_META[settings.primaryProvider].shortName} разрешите отправку текста в облачный ИИ или выберите локальную Ollama.`,
      };
    }
    const effectiveSettings = privacyGate.effectiveSettings;
    const managed = await executeWithFallback(
      effectiveSettings,
      {
        systemPrompt: buildSynonymsSystemPrompt(),
        userPrompt: buildSynonymsUserPrompt(cleanWord, sanitizeMentionsForLlm(sentenceContext)),
        geminiSchema: GEMINI_SYNONYMS_SCHEMA,
        temperature: 0.35,
        maxTokens: 512,
      },
      (rawText) => {
        parseSynonymsJson(rawText);
      }
    );
    const synonyms = parseSynonymsJson(managed.rawText).filter(
      (s) => s.word.toLowerCase() !== cleanWord.toLowerCase()
    );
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
        error: `Для перефразирования через ${PROVIDER_META[settings.primaryProvider].shortName} разрешите отправку текста в облачный ИИ или выберите локальную Ollama.`,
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
    const managed = await executeWithFallback(
      effectiveSettings,
      {
        systemPrompt: buildParaphraseSystemPrompt(style, effectiveSettings.customStyleGuide ?? ''),
        userPrompt: buildParaphraseUserPrompt(
          sanitizeMentionsForLlm(text),
          fullContext ? sanitizeMentionsForLlm(fullContext) : undefined
        ),
        geminiSchema: GEMINI_PARAPHRASE_SCHEMA,
        temperature: style === 'humanize' ? 0.3 : 0.35,
        maxTokens: style === 'humanize' ? 2400 : 1400,
      },
      (rawText) => {
        parseParaphraseJson(rawText);
      }
    );
    const parsed = parseParaphraseJson(managed.rawText);
    return {
      original: text,
      rewritten: parsed.rewritten,
      notes: parsed.notes,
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

async function handleAnalyzeStructure(
  text: string,
  toneOverride?: TextTone
): Promise<StructureAnalysisResult> {
  try {
    const settings = await getSettings();
    const privacyGate = applyPrivacyGateToSettings(settings);
    if (!privacyGate.allowed) {
      return {
        original: text,
        flowScore: 0,
        summary: '',
        problems: [],
        restructured: '',
        error: `Для анализа структуры через ${PROVIDER_META[settings.primaryProvider].shortName} разрешите отправку текста в облачный ИИ или выберите локальную Ollama.`,
      };
    }
    const effectiveSettings = privacyGate.effectiveSettings;
    const isCloud =
      !isLocalOnlyProvider(effectiveSettings.primaryProvider, effectiveSettings) ||
      (effectiveSettings.fallbackProvider !== 'none' &&
        !isLocalOnlyProvider(effectiveSettings.fallbackProvider, effectiveSettings));
    if (isCloud && containsSensitiveSecret(text)) {
      return {
        original: text,
        flowScore: 0,
        summary: '',
        problems: [],
        restructured: '',
        error:
          'Обнаружен приватный ключ, API-токен или номер банковской карты: текст не отправлен во внешний ИИ ради безопасности. Используйте локальную Ollama или уберите секретные данные.',
      };
    }
    const tone = toneOverride ?? effectiveSettings.tone;
    const managed = await executeWithFallback(
      effectiveSettings,
      {
        systemPrompt: buildStructureSystemPrompt(tone, effectiveSettings.customStyleGuide ?? ''),
        userPrompt: buildStructureUserPrompt(sanitizeMentionsForLlm(text)),
        geminiSchema: GEMINI_STRUCTURE_SCHEMA,
        temperature: 0.22,
        maxTokens: 3200,
      },
      (rawText) => {
        parseStructureJson(rawText);
      }
    );
    const parsed = parseStructureJson(managed.rawText);
    return {
      original: text,
      flowScore: parsed.flowScore,
      summary: parsed.summary,
      problems: parsed.problems,
      restructured: parsed.restructured,
      providerUsed: managed.providerUsed,
      fallbackNotice: managed.fallbackNotice,
    };
  } catch (err) {
    return {
      original: text,
      flowScore: 0,
      summary: '',
      problems: [],
      restructured: '',
      error: err instanceof Error ? err.message : 'Не удалось проанализировать структуру текста.',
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
    const disabled = await getDisabledDomains();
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
          rawMsg.forceRefresh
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

      case 'msc:analyze-structure':
        if (await isSenderTabDisabled(sender)) {
          return { original: rawMsg.text, flowScore: 0, summary: '', problems: [], restructured: '' };
        }
        return handleAnalyzeStructure(rawMsg.text, rawMsg.tone);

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
        structureHintLruCache.clear();
        return { ok: true };

      case 'msc:open-options':
        await chrome.runtime.openOptionsPage();
        return { ok: true };

      case 'msc:switch-provider':
        await updateSettings({ primaryProvider: rawMsg.provider });
        return { ok: true };

      case 'msc:check-update':
        return checkForExtensionUpdate(Boolean(rawMsg.force));

      case 'msc:dismiss-update':
        if (!isOwnUiSender(sender)) return { ok: false };
        await dismissUpdateVersion(rawMsg.version);
        return { ok: true };

      case 'msc:set-cloud-consent': {
        const granted = Boolean(rawMsg.granted);
        await updateSettings({ cloudConsentGranted: granted });
        return { ok: true, cloudConsentGranted: granted };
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

// Hotkey command Alt+Shift+R -> trigger deep check on active tab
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
  void checkForExtensionUpdate(false).catch(() => {});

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
  void checkForExtensionUpdate(false).catch(() => {});
});

// Pre-warm offline Russian dictionary (nspell + dictionary-ru) on SW boot
// so the user's first keystroke responds in ~3-5 ms instead of waiting for cold dict parse.
void getRussianSpellchecker().catch(() => {});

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
