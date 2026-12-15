import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dicPath = path.join(rootDir, 'node_modules/dictionary-ru/index.dic');
const affPath = path.join(rootDir, 'node_modules/dictionary-ru/index.aff');
const lexiconPath = path.join(rootDir, 'src/core/data/modernRussianLemmas.json');

const dicText = fs.readFileSync(dicPath, 'utf8');
const affText = fs.readFileSync(affPath, 'utf8');
const lexicon = JSON.parse(fs.readFileSync(lexiconPath, 'utf8'));

// Parse base stems + SFX rules
const stems = new Map();
for (const line of dicText.split(/\r?\n/).slice(1)) {
  if (!line) continue;
  const slash = line.indexOf('/');
  if (slash !== -1) {
    const stem = line.slice(0, slash);
    const flags = line.slice(slash + 1);
    stems.set(stem, (stems.get(stem) ?? '') + flags);
  } else if (!stems.has(line)) {
    stems.set(line, '');
  }
}

const sfxRulesByFlag = new Map();
for (const rawLine of affText.split(/\r?\n/)) {
  const line = rawLine.trim();
  if (!line.startsWith('SFX ')) continue;
  const parts = line.split(/\s+/);
  if (parts.length < 5) continue;
  const flag = parts[1];
  const strip = parts[2] === '0' ? '' : parts[2];
  const addRaw = parts[3];
  const slashIdx = addRaw.indexOf('/');
  const add = addRaw === '0' ? '' : slashIdx === -1 ? addRaw : addRaw.slice(0, slashIdx);
  const condRaw = parts[4];
  const condRe = condRaw === '.' ? null : new RegExp(`${condRaw}$`);
  if (!sfxRulesByFlag.has(flag)) sfxRulesByFlag.set(flag, []);
  sfxRulesByFlag.get(flag).push({ strip, add, condRe });
}

function expandStem(stem, flags) {
  const forms = new Set([stem]);
  for (const flag of flags) {
    const rules = sfxRulesByFlag.get(flag);
    if (!rules) continue;
    for (const rule of rules) {
      if (rule.condRe && !rule.condRe.test(stem)) continue;
      if (rule.strip && !stem.endsWith(rule.strip)) continue;
      const base = rule.strip ? stem.slice(0, stem.length - rule.strip.length) : stem;
      forms.add(base + rule.add);
    }
  }
  return forms;
}

let errors = 0;
let totalLemmas = 0;
let totalExpandedForms = 0;
let alreadyInBase = 0;

for (const [model, words] of Object.entries(lexicon.models)) {
  const modelFlags = stems.get(model);
  if (modelFlags === undefined || modelFlags === '') {
    console.error(`[ERROR] Model exemplar "${model}" not found or has no affix flags in ru.dic`);
    errors++;
    continue;
  }
  const seenInModel = new Set();
  for (const w of words) {
    totalLemmas++;
    if (seenInModel.has(w)) {
      console.warn(`[WARN] Duplicate lemma "${w}" inside model "${model}"`);
    }
    seenInModel.add(w);
    if (stems.has(w)) {
      alreadyInBase++;
    }
    const expanded = expandStem(w, modelFlags);
    totalExpandedForms += expanded.size;
  }
}

totalLemmas += lexicon.invariants.length;
totalExpandedForms += lexicon.invariants.length;

const jsonBytes = fs.statSync(lexiconPath).size;
console.log(`Modern Russian Lexicon Validation:`);
console.log(`  File size:        ${(jsonBytes / 1024).toFixed(1)} KB`);
console.log(`  Models verified:  ${Object.keys(lexicon.models).length}`);
console.log(`  Total lemmas:     ${totalLemmas}`);
console.log(`  Expanded forms:   ~${totalExpandedForms.toLocaleString('en-US')} inflected wordforms`);
console.log(`  Overlap w/ base:  ${alreadyInBase} (kept for full paradigm safety)`);

if (errors > 0) {
  process.exit(1);
}
console.log('OK: All modern Russian lexicon models are valid.');
