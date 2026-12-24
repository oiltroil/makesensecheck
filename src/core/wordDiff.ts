export interface WordDiffChunk {
  type: 'equal' | 'remove' | 'add';
  text: string;
}

const TOKEN_RE = /\s+|[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]+/gu;

function tokenize(text: string): string[] {
  return text.match(TOKEN_RE) ?? [];
}

function mergeChunks(raw: WordDiffChunk[]): WordDiffChunk[] {
  const merged: WordDiffChunk[] = [];
  for (const chunk of raw) {
    if (!chunk.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.type === chunk.type) {
      prev.text += chunk.text;
    } else {
      merged.push({ type: chunk.type, text: chunk.text });
    }
  }
  return merged;
}

function lcsDiff(a: string[], b: string[]): WordDiffChunk[] {
  const m = a.length;
  const n = b.length;
  const stride = n + 1;
  const dp = new Uint16Array((m + 1) * stride);

  for (let i = m - 1; i >= 0; i--) {
    const row = i * stride;
    const nextRow = (i + 1) * stride;
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[row + j] = dp[nextRow + j + 1] + 1;
      } else {
        const down = dp[nextRow + j];
        const right = dp[row + j + 1];
        dp[row + j] = down >= right ? down : right;
      }
    }
  }

  const out: WordDiffChunk[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ type: 'equal', text: a[i] });
      i++;
      j++;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
      out.push({ type: 'remove', text: a[i] });
      i++;
    } else {
      out.push({ type: 'add', text: b[j] });
      j++;
    }
  }
  while (i < m) {
    out.push({ type: 'remove', text: a[i++] });
  }
  while (j < n) {
    out.push({ type: 'add', text: b[j++] });
  }
  return out;
}

/**
 * Computes a fast, readable word-level diff between `before` and `after`
 * for verifying that paraphrase rewrites preserve numbers, names, and negations.
 */
export function computeWordDiff(before: string, after: string): WordDiffChunk[] {
  if (before === after) {
    return before ? [{ type: 'equal', text: before }] : [];
  }
  if (!before) return [{ type: 'add', text: after }];
  if (!after) return [{ type: 'remove', text: before }];

  const a = tokenize(before);
  const b = tokenize(after);

  // Trim identical prefix & suffix before DP to keep latency sub-millisecond
  let prefix = 0;
  const minLen = Math.min(a.length, b.length);
  while (prefix < minLen && a[prefix] === b[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);

  const raw: WordDiffChunk[] = [];
  if (prefix > 0) {
    raw.push({ type: 'equal', text: a.slice(0, prefix).join('') });
  }

  if (midA.length === 0) {
    if (midB.length > 0) raw.push({ type: 'add', text: midB.join('') });
  } else if (midB.length === 0) {
    raw.push({ type: 'remove', text: midA.join('') });
  } else if (midA.length * midB.length > 80_000) {
    // Safety cap for exceptionally long selections so UI never blocks
    raw.push({ type: 'remove', text: midA.join('') });
    raw.push({ type: 'add', text: midB.join('') });
  } else {
    raw.push(...lcsDiff(midA, midB));
  }

  if (suffix > 0) {
    raw.push({ type: 'equal', text: a.slice(a.length - suffix).join('') });
  }

  return mergeChunks(raw);
}
