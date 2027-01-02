// Real-LLM hybrid evaluation on a stratified sample of the frozen exam-2026 corpus.
// Measures offline baseline vs. hybrid (offline + real LLM through MakeSenseCheck's
// prompts, JSON parser, fragment matcher, aiReview guard, aiTriage, and merge logic).
//
// Usage:
//   node benchmark/llm-eval.mjs --dry-run
//   MSC_LLM_BASE_URL=https://... MSC_LLM_API_KEY=... MSC_LLM_MODEL=deepseek-flash \
//     node benchmark/llm-eval.mjs --provider custom --hard 20 --clean 20 --paraphrase
//
// Security: API keys are read only from environment variables and are never logged or persisted.
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { score, validate } from './score.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const rowsPath = resolve(ROOT, 'benchmark/exam-2026/rows.json');
const rows = JSON.parse(readFileSync(rowsPath, 'utf8'));
validate(rows);

function getArg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return fallback;
  return process.argv[idx + 1];
}

const dryRun = process.argv.includes('--dry-run');
const runParaphrase = process.argv.includes('--paraphrase');
const provider = getArg('--provider', 'custom');
const hardLimit = Math.max(0, Number.parseInt(getArg('--hard', '20'), 10) || 20);
const cleanLimit = Math.max(0, Number.parseInt(getArg('--clean', '20'), 10) || 20);
const concurrency = Math.max(1, Math.min(4, Number.parseInt(getArg('--concurrency', '2'), 10) || 2));
const timeoutMs = Math.max(5_000, Number.parseInt(getArg('--timeout-ms', '30000'), 10) || 30_000);

if (!['custom', 'ollama', 'gemini'].includes(provider)) {
  console.error(`Unsupported --provider "${provider}". Use custom, ollama, or gemini.`);
  process.exit(1);
}

const baseUrl = (process.env.MSC_LLM_BASE_URL || (provider === 'ollama' ? 'http://localhost:11434' : '')).trim();
const apiKey = (process.env.MSC_LLM_API_KEY || '').trim();
const model = (
  process.env.MSC_LLM_MODEL ||
  (provider === 'ollama' ? 'qwen2.5:7b' : provider === 'gemini' ? 'gemini-2.5-flash' : 'deepseek-flash')
).trim();

if (!dryRun) {
  if (provider === 'custom' && !baseUrl) {
    console.error('Set MSC_LLM_BASE_URL for --provider custom (or pass --dry-run).');
    process.exit(1);
  }
  if (provider === 'gemini' && !apiKey) {
    console.error('Set MSC_LLM_API_KEY for --provider gemini (or pass --dry-run).');
    process.exit(1);
  }
}

mkdirSync(resolve(ROOT, 'tmp'), { recursive: true });
const outfile = resolve(ROOT, 'tmp/engine-llm-eval.mjs');
await build({
  stdin: {
    contents: [
      `export * from './src/core/localSpellcheck';`,
      `export * from './src/core/constants';`,
      `export * from './src/core/issueApplier';`,
      `export * from './src/core/issueRanges';`,
      `export * from './src/core/russianMorphAnalyzer';`,
      `export * from './src/core/prompts';`,
      `export * from './src/core/fragmentMatcher';`,
      `export * from './src/core/aiReview';`,
      `export * from './src/core/aiTriage';`,
      `export * from './src/core/sentenceSplitter';`,
      `export * from './src/core/urlSafety';`,
      `export * from './src/providers/jsonParser';`,
      `export * from './src/providers/providerManager';`,
    ].join('\n'),
    resolveDir: ROOT,
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  external: ['az'],
  outfile,
});

const engine = await import(pathToFileURL(outfile).href);

const affText = readFileSync(resolve(ROOT, 'node_modules/dictionary-ru/index.aff'), 'utf8');
const dicText = readFileSync(resolve(ROOT, 'node_modules/dictionary-ru/index.dic'), 'utf8');
globalThis.chrome = { runtime: { getURL: (p) => p } };
const nativeFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (p, init) => {
  if (typeof p === 'string' && /^dictionaries\/ru\.(aff|dic)$/.test(p)) {
    return { ok: true, text: async () => (p.endsWith('.aff') ? affText : dicText) };
  }
  return nativeFetch(p, init);
};

await engine.ensureRussianMorphLoaded();

const settings = structuredClone(engine.DEFAULT_SETTINGS);
settings.offlineOnly = false;
settings.cloudConsentGranted = true;
settings.primaryProvider = provider;
settings.fallbackProvider = 'none';
if (provider === 'custom') {
  settings.providers.custom = { baseUrl, apiKey, model, label: 'Eval Custom' };
} else if (provider === 'ollama') {
  settings.providers.ollama = { baseUrl, model };
} else if (provider === 'gemini') {
  settings.providers.gemini = { apiKey, model };
}

const localOptions = {
  ...settings,
  customDictionary: [],
  enableSpelling: settings.categories.spelling,
  enablePunctuation: settings.categories.punctuation,
  enableLogic: settings.categories.logic,
  enableStyle: settings.categories.style,
};

function expectedVariants({ text, errors }) {
  let variants = [text];
  for (const { start, end, fixes } of [...errors].sort((a, b) => b.start - a.start)) {
    variants = variants.flatMap((v) => fixes.map((f) => v.slice(0, start) + f + v.slice(end)));
  }
  return variants;
}

function applyAllFixes(text, issues) {
  let cur = text;
  const sorted = [...issues]
    .filter((i) => i.replacements && i.replacements.length > 0)
    .sort((a, b) => b.startOffset - a.startOffset);
  let lastStart = Infinity;
  for (const issue of sorted) {
    if (issue.endOffset > lastStart) continue;
    cur = cur.slice(0, issue.startOffset) + issue.replacements[0] + cur.slice(issue.endOffset);
    lastStart = issue.startOffset;
  }
  return cur;
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[idx]);
}

// 1. Run offline baseline on full exam-2026 to select stratified hard misses + clean sample
const offlineAll = [];
for (const row of rows) {
  const issues = await engine.runLocalSpellcheck(row.text, localOptions);
  const fullOut = applyAllFixes(row.text, issues);
  const fullOK = expectedVariants(row).includes(fullOut);
  offlineAll.push({ ...row, localIssues: issues, fullOK });
}

const hardMisses = offlineAll.filter((r) => r.errors.length > 0 && !r.fullOK);
const cleanPool = offlineAll.filter((r) => r.errors.length === 0);

// Stratified selection of hard misses by primary error category
const byCategory = new Map();
for (const r of hardMisses) {
  const cat = r.errors[0]?.category ?? 'other';
  if (!byCategory.has(cat)) byCategory.set(cat, []);
  byCategory.get(cat).push(r);
}

const selectedHard = [];
const categories = [...byCategory.keys()].sort();
const cursors = new Map(categories.map((c) => [c, 0]));
while (selectedHard.length < hardLimit) {
  let added = false;
  for (const cat of categories) {
    if (selectedHard.length >= hardLimit) break;
    const list = byCategory.get(cat);
    const idx = cursors.get(cat);
    if (idx < list.length) {
      selectedHard.push(list[idx]);
      cursors.set(cat, idx + 1);
      added = true;
    }
  }
  if (!added) break;
}

const selectedClean = [];
if (cleanLimit > 0 && cleanPool.length > 0) {
  const step = Math.max(1, Math.floor(cleanPool.length / cleanLimit));
  for (let i = 0; i < cleanPool.length && selectedClean.length < cleanLimit; i += step) {
    selectedClean.push(cleanPool[i]);
  }
}

const sample = [...selectedHard, ...selectedClean];
const hardByCatSummary = {};
for (const r of selectedHard) {
  const cat = r.errors[0]?.category ?? 'other';
  hardByCatSummary[cat] = (hardByCatSummary[cat] ?? 0) + 1;
}

const systemPrompt = engine.buildDeepCheckSystemPrompt(
  settings.tone,
  settings.categories,
  settings.enableYoification,
  settings.tautologyMode ?? 'off',
  settings.enableHumanizerFilter ?? false,
  '',
  !!settings.allowMissingFinalPeriod
);

console.log(`exam-2026 real-LLM benchmark (${dryRun ? 'DRY RUN' : `${provider} / ${model}`})`);
console.log(
  `Sample: ${selectedHard.length} hard offline misses (${Object.entries(hardByCatSummary)
    .map(([k, v]) => `${k}:${v}`)
    .join(', ')}) + ${selectedClean.length} clean messages = ${sample.length} total`
);

if (dryRun) {
  let totalSentences = 0;
  let skippedBoilerplate = 0;
  let totalHints = 0;
  for (const row of sample) {
    const spans = engine.splitIntoSentences(row.text);
    totalSentences += spans.length;
    const triage = engine.selectSentencesForAi(spans, spans.length, row.localIssues, {
      allowMissingFinalPeriod: !!settings.allowMissingFinalPeriod,
      hasCustomStyleGuide: false,
    });
    skippedBoilerplate += triage.skippedClean.length;
    totalHints += engine.collectLocalSpellingHints(triage.toAnalyze, row.localIssues).length;
  }
  const offScore = score(sample.map((r) => ({ ...r, issues: r.localIssues })));
  console.log(
    `Offline on sample: F1=${offScore.f1.toFixed(2)}% (P=${offScore.precision.toFixed(2)}%, R=${offScore.recall.toFixed(2)}%)`
  );
  console.log(
    `Triage dry-run: sentences=${totalSentences}, skippedBoilerplate=${skippedBoilerplate}, localSpellingHints=${totalHints}, systemPromptChars=${systemPrompt.length}`
  );
  process.exit(0);
}

const latencies = [];
let apiErrors = 0;
let parseErrors = 0;
let rawCleanSuggestions = 0;
let rejectedByReviewOnClean = 0;
let totalBoilerplateSkipped = 0;
let totalHintsPassed = 0;
const hybridRows = new Array(sample.length);

async function evaluateRow(row) {
  const spans = engine.splitIntoSentences(row.text);
  const triage = engine.selectSentencesForAi(spans, spans.length, row.localIssues, {
    allowMissingFinalPeriod: !!settings.allowMissingFinalPeriod,
    hasCustomStyleGuide: false,
  });
  totalBoilerplateSkipped += triage.skippedClean.length;

  const toAnalyze = triage.toAnalyze;
  const hints = engine.collectLocalSpellingHints(toAnalyze, row.localIssues);
  totalHintsPassed += hints.length;

  let reviewedAi = [];
  if (toAnalyze.length > 0) {
    const userPrompt = engine.buildDeepCheckUserPrompt(
      toAnalyze.map((s) => ({ id: s.index + 1, text: engine.sanitizeMentionsForLlm(s.text) })),
      undefined,
      undefined,
      hints
    );
    const t0 = performance.now();
    try {
      let parsed;
      const managed = await engine.executeWithFallback(
        settings,
        {
          systemPrompt,
          userPrompt,
          geminiSchema: engine.GEMINI_CHECK_SCHEMA,
          jsonSchema: engine.OLLAMA_CHECK_SCHEMA,
          temperature: 0,
          maxTokens: Math.min(3600, Math.max(1024, row.text.length * 3 + 600)),
          timeoutMs,
        },
        (raw) => {
          parsed = engine.parseCheckResponseJson(raw);
        }
      );
      latencies.push(performance.now() - t0);
      const parsedCheck = parsed ?? engine.parseCheckResponseJson(managed.rawText);
      const anchored = engine.anchorIssuesToText(parsedCheck.issues, row.text, 0, row.text.length);
      if (row.errors.length === 0) {
        rawCleanSuggestions += anchored.length;
      }
      for (const issue of anchored) {
        if (!settings.categories[issue.category]) continue;
        const rev = engine.reviewAiIssue(row.text, issue, !!settings.allowMissingFinalPeriod);
        if (rev) {
          reviewedAi.push(rev);
        } else if (row.errors.length === 0) {
          rejectedByReviewOnClean++;
        }
      }
    } catch (err) {
      latencies.push(performance.now() - t0);
      const msg = err instanceof Error ? err.message : String(err);
      if (/JSON|замечан/i.test(msg)) {
        parseErrors++;
      } else {
        apiErrors++;
      }
      console.error(`  [${row.id}] error: ${engine.redactErrorSecrets(msg)}`);
    }
  }

  const merged = engine.mergeReviewedIssues(row.localIssues, reviewedAi);
  const fullOut = applyAllFixes(row.text, merged);
  const fullOK = expectedVariants(row).includes(fullOut);
  return { ...row, issues: merged, fullOK };
}

let cursor = 0;
async function worker() {
  while (cursor < sample.length) {
    const idx = cursor++;
    hybridRows[idx] = await evaluateRow(sample[idx]);
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));

const offlineEval = sample.map((r) => ({ ...r, issues: r.localIssues }));
const offScore = score(offlineEval);
const hybScore = score(hybridRows);

const hardFixed = hybridRows.filter((r) => r.errors.length > 0 && r.fullOK).length;
const cleanRows = hybridRows.filter((r) => r.errors.length === 0);
const cleanDamaged = cleanRows.filter((r) => !r.fullOK).length;
const cleanFlagged = cleanRows.filter((r) => r.issues.length > 0).length;

console.log('');
console.log('=== Deep Check Results (Offline vs Hybrid) ===');
console.log(
  `Offline baseline : F1=${offScore.f1.toFixed(2)}% (P=${offScore.precision.toFixed(2)}%, R=${offScore.recall.toFixed(2)}%), Hard fixed=0/${selectedHard.length}`
);
console.log(
  `Hybrid (+ LLM)   : F1=${hybScore.f1.toFixed(2)}% (P=${hybScore.precision.toFixed(2)}%, R=${hybScore.recall.toFixed(2)}%), Hard fixed=${hardFixed}/${selectedHard.length}`
);
console.log(
  `Clean safety     : damaged=${cleanDamaged}/${cleanRows.length}, flagged=${cleanFlagged}/${cleanRows.length} (FPR=${cleanRows.length ? ((cleanFlagged / cleanRows.length) * 100).toFixed(2) : '0.00'}%), rawAiOnClean=${rawCleanSuggestions}, blockedByAiReview=${rejectedByReviewOnClean}`
);
console.log(
  `Reliability      : apiErrors=${apiErrors}, parseErrors=${parseErrors}, latency p50=${percentile(latencies, 50)} ms, p95=${percentile(latencies, 95)} ms`
);
console.log(
  `Triage stats     : skippedBoilerplate=${totalBoilerplateSkipped}, localSpellingHints=${totalHintsPassed}`
);

if (cleanFlagged > 0) {
  console.log('\nClean texts flagged by Hybrid (inspect for taste nitpicks):');
  for (const r of cleanRows.filter((x) => x.issues.length > 0).slice(0, 6)) {
    const summary = r.issues
      .map((i) => `[${i.category}] "${i.originalFragment}" -> "${i.replacements[0] ?? ''}"`)
      .join('; ');
    console.log(`  - ${r.id}: ${summary}`);
  }
}

if (runParaphrase) {
  console.log('\n=== Paraphrase Safety Check (humanize / soften) ===');
  const cases = [
    {
      name: 'humanize-facts',
      style: 'humanize',
      text: 'Это не просто обновление, а настоящий прорыв. Команда Ивана обработала 1 250 заявок до 18 мая, но возврат по заказу АБ-42 ещё не согласован.',
    },
    {
      name: 'soften-firm',
      style: 'soften',
      text: 'Вы опять прислали кривой отчёт! Без подписанного акта до пятницы мы не переведём 45 000 ₽.',
    },
    {
      name: 'clearer-biz',
      style: 'clearer',
      text: 'В целях осуществления оптимизации процесса доставки просим направить обновлённый реестр до 14:00.',
    },
  ];
  let passed = 0;
  for (const c of cases) {
    const t0 = performance.now();
    try {
      const managed = await engine.executeWithFallback(
        settings,
        {
          systemPrompt: engine.buildParaphraseSystemPrompt(c.style, '', false),
          userPrompt: engine.buildParaphraseUserPrompt(c.text),
          geminiSchema: engine.GEMINI_PARAPHRASE_SCHEMA,
          jsonSchema: engine.OLLAMA_PARAPHRASE_SCHEMA,
          temperature: 0.3,
          maxTokens: 1000,
          timeoutMs,
        },
        (raw) => {
          engine.parseParaphraseJson(raw);
        }
      );
      const parsed = engine.parseParaphraseJson(managed.rawText);
      const risk = engine.rewriteRisk(c.text, parsed.rewritten, { style: c.style });
      const ms = Math.round(performance.now() - t0);
      if (!risk) {
        passed++;
        console.log(`  [PASS] ${c.name} (${ms} ms): ${parsed.rewritten}`);
      } else {
        console.log(`  [GUARDED] ${c.name} (${ms} ms): ${risk} -> ${parsed.rewritten}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`  [ERR] ${c.name}: ${engine.redactErrorSecrets(msg)}`);
    }
  }
  console.log(`Paraphrase safety passed: ${passed}/${cases.length}`);
}
