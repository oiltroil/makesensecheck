import modernLexicon from './data/modernRussianLemmas.json';
import { isValidProductiveRussianWord } from './russianCompoundDecomposer';

export interface FastSuffixRule {
  flag: string;
  strip: string;
  condRe: RegExp | null;
  multiplier: number;
  tailHash: number;
}

// 128 KiB negative filter for reconstructed stems. Hash collisions only cause
// an extra Map lookup. A hit never validates a candidate without exact flags.
const FILTER_MASK = (1 << 20) - 1;
function stemHash(word: string, length = word.length): number {
  let hash = 0;
  for (let i = 0; i < length; i++) hash = (Math.imul(hash, 131) + word.charCodeAt(i)) | 0;
  return hash & FILTER_MASK;
}

export interface DictionaryLike {
  correct(word: string): boolean;
  correctExact?(word: string): boolean;
  add(word: string, model?: string): void;
}

/**
 * High-speed offline Russian Hunspell SFX dictionary matcher.
 * Parses the full 146k-stem `ru.dic` + 1.6k `ru.aff` rules in ~45-60 ms (vs ~2,400 ms for nspell),
 * providing exact full-dictionary `.correct()` checks with zero extra bundle files.
 */
export class FastRussianDictionary implements DictionaryLike {
  private readonly stems: Map<string, string>;
  private readonly stemBits: Uint32Array;
  private readonly rulesByAdd: Map<string, FastSuffixRule[]>;
  private readonly maxSuffixLen: number;
  private readonly productiveCache = new Map<string, boolean>();

  private constructor(
    stems: Map<string, string>,
    stemBits: Uint32Array,
    rulesByAdd: Map<string, FastSuffixRule[]>,
    maxSuffixLen: number
  ) {
    this.stems = stems;
    this.stemBits = stemBits;
    this.rulesByAdd = rulesByAdd;
    this.maxSuffixLen = maxSuffixLen;
  }

  static parse(affText: string, dicText: string): FastRussianDictionary {
    const stems = new Map<string, string>();
    const stemBits = new Uint32Array((FILTER_MASK + 1) / 32);

    // First line of Hunspell .dic is the entry count; skip it.
    // Single-pass charCode scan computes the bloom hash inline and skips redundant
    // stems.get() lookups whenever the bloom bit is unset (~93% of 146k stems).
    const firstNewline = dicText.indexOf('\n');
    let i = firstNewline === -1 ? dicText.length : firstNewline + 1;
    const len = dicText.length;

    while (i < len) {
      const lineStart = i;
      let slash = -1;
      let hash = 0;
      while (i < len) {
        const c = dicText.charCodeAt(i);
        if (c === 10) break;
        if (c === 47 && slash === -1) {
          slash = i;
        } else if (slash === -1 && c !== 13) {
          hash = (Math.imul(hash, 131) + c) | 0;
        }
        i++;
      }
      let lineEnd = i;
      if (lineEnd > lineStart && dicText.charCodeAt(lineEnd - 1) === 13) {
        lineEnd--;
      }
      if (lineEnd > lineStart) {
        const hasSlash = slash !== -1 && slash < lineEnd;
        const stemEnd = hasSlash ? slash : lineEnd;
        const stem = dicText.slice(lineStart, stemEnd);
        const flags = hasSlash ? dicText.slice(slash + 1, lineEnd) : '';
        const h = hash & FILTER_MASK;
        const wordIdx = h >>> 5;
        const bit = 1 << (h & 31);
        if ((stemBits[wordIdx] & bit) === 0) {
          stemBits[wordIdx] |= bit;
          stems.set(stem, flags);
        } else {
          const existing = stems.get(stem);
          if (existing === undefined) {
            stems.set(stem, flags);
          } else if (flags && !existing.includes(flags)) {
            stems.set(stem, existing + flags);
          }
        }
      }
      i++;
    }

    const rulesByAdd = new Map<string, FastSuffixRule[]>();
    const condCache = new Map<string, RegExp | null>();
    let maxSuffixLen = 0;

    const affLines = affText.split(/\r?\n/);
    for (let i = 0; i < affLines.length; i++) {
      const line = affLines[i].trim();
      if (!line.startsWith('SFX ')) continue;
      const parts = line.split(/\s+/);
      // Rule line: SFX <flag> <strip> <add> <condition>
      if (parts.length < 5) continue;

      const flag = parts[1];
      const strip = parts[2] === '0' ? '' : parts[2];
      const addRaw = parts[3];
      const slashIdx = addRaw.indexOf('/');
      const add = addRaw === '0' ? '' : slashIdx === -1 ? addRaw : addRaw.slice(0, slashIdx);
      const condRaw = parts[4];

      let condRe = condCache.get(condRaw);
      if (condRe === undefined) {
        condRe = condRaw === '.' ? null : new RegExp(`${condRaw}$`);
        condCache.set(condRaw, condRe);
      }

      if (add.length > maxSuffixLen) {
        maxSuffixLen = add.length;
      }

      let bucket = rulesByAdd.get(add);
      if (!bucket) {
        bucket = [];
        rulesByAdd.set(add, bucket);
      }
      let multiplier = 1;
      for (let j = 0; j < strip.length; j++) multiplier = Math.imul(multiplier, 131);
      bucket.push({ flag, strip, condRe, multiplier, tailHash: stemHash(strip) });
    }

    return new FastRussianDictionary(stems, stemBits, rulesByAdd, maxSuffixLen);
  }

  private indexStem(word: string): void {
    const h = stemHash(word);
    this.stemBits[h >>> 5] |= 1 << (h & 31);
  }

  add(word: string, model?: string): void {
    // A new base word can validate a previously rejected compound.
    if (this.productiveCache.size) this.productiveCache.clear();
    const modelFlags = model ? (this.stems.get(model) ?? '') : '';
    const existing = this.stems.get(word);
    if (existing === undefined) {
      this.indexStem(word);
      this.stems.set(word, modelFlags);
      return;
    }
    if (!modelFlags) return;
    let merged = existing;
    for (const ch of modelFlags) {
      if (!merged.includes(ch)) {
        merged += ch;
      }
    }
    this.stems.set(word, merged);
  }

  private checkExact(word: string): boolean {
    if (this.stems.has(word)) return true;

    const maxLen = Math.min(this.maxSuffixLen, word.length);
    for (let sLen = 0; sLen <= maxLen; sLen++) {
      const suffix = sLen === 0 ? '' : word.slice(word.length - sLen);
      const rules = this.rulesByAdd.get(suffix);
      if (!rules) continue;

      const baseHash = stemHash(word, word.length - sLen);
      for (let i = 0; i < rules.length; i++) {
        const rule = rules[i];
        const h = (Math.imul(baseHash, rule.multiplier) + rule.tailHash) & FILTER_MASK;
        if (!(this.stemBits[h >>> 5] & (1 << (h & 31)))) continue;
        const base = sLen === 0 ? word : word.slice(0, word.length - sLen);
        const candidateStem = rule.strip ? base + rule.strip : base;
        const flags = this.stems.get(candidateStem);
        if (flags !== undefined && flags.includes(rule.flag)) {
          if (rule.condRe === null || rule.condRe.test(candidateStem)) {
            return true;
          }
        }
      }
    }

    return false;
  }

  correctExact(word: string): boolean {
    if (!word) return false;
    if (this.checkExact(word)) return true;

    const lower = word.toLowerCase();
    if (lower !== word) {
      const isAllUpper = word === word.toUpperCase();
      const isTitleCase =
        word[0] === word[0].toUpperCase() && word.slice(1) === lower.slice(1);
      if (isTitleCase || isAllUpper) {
        if (this.checkExact(lower)) return true;
        if (isAllUpper && word.length > 1) {
          const title = word[0] + lower.slice(1);
          if (this.checkExact(title)) return true;
        }
      }
    }

    return false;
  }

  correct(word: string): boolean {
    if (this.correctExact(word)) return true;

    const lower = word.toLowerCase();
    // Productive Russian compound / prefix decomposition (0 KB dictionary overhead)
    const canCheckProductive =
      lower === word ||
      word === word.toUpperCase() ||
      (word[0] === word[0].toUpperCase() && word.slice(1) === lower.slice(1));
    if (canCheckProductive && lower.length >= 6) {
      const cached = this.productiveCache.get(lower);
      if (cached !== undefined) return cached;
      const valid = isValidProductiveRussianWord(lower, (cand) => this.checkExact(cand));
      if (this.productiveCache.size >= 8192) this.productiveCache.delete(this.productiveCache.keys().next().value!);
      this.productiveCache.set(lower, valid);
      if (valid) return true;
    }

    return false;
  }
}

interface ModernLexiconData {
  models: Record<string, string[]>;
  invariants: string[];
}

/**
 * Shared modern Russian IT / support / everyday vocabulary with Hunspell affix models.
 * Loaded from declarative `modernRussianLemmas.json` and applied identically to both
 * FastRussianDictionary (Tier 1) and lazy nspell (Tier 2).
 */
export function applyModernRussianVocabulary(dict: DictionaryLike): void {
  const data = modernLexicon as ModernLexiconData;
  for (const [model, words] of Object.entries(data.models)) {
    for (let i = 0; i < words.length; i++) {
      dict.add(words[i], model);
    }
  }
  for (let i = 0; i < data.invariants.length; i++) {
    dict.add(data.invariants[i]);
  }
}
