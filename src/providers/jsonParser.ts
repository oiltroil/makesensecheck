import type {
  DetectedTone,
  IssueCategory,
  RawLlmIssue,
} from '../types';

const VALID_CATEGORIES = new Set<IssueCategory>([
  'spelling',
  'punctuation',
  'logic',
  'style',
]);

const VALID_SENTIMENTS = new Set<DetectedTone['sentiment']>([
  'positive',
  'neutral',
  'formal',
  'caution',
]);

function findLastBalancedJsonObject(text: string): Record<string, unknown> | null {
  let depth = 0;
  let inString = false;
  let endIdx = -1;

  for (let i = text.length - 1; i >= 0; i--) {
    const ch = text[i];
    if (inString) {
      if (ch === '"' && !isEscapedBackwards(text, i)) {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '}') {
      if (depth === 0) endIdx = i;
      depth++;
    } else if (ch === '{') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && endIdx !== -1) {
          const candidate = text.slice(i, endIdx + 1);
          try {
            const parsed = JSON.parse(candidate);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              return parsed as Record<string, unknown>;
            }
          } catch {
            // Try earlier object if this block wasn't valid JSON
          }
          endIdx = -1;
        }
      }
    }
  }
  return null;
}

function isEscapedBackwards(text: string, quoteIdx: number): boolean {
  let backslashes = 0;
  for (let j = quoteIdx - 1; j >= 0 && text[j] === '\\'; j--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

function stripTrailingCommasOutsideStrings(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < input.length && /\s/.test(input[j])) j++;
      if (input[j] === '}' || input[j] === ']') {
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function tryParseJsonObject(candidate: string): Record<string, unknown> | null {
  for (const variant of [candidate, stripTrailingCommasOutsideStrings(candidate)]) {
    try {
      const parsed = JSON.parse(variant);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next variant
    }
  }
  return null;
}

function recoverTruncatedIssuesPayload(raw: string): Record<string, unknown> | null {
  let cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const orphanCloseThink = cleaned.lastIndexOf('</think>');
  if (orphanCloseThink !== -1) {
    cleaned = cleaned.slice(orphanCloseThink + '</think>'.length).trim();
  }
  const issuesMatch = /"issues"\s*:\s*\[/.exec(cleaned);
  if (!issuesMatch) return null;

  const items: Record<string, unknown>[] = [];
  let i = issuesMatch.index + issuesMatch[0].length;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let objStart = -1;

  for (; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && objStart !== -1) {
          const parsed = tryParseJsonObject(cleaned.slice(objStart, i + 1));
          if (parsed) items.push(parsed);
          objStart = -1;
        }
      }
    } else if (ch === ']' && depth === 0) {
      break;
    }
  }

  return items.length > 0 ? { issues: items } : null;
}

/**
 * Extracts a JSON object from potentially noisy LLM output
 * (handles <think>...</think> blocks, stray unclosed </think> preambles,
 * markdown ```json fences, trailing commas, or extra text with braces before the JSON payload).
 */
export function extractJsonObject(raw: string): Record<string, unknown> {
  let cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  // Some OpenAI-compatible proxies strip the opening <think> tag of reasoning models
  // and leave only the closing </think> tag before the actual JSON payload.
  const orphanCloseThink = cleaned.lastIndexOf('</think>');
  if (orphanCloseThink !== -1) {
    cleaned = cleaned.slice(orphanCloseThink + '</think>'.length).trim();
  }

  // Direct parse first
  const direct = tryParseJsonObject(cleaned);
  if (direct) return direct;

  // Extract fenced ```json ... ``` block (prefer last fence if reasoning preceded it)
  const fenceMatches = Array.from(cleaned.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi));
  for (let i = fenceMatches.length - 1; i >= 0; i--) {
    const block = fenceMatches[i][1]?.trim();
    if (!block) continue;
    const parsed = tryParseJsonObject(block);
    if (parsed) return parsed;
  }

  // Outer braces extraction
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const candidate = cleaned.slice(firstBrace, lastBrace + 1);
    const parsed = tryParseJsonObject(candidate);
    if (parsed) return parsed;
    // Fallback: reasoning preamble may contain stray '{...}' before the final JSON object
    const balanced = findLastBalancedJsonObject(cleaned);
    if (balanced) return balanced;
  }

  throw new Error('Модель вернула ответ в некорректном JSON-формате.');
}

export function parseCheckResponseJson(rawText: string): {
  issues: RawLlmIssue[];
  detectedTone?: DetectedTone;
} {
  let obj: Record<string, unknown>;
  try {
    obj = extractJsonObject(rawText);
  } catch (err) {
    const recovered = recoverTruncatedIssuesPayload(rawText);
    if (!recovered) throw err;
    obj = recovered;
  }
  if (!Array.isArray(obj.issues)) throw new Error('В ответе ИИ отсутствует список замечаний.');
  const rawList = obj.issues;
  const results: RawLlmIssue[] = [];

  let invalidCount = 0;

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    const rec = item as Record<string, unknown> | null;
    const rawCat = typeof rec?.category === 'string' ? rec.category.toLowerCase().trim() : '';
    if (!rec || !VALID_CATEGORIES.has(rawCat as IssueCategory) ||
        typeof rec.originalFragment !== 'string' || !rec.originalFragment.trim() ||
        !Array.isArray(rec.replacements) || !rec.replacements.every(r => typeof r === 'string') ||
        typeof rec.explanation !== 'string' || !rec.explanation.trim()) {
      invalidCount++;
      continue;
    }
    const category = rawCat as IssueCategory;
    const originalFragment = rec.originalFragment.trim();

    const contextSnippet =
      typeof rec.contextSnippet === 'string' ? rec.contextSnippet.trim() : originalFragment;

    const explanation = rec.explanation.trim();
    const replacements = rec.replacements.map((r: string) => r.trim()).filter(Boolean).slice(0, 3);

    const id =
      typeof rec.id === 'string' && rec.id.trim()
        ? rec.id.trim()
        : `msc-llm-${i}-${Date.now().toString(36)}`;

    results.push({
      id,
      category,
      originalFragment,
      contextSnippet,
      replacements,
      explanation,
    });
  }

  if (rawList.length > 0 && results.length === 0 && invalidCount > 0) {
    throw new Error('ИИ вернул неполное замечание. Сохранены результаты локальной проверки.');
  }

  let detectedTone: DetectedTone | undefined;
  if (obj.detectedTone && typeof obj.detectedTone === 'object') {
    const t = obj.detectedTone as Record<string, unknown>;
    const label = typeof t.label === 'string' ? t.label.trim() : '';
    const rawSent = typeof t.sentiment === 'string' ? t.sentiment.toLowerCase().trim() : '';
    const sentiment: DetectedTone['sentiment'] = VALID_SENTIMENTS.has(
      rawSent as DetectedTone['sentiment']
    )
      ? (rawSent as DetectedTone['sentiment'])
      : 'neutral';
    const tip = typeof t.tip === 'string' && t.tip.trim() ? t.tip.trim() : undefined;
    if (label) {
      detectedTone = { label, sentiment, tip };
    }
  }

  return { issues: results, detectedTone };
}

export function parseIssuesJson(rawText: string): RawLlmIssue[] {
  return parseCheckResponseJson(rawText).issues;
}

export function parseSynonymsJson(
  rawText: string
): Array<{ word: string; nuance: string }> {
  const obj = extractJsonObject(rawText);
  const list = Array.isArray(obj.synonyms) ? obj.synonyms : [];
  const out: Array<{ word: string; nuance: string }> = [];
  const seen = new Set<string>();

  for (const item of list) {
    if (typeof item === 'string') {
      const w = item.trim();
      if (w && !seen.has(w.toLowerCase())) {
        seen.add(w.toLowerCase());
        out.push({ word: w, nuance: 'контекстный синоним' });
      }
      continue;
    }
    if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const w = typeof rec.word === 'string' ? rec.word.trim() : '';
      const nuance =
        typeof rec.nuance === 'string' && rec.nuance.trim()
          ? rec.nuance.trim()
          : 'близкий по смыслу';
      if (w && !seen.has(w.toLowerCase())) {
        seen.add(w.toLowerCase());
        out.push({ word: w, nuance });
      }
    }
  }

  return out.slice(0, 5);
}

export function parseParaphraseJson(rawText: string): {
  rewritten: string;
  notes?: string;
} {
  const obj = extractJsonObject(rawText);
  const rewritten = typeof obj.rewritten === 'string' ? obj.rewritten.trim() : '';
  if (!rewritten) {
    throw new Error('Модель не вернула перефразированный текст.');
  }
  const notes = typeof obj.notes === 'string' && obj.notes.trim() ? obj.notes.trim() : undefined;
  return { rewritten, notes };
}
