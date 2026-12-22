// Replay all saved first suggestions, including those now reserved for review.
// Run from the project root. Only fully corrected texts count as successes.
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { build } from 'esbuild';
import { validate } from './score.mjs';

mkdirSync('tmp', { recursive: true });
await build({
  entryPoints: ['src/core/issueApplier.ts'], bundle: true, platform: 'node',
  format: 'esm', outfile: 'tmp/batch-applier.mjs',
});
const { replayFirstSuggestions } = await import('../tmp/batch-applier.mjs');
const read = file => JSON.parse(readFileSync('benchmark/' + file + '.json', 'utf8'));

function acceptable({ text, errors }) {
  let variants = [text], limit = text.length;
  for (const { start, end, fixes } of [...errors].sort((a, b) => b.start - a.start)) {
    assert(end <= limit, 'Overlapping reference edits');
    variants = variants.flatMap(s => fixes.map(f => s.slice(0, start) + f + s.slice(end)));
    limit = start;
  }
  return new Set(variants);
}

for (const split of ['holdout', 'blind']) {
  const rows = read(split === 'blind' ? 'blind/rows' : 'data/holdout');
  validate(rows);
  const names = ['next', 'refined'];
  if (split === 'holdout') names.push('languagetool', 'nspell');
  for (const name of names) {
    const raw = read('results/' + name + (split === 'blind' ? '-blind' : '') + '-predictions');
    const predictions = new Map(raw);
    assert.equal(predictions.size, raw.length);
    let corrected = 0, erroneous = 0, damaged = 0;
    for (const row of rows) {
      const { id, text, errors } = row;
      const issues = (predictions.get(id) ?? []).map(([id, category, startOffset, endOffset, replacements]) =>
        ({ id, category, startOffset, endOffset, replacements, source: 'local',
          originalFragment: text.slice(startOffset, endOffset) }));
      predictions.delete(id);
      const result = replayFirstSuggestions(text, issues);
      if (errors.length) {
        erroneous++;
        if (acceptable(row).has(result.text)) corrected++;
      } else if (result.text !== text) damaged++;
    }
    assert.equal(predictions.size, 0);
    console.log(split, name, { corrected, erroneous, damaged, clean: rows.length - erroneous });
  }
}
