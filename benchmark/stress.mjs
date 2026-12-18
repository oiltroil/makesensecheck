// Invoke after benchmark/run.mjs, which bundles the specified engine locally.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const name = process.argv[2] ?? 'refined';
assert(/^[\w-]+$/.test(name));
if (!global.gc) throw Error('Run with --expose-gc');
const engine = await import('../tmp/engine-' + name + '.mjs');
globalThis.chrome = {runtime:{ getURL: p => p }};
globalThis.fetch = async p => {
  assert(/^dictionaries\/ru\.(aff|dic)$/.test(p));
  return {ok:true, text:async () => readFileSync('node_modules/dictionary-ru/index.' + p.slice(-3), 'utf8')};
};
const settings = engine.DEFAULT_SETTINGS;
const options = { ...settings, customDictionary: [], enableSpelling: settings.categories.spelling,
  enablePunctuation: settings.categories.punctuation, enableLogic: settings.categories.logic,
  enableStyle: settings.categories.style };
const check = text => engine.runLocalSpellcheck(text, options);
const paragraph = 'Мы получили ваше обращение и уже проверили номер заказа. Уточните, пожалуйста, когда вам удобно принять доставку.\n';
const doc = paragraph.repeat(230) + 'Ошыбка в конце.';
const links = 'См. https://пример.рф/file, отчёт.pdf и @support.\n'.repeat(240);
const noisy = 'Это ошыбка в программе. Наш програмист проверит код. '.repeat(100);
const samples = {};
await check(paragraph);
assert(engine.getLoadedRussianMorph());
for (const [label, text] of Object.entries({doc, links, noisy})) {
  const ms = [];
  let count;
  for (let i=0; i<12; i++) {
    const t = performance.now();
    const issues = await check(text);
    ms.push(performance.now()-t);
    for (const issue of issues) {
      assert.equal(text.slice(issue.startOffset,issue.endOffset), issue.originalFragment);
    }
    if (label === 'doc') assert(issues.some(i=>i.startOffset === text.lastIndexOf('Ошыбка')));
    count = issues.length;
  }
  ms.sort((a,b)=>a-b);
  samples[label] = {chars:text.length, issues:count, p50:+ms[5].toFixed(2), max:+ms[11].toFixed(2)};
}
const dev = JSON.parse(readFileSync('benchmark/data/dev.json'));
const heapMiB = [];
for (let cycle=0; cycle<4; cycle++) {
  for (const row of dev) await check(row.text);
  global.gc();
  heapMiB.push(+(process.memoryUsage().heapUsed / 2**20).toFixed(2));
}
const result = {name, node:process.version, samples, rowsPerCycle:dev.length, heapMiB};
console.log(result);
writeFileSync((process.argv.includes('--tmp') ? 'tmp/' : 'benchmark/results/') + name + '-stress.json', JSON.stringify(result,null,2)+'\n');
