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
  Morph: {
    (word: string, opts?: Record<string, unknown>): MorphParse[];
    init: (pathOrCb: string | ((err: unknown) => void), cb?: (err: unknown) => void) => void;
  };
}

let analyzerInstance: RussianMorphAnalyzer | null = null;
let loadPromise: Promise<RussianMorphAnalyzer | null> | null = null;

function createCachedAnalyzer(rawMorph: RawAzModule['Morph']): RussianMorphAnalyzer {
  const cache = new Map<string, MorphParse[]>();

  return {
    parse(word: string): MorphParse[] {
      const key = word.toLowerCase();
      const hit = cache.get(key);
      if (hit !== undefined) return hit;

      const parsed = rawMorph(key) ?? [];
      if (cache.size >= 16384) {
        cache.clear();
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
    try {
      const imported = rawAzImport as unknown as { default?: RawAzModule } & RawAzModule;
      const Az: RawAzModule = imported?.default ?? imported;
      if (!Az || !Az.Morph) return null;

      const isBrowserExtension =
        typeof chrome !== 'undefined' &&
        Boolean(chrome.runtime?.getURL) &&
        !(globalThis as { process?: unknown }).process;

      if (isBrowserExtension) {
        const baseDir = chrome.runtime.getURL('morph-dicts').replace(/\/$/, '');
        Az.load = (url, responseType, callback) => {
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
