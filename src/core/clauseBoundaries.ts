import type { TextIssue } from '../types';
import type { MorphParse } from './russianMorphAnalyzer';

interface Token {
  kind: 'word' | 'punct';
  lower: string;
  start: number;
  end: number;
  parses: MorphParse[];
}

const REPORT = new Set([
  'говорить', 'отвечать', 'сообщать', 'сообщить', 'писать', 'написать', 'рассказать',
  'рассказывать', 'заявить', 'утверждать', 'признать', 'указывать', 'указать', 'напоминать',
  'напомнить', 'считать', 'замечать', 'видеть', 'услышать', 'слышать', 'подтверждать',
  'решить', 'казаться', 'оказаться', 'выяснить', 'узнать', 'понимать', 'помнить', 'забыть',
  'объяснять', 'предупреждать', 'надеяться', 'подозревать', 'сомневаться', 'предполагать',
  'доказать', 'подтвердить', 'выясниться', 'притворяться', 'соглашаться', 'согласиться',
  'сожалеть', 'полагать', 'удивляться', 'радоваться', 'бояться', 'подумать',
  'думать', 'знать', 'понять', 'обещать', 'заверить', 'передать', 'сказать',
  'чувствовать', 'почувствовать', 'представить', 'представлять', 'доложить', 'значить',
  'повезти', 'показаться', 'понадеяться', 'верить', 'поверить', 'забывать', 'сообразить', 'убеждаться', 'притвориться', 'осознавать',
  'установить', 'извинить', 'простить', 'объявить', 'объявлять', 'отметить', 'отмечать', 'убедить', 'убеждать', 'убедиться',
  'гарантировать', 'допускать', 'допустить', 'подчеркнуть', 'подчёркивать', 'признавать',
  'признаться', 'жаловаться', 'пожаловаться', 'догадываться', 'догадаться', 'вспомнить',
  'вспоминать', 'увидеть', 'заметить', 'уточнить', 'уточнять', 'проверить', 'проверять',
]);
const CLAUSE_NOUN_HEADS = new Set([
  'легенда', 'слух', 'внимание', 'ощущение', 'чувство', 'мысль', 'факт', 'гарантия',
  'условие', 'впечатление', 'надежда', 'вероятность', 'уверенность', 'новость', 'мнение',
  'идея', 'вывод', 'подозрение', 'доказательство', 'подтверждение', 'свидетельство', 'правило',
  'предположение', 'опасение', 'ожидание', 'убеждение', 'заявление', 'сообщение',
]);
const ASK = new Set([
  'уточнить', 'уточнять', 'рассказать', 'подсказать', 'проверить', 'сообщить', 'написать',
  'спросить', 'спрашивать', 'показать', 'напомнить', 'решить', 'узнать', 'выяснить', 'понимать', 'знать',
  'объяснить', 'помнить', 'убедиться', 'посмотреть', 'понять', 'выяснять', 'указать',
  'сказать', 'поинтересоваться', 'интересоваться', 'проверять', 'рассмотреть', 'разобраться',
]);
const BLOCK = new Set(['и', 'или', 'либо', 'да', 'но', 'а', 'не', 'даже', 'особенно',
  'только', 'лишь', 'разве', 'ведь', 'именно', 'ни', 'как', 'бы', 'что', 'то', 'тогда',
  'всегда', 'уже', 'теперь', 'давайте', 'чем', 'же', 'пусть', 'когда', 'если', 'потому']);
const COORD = new Set(['и', 'или', 'либо', 'но', 'а']);
const PREP = new Set(['в', 'во', 'на', 'за', 'из', 'от', 'до', 'при', 'по', 'с', 'со', 'у',
  'для', 'о', 'об', 'к', 'ко', 'без', 'через', 'над', 'под', 'перед']);
const SUBJECT = new Set(['я', 'мы', 'он', 'она', 'ты', 'вы', 'они', 'оно']);
const PRED = new Set(['VERB', 'PRTS', 'PRED']);
const INDIRECT = new Set(['когда', 'куда', 'откуда', 'почему', 'зачем', 'где', 'как', 'сколько']);
const MARKER = new Set(['если', 'когда', 'что', 'поэтому', 'пока', 'чем']);
const TIME = new Set(['любить', 'обожать', 'нравиться', 'ждать', 'дождаться', 'забывать',
  'помнить', 'ненавидеть', 'понимать', 'радоваться', 'случаться', 'бывать', 'наступить']);

function predicate(t: Token | undefined) {
  return !!t?.parses.length && t.parses.some(p => PRED.has(p.tag.POS ?? '')) &&
    t.parses.every(p =>
      PRED.has(p.tag.POS ?? '') ||
      p.tag.POS === 'ADJS' ||
      (p.tag.POS === 'CONJ' && p.tag.stat.includes('Prnt')) ||
      (t.lower === 'нет' && (p.tag.POS === 'PRCL' || p.tag.POS === 'INTJ'))
    );
}
function hasLemma(t: Token, lemmas: Set<string>) {
  return t.parses.some(p => ['VERB', 'INFN', 'PRTS', 'GRND', 'PRTF'].includes(p.tag.POS ?? '') &&
    lemmas.has(p.normalize().word));
}

const RECIPIENT = new Set(['мне', 'тебе', 'ему', 'ей', 'нам', 'вам', 'им', 'меня', 'тебя', 'нас', 'вас']);
const PERCEPTION = new Set(['видеть', 'увидеть', 'слышать', 'услышать', 'заметить',
  'наблюдать', 'чувствовать', 'почувствовать', 'помнить', 'вспомнить', 'представить']);

function reportedSpeech(ts: Token[], i: number) {
  const left = ts[i - 1], verb = ts[i - 2];
  if (hasLemma(left, REPORT)) return true;
  return verb?.kind === 'word' && RECIPIENT.has(left.lower) && hasLemma(verb, REPORT);
}

function hasVerb(ts: Token[], from: number, step = 1, allowInfinitive = false) {
  for (let d = 0; d < 8; d++) {
    const t = ts[from + step * d];
    if (t?.kind !== 'word' || COORD.has(t.lower)) return false;
    if (d && MARKER.has(t.lower) && !(t.lower === 'пока' && ['нет', 'не'].includes(ts[from + step * (d + 1)]?.lower))) {
      return false;
    }
    if (t.lower === 'есть' && step === 1 && d > 0 && ts[from + d + 1]?.kind === 'word' &&
        PREP.has(ts[from]?.lower)) return true;
    if (predicate(t) || (allowInfinitive && t.parses.some(p => p.tag.POS === 'INFN'))) return true;
    if (t.parses.length && t.parses.every(p => p.tag.POS === 'ADJS')) return true;
  }
  return false;
}

// Use the syntax pass's dictionary readings. A masked token, line break or
// punctuation is a hard boundary. Never guess across the whole paragraph.
// A relative clause can be missing either delimiter. A verb alone does
// not prove where it ends («который хочет работать» is a single predicate).
function isIndicativeVerb(t: Token | undefined): boolean {
  return predicate(t) && Boolean(t?.parses.every(p => p.tag.POS === 'VERB' && p.tag.MOod === 'indc'));
}

function endOfRelative(ts: Token[], marker: number): number | undefined {
  let finite = false;
  for (let j = marker + 1; j < Math.min(marker + 13, ts.length); j++) {
    const t = ts[j];
    if (t.kind !== 'word' || COORD.has(t.lower) || MARKER.has(t.lower) ||
        INDIRECT.has(t.lower) || t.lower.startsWith('котор')) return;
    if (finite && !PREP.has(ts[j - 1].lower) && !BLOCK.has(ts[j - 1].lower)) {
      if (SUBJECT.has(t.lower) && hasVerb(ts, j + 1)) return j;
      if (['уже', 'ещё', 'еще', 'вчера', 'сегодня', 'наконец', 'теперь', 'снова'].includes(t.lower) &&
          predicate(ts[j + 1]) && !predicate(ts[j - 1])) return j;
      if (['было', 'были', 'был', 'была'].includes(t.lower) &&
          ts[j + 1]?.parses.some(p => p.tag.POS === 'PRTS')) return j;
      if (t.lower === 'не' && isIndicativeVerb(ts[j + 1])) return j;
      if (isIndicativeVerb(t) && !['бы', 'ли', 'не'].includes(ts[j - 1].lower)) return j;
    }
    if (predicate(t)) finite = true;
  }
}

// Do not cross coordination, sentence breaks or obscured content while
// looking for a finite predicate on either side of a conjunction.
function declarative(ts: Token[], start: number, step: 1 | -1) {
  for (let k = 0; k < 8; k++) {
    const t = ts[start + k * step];
    if (t?.kind !== 'word' || COORD.has(t.lower) || MARKER.has(t.lower)) return false;
    if (t.parses.some(p => p.tag.POS === 'VERB' && p.tag.MOod === 'indc' && p.score >= 0.1) &&
        t.parses.every(p => p.tag.POS === 'VERB' || p.score < 0.1)) return true;
  }
  return false;
}

export function clauseCommas(text: string, ts: Token[]): TextIssue[] {
  const found: TextIssue[] = [];
  function add(i: number, explanation: string, manual = false) {
    const left = ts[i - 1], right = ts[i];
    if (left?.kind !== 'word' || right?.kind !== 'word') return;
    if (!/^[ \t\u00a0]+$/.test(text.slice(left.end, right.start))) return;
    const start = left.start, end = right.end;
    found.push({
      id: (manual ? 'msc-local-discourse-' : 'msc-local-boundary-') + left.end, category: 'punctuation', source: 'local',
      startOffset: start, endOffset: end, originalFragment: text.slice(start, end),
      contextSnippet: text.slice(Math.max(0, start - 22), end + 22).trim(),
      replacements: [text.slice(start, left.end) + ',' + text.slice(left.end, end)], explanation,
    });
  }
  for (let i = 1; i < ts.length; i++) {
    const l = ts[i - 1], r = ts[i], n = ts[i + 1];
    if (r.kind === 'word' && /^котор(?:ый|ая|ое|ые|ого|ой|ых|ым|ыми|ую|ому|ом)$/.test(r.lower)) {
      // A preposition belongs to the relative clause («письмо, в котором …»).
      // Its abbreviation reading in the dictionary is not a noun anchor.
      const open = PREP.has(l.lower) || l.parses.some(p => p.tag.POS === 'PREP') ? i - 1 : i;
      const separated = ts[open - 1]?.lower === ',';
      const head = ts[open - (separated ? 2 : 1)];
      if (head?.parses.some(p => p.tag.POS === 'NOUN') && ts[i + 1]?.kind === 'word') {
        const close = endOfRelative(ts, i);
        if (close !== undefined) {
          if (!separated) add(open, 'Перед определительной частью с «который» нужна запятая.');
          add(close, 'Отделите конец придаточной части от продолжения главной.',
            !SUBJECT.has(ts[close].lower));
        }
      }
    }
    if (l.kind !== 'word' || r.kind !== 'word') continue;
    const begins = i === 1 || /^[.!?…\n]$/.test(ts[i - 2].lower);
    const before = ts[i - 2]?.lower;

    if (begins && SUBJECT.has(r.lower) && n?.kind === 'word' &&
        ['слушай', 'слушайте', 'да', 'кажется', 'казалось'].includes(l.lower) &&
        n.parses.some(p => p.tag.POS === 'VERB' && p.tag.MOod === 'indc') &&
        !n.parses.some(p => p.tag.POS === 'NPRO' || p.tag.POS === 'CONJ')) {
      // «Да я видела» can also be emphatic. Do not decide the speaker's intent.
      if (l.lower === 'да') {
        if (!['же', 'ведь', 'уж', 'просто'].includes(ts[i + 2]?.lower)) {
          add(i, 'Если «да» означает утвердительный ответ, отделите его запятой. Для усиления оставьте без запятой.', true);
        }
      } else {
        add(i, 'Отделите вводное замечание от основного сообщения.');
      }
      continue;
    }

    // «Чтобы узнать, куда ушёл платёж, мы …» and plain «Чтобы / Что бы понять причину, мы …».
    if (begins && (l.lower === 'чтобы' || (l.lower === 'что' && r.lower === 'бы'))) {
      const verb = l.lower === 'чтобы' ? i : i + 1;
      if (ts[verb]?.parses.some(p => p.tag.POS === 'INFN')) {
        if (ts[verb + 1]?.lower === ',' && INDIRECT.has(ts[verb + 2]?.lower)) {
          let embedded = false;
          for (let k = verb + 3; k < Math.min(verb + 13, ts.length); k++) {
            const word = ts[k];
            if (word.kind !== 'word' || COORD.has(word.lower) || MARKER.has(word.lower)) break;
            if (embedded && SUBJECT.has(word.lower) && !PREP.has(ts[k - 1].lower) &&
                !BLOCK.has(ts[k - 1].lower) && ts[k + 1]?.parses.some(p =>
                  p.tag.POS === 'VERB' && p.tag.MOod === 'indc')) {
              add(k, 'Здесь заканчивается придаточная часть с вложенным вопросом. Перед главной частью нужна запятая.');
              break;
            }
            if (predicate(word)) embedded = true;
          }
        } else {
          for (let k = verb + 1; k < Math.min(verb + 8, ts.length); k++) {
            const word = ts[k];
            if (word.kind !== 'word' || COORD.has(word.lower) || MARKER.has(word.lower)) break;
            if (PREP.has(ts[k - 1].lower) || BLOCK.has(ts[k - 1].lower)) continue;
            if ((SUBJECT.has(word.lower) && hasVerb(ts, k + 1) && !['ли', 'же', 'бы'].includes(ts[k + 1]?.lower)) ||
                (word.parses.some(p => p.tag.MOod === 'impr') && word.parses.every(p => p.tag.POS === 'VERB'))) {
              add(k, 'Отделите придаточную часть цели с «чтобы» запятой.');
              break;
            }
          }
        }
      }
    }

    // «Перед тем как принять решение я …». Do not force a split
    // inside the optional compound conjunction.
    if (begins && l.lower === 'перед' && r.lower === 'тем' && n?.lower === 'как' &&
        ts[i + 2]?.parses.some(p => p.tag.POS === 'INFN')) {
      for (let k = i + 3; k < Math.min(i + 11, ts.length); k++) {
        const t = ts[k];
        if (t.kind !== 'word' || COORD.has(t.lower)) break;
        if (PREP.has(ts[k - 1].lower)) continue;
        if ((SUBJECT.has(t.lower) && hasVerb(ts, k + 1)) ||
            (t.parses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn') &&
              !t.parses.some(p => p.tag.CAse === 'accs') && declarative(ts, k + 1, 1)) ||
            t.parses.some(p => p.tag.MOod === 'impr' && p.tag.NMbr === 'plur')) {
          add(k, 'Отделите начальную часть с «перед тем как» запятой.');
          break;
        }
      }
    }
    if (begins && l.lower === 'если') {
      for (let k = i + 1; k < Math.min(ts.length, i + 18); k++) {
        const t = ts[k];
        if (t.kind !== 'word' && t.lower !== ',') break;
        if (t.lower !== 'то' || ts[k - 1].kind !== 'word' || PREP.has(ts[k - 1].lower)) continue;
        const next = ts[k + 1];
        if (next && (SUBJECT.has(next.lower) || ['в', 'на', 'и', 'к', 'не', 'у', 'её', 'ее', 'его'].includes(next.lower)) &&
            (hasVerb(ts, k - 1, -1, true) || declarative(ts, k - 1, -1)) &&
            (hasVerb(ts, k + 1, 1, true) || next.lower === 'и' && hasVerb(ts, k + 2, 1, true))) {
          add(k, 'Перед второй частью союза «если … то» нужна запятая.');
          break;
        }
      }
    }

    // Conditional / temporal clause at sentence start:
    // «Если код не пришёл запросите новый», «Как только я открываю настройки всё зависает»,
    // «С тех пор как мы переехали прошло три года».
    if (begins && l.lower === 'как' && r.lower === 'только') {
      let seenPred = false;
      for (let k = i + 1; k < Math.min(i + 10, ts.length); k++) {
        const part = ts[k];
        if (part.kind !== 'word' || COORD.has(part.lower)) break;
        if (seenPred && (predicate(part) || SUBJECT.has(part.lower) || ['всё', 'все', 'сразу', 'тут', 'там', 'начинает', 'начинают'].includes(part.lower))) {
          if (hasVerb(ts, k)) {
            add(k, 'Отделите придаточную часть «как только ...» от главного предложения запятой.');
            break;
          }
        }
        if (predicate(part)) seenPred = true;
      }
    }
    if (begins && l.lower === 'с' && r.lower === 'тех' && n?.lower === 'пор' && ts[i + 2]?.lower === 'как') {
      let seenPred = false;
      for (let k = i + 3; k < Math.min(i + 12, ts.length); k++) {
        const part = ts[k];
        if (part.kind !== 'word' || COORD.has(part.lower)) break;
        if (seenPred && (predicate(part) || SUBJECT.has(part.lower) || ['прошло', 'прошёл', 'прошел', 'прошла', 'прошли', 'стало', 'было'].includes(part.lower))) {
          if (hasVerb(ts, k)) {
            add(k, 'Отделите придаточную часть «с тех пор как ...» от главного предложения запятой.');
            break;
          }
        }
        if (predicate(part)) seenPred = true;
      }
    }
    if (begins && ['если', 'когда', 'пока'].includes(l.lower)) {
      // A nominal subject can start the second clause too. Require two
      // distinct past predicates and evidence of the preceding object.
      const firstVerb = ts[i + 1];
      if (firstVerb && (SUBJECT.has(r.lower) || r.parses.some(p =>
          p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn')) && predicate(firstVerb) &&
          firstVerb.parses.some(p => p.tag.TEns === 'past' && p.tag.NMbr === 'sing')) {
        const object = ts[i + 2], subject = ts[i + 3], secondVerb = ts[i + 4];
        if (object?.parses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'accs') &&
            subject?.parses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn' &&
              secondVerb?.parses.some(v => v.tag.POS === 'VERB' && v.tag.TEns === 'past' &&
                v.tag.NMbr === p.tag.NMbr && v.tag.GNdr === p.tag.GNdr)) &&
            predicate(secondVerb) && !object.parses.some(p => p.tag.POS === 'PREP')) {
          add(i + 3, 'Перед новой грамматической основой отделите придаточную часть запятой.');
        } else if (firstVerb.parses.every(p => p.tag.stat.includes('intr') && p.tag.stat.includes('perf')) &&
            object?.parses.length && object.parses.every(p => p.tag.POS === 'NOUN' &&
              p.tag.NMbr === 'sing' && (p.tag.CAse === 'accs' || p.tag.CAse === 'nomn')) &&
            object.parses.some(p => p.tag.CAse === 'accs') && predicate(subject) &&
            subject.parses.some(p => p.tag.TEns === 'past' && p.tag.NMbr === 'plur' && p.tag.stat.includes('tran'))) {
          // «Письмо» can be nominative or accusative. The preceding
          // intransitive verb cannot take it as a direct object.
          add(i + 2, 'Отделите придаточную часть от следующей за ней главной части.');
        }
      }
      let predicateSeen = false;
      for (let k = i; k < Math.min(i + 10, ts.length); k++) {
        const part = ts[k];
        if (part.kind !== 'word' || COORD.has(part.lower) || part.lower === 'то') break;
        if (predicateSeen && SUBJECT.has(part.lower) && hasVerb(ts, k + 1) &&
            !BLOCK.has(ts[k - 1].lower) && !PREP.has(ts[k - 1].lower) &&
            !['ли', 'же', 'бы'].includes(ts[k + 1]?.lower)) {
          add(k, 'Отделите условие от главной части предложения запятой.');
          break;
        }
        if (predicateSeen && part.parses.some(p => p.tag.MOod === 'impr') &&
            part.parses.every(p => p.tag.POS === 'VERB') &&
            !BLOCK.has(ts[k - 1].lower) && !PREP.has(ts[k - 1].lower)) {
          add(k, 'Отделите условие от следующей за ним просьбы запятой.');
          break;
        }
        // «Есть» is also an infinitive. Require the construction
        // «если [у вас] есть + noun» before treating it as a predicate.
        const existence = part.lower === 'есть' && l.lower === 'если' &&
          (k === i || k === i + 2 && r.lower === 'у' && RECIPIENT.has(ts[k - 1].lower)) &&
          ts[k + 1]?.parses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn');
        if (existence || predicate(part) && !part.parses.some(p => p.tag.MOod === 'impr') ||
            ['сложно', 'трудно', 'удобно', 'несложно', 'нетрудно'].includes(part.lower) &&
            (ts[k - 1].lower === 'не' || RECIPIENT.has(ts[k - 1].lower))) predicateSeen = true;
      }
    }

    const owner = r.lower === 'у' && n && (/^(?:вас|тебя|нас|меня|него|неё|нее|них)$/.test(n.lower) ||
      n.parses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'gent') &&
      ['есть', 'нет'].includes(ts[i + 2]?.lower));
    const introductory = /^(?:скажите|подскажите|уточните|подскажи|скажи|уточни|кстати|похоже|кажется|по-моему|возможно|всего|общем)$/.test(l.lower);
    const assertion = introductory && (owner || SUBJECT.has(r.lower) || ['есть', 'нет'].includes(r.lower) ||
      r.parses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn')) &&
      (hasVerb(ts, i) || declarative(ts, i, 1) || owner && ['есть', 'нет'].includes(ts[i + 2]?.lower) ||
        SUBJECT.has(r.lower) && ['прав', 'права', 'правы'].includes(n?.lower));
    if (assertion && ((begins && ['кстати', 'похоже', 'кажется', 'по-моему', 'возможно'].includes(l.lower)) ||
        (i === 2 || /^[.!?…\n]$/.test(ts[i - 3]?.lower)) &&
        ['скорее всего', 'в общем', 'мне кажется'].includes(before + ' ' + l.lower))) {
      add(i, 'Отделите вводное замечание запятой.');
      continue;
    }
    if (begins && /^(?:скажите|подскажите|уточните|подскажи|скажи|уточни)$/.test(l.lower) &&
        (owner && assertion || ['вам', 'тебе'].includes(r.lower) &&
          ['удобно', 'подходит', 'пришло', 'видно', 'нужно', 'удалось', 'понятно'].includes(n?.lower)) &&
        /^[^.!?\n]{1,140}\?/.test(text.slice(r.start, r.start + 141))) {
      add(i, 'Здесь начинается вопрос к собеседнику. Отделите его от просьбы.');
      continue;
    }
    if (l.lower === 'что' && before === 'если' && (i === 2 || /^[.!?…\n]$/.test(ts[i - 3]?.lower)) &&
        r.parses.some(p => p.tag.MOod === 'impr')) {
      add(i, 'Отделите начальное условие «если что» от просьбы.');
      continue;
    }
    if (r.lower === 'если' && l.parses.some(p => p.tag.POS === 'INFN') &&
        (before === 'что' || hasVerb(ts, i - 2, -1)) &&
        (declarative(ts, i + 1, 1) || hasVerb(ts, i + 1))) {
      add(i, 'Отделите условие с «если» запятой.');
      continue;
    }
    // A request can end in a vocative or an introductory «пожалуйста».
    // Only the closing comma is missing when the opening one is present.
    if (l.lower === 'пожалуйста' && before === ',' && ts[i - 3]?.parses.some(p => p.tag.MOod === 'impr')) {
      add(i, 'После «пожалуйста» в середине просьбы нужна вторая запятая.');
      continue;
    }
    const seems = (l.lower === 'кажется' || l.lower === 'казалось') &&
      (begins || (before === 'мне' && (i === 2 || /^[.!?…\n]$/.test(ts[i - 3].lower))));
    if ((seems || (begins && ['думаю', 'полагаю', 'надеюсь', 'вероятно', 'возможно'].includes(l.lower))) &&
        (SUBJECT.has(r.lower) || ['стоит', 'нужно', 'надо', 'придётся', 'придется'].includes(r.lower)) &&
        hasVerb(ts, i)) {
      add(i, 'Отделите вводное замечание от основного сообщения.');
      continue;
    }
    if (r.lower === 'как' && n?.lower === 'и' && !BLOCK.has(l.lower) &&
        (before === 'же' && ts[i - 3]?.lower === 'так' ||
          ['такая', 'такое', 'такой', 'такие'].includes(ts[i - 3]?.lower) && before === 'же')) {
      add(i, 'Перед сравнением с «как и» нужна запятая.');
      continue;
    }
    if (r.lower === 'как' && n && /^(?:я|ты|он|она|вы|мы|они)$/.test(n.lower) &&
        /^(?:погляжу|вижу|видите|говорится|сказал[аи]?|считаю|выразил(?:ся|ись|ась)|полагаю|понимаю)$/.test(ts[i + 2]?.lower) &&
        (ts[i + 3]?.lower === ',' || !ts[i + 3] || /^[.!?]$/.test(ts[i + 3].lower)) &&
        !BLOCK.has(l.lower) && !hasLemma(l, PERCEPTION)) {
      add(i, 'Если это попутное замечание, выделите его запятой.', true);
      continue;
    }
    if (r.lower === 'а' && PREP.has(n?.lower) &&
        ts.slice(Math.max(0, i - 6), i).some((t, j, span) => t.lower === 'не' &&
          PREP.has(span[j + 1]?.lower) && span.slice(j).every(s => s.kind === 'word'))) {
      add(i, 'Перед противопоставлением двух предложных групп нужна запятая.');
      continue;
    }
    if (r.lower === 'а' && n?.lower === 'не' && !begins &&
        !/^(?:букв[ауые]|вариант|пункт|класс|категория|литера|группа|звук|тип|марка)$/.test(l.lower) &&
        (l.lower === 'так' || l.parses.some(p => p.tag.POS === 'NOUN' || p.tag.POS === 'INFN' || p.tag.POS === 'ADJF'))) {
      add(i, 'Перед противопоставлением с «а не» нужна запятая.');
      continue;
    }
    if (r.lower === 'что' && n?.kind === 'word' && hasVerb(ts, i + 1) &&
        (/^(?:такой|такая|такое|такие|настолько|столь)$/.test(before) &&
          l.parses.some(p => ['ADJF', 'ADJS', 'ADVB', 'NOUN'].includes(p.tag.POS ?? '')) ||
          /^(?:удивлён|удивлен|удивлена|удивлены|жаль|досадно|здорово|важно)$/.test(l.lower))) {
      add(i, 'Отделите часть с союзом «что» запятой.');
      continue;
    }
    if (r.lower === 'когда' && l.lower !== 'пожалуйста' && n?.kind === 'word' && !BLOCK.has(l.lower) &&
        !PREP.has(l.lower) && !['угодно', 'попало', 'то', 'бы', 'либо', 'как'].includes(n.lower) &&
        (declarative(ts, i - 1, -1) || hasVerb(ts, i - 1, -1)) &&
        (declarative(ts, i + 1, 1) || hasVerb(ts, i + 1))) {
      add(i, 'Придаточное времени со словом «когда» отделяется запятой.');
      continue;
    }
    if (r.lower === 'ведь' && n?.kind === 'word' && !BLOCK.has(l.lower) &&
        declarative(ts, i - 1, -1) && declarative(ts, i + 1, 1)) {
      add(i, 'Если вторая часть поясняет причину, поставьте запятую перед «ведь».', true);
      continue;
    }
    if (l.parses.some(p => p.tag.POS === 'VERB' && p.tag.MOod === 'indc' && p.tag.TEns === 'past') &&
        r.parses.some(p => p.tag.MOod === 'impr' && p.tag.NMbr === 'plur') &&
        /^(?:подождите|проверьте|посмотрите|напишите|попробуйте|уточните|повторите|откройте|сообщите|обновите|перезапустите)$/.test(r.lower)) {
      add(i, 'Здесь начинается отдельная просьба. Разделите части запятой или начните новое предложение.', true);
      continue;
    }
    if (!n || n.kind !== 'word' || (BLOCK.has(l.lower) &&
        !(l.lower === 'то' && r.lower === 'что' && before !== 'не') &&
        !(l.lower === 'тогда' && r.lower === 'когда'))) continue;
    const marker = r.lower;
    if (marker === 'чтобы' && l.lower === 'так' && hasVerb(ts, i + 1, 1, true) &&
        (hasVerb(ts, i - 2, -1, true) || before === 'именно')) {
      add(i, 'Перед «чтобы» в сочетании «так, чтобы» нужна запятая.');
      continue;
    }
    if (marker === 'перед' && n.lower === 'тем' && ts[i + 2]?.lower === 'как' &&
        hasVerb(ts, i - 1, -1) && hasVerb(ts, i + 3, 1, true)) {
      add(i, 'Поставьте запятую перед союзом «перед тем как».');
      continue;
    }
    if (/^как(?:ой|ая|ое|ие|ого|их|им|ую|ом|ими|ому)$/.test(marker) && hasLemma(l, ASK) &&
        hasVerb(ts, i + 1, 1, true)) {
      add(i, 'Отделите косвенный вопрос запятой.');
      continue;
    }
    if (marker === 'когда' && ['момент', 'день', 'период', 'время'].includes(l.lower) &&
        ['тот', 'то', 'этот', 'это'].includes(before) && hasVerb(ts, i + 1)) {
      add(i, 'Придаточное времени отделяется запятой.');
      continue;
    }
    if (marker === 'как' && n.lower === 'только' &&
        !['сразу', 'тотчас', 'так', 'прямо', 'же'].includes(l.lower) &&
        !['можно', 'мог', 'могу', 'может', 'возможно'].includes(ts[i + 2]?.lower) &&
        hasVerb(ts, i - 1, -1) && hasVerb(ts, i + 2)) {
      add(i, 'Союз «как только» присоединяет придаточную часть. Поставьте запятую перед всем союзом.');
      continue;
    }
    if (INDIRECT.has(marker) && !['попало', 'угодно', 'раз', 'обычно', 'всегда', 'только'].includes(n.lower) &&
        (['интересно', 'известно', 'неизвестно', 'видно', 'слышно', 'понятно', 'непонятно', 'ясно', 'неясно'].includes(l.lower) ||
          (RECIPIENT.has(l.lower) && ts[i - 2]?.kind === 'word' && hasLemma(ts[i - 2], ASK))) &&
        hasVerb(ts, i + 1, 1, true)) {
      add(i, 'Перед косвенным вопросом нужна запятая.');
      continue;
    }
    if (marker === 'пока' && l.parses.some(p => p.tag.MOod === 'impr' &&
        ['ждать', 'подождать', 'дождаться'].includes(p.normalize().word)) && hasVerb(ts, i + 1)) {
      add(i, 'Запятая отделяет придаточную часть со словом «пока».');
      continue;
    }
    if (marker === 'когда' && (['хорошо', 'приятно', 'здорово', 'плохо', 'удобно', 'обидно'].includes(l.lower) ||
        (SUBJECT.has(n.lower) || n.parses.some(p => p.tag.PErs === '2per')) &&
          ts.slice(Math.max(0, i - 5), i).every(t => t.kind === 'word') &&
          ts.slice(Math.max(0, i - 5), i).some(t => t.parses.some(p => p.tag.MOod === 'impr'))) &&
        hasVerb(ts, i + 1)) {
      add(i, 'Отделите придаточное времени со словом «когда».');
      continue;
    }
    if (marker === 'если' && (l.lower === 'против' && before === 'не' ||
        l.lower === 'страшного' && before === 'ничего') && (hasVerb(ts, i + 1) ||
          SUBJECT.has(n.lower) && ts[i + 2]?.kind === 'word')) {
      add(i, 'Перед условием с «если» нужна запятая.');
      continue;
    }
    if (marker === 'кто' && ['те', 'тот', 'та', 'тех', 'тому', 'тем', 'все', 'всех', 'каждый',
        'каждому', 'первый', 'последний'].includes(l.lower) &&
        !['угодно', 'попало', 'куда', 'как'].includes(n.lower) &&
        (hasVerb(ts, i + 1) || (n.lower === 'не' && ts[i + 2]?.lower === 'в'))) {
      add(i, 'Придаточное предложение со словом «кто» отделяется запятой.');
      continue;
    }
    if (marker === 'как' && !['бы', 'будто', 'раз', 'обычно', 'всегда', 'можно', 'надо',
        'следует', 'минимум', 'максимум'].includes(n.lower) &&
        ((hasVerb(ts, i + 1) &&
          (hasLemma(l, PERCEPTION) ||
            (l.lower === 'успеешь' && before === 'не') ||
            (l.lower === 'того' && before === 'после' &&
              ['уже', 'только', 'сразу', 'именно'].includes(ts[i - 3]?.lower)) ||
            (l.lower === 'так' && SUBJECT.has(n.lower) &&
              (ts[i - 2]?.parses.some(p => p.tag.MOod === 'impr') || ['будет', 'было', 'стало', 'вышло', 'получилось'].includes(before ?? ''))))) ||
          (l.parses.some(p => p.tag.POS === 'NOUN') &&
            ['такой', 'такая', 'такое', 'такие', 'такого', 'такой', 'такую', 'таких', 'таким', 'такими'].includes(before ?? '') &&
            (SUBJECT.has(n.lower) || n.parses.some(p => p.tag.POS === 'NOUN'))))) {
      add(i, 'Отделите придаточную часть с «как» запятой.');
      continue;
    }
    if (marker === 'когда' && (l.lower === 'тогда' || (l.lower === 'раз' &&
        ['каждый', 'первый', 'последний', 'тот'].includes(before))) && hasVerb(ts, i + 1)) {
      add(i, 'Перед придаточной частью с «когда» нужна запятая.');
      continue;
    }
    // «Сообщите, с какого числа ...» versus «сообщите в отдел ...».
    if (PREP.has(marker) && /^(?:котор|как|чь|чём|чем|ком$|кого$|кому$|скольк)/.test(n.lower) &&
        hasVerb(ts, i + 2, 1, true)) {
      const relative = n.lower.startsWith('котор') && l.parses.some(p => p.tag.POS === 'NOUN');
      const question = !n.lower.startsWith('котор') && hasLemma(l, ASK);
      if (relative || question) add(i, 'Перед придаточной частью с предлогом нужна запятая.');
      continue;
    }
    // Keep negation inside the indirect question. In «не вы ли» the
    // predicate follows the particle, as it does in «не он ли звонил».
    // Also supports adverbial/short-adj focus: «Проверьте, плотно ли вставлен кабель».
    const negative = marker === 'не';
    const focus = negative ? n : r;
    const particle = i + (negative ? 2 : 1);
    const focusIsAdvOrAdjs =
      focus.parses.some(p => p.tag.POS === 'ADVB' || p.tag.POS === 'ADJS') &&
      hasVerb(ts, particle + 1);
    if (ts[particle]?.lower === 'ли' && hasLemma(l, ASK) &&
        (predicate(focus) || focusIsAdvOrAdjs || ['можно', 'нужно', 'надо', 'стоит', 'есть'].includes(focus.lower) ||
          (SUBJECT.has(focus.lower) && hasVerb(ts, particle + 1)))) {
      add(i, 'Косвенный вопрос с частицей «ли» отделяется запятой.');
      continue;
    }
    if (
      marker === 'чтобы' &&
      l.lower === 'того' &&
      before !== 'не' &&
      !(before === 'для' && (i === 2 || /^[.!?…\n]$/.test(ts[i - 3]?.lower))) &&
      hasVerb(ts, i + 1, 1, true)
    ) {
      add(i, 'Перед союзом «чтобы» ставится запятая.');
      continue;
    }
    if (marker === 'поэтому' && !PREP.has(l.lower) && !BLOCK.has(l.lower) &&
        !['именно', 'вот', 'только', 'лишь', 'уж'].includes(l.lower) &&
        (hasVerb(ts, i - 1, -1) || ts[i - 2]?.lower === 'не' || l.parses.some(p => p.tag.POS === 'NOUN' || p.tag.POS === 'ADJS' || p.tag.POS === 'ADVB')) &&
        hasVerb(ts, i + 1, 1, true)) {
      add(i, 'Перед союзом «поэтому» в сложном предложении ставится запятая.');
      continue;
    }
    if (!MARKER.has(marker) || PREP.has(l.lower)) continue;
    if (marker === 'что') {
      if (['бы', 'б', 'то', 'угодно', 'попало', 'ли', 'нибудь', 'за', 'только'].includes(n.lower)) continue;
      const demonstrative = ['то', 'того', 'тем', 'тому', 'том'].includes(l.lower) && before !== undefined &&
        !['потому', 'вместо', 'для', 'от', 'из-за', 'ввиду', 'вследствие'].includes(before) &&
        !(before === 'на' && ts[i - 3]?.lower === 'несмотря');
      const clauseNoun =
        l.parses.some(p => p.tag.POS === 'NOUN' && CLAUSE_NOUN_HEADS.has(p.normalize().word)) &&
        hasVerb(ts, i - 2, -1);
      const vseRavno = l.lower === 'равно' && (before === 'всё' || before === 'все');
      const takBeforeChto = l.lower === 'так' && hasVerb(ts, i - 2, -1);
      const takVerbOrAdj =
        ['так', 'такой', 'такая', 'такое', 'такие'].includes(before) &&
        (predicate(l) ||
          l.parses.some(p => p.tag.POS === 'ADJS' || p.tag.POS === 'ADVB') ||
          /(?:ал|ял|ил|ел|ул|ыл)(?:а|о|и)?(?:сь|ся)?$/.test(l.lower));
      if (!hasVerb(ts, i + 1, 1, hasLemma(l, ASK)) && !(demonstrative && n.lower === 'и' && hasVerb(ts, i + 2)) &&
          !(SUBJECT.has(n.lower) && ts[i + 2]?.kind === 'word') &&
          !(n.parses.some(p => p.tag.CAse === 'nomn') &&
            ts[i + 2]?.parses.some(p => p.tag.POS === 'ADJS')) &&
          !['нет', 'нельзя', 'нужно', 'можно', 'надо', 'недостаточно', 'это', 'всё', 'все', 'тот', 'такой', 'даже'].includes(n.lower)) continue;
      if (demonstrative || ['меньшее', 'большее'].includes(l.lower) || reportedSpeech(ts, i) || clauseNoun || vseRavno || takBeforeChto || takVerbOrAdj ||
          ['написано', 'известно', 'обидно', 'очевидно', 'ясно',
           'странно', 'понятно', 'приятно', 'страшно', 'видно', 'слышно', 'уверен', 'уверена', 'уверены'].includes(l.lower)) {
        add(i, 'Перед сообщением, которое начинается с «что», нужна запятая.');
      }
      continue;
    }
    if (marker === 'чем') {
      if (SUBJECT.has(n.lower) && l.parses.some(p => p.tag.POS === 'COMP') && hasVerb(ts, i + 2)) {
        add(i, 'Сравнительное придаточное с «чем» отделяется запятой.');
      }
      continue;
    }
    if (marker === 'когда' && !hasLemma(l, TIME) && !hasLemma(l, ASK)) continue;
    if (marker === 'если' && ['даже', 'особенно', 'хотя', 'хорошо', 'плохо', 'вот'].includes(before)) continue;
    if (marker === 'пока' && (!['не', 'его', 'её', 'ее', 'их'].includes(n.lower) ||
        (!predicate(l) && !ts.slice(Math.max(0, i - 4), i).some(t => t.parses.some(p => p.tag.MOod === 'impr'))) ||
        (n.lower !== 'не' && ts[i + 2]?.lower !== 'не') || !hasVerb(ts, i + 2))) continue;
    if (hasVerb(ts, i - 1, -1) && hasVerb(ts, i + 1)) {
      add(i, 'Две части сложного предложения разделяются запятой.');
    }
  }
  return found;
}
