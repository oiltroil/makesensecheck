// Compile the manually annotated messages. Deliberately independent of engine code.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { validate } from '../score.mjs';

const file = name => new URL(name, import.meta.url);
const read = name => readFileSync(file(name), 'utf8').replace(/\r\n/g, '\n');
const digest = value => createHash('sha256').update(value, 'utf8').digest('hex');
const rows = [];
const categories = { '': 'spelling', p: 'punctuation', l: 'logic' };
const normal = text => text.toLowerCase().replaceAll('ё', 'е').match(/[\p{L}\d]+/gu).join(' ');
const forms = new Set();
const corrected = [];
let domain;
for (const line of read('messages.txt').split('\n')) {
  if (!line) continue;
  if (line.startsWith('@')) {
    domain = line.slice(1);
    assert(['support', 'business', 'context', 'conversation'].includes(domain));
    continue;
  }
  let text = '', gold = '', cursor = 0;
  const errors = [];
  for (const match of line.matchAll(/\[(?:([pl]):)?([^|\[\]]*)\|([^\[\]]*)\]/gu)) {
    const [, prefix = '', source, alternatives] = match;
    const fixes = alternatives.split('|');
    const before = line.slice(cursor, match.index);
    const start = text.length + before.length;
    text += before + source;
    gold += before + fixes[0];
    cursor = match.index + match[0].length;
    errors.push({ start, end: text.length, category: categories[prefix], fixes });
  }
  text += line.slice(cursor);
  gold += line.slice(cursor);
  assert(!/[\[\]|]/u.test(text), text);
  const id = 'blind-' + digest(gold).slice(0, 12);
  let rebuilt = text;
  for (const e of [...errors].reverse()) {
    rebuilt = rebuilt.slice(0, e.start) + e.fixes[0] + rebuilt.slice(e.end);
  }
  assert.equal(rebuilt, gold);
  for (const form of new Set([normal(text), normal(gold)])) {
    assert(!forms.has(form), text);
    forms.add(form);
  }
  // Reject highly similar lexical contexts even if the spelling or punctuation differs.
  const words = new Set(normal(gold).split(' ').map(word => word.slice(0, 5)));
  for (const prev of corrected) {
    const common = [...words].filter(word => prev.has(word)).length;
    assert(2 * common / (prev.size + words.size) < 0.72, text);
  }
  corrected.push(words);
  rows.push({ id, domain, family: id, text, errors });
}
rows.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
validate(rows);
assert.equal(rows.length, 200);
const output = '[\n' + rows.map(row => '  ' + JSON.stringify(row)).join(',\n') + '\n]\n';
const hash = digest(output);
assert.equal(hash, '39a56ae4c54913523f60776a966c2d3a2cb548ee3870fa6aae5e8cf9938d590c');
if (process.argv.includes('--write')) writeFileSync(file('rows.json'), output);
assert.equal(hash, digest(read('rows.json')));
console.log('SHA-256', hash);
for (const d of ['support', 'business', 'context', 'conversation', 'all']) {
  const part = rows.filter(r => d === 'all' || r.domain === d);
  const errors = part.flatMap(r => r.errors);
  console.log(d, part.length, 'rows by error count', [0, 1, 2].map(n => part.filter(r => r.errors.length === n).length),
    'labels', errors.length, Object.values(categories).map(c => [c, errors.filter(e => e.category === c).length]));
}
