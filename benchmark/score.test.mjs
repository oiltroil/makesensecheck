import test from 'node:test';
import assert from 'node:assert/strict';
import { score, validate } from './score.mjs';

const error = {start:3, end:6, category:'spelling', fixes:['дом']};
const issue = {startOffset:3, endOffset:6, category:'spelling', originalFragment:'дмо', replacements:['дым','дом']};
const row = {text:'😀 дмо дмо', errors:[error], issues:[issue], id:'a', domain:'test', family:'z'};
test('one-to-one, Top-1 vs Top-3 and UTF-16', () => {
  validate([row]);
  const result = score([{...row, issues:[issue,{...issue}]}]);
  assert.equal(result.tp,1);
  assert.equal(result.fp,1);
  assert.equal(result.top1,0);
  assert.equal(result.top3,100);
  assert.equal(result.edits.top3,100);
  assert.throws(() => validate([row,row]));
});
test('wrong occurrence, wrong category and unanchored guesses', () => {
  for (const wrong of [{...issue, startOffset:7,endOffset:10}, {...issue,category:'style'}]) {
    const result = score([{...row, issues:[wrong]}]);
    assert.equal(result.tp,0);
    assert.equal(result.edits.top3,0);
    assert.equal(result.fn,1);
  }
  assert.throws(()=>score([{...row,issues:[{...issue,originalFragment:'дом'}]}]));
});
test('separate a comma insertion from the range highlighted in the UI', () => {
  const result = score([{text:'да но',errors:[{start:2,end:2,category:'punctuation',fixes:[',']}],
    issues:[{startOffset:0,endOffset:5,category:'punctuation',originalFragment:'да но',replacements:['да, но']}]}]);
  assert.equal(result.tp,0);
  assert.equal(result.edits.correct,1);
});
test('clean FPR counts sentences, not predictions', () => {
  const result = score([{...row,errors:[],issues:[issue,issue]},{...row,errors:[],issues:[]},row]);
  assert.equal(result.fpr,50);
  assert.equal(result.fp,2);
});
