import type { TextIssue } from '../types';
import type { MaskMatcher } from './textMasking';

const QWERTY_TO_RU: Record<string, string> = {
  q: 'й', w: 'ц', e: 'у', r: 'к', t: 'е', y: 'н', u: 'г', i: 'ш', o: 'щ', p: 'з', '[': 'х', ']': 'ъ',
  a: 'ф', s: 'ы', d: 'в', f: 'а', g: 'п', h: 'р', j: 'о', k: 'л', l: 'д', ';': 'ж', "'": 'э',
  z: 'я', x: 'ч', c: 'с', v: 'м', b: 'и', n: 'т', m: 'ь', ',': 'б', '.': 'ю', '`': 'ё',
  Q: 'Й', W: 'Ц', E: 'У', R: 'К', T: 'Е', Y: 'Н', U: 'Г', I: 'Ш', O: 'Щ', P: 'З', '{': 'Х', '}': 'Ъ',
  A: 'Ф', S: 'Ы', D: 'В', F: 'А', G: 'П', H: 'Р', J: 'О', K: 'Л', L: 'Д', ':': 'Ж', '"': 'Э',
  Z: 'Я', X: 'Ч', C: 'С', V: 'М', B: 'И', N: 'Т', M: 'Ь', '<': 'Б', '>': 'Ю', '~': 'Ё',
};

const COMMON_ENGLISH_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'had', 'her', 'was', 'one', 'our',
  'out', 'day', 'get', 'has', 'him', 'his', 'how', 'man', 'new', 'now', 'old', 'see', 'two', 'way',
  'who', 'boy', 'did', 'its', 'let', 'put', 'say', 'she', 'too', 'use', 'yes', 'hey', 'bye', 'try',
  'run', 'set', 'add', 'fix', 'bug', 'dev', 'app', 'web', 'api', 'sdk', 'url', 'css', 'dom', 'sql',
  'git', 'npm', 'pro', 'max', 'min', 'top', 'end', 'log', 'key', 'tag', 'tab', 'box', 'row', 'col',
  'hello', 'world', 'thanks', 'thank', 'sorry', 'please', 'test', 'status', 'button', 'update',
  'support', 'client', 'order', 'admin', 'login', 'email', 'check', 'click', 'draft', 'issue',
  'table', 'modal', 'react', 'chrome', 'google', 'gemini', 'ollama', 'groq', 'slack', 'notion',
  'telegram', 'github', 'code', 'file', 'link', 'chat', 'user', 'name', 'text', 'date', 'time',
  'true', 'false', 'null', 'error', 'from', 'with', 'this', 'that', 'have', 'will', 'your', 'http',
  'https', 'json', 'html', 'node', 'vite', 'sync', 'push', 'pull', 'fork', 'docs', 'help', 'info',
  'warn', 'fail', 'pass', 'done', 'todo', 'note', 'card', 'list', 'item', 'menu', 'icon', 'logo',
  'dark', 'light', 'auto', 'mode', 'tone', 'free', 'open', 'save', 'copy', 'undo', 'redo', 'next',
  'prev', 'back', 'home', 'page', 'site', 'host', 'port', 'ping', 'fast', 'soft', 'hard', 'high',
  'low', 'ctrl', 'shift', 'alt', 'esc', 'enter', 'space', 'type', 'form', 'send', 'post', 'like',
  'share', 'view', 'edit', 'zoom', 'play', 'stop', 'mute', 'call', 'meet', 'team', 'work', 'task',
  'plan', 'goal', 'idea', 'news', 'blog', 'shop', 'sale', 'cart', 'card', 'cash', 'bank', 'pay',
  'price', 'promo', 'bonus', 'gift', 'coffee', 'drink', 'food', 'menu', 'guest', 'vip', 'crm',
  'erp', 'kpi', 'roi', 'sla', 'faq', 'mvp', 'llm', 'gpt', 'qwen', 'llama', 'gemma', 'mistral',
  'screen', 'mobile', 'design', 'system', 'product', 'service', 'project', 'manager', 'script',
  'server', 'client', 'window', 'shadow', 'cursor', 'scroll', 'hover', 'focus', 'blur', 'input',
]);

function convertQwertyToRussian(token: string): string | null {
  let out = '';
  for (let i = 0; i < token.length; i++) {
    const mapped = QWERTY_TO_RU[token[i]];
    if (!mapped) return null;
    out += mapped;
  }
  return out;
}

const RU_TO_QWERTY: Record<string, string> = Object.fromEntries(
  Object.entries(QWERTY_TO_RU).map(([k, v]) => [v, k])
);

/**
 * Converts a user-selected phrase between QWERTY and ЙЦУКЕН layouts
 * (used by the manual Alt+Shift+L hotkey).
 */
export function convertTextLayout(input: string): string | null {
  if (!input.trim()) return null;
  const latinCount = (input.match(/[A-Za-z]/g) ?? []).length;
  const cyrCount = (input.match(/[А-Яа-яЁё]/g) ?? []).length;
  if (latinCount === 0 && cyrCount === 0) return null;

  const map = latinCount >= cyrCount ? QWERTY_TO_RU : RU_TO_QWERTY;
  let out = '';
  let changed = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const mapped = map[ch];
    if (mapped) {
      out += mapped;
      changed = true;
    } else {
      out += ch;
    }
  }
  return changed && out !== input ? out : null;
}

/**
 * Checks whether a Latin token looks strongly like mistyped Russian on a QWERTY keyboard
 * rather than natural English prose.
 */
function looksLikeMistypedRussian(token: string): boolean {
  const lower = token.toLowerCase();
  if (COMMON_ENGLISH_WORDS.has(lower)) return false;

  // Contains QWERTY-mapped Russian punctuation INSIDE the token (e.g. "cgfcb,j", "lj,hsq", "nt,t", "d[jl")
  if (/[,.;'[\]`]/.test(token)) {
    return true;
  }

  // No standard English vowels at all (e.g. "rfr", "xnj", "djn", "nfr", "ghbdtn", "gjrf")
  if (!/[aeiouy]/i.test(lower)) {
    return true;
  }

  // 3+ consecutive English consonants that rarely occur in English (e.g. "ghjuhfvvf", "gjnjve", "pfvtnrf")
  if (/[bcdfghjklmnpqrstvwxz]{3,}/i.test(lower)) {
    // Exclude common legitimate English consonant clusters like str, scr, thr, sch, tch, nch, rch, ght, cks, nds, nts, rts, sts
    if (!/(?:str|scr|spr|spl|thr|sch|tch|nch|rch|ght|cks|nds|nts|rts|sts|mpt|nkt|rld|lth|nth)/i.test(lower)) {
      return true;
    }
  }

  return false;
}

/**
 * Offline QWERTY -> ЙЦУКЕН wrong-layout detector (0 ms, 0 API tokens).
 * Detects accidentally typed Russian words on an English layout (e.g., "ghbdtn" -> "привет").
 */
export function runLayoutMistakeCheck(
  text: string,
  mask: MaskMatcher,
  isRussianWordValid: (word: string) => boolean
): TextIssue[] {
  if (!text || text.length < 3) return [];
  if (!/[A-Za-z]/.test(text)) return [];

  const issues: TextIssue[] = [];
  const inRussianProse = /[а-яё]{3,}/i.test(text);
  // Match Latin tokens that may include internal QWERTY-Russian keys like , ; ' [ ]
  // without consuming trailing sentence punctuation.
  const tokenRegex =
    /(?<![\p{L}\p{N}_])[A-Za-z][A-Za-z,.;'\[\]\x60]{1,28}[A-Za-z,.;'\[\]\x60](?![\p{L}\p{N}_])/gu;

  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(text)) !== null) {
    let token = m[0];
    const start = m.index;

    // Strip trailing sentence punctuation if it doesn't belong to a Russian word
    while (token.length > 3 && /[.,;:]$/.test(token)) {
      const fullConv = convertQwertyToRussian(token);
      const withoutPunct = convertQwertyToRussian(token.slice(0, -1));
      // When both readings exist, keep the author's sentence punctuation.
      if (fullConv && isRussianWordValid(fullConv) &&
          !(withoutPunct && isRussianWordValid(withoutPunct))) break;
      token = token.slice(0, -1);
    }

    const end = start + token.length;
    if (token.length < 3) continue;
    if (mask.isMasked(start, end)) continue;

    // Skip pure UPPERCASE acronyms (e.g. HTTP, JSON, CRM, API)
    if (token === token.toUpperCase() && /^[A-Z]+$/.test(token)) continue;

    // Skip camelCase / PascalCase code identifiers (e.g. myVariable, ContentApp)
    if (/[a-z][A-Z]/.test(token)) continue;

    if (!looksLikeMistypedRussian(token) &&
        !(inRussianProse && token.length >= 6 && token === token.toLowerCase() &&
          !COMMON_ENGLISH_WORDS.has(token))) continue;

    const converted = convertQwertyToRussian(token);
    if (!converted) continue;

    // Must convert cleanly to Cyrillic letters only
    if (!/^[А-Яа-яЁё]{3,}$/.test(converted)) continue;

    if (isRussianWordValid(converted)) {
      issues.push({
        id: `msc-local-layout-${start}`,
        category: 'spelling',
        originalFragment: token,
        contextSnippet: text
          .slice(Math.max(0, start - 20), Math.min(text.length, end + 20))
          .trim(),
        replacements: [converted],
        explanation: `Похоже, слово набрано в английской раскладке: «${token}» → «${converted}».`,
        startOffset: start,
        endOffset: end,
        source: 'local',
      });
    }
  }

  if (issues.length <= 1) {
    return issues;
  }

  // Merge consecutive wrong-layout words separated only by spaces / simple punctuation
  // into a single 1-click full-phrase fix (e.g., "Ghbdtn, rfr ltkf" -> "Привет, как дела")
  const merged: TextIssue[] = [];
  let cur = { ...issues[0] };
  let mergedCount = 1;

  for (let i = 1; i < issues.length; i++) {
    const next = issues[i];
    const between = text.slice(cur.endOffset, next.startOffset);
    if (/^[ \t,;:!?-]+$/.test(between) && between.length <= 4) {
      cur = {
        ...cur,
        endOffset: next.endOffset,
        originalFragment: text.slice(cur.startOffset, next.endOffset),
        replacements: [`${cur.replacements[0]}${between}${next.replacements[0]}`],
      };
      mergedCount++;
    } else {
      if (mergedCount > 1) {
        cur.explanation = `Похоже, вся фраза (${mergedCount} сл.) набрана в английской раскладке: замените в один клик на «${cur.replacements[0]}».`;
        cur.contextSnippet = text
          .slice(Math.max(0, cur.startOffset - 20), Math.min(text.length, cur.endOffset + 20))
          .trim();
      }
      merged.push(cur);
      cur = { ...next };
      mergedCount = 1;
    }
  }
  if (mergedCount > 1) {
    cur.explanation = `Похоже, вся фраза (${mergedCount} сл.) набрана в английской раскладке: замените в один клик на «${cur.replacements[0]}».`;
    cur.contextSnippet = text
      .slice(Math.max(0, cur.startOffset - 20), Math.min(text.length, cur.endOffset + 20))
      .trim();
  }
  merged.push(cur);

  return merged;
}
