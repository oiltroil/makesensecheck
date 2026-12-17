/**
 * Unified masking utility for non-prose tokens across all Level-1 offline analyzers
 * (spellcheck, mini-punctuation, Glavred, layout detector, tautology).
 * Prevents false positives on URLs, emails, @mentions, #hashtags, fenced/inline code,
 * file paths/names, SKUs/order/ticket IDs, and alphanumeric codes.
 */
const BASE_NON_PROSE_REGEX = new RegExp(
  [
    // Fenced code blocks ```...```
    '```[\\s\\S]*?```',
    // Inline code `...`
    '`[^`\\n]+`',
    // URLs & domains
    'https?:\\/\\/\\S+',
    'www\\.\\S+',
    // Emails
    '(?<![\\w.+-])[\\w.+-]+@[\\w-]+\\.[\\w.-]+',
    // Bare domains and Cyrillic mailboxes common in support requests.
    '(?<![\\wа-яё.-])(?:[\\wа-яё.+-]+@)?(?:[\\wа-яё-]+\\.)+(?:рф|рус|ru|su|com|net|org|io|dev|pro|by|kz)(?![\\wа-яё-])(?:\\/\\S*)?',
    // Social handles & hashtags
    '@[A-Za-zА-Яа-яЁё0-9_.-]+',
    '#[A-Za-zА-Яа-яЁё0-9_]+',
    // Shortcode emojis used in Slack / Pachca / Mattermost (e.g. :blue_heart:, :cat_blush1:)
    ':(?=[A-Za-z0-9_+-]*[A-Za-z_])[A-Za-z0-9_+-]{2,40}:',
    // Windows / Unix file paths
    '[A-Za-z]:\\\\[^\\s"\'<>|]+',
    '(?:^|\\s)\\/[\\wа-яё.-]+(?:\\/[\\wа-яё.-]+)+',
    // Filenames with common extensions (e.g. 1000045349.jpg, report_v2.pdf)
    '(?<![\\wа-яё.-])[\\wа-яё.-]+\\.(?:jpg|jpeg|png|gif|webp|svg|pdf|docx?|xlsx?|csv|json|zip|rar|mp4|mp3|txt|log|md|ts|tsx|js|css|html)(?![\\wа-яё])',
    // Order numbers / tickets / SKUs (e.g. №12345, ORD-9021, SKU-123, ГК-12, ABC_456)
    '№\\s*\\d[\\dA-Za-zА-Яа-яЁё/-]*',
    '(?<![A-Za-zА-Яа-яЁё0-9])[A-Za-zА-Яа-яЁё]{1,6}[-_]\\d[\\dA-Za-zА-Яа-яЁё-]*(?![A-Za-zА-Яа-яЁё0-9])',
    // Alphanumeric tokens mixing letters and digits (e.g. v2.5, B2B, 4G, 3D, A100, А100),
    // excluding glued Russian unit typos like 500руб / 15мин caught by B10.
    '(?<![A-Za-zА-Яа-яЁё0-9])(?:[A-Za-zА-Яа-яЁё]+\\d+[A-Za-zА-Яа-яЁё0-9.]*|\\d+(?!(?:руб|тыс|млн|млрд|км|см|мм|кг|гр|мин|сек|дн)(?![А-Яа-яЁёA-Za-z0-9]))[A-Za-zА-Яа-яЁё]+[A-Za-zА-Яа-яЁё0-9.]*)(?![A-Za-zА-Яа-яЁё0-9])',
  ].join('|'),
  'gi'
);

const QUOTED_PHRASE_REGEX = /«[^»\n]{1,80}»|"[^"\n]{1,80}"/g;

export interface MaskMatcher {
  ranges: Array<[number, number]>;
  isMasked(start: number, end: number): boolean;
}

export function buildNonProseMask(
  text: string,
  options?: { maskQuotes?: boolean }
): MaskMatcher {
  const ranges: Array<[number, number]> = [];

  BASE_NON_PROSE_REGEX.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = BASE_NON_PROSE_REGEX.exec(text)) !== null) {
    ranges.push([m.index, m.index + m[0].length]);
  }

  if (options?.maskQuotes) {
    QUOTED_PHRASE_REGEX.lastIndex = 0;
    while ((m = QUOTED_PHRASE_REGEX.exec(text)) !== null) {
      ranges.push([m.index, m.index + m[0].length]);
    }
    ranges.sort((a, b) => a[0] - b[0]);
    // Coalesce nested quoted URLs to keep both endpoints monotone.
    let count = 0;
    for (const range of ranges) {
      if (count && ranges[count - 1][1] > range[0]) {
        ranges[count - 1][1] = Math.max(ranges[count - 1][1], range[1]);
      } else {
        ranges[count++] = range;
      }
    }
    ranges.length = count;
  }

  return {
    ranges,
    isMasked(start: number, end: number): boolean {
      let lo = 0, hi = ranges.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (ranges[mid][1] <= start) lo = mid + 1;
        else hi = mid;
      }
      return lo < ranges.length && end > ranges[lo][0];
    },
  };
}
