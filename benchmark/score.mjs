import assert from 'node:assert/strict';

export function validate(rows) {
  const ids = new Set();
  for (const { id, domain, family, text, errors } of rows) {
    assert(id && !ids.has(id) && domain && family && text && Array.isArray(errors), id);
    ids.add(id);
    const spans = new Set();
    for (const { start, end, category, fixes } of errors) {
      assert(Number.isInteger(start) && Number.isInteger(end) &&
        start >= 0 && end >= start && end <= text.length, id);
      assert(['spelling', 'punctuation', 'logic', 'style'].includes(category), id);
      assert(Array.isArray(fixes) && fixes.length &&
        fixes.every(f => typeof f === 'string' && f !== text.slice(start, end)), id);
      const key = [start, end, category].join('/');
      assert(!spans.has(key), id);
      spans.add(key);
    }
  }
}

// Remove unchanged context on both sides to identify the actual edit.
function editKey(text, start, end, fix, category) {
  const src = text.slice(start, end);
  let a = 0, b = src.length, c = fix.length;
  while (a < b && a < c && src[a] === fix[a]) a++;
  while (b > a && c > a && src[b - 1] === fix[c - 1]) { b--; c--; }
  return JSON.stringify([category, start + a, start + b, fix.slice(a,c)]);
}

// Primary score requires an exact UTF-16 highlight and category, one
// prediction per error. Wider highlights count only in the edits diagnostic.
export function score(rows) {
  let gold = 0, predicted = 0, tp = 0, clean = 0, flagged = 0;
  let top1 = 0, top3 = 0, equivalent1 = 0, equivalent3 = 0;
  // Compare exact minimal edits too. Keep distinct positions for repeated words.
  for (const { text, errors, issues } of rows) {
    gold += errors.length;
    predicted += issues.length;
    if (!errors.length) {
      clean++;
      if (issues.length) flagged++;
    }
    const unused = new Set(issues);
    const alternatives = errors.map(e => new Set(e.fixes.map(f => editKey(text, e.start, e.end, f, e.category))));
    const seen = [new Set(), new Set()];
    for (const issue of issues) {
      const { startOffset: start, endOffset: end, category, replacements, originalFragment } = issue;
      assert(Number.isInteger(start) && Number.isInteger(end) && start >= 0 &&
        end >= start && end <= text.length && text.slice(start, end) === originalFragment);
      // Secondary metric for different UI anchors (e.g. highlighting the
      // words around a missing comma). Require identical resulting text.
      for (const [j, k] of [1, 3].entries()) {
        const index = errors.findIndex((e, i) => !seen[j].has(i) && category === e.category &&
          replacements.slice(0, k).some(f => alternatives[i].has(editKey(text, start, end, f, category))));
        if (index >= 0) seen[j].add(index);
      }
    }
    equivalent1 += seen[0].size;
    equivalent3 += seen[1].size;
    for (const e of errors) {
      const match = [...unused].find(i => i.startOffset === e.start && i.endOffset === e.end &&
        i.category === e.category);
      if (!match) continue;
      unused.delete(match);
      tp++;
      if (e.fixes.includes(match.replacements[0])) top1++;
      if (match.replacements.slice(0, 3).some(f => e.fixes.includes(f))) top3++;
    }
  }
  const rate = (n, d) => d ? +(100 * n / d).toFixed(2) : null;
  return {
    rows: rows.length, clean, flagged, gold, predicted, tp, fp: predicted - tp, fn: gold - tp,
    precision: rate(tp, predicted), recall: rate(tp, gold), f1: rate(2 * tp, predicted + gold),
    fpr: rate(flagged, clean), top1: rate(top1, gold), top3: rate(top3, gold),
    top1Detected: rate(top1, tp), top3Detected: rate(top3, tp),
    edits: { correct: equivalent1, precision: rate(equivalent1, predicted),
      recall: rate(equivalent1, gold), f1: rate(2*equivalent1, predicted + gold),
      top3: rate(equivalent3, gold) },
  };
}
