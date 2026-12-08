import type {
  DetectedTone,
  IssueCategory,
  RawLlmIssue,
  StructureHint,
  StructureIssueItem,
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

/**
 * Extracts a JSON object from potentially noisy LLM output
 * (handles <think>...</think> blocks, markdown ```json fences, or extra text).
 */
export function extractJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

  // Direct parse first
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Continue to extraction fallbacks
  }

  // Extract fenced ```json ... ``` block
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Continue
    }
  }

  // Balanced braces extraction
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const candidate = cleaned.slice(firstBrace, lastBrace + 1);
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  }

  throw new Error('Модель вернула ответ в некорректном JSON-формате.');
}

export function parseCheckResponseJson(rawText: string): {
  issues: RawLlmIssue[];
  detectedTone?: DetectedTone;
  structureHint?: StructureHint;
} {
  const obj = extractJsonObject(rawText);
  const rawList = Array.isArray(obj.issues) ? obj.issues : [];
  const results: RawLlmIssue[] = [];

  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;

    const rawCat = typeof rec.category === 'string' ? rec.category.toLowerCase().trim() : '';
    const category: IssueCategory = VALID_CATEGORIES.has(rawCat as IssueCategory)
      ? (rawCat as IssueCategory)
      : 'style';

    const originalFragment =
      typeof rec.originalFragment === 'string' ? rec.originalFragment.trim() : '';
    if (!originalFragment) continue;

    const contextSnippet =
      typeof rec.contextSnippet === 'string' ? rec.contextSnippet.trim() : originalFragment;

    const explanation =
      typeof rec.explanation === 'string' && rec.explanation.trim()
        ? rec.explanation.trim()
        : 'Рекомендуется скорректировать формулировку.';

    const replacements = Array.isArray(rec.replacements)
      ? rec.replacements
          .filter((r): r is string => typeof r === 'string' && r.trim().length > 0)
          .map((r) => r.trim())
          .slice(0, 3)
      : [];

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

  let structureHint: StructureHint | undefined;
  if (obj.structureHint && typeof obj.structureHint === 'object') {
    const s = obj.structureHint as Record<string, unknown>;
    const ok = typeof s.ok === 'boolean' ? s.ok : true;
    const summary = typeof s.summary === 'string' ? s.summary.trim() : '';
    if (!ok && summary) {
      structureHint = { ok: false, summary };
    } else if (ok) {
      structureHint = { ok: true, summary };
    }
  }

  return { issues: results, detectedTone, structureHint };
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

export function parseStructureJson(rawText: string): {
  flowScore: number;
  summary: string;
  problems: StructureIssueItem[];
  restructured: string;
} {
  const obj = extractJsonObject(rawText);
  const restructured =
    typeof obj.restructured === 'string' ? obj.restructured.trim() : '';
  if (!restructured) {
    throw new Error('Модель не вернула пересобранный вариант текста.');
  }
  const rawScore = typeof obj.flowScore === 'number' ? obj.flowScore : Number(obj.flowScore);
  const flowScore = Number.isFinite(rawScore)
    ? Math.max(1, Math.min(10, Math.round(rawScore)))
    : 7;
  const summary =
    typeof obj.summary === 'string' && obj.summary.trim()
      ? obj.summary.trim()
      : 'Предложен более последовательный порядок мыслей.';
  const rawProblems = Array.isArray(obj.problems) ? obj.problems : [];
  const problems: StructureIssueItem[] = [];
  for (const item of rawProblems) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const problem = typeof rec.problem === 'string' ? rec.problem.trim() : '';
    const advice = typeof rec.advice === 'string' ? rec.advice.trim() : '';
    if (problem) {
      problems.push({ problem, advice });
    }
  }
  return {
    flowScore,
    summary,
    problems: problems.slice(0, 5),
    restructured,
  };
}
