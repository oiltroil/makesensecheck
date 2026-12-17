// Standalone dictionary baseline. No MSC rules, custom vocabulary or ranking.
import {readFileSync} from 'node:fs';
import nspell from 'nspell';

let checker;
export function check(text) {
  checker ??= nspell(readFileSync('node_modules/dictionary-ru/index.aff'),
    readFileSync('node_modules/dictionary-ru/index.dic'));
  const issues = [];
  for (const match of text.matchAll(/[А-Яа-яЁё]+(?:-[А-Яа-яЁё]+)*/g)) {
    const word = match[0];
    if (checker.correct(word)) continue;
    issues.push({id:'nspell', category:'spelling', originalFragment:word,
      startOffset:match.index, endOffset:match.index+word.length,
      replacements:checker.suggest(word).slice(0,3)});
  }
  return issues;
}
