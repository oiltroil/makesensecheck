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
  // Match Latin tokens that may include internal QWERTY-Russian keys like , ; ' [ ]
  // without consuming trailing sentence punctuation.
  const tokenRegex =
    /(?<![A-Za-zА-Яа-яЁё0-9_])[A-Za-z][A-Za-z,.;'[\]`]{1,28}[A-Za-z,;'[\]`]|[A-Za-z]{3,28}(?![A-Za-zА-Яа-яЁё0-9_])/g;

  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(text)) !== null) {
    let token = m[0];
    const start = m.index;

    // Strip trailing sentence punctuation if it doesn't belong to a Russian word
    while (token.length > 3 && /[.,;:]$/.test(token)) {
      const fullConv = convertQwertyToRussian(token);
      if (fullConv && isRussianWordValid(fullConv)) break;
      token = token.slice(0, -1);
    }

    const end = start + token.length;
    if (token.length < 3) continue;
    if (mask.isMasked(start, end)) continue;

    // Skip pure UPPERCASE acronyms (e.g. HTTP, JSON, CRM, API)
    if (token === token.toUpperCase() && /^[A-Z]+$/.test(token)) continue;

    // Skip camelCase / PascalCase code identifiers (e.g. myVariable, ContentApp)
    if (/[a-z][A-Z]/.test(token)) continue;

    if (!looksLikeMistypedRussian(token)) continue;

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

  return issues;
}
