/**
 * MakeSenseCheck Offline Quality Evaluation Harness (`npm run eval`)
 * Measures:
 *  - Clean corpus FP rate & FP per 1,000 words (evalCorpus + frozen heldOutCorpus)
 *  - Curated & synthetic error recall by category
 *  - Held-out Top-1 replacement accuracy & error-sentence FP rate
 *  - 5,000-char repeated unknown-word latency regression guard (< 250 ms)
 */
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');

const outFile = join(ROOT, `.tmp-msc-eval-bundle-${process.pid}.mjs`);
const constOutFile = join(tmpdir(), `msc-eval-const-${process.pid}.mjs`);

try {
  await build({
    entryPoints: [resolve(ROOT, 'src/core/localSpellcheck.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    external: ['az'],
    outfile: outFile,
    logLevel: 'silent',
  });

  await build({
    entryPoints: [resolve(ROOT, 'src/core/constants.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    outfile: constOutFile,
    logLevel: 'silent',
  });

  const { runLocalSpellcheck, isFullSpellcheckerLoaded } = await import(pathToFileURL(outFile).href);
  const { DEFAULT_SETTINGS } = await import(pathToFileURL(constOutFile).href);

  const affText = readFileSync(resolve(ROOT, 'node_modules/dictionary-ru/index.aff'), 'utf8');
  const dicText = readFileSync(resolve(ROOT, 'node_modules/dictionary-ru/index.dic'), 'utf8');

  globalThis.chrome = {
    runtime: {
      getURL: (p) => `chrome-extension://eval/${p}`,
    },
  };
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.endsWith('ru.aff')) return { ok: true, text: async () => affText };
    if (s.endsWith('ru.dic')) return { ok: true, text: async () => dicText };
    return { ok: false, text: async () => '' };
  };

  const OFFLINE_OPTS = {
    customDictionary: [],
    enableSpelling: DEFAULT_SETTINGS.categories.spelling,
    enablePunctuation: DEFAULT_SETTINGS.categories.punctuation,
    enableLogic: DEFAULT_SETTINGS.categories.logic,
    enableStyle: DEFAULT_SETTINGS.categories.style,
    enableYoification: DEFAULT_SETTINGS.enableYoification,
    enableLocalPunctuation: DEFAULT_SETTINGS.enableLocalPunctuation,
    enableAutoDash: DEFAULT_SETTINGS.enableAutoDash,
    enableTypographyQuotes: DEFAULT_SETTINGS.enableTypographyQuotes,
    enableGlavredFilter: DEFAULT_SETTINGS.enableGlavredFilter,
    enableHumanizerFilter: DEFAULT_SETTINGS.enableHumanizerFilter,
    enableLongSentenceHint: DEFAULT_SETTINGS.enableLongSentenceHint,
    enableLayoutFix: DEFAULT_SETTINGS.enableLayoutFix,
    enableFillerWords: DEFAULT_SETTINGS.enableFillerWords,
    enableEuphonyCheck: DEFAULT_SETTINGS.enableEuphonyCheck,
    enableConsistencyCheck: DEFAULT_SETTINGS.enableConsistencyCheck,
    tautologyMode: DEFAULT_SETTINGS.tautologyMode,
  };

  const corpus = JSON.parse(readFileSync(resolve(ROOT, 'tests/fixtures/evalCorpus.json'), 'utf8'));
  const heldOut = JSON.parse(readFileSync(resolve(ROOT, 'tests/fixtures/heldOutCorpus.json'), 'utf8'));

  // --- 1. Clean corpus evaluation (base + held-out) ---
  const cleanSentences = [...corpus.cleanSentences, ...heldOut.cleanSentences];
  let totalCleanWords = 0;
  const falsePositives = [];

  const tClean0 = performance.now();
  for (const sentence of cleanSentences) {
    const words = sentence.match(/[А-Яа-яЁёA-Za-z0-9-]+/g);
    totalCleanWords += words ? words.length : 0;
    const issues = await runLocalSpellcheck(sentence, OFFLINE_OPTS);
    if (issues.length > 0) {
      falsePositives.push({
        sentence,
        issues: issues.map((i) => `${i.category}:${i.originalFragment}->${i.replacements[0] ?? ''}`),
      });
    }
  }
  const cleanElapsedMs = performance.now() - tClean0;
  const nspellLoadedDuringClean = isFullSpellcheckerLoaded();

  // --- 2. Synthetic error generator ---
  const YCUKEN_NEIGHBOR = {
    а: 'п',
    о: 'л',
    е: 'н',
    и: 'т',
    н: 'г',
    т: 'ь',
    с: 'м',
    р: 'о',
    в: 'а',
    л: 'д',
    к: 'у',
    м: 'и',
    д: 'ж',
    п: 'р',
  };

  function generateSyntheticErrors(sentences) {
    const cases = [];

    for (let i = 0; i < sentences.length && cases.length < 60; i += 4) {
      const s = sentences[i];
      const match = s.match(/(?<![А-Яа-яЁё-])([а-яё]{7,12})(?![А-Яа-яЁё-])/);
      if (!match) continue;
      const word = match[1];
      const mid = Math.floor(word.length / 2);
      const ch = word[mid];
      const neighbor = YCUKEN_NEIGHBOR[ch];
      if (!neighbor) continue;
      const corrupted = word.slice(0, mid) + neighbor + word.slice(mid + 1);
      const mutated = s.slice(0, match.index) + corrupted + s.slice(match.index + word.length);
      cases.push({ category: 'synth_ycuken_typo', text: mutated, mustCatch: corrupted });
    }

    let transpCount = 0;
    for (let i = 1; i < sentences.length && transpCount < 40; i += 5) {
      const s = sentences[i];
      const match = s.match(/(?<![А-Яа-яЁё-])([а-яё]{7,12})(?![А-Яа-яЁё-])/);
      if (!match) continue;
      const word = match[1];
      const mid = Math.floor(word.length / 2);
      if (word[mid] === word[mid + 1]) continue;
      const corrupted = word.slice(0, mid) + word[mid + 1] + word[mid] + word.slice(mid + 2);
      const mutated = s.slice(0, match.index) + corrupted + s.slice(match.index + word.length);
      cases.push({ category: 'synth_transposition', text: mutated, mustCatch: corrupted });
      transpCount++;
    }

    let commaCount = 0;
    for (const s of sentences) {
      if (commaCount >= 25) break;
      const m = s.match(/([а-яё]{3,}),\s+(но|а|чтобы|потому что)(?=\s+[а-яё])/);
      if (!m || m.index === undefined) continue;
      const mutated = s.slice(0, m.index) + `${m[1]} ${m[2]}` + s.slice(m.index + m[0].length);
      cases.push({ category: 'synth_dropped_comma', text: mutated, mustCatch: `${m[1]} ${m[2]}` });
      commaCount++;
    }

    return cases;
  }

  const syntheticCases = generateSyntheticErrors(corpus.cleanSentences);
  const allErrorCases = [...corpus.curatedErrorCases, ...heldOut.errorCases, ...syntheticCases];

  const statsByCat = new Map();
  let totalTP = 0;
  let totalFN = 0;
  const missedList = [];

  // Held-out Top-1 accuracy & extra FP tracking
  let top1Total = 0;
  let top1Hits = 0;
  let heldOutExtraFPs = 0;
  const top1Misses = [];

  for (const item of allErrorCases) {
    const issues = await runLocalSpellcheck(item.text, OFFLINE_OPTS);
    const matching = issues.find(
      (iss) =>
        iss.originalFragment.toLowerCase().includes(item.mustCatch.toLowerCase()) ||
        item.mustCatch.toLowerCase().includes(iss.originalFragment.toLowerCase())
    );
    const rec = statsByCat.get(item.category) ?? { total: 0, caught: 0 };
    rec.total++;
    if (matching) {
      rec.caught++;
      totalTP++;
    } else {
      totalFN++;
      missedList.push(`[${item.category}] "${item.mustCatch}" in "${item.text}"`);
    }
    statsByCat.set(item.category, rec);

    if (item.expectedTop1) {
      top1Total++;
      const actualTop1 = matching?.replacements?.[0] ?? '';
      if (actualTop1.toLowerCase() === item.expectedTop1.toLowerCase()) {
        top1Hits++;
      } else {
        top1Misses.push(
          `[${item.category}] "${item.mustCatch}": expected "${item.expectedTop1}", got "${actualTop1 || '(none)'}"`
        );
      }
      const extraIssues = issues.filter((iss) => iss !== matching);
      heldOutExtraFPs += extraIssues.length;
    }
  }

  // --- 3. 5,000-char repeated unknown-word latency stress test ---
  const stressText = 'Слово праграмист и ашыбка и длинный кеквордз в тексте. '.repeat(95);
  const tStress0 = performance.now();
  await runLocalSpellcheck(stressText, OFFLINE_OPTS);
  const stressMs = performance.now() - tStress0;

  const totalFP = falsePositives.reduce((acc, f) => acc + f.issues.length, 0) + heldOutExtraFPs;
  const fpPer1000Words = (totalFP / Math.max(1, totalCleanWords)) * 1000;
  const precision = totalTP / Math.max(1, totalTP + totalFP);
  const recall = totalTP / Math.max(1, totalTP + totalFN);
  const f1 = (2 * precision * recall) / Math.max(1e-9, precision + recall);
  const top1Accuracy = top1Hits / Math.max(1, top1Total);

  console.log('\n=== MakeSenseCheck Offline Quality Eval ===');
  console.log(
    `Clean corpus: ${cleanSentences.length} sentences (${totalCleanWords} words) in ${Math.round(cleanElapsedMs)} ms | legacy nspell loaded: ${nspellLoadedDuringClean}`
  );
  console.log(
    `False positives: ${totalFP} (clean sentences: ${falsePositives.length}, held-out extra: ${heldOutExtraFPs}) -> ${fpPer1000Words.toFixed(2)} FP / 1000 words`
  );
  console.log(
    `Error cases: ${totalTP}/${allErrorCases.length} caught (curated: ${corpus.curatedErrorCases.length}, held-out: ${heldOut.errorCases.length}, synthetic: ${syntheticCases.length})`
  );
  console.log(
    `Precision: ${(precision * 100).toFixed(2)}% | Recall: ${(recall * 100).toFixed(2)}% | F1: ${(f1 * 100).toFixed(2)}%`
  );
  console.log(
    `Held-out Top-1 Accuracy: ${top1Hits}/${top1Total} (${(top1Accuracy * 100).toFixed(1)}%) | 5k-char stress: ${Math.round(stressMs)} ms`
  );
  console.log('\nRecall by category:');
  for (const [cat, st] of statsByCat.entries()) {
    const pct = ((st.caught / st.total) * 100).toFixed(1);
    console.log(`  ${cat.padEnd(22)} ${String(st.caught).padStart(3)}/${String(st.total).padEnd(3)} (${pct}%)`);
  }

  if (falsePositives.length > 0) {
    console.log('\nFalse positives on clean corpus:');
    for (const fp of falsePositives.slice(0, 20)) {
      console.log(`  - ${fp.issues.join(', ')} | "${fp.sentence}"`);
    }
  }
  if (top1Misses.length > 0) {
    console.log('\nHeld-out Top-1 misses:');
    for (const m of top1Misses) {
      console.log(`  - ${m}`);
    }
  }
  if (missedList.length > 0) {
    console.log('\nMissed error cases (up to 20):');
    for (const m of missedList.slice(0, 20)) {
      console.log(`  - ${m}`);
    }
  }

  const strictMode = process.argv.includes('--strict');
  if (strictMode) {
    const failed = [];
    if (fpPer1000Words >= 1.5) failed.push(`FP/1000 words ${fpPer1000Words.toFixed(2)} >= 1.5`);
    if (precision < 0.95) failed.push(`Precision ${(precision * 100).toFixed(1)}% < 95%`);
    if (recall < 0.9) failed.push(`Recall ${(recall * 100).toFixed(1)}% < 90%`);
    if (top1Accuracy < 0.92) failed.push(`Held-out Top-1 ${(top1Accuracy * 100).toFixed(1)}% < 92%`);
    if (stressMs >= 250) failed.push(`5k-char stress latency ${Math.round(stressMs)} ms >= 250 ms`);
    if (failed.length > 0) {
      console.error('\nEVAL GATE FAILED:', failed.join('; '));
      process.exit(1);
    }
  }
} finally {
  rmSync(outFile, { force: true });
  rmSync(constOutFile, { force: true });
}
