// Compile and audit the frozen independent 2026 exam corpus (~1,000 messages).
// Deliberately independent of MakeSenseCheck engine code.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { validate } from '../score.mjs';

const file = (rel) => new URL(rel, import.meta.url);
const readUtf8 = (rel) => readFileSync(file(rel), 'utf8').replace(/\r\n/g, '\n');
const digest = (value) => createHash('sha256').update(value, 'utf8').digest('hex');

const VALID_DOMAINS = new Set(['support', 'business', 'workchat', 'reports', 'everyday']);
const CATEGORIES = { '': 'spelling', p: 'punctuation', l: 'logic', s: 'style' };

// Frozen SHA-256 of benchmark/exam-2026/rows.json (1,000 messages, 500 clean / 500 erroneous).
const EXPECTED_SHA256 = 'bd49f8faaae5e594a72f8fa59d4bc849581c8943c053200e89a4d73ac05acb01';

function normalize(text) {
  const masked = text.replace(/(?<=\s)[А-ЯЁ][а-яё]+|\b[A-Za-z0-9_]+\b/g, ' X ');
  const tokens = masked.toLowerCase().replaceAll('ё', 'е').match(/[а-яx]+/g) ?? [];
  return tokens.join(' ');
}

function exactNorm(text) {
  return (text.toLowerCase().replaceAll('ё', 'е').match(/[\p{L}\d]+/gu) ?? []).join(' ');
}

function stemFeatures(text) {
  const words = normalize(text).split(' ').filter(Boolean);
  const stems = words.map((w) =>
    ['я', 'ты', 'вы', 'он', 'она', 'они', 'мы'].includes(w) ? '@' : w.slice(0, 5)
  );
  const stemSet = new Set(stems);
  const shingles = new Set();
  for (let i = 0; i <= stems.length - 4; i++) {
    shingles.add(stems.slice(i, i + 4).join(' '));
  }
  return { stemSet, shingles };
}

function isTooSimilar(a, b) {
  let common = 0;
  for (const w of a.stemSet) {
    if (b.stemSet.has(w)) common++;
  }
  const denom = a.stemSet.size + b.stemSet.size;
  if (denom > 0 && (2 * common) / denom >= 0.72) return true;
  for (const s of a.shingles) {
    if (b.shingles.has(s)) return true;
  }
  return false;
}

function loadExistingReferenceFeatures() {
  const forms = new Set();
  const refs = [];
  const loadRows = (rel) => {
    const url = file(rel);
    if (!existsSync(url)) return;
    const data = JSON.parse(readFileSync(url, 'utf8'));
    for (const r of data) {
      if (Array.isArray(r)) {
        for (const s of r) {
          if (typeof s === 'string') {
            forms.add(exactNorm(s));
            refs.push(stemFeatures(s));
          }
        }
        continue;
      }
      if (r.text) {
        forms.add(exactNorm(r.text));
        refs.push(stemFeatures(r.text));
      }
    }
  };
  loadRows('../data/dev.json');
  loadRows('../data/holdout.json');
  loadRows('../blind/rows.json');
  loadRows('../messages-270.json');
  return { forms, refs };
}

function parseLine(line, domain) {
  let text = '';
  let gold = '';
  let cursor = 0;
  const errors = [];
  for (const match of line.matchAll(/\[(?:([pls]):)?([^|\[\]]*)\|([^\[\]]*)\]/gu)) {
    const [, prefix = '', source, alternatives] = match;
    const fixes = alternatives.split('|');
    const before = line.slice(cursor, match.index);
    const start = text.length + before.length;
    text += before + source;
    gold += before + fixes[0];
    cursor = match.index + match[0].length;
    errors.push({ start, end: text.length, category: CATEGORIES[prefix], fixes });
  }
  text += line.slice(cursor);
  gold += line.slice(cursor);
  assert(!/[\[\]|]/u.test(text), `Unparsed bracket/pipe in: ${line}`);
  assert(text.trim().length >= 5, `Line too short: ${line}`);

  let rebuilt = text;
  for (const e of [...errors].reverse()) {
    rebuilt = rebuilt.slice(0, e.start) + e.fixes[0] + rebuilt.slice(e.end);
  }
  assert.equal(rebuilt, gold, `Rebuilt mismatch: ${line}`);
  const id = 'exam26-' + digest(domain + ':' + gold).slice(0, 12);
  return { id, domain, family: id, text, gold, errors };
}

function main() {
  const { forms: existingForms, refs: existingRefs } = loadExistingReferenceFeatures();
  const seenForms = new Set();
  const seenFeatures = [];
  const rows = [];

  let domain = '';
  const rawLines = readUtf8('messages.txt').split('\n');
  for (let idx = 0; idx < rawLines.length; idx++) {
    const line = rawLines[idx].trim();
    if (!line || line.startsWith('#')) continue;
    if (/^@[a-z]+$/.test(line)) {
      domain = line.slice(1).trim();
      assert(VALID_DOMAINS.has(domain), `Unknown domain @${domain} at line ${idx + 1}`);
      continue;
    }
    assert(domain, `Missing @domain header before line ${idx + 1}`);
    const parsed = parseLine(line, domain);
    const normVariants = new Set([exactNorm(parsed.text), exactNorm(parsed.gold)]);
    for (const form of normVariants) {
      assert(!existingForms.has(form), `Overlaps existing corpus at line ${idx + 1}: ${parsed.text}`);
      assert(!seenForms.has(form), `Duplicate within exam-2026 at line ${idx + 1}: ${parsed.text}`);
      seenForms.add(form);
    }
    const feat = stemFeatures(parsed.gold);
    for (const ref of existingRefs) {
      assert(!isTooSimilar(feat, ref), `Too similar to existing corpus at line ${idx + 1}: ${parsed.text}`);
    }
    for (const prev of seenFeatures) {
      assert(!isTooSimilar(feat, prev), `Too similar within exam-2026 at line ${idx + 1}: ${parsed.text}`);
    }
    seenFeatures.push(feat);
    rows.push({
      id: parsed.id,
      domain: parsed.domain,
      family: parsed.family,
      text: parsed.text,
      errors: parsed.errors,
    });
  }

  rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  validate(rows);
  assert(rows.length === 1000, `Expected 1000 rows, got ${rows.length}`);

  const output = '[\n' + rows.map((row) => '  ' + JSON.stringify(row)).join(',\n') + '\n]\n';
  const hash = digest(output);

  if (process.argv.includes('--write')) {
    writeFileSync(file('rows.json'), output, 'utf8');
  }
  if (EXPECTED_SHA256) {
    assert.equal(hash, EXPECTED_SHA256, `SHA-256 mismatch: expected ${EXPECTED_SHA256}, got ${hash}`);
  }
  if (existsSync(file('rows.json'))) {
    assert.equal(hash, digest(readUtf8('rows.json')), 'rows.json out of sync with messages.txt');
  }

  console.log('SHA-256:', hash);
  for (const d of [...VALID_DOMAINS, 'all']) {
    const part = rows.filter((r) => d === 'all' || r.domain === d);
    const errs = part.flatMap((r) => r.errors);
    const byCount = [0, 1, 2].map((n) => part.filter((r) => r.errors.length === n).length);
    const byCat = Object.fromEntries(
      ['spelling', 'punctuation', 'logic', 'style'].map((c) => [
        c,
        errs.filter((e) => e.category === c).length,
      ])
    );
    console.log(d.padEnd(10), 'rows:', part.length, 'clean/1err/2err:', byCount, 'labels:', errs.length, byCat);
  }
}

main();
