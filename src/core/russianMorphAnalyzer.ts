/**
 * MV3 Service-Worker-safe OpenCorpora Russian Morphological Analyzer wrapper (Az.Morph).
 * Runs 100% offline with zero external network requests:
 * - In Chrome MV3 Service Worker: fetches binary DAWG dicts from `chrome.runtime.getURL('morph-dicts')` via `fetch()`.
 * - In Node / Vitest / CLI eval: loads directly from `node_modules/az/dicts`.
 * Cold init ~85 ms, cached word parse ~0.001 ms.
 */

import rawAzImport from 'az';

export type RuCase = 'nomn' | 'gent' | 'datv' | 'accs' | 'ablt' | 'loct' | 'loc2' | 'gen2' | 'voct';
export type RuNumber = 'sing' | 'plur';
export type RuGender = 'masc' | 'femn' | 'neut';

export interface MorphTag {
  POS?: string;
  CAse?: RuCase;
  NMbr?: RuNumber;
  GNdr?: RuGender;
  PErs?: '1per' | '2per' | '3per';
  TEns?: 'pres' | 'past' | 'futr';
  MOod?: 'indc' | 'impr';
  stat: string[];
  flex: string[];
  toString: () => string;
  [key: string]: unknown;
}

export interface MorphParse {
  word: string;
  tag: MorphTag;
  score: number;
  parser: string;
  normalize: () => MorphParse;
  inflect: (grammemes: string[]) => MorphParse | false | null;
}

export interface RussianMorphAnalyzer {
  parse(word: string): MorphParse[];
}

interface RawAzModule {
  load: (
    url: string,
    responseType: 'json' | 'arraybuffer',
    cb: (err: unknown, data?: unknown) => void
  ) => void;
  DAWG?: {
    load: (
      url: string,
      format: string,
      cb: (err: unknown, dawg?: unknown) => void
    ) => void;
    __mscPatched?: boolean;
  };
  Morph: {
    (word: string, opts?: Record<string, unknown>): MorphParse[];
    init: (pathOrCb: string | ((err: unknown) => void), cb?: (err: unknown) => void) => void;
  };
}

const PREDICTION_SUFFIX_DAWG_RE = /(?:^|[\\/])prediction-suffixes-\d+\.dawg$/i;
const DICTIONARY_ONLY_OPTS = { parsers: ['Dictionary'] };
const EMPTY_PREDICTION_DAWG = { findAll: () => null };

function skipPredictionSuffixDawgLoads(Az: RawAzModule): void {
  if (!Az.DAWG || Az.DAWG.__mscPatched) return;
  const origLoad = Az.DAWG.load;
  Az.DAWG.load = (url, format, callback) => {
    if (PREDICTION_SUFFIX_DAWG_RE.test(url)) {
      callback(null, EMPTY_PREDICTION_DAWG);
      return;
    }
    origLoad(url, format, callback);
  };
  Az.DAWG.__mscPatched = true;
}

let analyzerInstance: RussianMorphAnalyzer | null = null;
let loadPromise: Promise<RussianMorphAnalyzer | null> | null = null;
let lastMorphLoadMs: number | null = null;

export function getMorphLoadMs(): number | null {
  return lastMorphLoadMs;
}

function createCachedAnalyzer(rawMorph: RawAzModule['Morph']): RussianMorphAnalyzer {
  const cache = new Map<string, MorphParse[]>();
  const capacity = 8192;

  return {
    parse(word: string): MorphParse[] {
      // Avoid running morphological lookup on pasted IDs / unbroken input.
      if (!word || word.length > 64) return [];
      const key = word.toLowerCase();
      const hit = cache.get(key);
      if (hit !== undefined) {
        cache.delete(key);
        cache.set(key, hit);
        return hit;
      }

      const parsed = rawMorph(key, DICTIONARY_ONLY_OPTS) ?? [];
      if (cache.size >= capacity) {
        // Evict incrementally so a long document cannot flush the whole dictionary.
        const oldest = cache.keys().next();
        if (!oldest.done) cache.delete(oldest.value);
      }
      cache.set(key, parsed);
      return parsed;
    },
  };
}

/**
 * Lazily initializes the offline OpenCorpora Russian morphological analyzer.
 * Safe in MV3 Service Workers (overrides XHR with fetch) and Node/Vitest.
 */
export async function ensureRussianMorphLoaded(): Promise<RussianMorphAnalyzer | null> {
  if (analyzerInstance) return analyzerInstance;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const t0 = performance.now();
    try {
      const imported = rawAzImport as unknown as { default?: RawAzModule } & RawAzModule;
      const Az: RawAzModule = imported?.default ?? imported;
      if (!Az || !Az.Morph) return null;

      skipPredictionSuffixDawgLoads(Az);

      const isBrowserExtension =
        typeof chrome !== 'undefined' &&
        Boolean(chrome.runtime?.getURL) &&
        !(globalThis as { process?: unknown }).process;

      if (isBrowserExtension) {
        const baseDir = chrome.runtime.getURL('morph-dicts').replace(/\/$/, '');
        Az.load = (url, responseType, callback) => {
          if (PREDICTION_SUFFIX_DAWG_RE.test(url)) {
            callback(null, new ArrayBuffer(8));
            return;
          }
          fetch(url)
            .then((resp) => {
              if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${url}`);
              return responseType === 'json' ? resp.json() : resp.arrayBuffer();
            })
            .then((data) => callback(null, data))
            .catch((err) => callback(err));
        };

        await new Promise<void>((resolve, reject) => {
          Az.Morph.init(baseDir, (err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      } else {
        // Node / Vitest / CLI eval: Az uses built-in fs loader from node_modules/az/dicts
        await new Promise<void>((resolve, reject) => {
          Az.Morph.init((err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      }

      analyzerInstance = createCachedAnalyzer(Az.Morph);
      lastMorphLoadMs = Math.round((performance.now() - t0) * 10) / 10;
      return analyzerInstance;
    } catch {
      loadPromise = null;
      return null;
    }
  })();

  return loadPromise;
}

export function getLoadedRussianMorph(): RussianMorphAnalyzer | null {
  return analyzerInstance;
}

/** Evidence for contextual rules. Unknown words and guesses never prove a case or part of speech. */
export function dictionaryReadings(word: string): MorphParse[] {
  return analyzerInstance?.parse(word).filter((p) => p.parser === 'Dictionary') ?? [];
}

// The normal parse cache lowercases words. Az only returns many name readings
// for capitalised input, so keep this check separate from ordinary spellchecking.
export function personalNameLemmas(word: string): string[] {
  if (!analyzerInstance || !/^[А-ЯЁ][а-яё]{1,63}$/.test(word)) return [];
  const imported = rawAzImport as unknown as { default?: RawAzModule } & RawAzModule;
  const lemmas = new Set<string>();
  for (const p of (imported.default ?? imported).Morph(word, DICTIONARY_ONLY_OPTS)) {
    if (p.parser === 'Dictionary' && p.tag.stat.some(t => ['Name', 'Surn', 'Patr'].includes(t))) {
      lemmas.add(p.normalize().word.toLowerCase());
    }
  }
  return [...lemmas];
}

export function isPersonalName(word: string): boolean {
  return personalNameLemmas(word).length > 0;
}

/** Inspect one following token without crossing a line or interpreting part of an identifier. */
export function nextWordReadings(after: string): MorphParse[] {
  const word = /^[^\S\r\n]+([а-яё]+(?:-[а-яё]+)*)(?![\p{L}\p{N}_-])/iu.exec(after)?.[1];
  return word ? dictionaryReadings(word) : [];
}

/** Separate "что-то новое" from "что то новое письмо" and "чем то, что..." */
export function isDemonstrativeTo(after: string): boolean {
  if (/^(?:,\s*(?:что|о|в|на|к|с|где)|\s+(?:же|самое|есть|и\s+дело))(?![а-яё])/i.test(after)) return true;
  const first = after.match(/^[^\S\r\n]+([а-яё-]+)/i);
  if (!first) return false;
  const readings = dictionaryReadings(first[1]);
  const neuter = (p: MorphParse) => p.tag.GNdr === 'neut' && (p.tag.CAse === 'nomn' || p.tag.CAse === 'accs');
  if (readings.some(p => (p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF') && neuter(p))) {
    return nextWordReadings(after.slice(first[0].length)).some(p => p.tag.POS === 'NOUN' && neuter(p));
  }
  return readings.some(p => p.tag.POS === 'NOUN' && neuter(p));
}
