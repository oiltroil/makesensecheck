// Honest zero-tuning evaluation of MakeSenseCheck (current checkout),
// local LanguageTool server (127.0.0.1:18087), Yandex.Speller (speller.yandex.net),
// and nspell 2.1.5 + dictionary-ru on the frozen 1,000-message exam-2026 corpus.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import nspell from 'nspell';
import { mapCategory as mapLtCategory } from '../lt.mjs';
import { score, validate } from '../score.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const rowsPath = resolve(ROOT, 'benchmark/exam-2026/rows.json');
const rows = JSON.parse(readFileSync(rowsPath, 'utf8'));
validate(rows);

const runLt = process.argv.includes('--languagetool') || process.argv.includes('--all');
const runYandex = process.argv.includes('--yandex') || process.argv.includes('--all');

mkdirSync(resolve(ROOT, 'tmp'), { recursive: true });
const outfile = resolve(ROOT, 'tmp/engine-exam2026.mjs');
await build({
  stdin: {
    contents: ['localSpellcheck', 'constants', 'issueApplier', 'issueRanges', 'russianMorphAnalyzer']
      .map((name) => `export * from './src/core/${name}';`)
      .join('\n'),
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
const s = engine.DEFAULT_SETTINGS;
const options = {
  ...s,
  customDictionary: [],
  enableSpelling: s.categories.spelling,
  enablePunctuation: s.categories.punctuation,
  enableLogic: s.categories.logic,
  enableStyle: s.categories.style,
};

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

function expectedVariants({ text, errors }) {
  let variants = [text];
  for (const { start, end, fixes } of [...errors].sort((a, b) => b.start - a.start)) {
    variants = variants.flatMap((v) => fixes.map((f) => v.slice(0, start) + f + v.slice(end)));
  }
  return variants;
}

function summarizeEngine(label, evalRows, elapsedMs, includeBatch = false) {
  let full = 0;
  let batch = 0;
  let cleanTotal = 0;
  let errTotal = 0;
  let fullDamaged = 0;
  let batchDamaged = 0;

  for (const r of evalRows) {
    if (r.errors.length) {
      errTotal++;
      if (r.fullOK) full++;
      if (includeBatch && r.batchOK) batch++;
    } else {
      cleanTotal++;
      if (!r.fullOK) fullDamaged++;
      if (includeBatch && !r.batchOK) batchDamaged++;
    }
  }

  const allMetrics = score(evalRows);
  const spellingOnlyRows = evalRows.map((r) => ({
    ...r,
    issues: r.issues.filter((i) => i.category === 'spelling'),
    errors: r.errors.filter((e) => e.category === 'spelling'),
  }));
  const spellingMetrics = score(spellingOnlyRows);
  const punctMetrics = score(
    evalRows.map((r) => ({
      ...r,
      issues: r.issues.filter((i) => i.category === 'punctuation'),
      errors: r.errors.filter((e) => e.category === 'punctuation'),
    }))
  );
  const logicMetrics = score(
    evalRows.map((r) => ({
      ...r,
      issues: r.issues.filter((i) => i.category === 'logic'),
      errors: r.errors.filter((e) => e.category === 'logic'),
    }))
  );
  const styleMetrics = score(
    evalRows.map((r) => ({
      ...r,
      issues: r.issues.filter((i) => i.category === 'style'),
      errors: r.errors.filter((e) => e.category === 'style'),
    }))
  );

  // Clean FPR specifically on the 500 clean rows (unfiltered issues)
  const cleanRows = evalRows.filter((r) => r.errors.length === 0);
  const cleanFlagged = cleanRows.filter((r) => r.issues.length > 0).length;
  const cleanSpellingFlagged = cleanRows.filter((r) =>
    r.issues.some((i) => i.category === 'spelling')
  ).length;

  const byDomain = {};
  for (const dom of ['support', 'business', 'workchat', 'reports', 'everyday']) {
    const part = evalRows.filter((r) => r.domain === dom);
    const errPart = part.filter((r) => r.errors.length > 0);
    const cleanPart = part.filter((r) => r.errors.length === 0);
    byDomain[dom] = {
      fullOk: `${errPart.filter((r) => r.fullOK).length}/${errPart.length}`,
      cleanDamaged: `${cleanPart.filter((r) => !r.fullOK).length}/${cleanPart.length}`,
      editsF1: score(part).edits.f1,
      fpr: score(part).fpr,
    };
  }

  return {
    label,
    elapsedMs,
    stats: { full, batch: includeBatch ? batch : null, errTotal, cleanTotal, fullDamaged, batchDamaged: includeBatch ? batchDamaged : null },
    allEdits: allMetrics.edits,
    allStrict: { precision: allMetrics.precision, recall: allMetrics.recall, f1: allMetrics.f1, fpr: allMetrics.fpr },
    cleanFpr: +((100 * cleanFlagged) / cleanTotal).toFixed(2),
    cleanSpellingFpr: +((100 * cleanSpellingFlagged) / cleanTotal).toFixed(2),
    byCategory: {
      spelling: spellingMetrics.edits,
      punctuation: punctMetrics.edits,
      logic: logicMetrics.edits,
      style: styleMetrics.edits,
    },
    byDomain,
  };
}

// 1. MakeSenseCheck (current build AS-IS, zero tuning)
await engine.runLocalSpellcheck('Прогрев движка.', options);
const tMsc0 = performance.now();
const mscRows = [];
for (const row of rows) {
  const issues = await engine.runLocalSpellcheck(row.text, options);
  const full = engine.replayFirstSuggestions(row.text, issues).text;
  const batch = engine.applyBatchIssuesToText(row.text, issues).text;
  const candidates = issues.filter(engine.isBatchFixable);
  const selected = [...engine.chooseEdits(row.text, candidates).values()];
  const variants = expectedVariants(row);
  mscRows.push({
    ...row,
    issues,
    selected,
    full,
    batch,
    fullOK: variants.includes(full),
    batchOK: variants.includes(batch),
  });
}
const mscElapsedMs = Math.round(performance.now() - tMsc0);
const version = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).version;
const mscSummary = summarizeEngine(`MakeSenseCheck ${version} (offline)`, mscRows, mscElapsedMs, true);
const mscBatchMetrics = score(mscRows.map((r) => ({ ...r, issues: r.selected })));

// 2. nspell 2.1.5 + dictionary-ru (Hunspell browser baseline)
const spell = nspell(affText, dicText);
const WORD_RE = /[А-Яа-яЁё]+(?:-[А-Яа-яЁё]+)*/gu;
const tNsp0 = performance.now();
const nspRows = [];
for (const row of rows) {
  const issues = [];
  for (const m of row.text.matchAll(WORD_RE)) {
    const word = m[0];
    if (spell.correct(word)) continue;
    const reps = spell.suggest(word).slice(0, 3);
    issues.push({
      id: `nspell-${m.index}`,
      source: 'local',
      category: 'spelling',
      startOffset: m.index,
      endOffset: m.index + word.length,
      originalFragment: word,
      contextSnippet: word,
      replacements: reps,
      explanation: 'nspell',
    });
  }
  const full = engine.replayFirstSuggestions(row.text, issues).text;
  nspRows.push({ ...row, issues, full, fullOK: expectedVariants(row).includes(full) });
}
const nspElapsedMs = Math.round(performance.now() - tNsp0);
const nspSummary = summarizeEngine('nspell 2.1.5 + dictionary-ru', nspRows, nspElapsedMs);

// 3. Optional: Local LanguageTool server (http://127.0.0.1:18087/v2/check)
let ltSummary = null;
let ltVersion = null;
let ltRows = null;
if (runLt) {
  console.log('Running local LanguageTool (127.0.0.1:18087)...');
  const tLt0 = performance.now();
  ltRows = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const resp = await nativeFetch('http://127.0.0.1:18087/v2/check', {
      method: 'POST',
      redirect: 'error',
      body: new URLSearchParams({ language: 'ru-RU', text: row.text }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!resp.ok) throw new Error(`LT HTTP ${resp.status}: ${await resp.text()}`);
    const data = await resp.json();
    if (!ltVersion && data.software?.version) ltVersion = data.software.version;
    const issues = (data.matches ?? []).map(({ rule, offset, length, replacements }) => ({
      id: rule.id,
      source: 'local',
      category: mapLtCategory(rule.id, rule.category.id),
      originalFragment: row.text.slice(offset, offset + length),
      contextSnippet: row.text.slice(offset, offset + length),
      startOffset: offset,
      endOffset: offset + length,
      replacements: (replacements ?? []).slice(0, 3).map((r) => r.value),
      explanation: rule.description ?? '',
    }));
    const full = engine.replayFirstSuggestions(row.text, issues).text;
    ltRows.push({ ...row, issues, full, fullOK: expectedVariants(row).includes(full) });
    if ((i + 1) % 200 === 0) console.log(`  LT progress: ${i + 1}/${rows.length}`);
  }
  const ltElapsedMs = Math.round(performance.now() - tLt0);
  ltSummary = summarizeEngine(`LanguageTool ${ltVersion ?? 'local'} (ru-RU)`, ltRows, ltElapsedMs);
}

// 4. Optional: Yandex.Speller (https://speller.yandex.net/services/spellservice.json/checkTexts)
let yaSummary = null;
let yaRows = null;
if (runYandex) {
  console.log('Running Yandex.Speller (speller.yandex.net)...');
  const tYa0 = performance.now();
  yaRows = [];
  const BATCH = 20;
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    const params = new URLSearchParams();
    params.append('lang', 'ru');
    // options=518 -> IGNORE_DIGITS(2) + IGNORE_URLS(4) + IGNORE_CAPITALIZATION(512) = default web behavior,
    // actually options=6 (IGNORE_DIGITS + IGNORE_URLS) matches real browser extension usage cleanly
    params.append('options', '6');
    for (const r of chunk) params.append('text', r.text);
    const resp = await nativeFetch('https://speller.yandex.net/services/spellservice.json/checkTexts', {
      method: 'POST',
      body: params,
      signal: AbortSignal.timeout(30_000),
    });
    if (!resp.ok) throw new Error(`Yandex.Speller HTTP ${resp.status}`);
    const batchResults = await resp.json();
    for (let j = 0; j < chunk.length; j++) {
      const row = chunk[j];
      const matches = batchResults[j] ?? [];
      const issues = matches
        .filter((m) => Number.isInteger(m.pos) && Number.isInteger(m.len) && m.pos >= 0 && m.pos + m.len <= row.text.length)
        .map((m, idx) => ({
          id: `yandex-${m.code}-${idx}`,
          source: 'local',
          category: 'spelling',
          startOffset: m.pos,
          endOffset: m.pos + m.len,
          originalFragment: row.text.slice(m.pos, m.pos + m.len),
          contextSnippet: row.text.slice(m.pos, m.pos + m.len),
          replacements: (m.s ?? []).slice(0, 3),
          explanation: `code:${m.code}`,
        }));
      const full = engine.replayFirstSuggestions(row.text, issues).text;
      yaRows.push({ ...row, issues, full, fullOK: expectedVariants(row).includes(full) });
    }
    if ((i + chunk.length) % 200 === 0) console.log(`  Yandex.Speller progress: ${i + chunk.length}/${rows.length}`);
    await new Promise((r) => setTimeout(r, 120));
  }
  const yaElapsedMs = Math.round(performance.now() - tYa0);
  yaSummary = summarizeEngine('Yandex.Speller (online API)', yaRows, yaElapsedMs);
}

const cleanFps = mscRows
  .filter((r) => r.errors.length === 0 && r.issues.length > 0)
  .map((r) => ({
    id: r.id,
    domain: r.domain,
    text: r.text,
    issues: r.issues.map((i) => ({
      id: i.id,
      cat: i.category,
      frag: i.originalFragment,
      rep: i.replacements[0],
    })),
  }));

const engines = [mscSummary, ltSummary, yaSummary, nspSummary].filter(Boolean);

const report = {
  evaluatedAt: new Date().toISOString(),
  version,
  rows: rows.length,
  engines,
  mscBatchEdits: mscBatchMetrics.edits,
  mscCleanFpCount: cleanFps.length,
  mscCleanFpSample: cleanFps.slice(0, 30),
};

const outIdx = process.argv.indexOf('--out');
const outReport =
  outIdx !== -1 && process.argv[outIdx + 1]
    ? resolve(ROOT, process.argv[outIdx + 1])
    : resolve(ROOT, `tmp/exam-2026-eval.json`);
mkdirSync(resolve(outReport, '..'), { recursive: true });
writeFileSync(outReport, JSON.stringify(report, null, 2) + '\n', 'utf8');

console.log(`\n=== Exam-2026 Honest Comparison (1,000 messages, 500 clean / 500 with errors) ===`);
console.log('\n1. ALL CATEGORIES (spelling + punctuation + logic + style):');
console.table(
  engines.map((e) => ({
    Engine: e.label,
    FullFixed: `${e.stats.full}/${e.stats.errTotal}`,
    CleanDamaged: `${e.stats.fullDamaged}/${e.stats.cleanTotal}`,
    'FPR %': e.cleanFpr,
    'Edit P%': e.allEdits.precision,
    'Edit R%': e.allEdits.recall,
    'Edit F1%': e.allEdits.f1,
    'Top-3%': e.allEdits.top3,
    'Time ms': e.elapsedMs,
  }))
);

console.log('\n2. SPELLING / GRAMMAR ONLY (fair league for Yandex.Speller & nspell):');
console.table(
  engines.map((e) => ({
    Engine: e.label,
    'Spell P%': e.byCategory.spelling.precision,
    'Spell R%': e.byCategory.spelling.recall,
    'Spell F1%': e.byCategory.spelling.f1,
    'Spell Top-3%': e.byCategory.spelling.top3,
    'Clean Spell FPR%': e.cleanSpellingFpr,
  }))
);

console.log('\n3. MakeSenseCheck by Category & Domain:');
console.table(mscSummary.byCategory);
console.table(mscSummary.byDomain);
console.log('MakeSenseCheck Batch ("Исправить всё"):', {
  batchFixed: `${mscSummary.stats.batch}/${mscSummary.stats.errTotal}`,
  batchDamagedClean: `${mscSummary.stats.batchDamaged}/${mscSummary.stats.cleanTotal}`,
  ...mscBatchMetrics.edits,
});
console.log(`Saved full JSON report -> ${outReport}`);
