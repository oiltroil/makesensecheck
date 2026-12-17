import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { score, validate } from './score.mjs';

const [split = 'dev', name = 'refined', root = '.'] = process.argv.slice(2);
if (!['dev', 'holdout', 'blind'].includes(split) || !/^[\w-]+$/.test(name)) throw Error('Invalid run');
const file = split === 'blind' ? 'benchmark/blind/rows.json' : 'benchmark/data/' + split + '.json';
const data = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const rows = JSON.parse(data);
validate(rows);
mkdirSync('tmp', {recursive:true});
mkdirSync('benchmark/results', {recursive:true});

async function localChecker() {
  const outfile = resolve('tmp/engine-' + name + '.mjs');
  await build({
    absWorkingDir: resolve(root),
    stdin: { contents: "export * from './src/core/localSpellcheck'; export * from './src/core/constants'; export * from './src/core/russianMorphAnalyzer'", resolveDir: resolve(root) },
    bundle: true, format: 'esm', platform: 'node', target: 'node20', external: ['az'], outfile,
  });
  const engine = await import(pathToFileURL(outfile).href);
  const s = engine.DEFAULT_SETTINGS;
  const options = { ...s, customDictionary: [], enableSpelling: s.categories.spelling,
    enablePunctuation: s.categories.punctuation, enableLogic: s.categories.logic,
    enableStyle: s.categories.style };
  globalThis.chrome = {runtime:{ getURL: p => p }};
  globalThis.fetch = async p => {
    if (!/^dictionaries\/ru\.(aff|dic)$/.test(p)) throw Error(p);
    return {ok: true, text: async () => readFileSync('node_modules/dictionary-ru/index.' + p.slice(-3), 'utf8')};
  };
  return async text => {
    const issues = await engine.runLocalSpellcheck(text, options);
    if (/[а-яё]/i.test(text) && !engine.getLoadedRussianMorph()) throw Error('Morphology unavailable');
    return issues;
  };
}

const check = name === 'languagetool' ? (await import('./lt.mjs')).check :
  name === 'nspell' ? (await import('./nspell.mjs')).check : await localChecker();
global.gc?.();
const memory = () => {
  const {rss, heapUsed} = process.memoryUsage();
  return {rssMiB: +(rss/2**20).toFixed(2), heapMiB: +(heapUsed/2**20).toFixed(2)};
};
const initial = memory();
const t0 = performance.now();
await check('Сегодня я читаю книгу.');
const coldMs = +(performance.now() - t0).toFixed(2);
const times = [];
for (const row of rows) {
  const t = performance.now();
  const issues = await check(row.text);
  times.push(performance.now() - t);
  row.issues = issues.map(({id,category,startOffset,endOffset,originalFragment,replacements}) =>
    ({id,category,startOffset,endOffset,originalFragment,replacements}));
}
times.sort((a,b) => a - b);
const p = q => +times[Math.ceil(q*times.length)-1].toFixed(3);
global.gc?.();
const result = {
  name, split, sha256: createHash('sha256').update(data).digest('hex'), node: process.version,
  ms: {coldMs, p50:p(.5), p95:p(.95), p99:p(.99), max:p(1)},
  memory: {initial, final:memory(), peakRssMiB: +(process.resourceUsage().maxRSS / 1024).toFixed(2)},
  total: score(rows),
  phenomena: Object.fromEntries([...new Set(rows.map(r => r.phenomenon ?? 'authored'))].map(d =>
    [d, score(rows.filter(r => (r.phenomenon ?? 'authored') === d))])),
  domains: Object.fromEntries([...new Set(rows.map(r => r.domain))].map(d =>
    [d, score(rows.filter(r => r.domain === d))])),
  categories: Object.fromEntries(['spelling','punctuation','logic','style'].map(c => [c,
    score(rows.map(r => ({...r, errors:r.errors.filter(e => e.category === c),
      issues:r.issues.filter(i => i.category === c)})))])),
};
console.log(name, split, result.total, result.ms, result.memory);
writeFileSync('benchmark/results/' + name + '-' + split + '.json', JSON.stringify(result,null,2)+'\n');
writeFileSync('tmp/' + name + '-' + split + '.json', JSON.stringify(rows));
if (split !== 'dev') {
  const predictions = rows.filter(r => r.issues.length).map(r => [r.id, r.issues.map(i =>
    [i.id, i.category, i.startOffset, i.endOffset, i.replacements])]);
  writeFileSync('benchmark/results/' + name + (split === 'blind' ? '-blind' : '') + '-predictions.json',
    '[\n' + predictions.map(r => JSON.stringify(r)).join(',\n') + '\n]\n');
}
