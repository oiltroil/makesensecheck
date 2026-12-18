// Run from the repository root. Compare complete texts, not just issue ranges.
// To compare a previous checkout: node benchmark/quality.mjs v263 tmp/v263
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { score, validate } from './score.mjs';

mkdirSync('tmp', { recursive: true });
const label = process.argv[2] ?? 'current';
if (!/^[\w-]+$/.test(label)) throw Error('Invalid run label');
const outfile = resolve('tmp/engine-' + label + '.mjs');
const source = resolve(process.argv[3] ?? '.');
await build({
  stdin: {
    contents: ['localSpellcheck', 'constants', 'issueApplier', 'issueRanges', 'russianMorphAnalyzer']
      .map(name => "export * from './src/core/" + name + "';").join('\n'),
    resolveDir: source,
  },
  bundle: true, format: 'esm', platform: 'node', target: 'node20', external: ['az'], outfile,
});
const engine = await import(pathToFileURL(outfile).href);
const s = engine.DEFAULT_SETTINGS;
const options = { ...s, customDictionary: [], enableSpelling: s.categories.spelling,
  enablePunctuation: s.categories.punctuation, enableLogic: s.categories.logic,
  enableStyle: s.categories.style };
globalThis.chrome = { runtime: { getURL: p => p } };
globalThis.fetch = async p => {
  if (!/^dictionaries\/ru\.(aff|dic)$/.test(p)) throw Error(p);
  return { ok: true, text: async () => readFileSync('node_modules/dictionary-ru/index.' + p.slice(-3), 'utf8') };
};

function expected({text, errors}) {
  let variants = [text];
  for (const {start, end, fixes} of [...errors].sort((a,b) => b.start - a.start)) {
    variants = variants.flatMap(v => fixes.map(f => v.slice(0,start) + f + v.slice(end)));
  }
  return variants;
}

const check = text => engine.runLocalSpellcheck(text, options);
const replay = engine.replayFirstSuggestions ?? engine.applyBatchIssuesToText;
const results = {};
const examples = [];
for (const [text, target = text] of JSON.parse(readFileSync('benchmark/messages-270.json', 'utf8'))) {
  const issues = await check(text);
  examples.push({ text, target, batch: engine.applyBatchIssuesToText(text, issues).text,
    full: replay(text, issues).text });
}
writeFileSync('tmp/examples-' + label + '.json', JSON.stringify(examples));
for (const split of ['data/dev', 'data/holdout', 'blind/rows']) {
  const rows = JSON.parse(readFileSync('benchmark/' + split + '.json', 'utf8'));
  validate(rows);
  const stats = { full: 0, batch: 0, damaged: 0, fullDamaged: 0, better: 0, worse: 0, applied: 0 };
  for (const row of rows) {
    const {text, errors} = row;
    const issues = row.issues = await check(text);
    const full = row.full = replay(text, issues).text;
    const batch = engine.applyBatchIssuesToText(text, issues);
    row.batch = batch.text;
    const candidates = engine.isBatchFixable ? issues.filter(engine.isBatchFixable) : issues;
    row.selected = [...engine.chooseEdits(text, candidates).values()];
    const variants = expected(row);
    row.fullOK = variants.includes(full);
    row.batchOK = variants.includes(batch.text);
    if (row.selected.length !== batch.appliedCount) throw Error('Inconsistent edit count for ' + row.id);
    stats.applied += batch.appliedCount;
    if (errors.length) {
      if (row.fullOK) stats.full++;
      if (row.batchOK) stats.batch++;
    } else {
      if (!row.fullOK) stats.fullDamaged++;
      if (!row.batchOK) stats.damaged++;
    }
    if (text !== full) {
      const second = replay(full, await check(full)).text;
      if (!row.fullOK && variants.includes(second)) stats.better++;
      if (row.fullOK && !variants.includes(second)) stats.worse++;
    }
  }
  if (!engine.getLoadedRussianMorph()) throw Error('Morphology unavailable');
  const metrics = score(rows);
  const categories = {};
  for (const category of ['spelling', 'punctuation', 'logic', 'style']) {
    categories[category] = score(rows.map(r => ({...r,
      issues:r.issues.filter(i => i.category === category),
      errors:r.errors.filter(i => i.category === category)})));
  }
  const applied = score(rows.map(r => ({...r, issues: r.selected})));
  results[split] = {stats, metrics, applied, categories, rows};
  console.log(split, stats, metrics.edits, 'batch', applied.edits);
}
writeFileSync('tmp/quality-' + label + '.json', JSON.stringify(results));
