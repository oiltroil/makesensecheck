// Reproduce the reported quality figures without installing a comparison engine.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { score, validate } from './score.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
function replay(split, source, name) {
  const rows = JSON.parse(source);
  validate(rows);
  const result = JSON.parse(read('results/' + name + '-' + split + '.json'));
  assert.equal(result.split, split);
  assert.equal(result.name, name);
  assert.equal(createHash('sha256').update(source).digest('hex'), result.sha256);
  const suffix = split === 'blind' ? '-blind' : '';
  const raw = JSON.parse(read('results/' + name + suffix + '-predictions.json'));
  const byId = new Map(raw);
  assert.equal(byId.size, raw.length);
  for (const row of rows) {
    row.issues = (byId.get(row.id) ?? []).map(([id, category, startOffset, endOffset, replacements]) =>
      ({id, category, startOffset, endOffset, replacements, originalFragment:row.text.slice(startOffset,endOffset)}));
    byId.delete(row.id);
  }
  assert.equal(byId.size, 0);
  const actual = score(rows);
  assert.deepEqual(actual, result.total);
  console.log(split, name, 'P/R/F1', actual.precision, actual.recall, actual.f1, 'FPR', actual.fpr,
    'correct first edits', actual.edits.correct);
}

for (const name of ['baseline', 'current', 'next', 'refined', 'languagetool', 'nspell']) {
  replay('holdout', read('data/holdout.json'), name);
}
for (const name of ['current', 'next', 'refined']) {
  replay('blind', read('blind/rows.json'), name);
}
