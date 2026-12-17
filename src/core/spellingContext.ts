import type { RussianMorphAnalyzer } from './russianMorphAnalyzer';
import { allowsObjectCase, governedCase } from './russianSyntaxEngine';

const MULTI_CASE = new Set(['в', 'во', 'на', 'за', 'с', 'со', 'под', 'подо', 'о', 'об']);

/** Reorder only a unique, dictionary-backed match. Keep the shared cache immutable. */
export function rankInContext(words: string[], previous: string, typo: string, morph: RussianMorphAnalyzer): string[] {
  const request = !previous && typo.length >= 5 && typo.endsWith('те');
  // The missing imperative vowel may fall below three similar indicative
  // forms. Only promote an actual dictionary imperative at a clause boundary.
  if (request) {
    const candidate = typo.slice(0, -2) + 'ите';
    if (morph.parse(candidate).some(p => p.parser === 'Dictionary' &&
        p.tag.MOod === 'impr' && p.tag.NMbr === 'plur')) {
      return [candidate, ...words.filter(w => w !== candidate)].slice(0, 3);
    }
  }
  if (words.length < 2) return words;
  if (!MULTI_CASE.has(previous) && !request) return rankByGovernment(words, previous, morph);
  const matches = words.filter(word => morph.parse(word).some(p => {
    if (p.parser !== 'Dictionary') return false;
    if (request) return p.tag.MOod === 'impr' && p.tag.NMbr === 'plur';
    return ['NOUN', 'ADJF', 'NPRO', 'PRTF'].includes(p.tag.POS ?? '') && allowsObjectCase(previous, p.tag.CAse);
  }));
  if (matches.length !== 1 || matches[0] === words[0]) return words;
  return [matches[0], ...words.filter(w => w !== matches[0])];
}

/** Resolve competing noun/adjective forms, leaving lexical distance ties stable. */
export function rankByGovernment(words: string[], previous: string, morph: RussianMorphAnalyzer): string[] {
  const expected = governedCase(previous);
  if (!expected || words.length < 2) return words;
  const compatible = words.map(word => {
    const readings = morph.parse(word).filter(p => p.parser === 'Dictionary');
    if (!readings.length || readings.some(p => !['NOUN', 'ADJF', 'NPRO'].includes(p.tag.POS ?? ''))) {
      return undefined;
    }
    return readings.some(p => p.tag.CAse === expected);
  });
  const winner = compatible.indexOf(true);
  if (compatible[0] !== false || winner < 1 || compatible.lastIndexOf(true) !== winner) return words;
  return [words[winner], ...words.filter((_, i) => i !== winner)];
}

