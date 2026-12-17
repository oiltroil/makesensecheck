import type { MorphParse, RussianMorphAnalyzer } from './russianMorphAnalyzer';

const CASES = new Map([
  ['в', ['accs', 'loct', 'loc2']], ['во', ['accs', 'loct']], ['на', ['accs', 'loct']],
  ['по', ['datv', 'loct']], ['при', ['loct']], ['с', ['ablt', 'gent']], ['со', ['ablt', 'gent']],
  ['из', ['gent']], ['для', ['gent']], ['от', ['gent']], ['до', ['gent']], ['без', ['gent']],
  ['за', ['accs', 'ablt']], ['к', ['datv']], ['ко', ['datv']], ['перед', ['ablt']],
  ['через', ['accs']], ['после', ['gent']], ['под', ['ablt', 'accs']],
]);
const PRONOUNS = new Map([['я', '1per'], ['мы', '1per'], ['вы', '2per'], ['ты', '2per'],
  ['он', '3per'], ['она', '3per'], ['они', '3per']]);
const INTRO = new Set(['уже', 'когда', 'почему', 'зачем', 'куда', 'где', 'как', 'сегодня', 'вчера', 'сейчас']);
const INF = new Set(['нужно', 'надо', 'можно', 'нельзя', 'хочу', 'хотим', 'прошу']);
const TRANSITIVE = new Set(['отправить', 'проверить', 'оплатить', 'получить', 'оформить', 'отменить',
  'открыть', 'добавить', 'изменить', 'удалить', 'выбрать', 'написать', 'получать', 'вернуть']);
const PROTECTED = new Set(['Name', 'Surn', 'Patr', 'Geox', 'Orgn', 'Abbr']);
const agree = (a: MorphParse, b: MorphParse) => a.tag.NMbr === b.tag.NMbr &&
  a.tag.CAse === b.tag.CAse && (a.tag.NMbr === 'plur' || a.tag.GNdr === b.tag.GNdr);

/** Only invoked for unknown tokens. A split needs two attested words, an
 * admissible syntactic link, and a unique boundary. Never guess from suffixes. */
export function missingSpace(word: string, morph: RussianMorphAnalyzer,
  valid: (word: string) => boolean, hasNeighbor: boolean): string | undefined {
  if (word.length < 6 || word.length > 30 || word.includes('-')) return;
  const readings = (w: string) => morph.parse(w).filter(p => p.parser === 'Dictionary' &&
    !p.tag.stat.some(t => PROTECTED.has(t)));
  let result: string | undefined;
  for (let i = 1; i <= word.length - 2; i++) {
    const left = word.slice(0, i), right = word.slice(i);
    const cases = CASES.get(left);
    if (i <= 2 && !cases && !PRONOUNS.has(left) && left !== 'не') continue;
    if (right.length <= 2 && right !== 'бы' && right !== 'ли') continue;
    if (!valid(right) || !valid(left)) continue;
    const b = readings(right);
    if (!b.length) continue;
    const verb = b.some(p => p.tag.POS === 'VERB' && p.tag.MOod === 'indc');
    let fits = false;
    if (left === 'не') {
      // «недосмотреть» / «не досмотреть» can have different meanings.
      fits = right.length >= 4 && !right.startsWith('до') &&
        b.every(p => p.tag.POS === 'VERB' || p.tag.POS === 'INFN' ||
          (verb && p.tag.POS === 'ADJS' && p.tag.GNdr === 'neut'));
    } else if (cases) {
      fits = !hasNeighbor && right.length >= 5 && b.some(p =>
        (p.tag.POS === 'NOUN' || p.tag.POS === 'ADJF') && cases.includes(p.tag.CAse ?? ''));
    } else if (PRONOUNS.has(left)) {
      fits = !hasNeighbor && right.length >= 5 && b.some(p => p.tag.POS === 'VERB' &&
        p.tag.PErs === PRONOUNS.get(left) && p.tag.NMbr === (['мы', 'вы', 'они'].includes(left) ? 'plur' : 'sing'));
    } else if (INTRO.has(left)) {
      fits = verb && right.length >= 5;
    } else if (left === 'очень') {
      fits = b.some(p => ['ADJF', 'ADJS', 'ADVB', 'PRED'].includes(p.tag.POS ?? '') ||
        (p.tag.POS === 'VERB' && ['хотеть', 'нравиться', 'любить', 'просить'].includes(p.normalize().word)));
    } else if (INF.has(left)) {
      fits = b.some(p => p.tag.POS === 'INFN');
    } else {
      const a = readings(left);
      if (right === 'бы' || right === 'ли') {
        fits = a.some(p => p.tag.POS === 'VERB' && p.tag.MOod === 'indc' &&
          (right === 'ли' || p.tag.TEns === 'past'));
      } else if (left === 'всем' && right === 'привет') {
        fits = true;
      } else if (left.length >= 3 && right.length >= 4 && !hasNeighbor) {
        fits = b.some(q => q.tag.POS === 'NOUN' && a.some(p =>
          (p.tag.POS === 'ADJF' && !p.tag.stat.includes('Fixd') && agree(p, q)) ||
          (q.tag.CAse === 'accs' && (p.tag.POS === 'VERB' || p.tag.POS === 'INFN') &&
            TRANSITIVE.has(p.normalize().word))));
      }
    }
    if (!fits) continue;
    if (result) return;
    result = left + ' ' + right;
  }
  return result;
}
