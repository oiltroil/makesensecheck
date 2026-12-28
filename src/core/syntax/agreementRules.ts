import type { MorphParse, RuCase, RussianMorphAnalyzer } from '../russianMorphAnalyzer';
import {
  agreeingModifier,
  allowsObjectCase,
  anyPairAgrees,
  CASE_LABELS_RU,
  inflectModifier,
  inflectSafe,
  isMidSentenceCapitalized,
  isPureAdj,
  isPureIndicativeVerb,
  isPureNoun,
  isPureParticiple,
  LINKING_VERBS,
  matchInitialCase,
  normalizeCase,
  NUMERAL_SKIP_RE,
  pairAgrees,
  pickBestTargetNounParse,
  PREP_ALLOWED_CASES,
  type PushSyntaxIssue,
  STRICT_GOV_PREPS,
  SUBSTANTIVIZED_ADJ_STOP,
  type SynToken,
  VERB_PARTICLES,
} from './syntaxHelpers';
import { checkDeclarativeGovernment, governedObject } from './governmentRules';
import { tokenIsModalGovernor } from './tsyaClauseRules';

// Allow a short, unambiguous noun phrase at the start of a clause. Never
// search through arbitrary words for the "nearest" possible subject.
const CLAUSE_HEADS = new Set(['если', 'когда', 'что', 'чтобы', 'поскольку', 'пока', 'хотя']);
const ADVERBIAL_HEADS = new Set(['сейчас', 'сегодня', 'вчера', 'завтра', 'недавно', 'теперь', 'здесь', 'снова']);
const QUANTITY_HEADS = new Set([
  'часть', 'доля', 'большинство', 'меньшинство', 'половина', 'треть', 'четверть',
  'ряд', 'множество', 'масса', 'пара', 'группа', 'десяток', 'сотня', 'тысяча', 'миллион',
]);
const TIME_MEASURES = new Set([
  'секунда', 'минута', 'час', 'день', 'ночь', 'сутки', 'неделя', 'месяц', 'год',
  'век', 'утро', 'вечер', 'зима', 'весна', 'лето', 'осень', 'время', 'жизнь',
]);

// Agreement follows the head word of a familiar abbreviation.
const ABBREVIATION_AGREEMENT: Record<string, string[]> = {
  МЧС: ['sing', 'neut'], МВД: ['sing', 'neut'], МИД: ['sing', 'masc'],
  ГИБДД: ['sing', 'femn'], ООН: ['sing', 'femn'], ФНС: ['sing', 'femn'],
  ФАС: ['sing', 'femn'], РЖД: ['plur'], СМИ: ['plur'],
};

// Check agreement from right to left only when a transitive verb cannot
// turn the apparent subject into an object. A passive short participle
// and a preceding definite modifier are useful disambiguators.
const INVERTIBLE = new Set([
  'появиться', 'появляться', 'исчезнуть', 'исчезать', 'остаться', 'оставаться',
  'лежать', 'стоять', 'висеть', 'находиться', 'храниться', 'пропасть', 'располагаться',
  'сломаться', 'начаться', 'закончиться', 'открыться', 'закрыться', 'поступить',
  'приходить', 'прийти', 'потребоваться', 'понадобиться', 'поменяться', 'измениться',
  'отобразиться', 'отображаться', 'загрузиться', 'установиться', 'сохраниться',
]);

const PERIOD_UNITS = new Set(['секунда', 'минута', 'час', 'день', 'сутки', 'неделя', 'месяц', 'год']);
const TRANSFER = new Set(['вернуть', 'возвратить', 'перевести', 'отправить', 'зачислить', 'перечислить', 'поступить']);
const REPORT_PARTICIPLES = new Set(['указано', 'отмечено', 'перечислено', 'описано', 'приведено', 'отражено', 'названо', 'выявлено']);

const PRONOUN_SPEC: Record<
  string,
  { num: 'sing' | 'plur'; pers: '1per' | '2per' | '3per'; gender?: 'masc' | 'femn' | 'neut' }
> = {
  я: { num: 'sing', pers: '1per' },
  ты: { num: 'sing', pers: '2per' },
  он: { num: 'sing', pers: '3per', gender: 'masc' },
  она: { num: 'sing', pers: '3per', gender: 'femn' },
  оно: { num: 'sing', pers: '3per', gender: 'neut' },
  мы: { num: 'plur', pers: '1per' },
  вы: { num: 'plur', pers: '2per' },
  они: { num: 'plur', pers: '3per' },
};

function initialPrepositionalPhrase(ts: SynToken[], start: number, end: number) {
  if (ts[start]?.lower === 'ближе' && ts[start + 1]?.lower === 'к') start++;
  if (end - start < 2 || end - start > 4 || !/^(?:в|на|под|после|до|с|из|к|за|при|у|перед)$/.test(ts[start].lower)) return false;
  let j = start + 1;
  if (ts[j].parses.some(p => p.tag.POS === 'ADJF')) j++;
  if (j >= end || !ts[j].parses.some(p => p.tag.POS === 'NOUN' &&
      allowsObjectCase(ts[start].lower, p.tag.CAse))) return false;
  j++;
  return j === end || (j + 1 === end && ts[j].parses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'gent'));
}

function atClauseStart(tokens: SynToken[], index: number, subjects: MorphParse[]): boolean {
  let prev = index - 1;
  for (let count = 0; count < 2 && prev >= 0; count++) {
    // Limit this to modifiers agreeing with the nominative reading.
    const modifier = tokens[prev].parses.filter(p => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF');
    if (!modifier.length || !anyPairAgrees(modifier, subjects)) break;
    prev--;
  }
  if (ADVERBIAL_HEADS.has(tokens[prev]?.lower)) prev--;
  if (prev > 0) {
    let first = prev;
    while (first > 0 && prev - first < 3 && tokens[first - 1].kind === 'word') first--;
    if ((first === 0 || /^[.!?\n]$/.test(tokens[first - 1].lower)) &&
        initialPrepositionalPhrase(tokens, first, prev + 1) &&
        !tokens[index].parses.some(p => p.tag.CAse === 'gent')) return true;
  }
  const boundary = tokens[prev];
  return !boundary || /^[.!?;:\n]$/.test(boundary.text) || CLAUSE_HEADS.has(boundary.lower);
}

function shortPredicate(parses: MorphParse[]): MorphParse[] {
  // "готов" also has a rare reading as the genitive plural of "гот".
  if (parses.some(p => p.tag.POS !== 'ADJS' && p.tag.POS !== 'PRTS' &&
    !(p.tag.POS === 'NOUN' && p.score < 0.05))) return [];
  return parses.filter(p => p.tag.POS === 'ADJS' || p.tag.POS === 'PRTS');
}

// A correctly inflected auxiliary supplies independent evidence for the
// subject and lets us check the second half of a compound predicate.
function compoundPredicate(tokens: SynToken[], index: number, number?: string, gender?: string) {
  const auxiliary = tokens[index];
  if (!auxiliary || !LINKING_VERBS.has(auxiliary.lower)) return index;
  const agrees = auxiliary.parses.some(p => p.tag.POS === 'VERB' && p.tag.NMbr === number &&
    (!gender || !p.tag.GNdr || p.tag.GNdr === gender));
  if (!agrees) return index;
  let k = index + 1;
  for (let skipped = 0; skipped < 2 && VERB_PARTICLES.has(tokens[k]?.lower); skipped++) k++;
  return tokens[k] && shortPredicate(tokens[k].parses).length ? k : index;
}

function nounPredicate(tokens: SynToken[], index: number): number {
  const noun = tokens[index];
  // Allow nouns like "гости" (which also have a rare imperative reading) when preceded by an agreeing modifier ("Наши гости")
  const hasAgreeingModBefore =
    index > 0 &&
    tokens[index - 1]?.kind === 'word' &&
    tokens[index - 1].parses.some((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF') &&
    anyPairAgrees(
      tokens[index - 1].parses.filter((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF'),
      noun.parses.filter((p) => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn')
    );
  const nounValid =
    isPureNoun(noun.parses) ||
    (hasAgreeingModBefore && noun.parses.some((p) => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn' && p.score >= 0.4));
  if (!nounValid) return -1;
  const subjects = noun.parses.filter(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn');
  if (!subjects.length || !atClauseStart(tokens, index, subjects)) return -1;
  let j = index + 1;
  // Consume up to 2 chained dependent genitive NPs (each with an optional agreeing ADJF/PRTF in gent):
  // e.g. «Заявка клиента поступила», «Цена нового билета выросла»,
  // «Срок аренды моего склада истёк», «Период хранения моего заказа истёк»,
  // «Уровень подготовки новых сотрудников вырос».
  const canStepGenitive = !QUANTITY_HEADS.has(noun.lower);
  let consumedGenitives = 0;
  if (canStepGenitive) {
    while (consumedGenitives < 2 && tokens[j]?.kind === 'word') {
      const cur = tokens[j];
      // Never cross clause heads or coordinating conjunctions
      if (
        CLAUSE_HEADS.has(cur.lower) ||
        ['и', 'или', 'либо', 'а', 'но', 'да', 'однако', 'зато'].includes(cur.lower)
      ) {
        break;
      }
      // Option A: agreeing ADJF/PRTF in gent + dependent NOUN in gent
      // Checked before verb-homograph break so adjectives like «свежей» (also impr of «свежеть») work.
      const curGentMods = cur.parses.filter(
        (p) => (p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF') && normalizeCase(p.tag.CAse) === 'gent'
      );
      if (
        curGentMods.length > 0 &&
        tokens[j + 1]?.kind === 'word' &&
        isPureNoun(tokens[j + 1].parses) &&
        anyPairAgrees(curGentMods, tokens[j + 1].parses, ['gent'])
      ) {
        const headNoun = tokens[j + 1];
        // Guard against a standalone nominative noun phrase masquerading as genitive
        if (
          consumedGenitives === 0 &&
          headNoun.parses.some((p) => normalizeCase(p.tag.CAse) === 'nomn') &&
          !headNoun.parses.some((p) => normalizeCase(p.tag.CAse) === 'gent' && p.score >= 0.7) &&
          cur.parses.some((p) => normalizeCase(p.tag.CAse) === 'nomn')
        ) {
          break;
        }
        j += 2;
        consumedGenitives++;
        continue;
      }
      // Never cross predicates
      if (cur.parses.some((p) => ['VERB', 'INFN', 'ADJS', 'PRTS', 'PRED'].includes(p.tag.POS ?? ''))) {
        break;
      }
      // Option B: bare dependent NOUN in gent
      if (isPureNoun(cur.parses) && cur.parses.some((p) => normalizeCase(p.tag.CAse) === 'gent')) {
        if (
          consumedGenitives === 0 &&
          cur.parses.some((p) => normalizeCase(p.tag.CAse) === 'nomn') &&
          !cur.parses.some((p) => normalizeCase(p.tag.CAse) === 'gent' && p.score >= 0.8)
        ) {
          break;
        }
        j++;
        consumedGenitives++;
        continue;
      }
      break;
    }
  }
  if (
    consumedGenitives === 0 &&
    tokens[j]?.kind === 'word' &&
    PREP_ALLOWED_CASES[tokens[j].lower] &&
    tokens[j + 1]?.kind === 'word' &&
    tokens[j + 1].parses.some((p) => p.tag.POS === 'NOUN' || p.tag.POS === 'ADJF')
  ) {
    // Allow one short prepositional modifier like "Показатели за март оказалась..."
    j += 2;
    if (
      tokens[j - 1].parses.some((p) => p.tag.POS === 'ADJF') &&
      tokens[j]?.kind === 'word' &&
      tokens[j].parses.some((p) => p.tag.POS === 'NOUN')
    ) {
      j++;
    }
  }
  for (let skipped = 0; skipped < 2 && VERB_PARTICLES.has(tokens[j]?.lower); skipped++) j++;
  return compoundPredicate(tokens, j, subjects[0].tag.NMbr, subjects[0].tag.GNdr);
}

function nounPredicateFix(tokens: SynToken[], index: number, j: number): string | null {
  const noun = tokens[index];
  // Reciprocal constructions are adverbials even at the start of a clause.
  if (noun.lower === 'друг' && /^(?:за|с|перед|от|к|на|для|о|под|без)$/.test(tokens[index + 1]?.lower) &&
      /^друг(?:а|у|ом|е)$/.test(tokens[index + 2]?.lower)) return null;
  const predicate = tokens[j];
  if (!predicate?.parses.length || isMidSentenceCapitalized(tokens, j)) return null;
  const subjects = noun.parses.filter(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'nomn');
  const { NMbr: number, GNdr: gender } = subjects[0].tag;
  if (!number || (number === 'sing' && !gender)) return null;
  if (subjects.some(({ tag }) => tag.NMbr !== number || (number === 'sing' && (tag.GNdr !== gender || tag['Ms-f'])))) return null;

  // Handle neuter short-adjective / adverb ambiguity ("Кнопка входа неактивно уже час" -> "неактивна")
  // Never fire when followed by another predicate/short-adj ("сервер временно недоступен").
  const adjsWithAdvb =
    !isPureIndicativeVerb(predicate.parses) &&
    predicate.parses.some((p) => p.tag.POS === 'ADJS' && p.tag.GNdr === 'neut') &&
    predicate.parses.every((p) => p.tag.POS === 'ADJS' || p.tag.POS === 'ADVB') &&
    (number === 'plur' || gender !== 'neut') &&
    !/^(?:скоро|временно|постоянно|обычно|часто|редко|быстро|медленно|долго|сразу|точно|полностью|частично|сильно|слабо|плохо|хорошо|отлично|нормально|правильно|неправильно|близко|далеко|рядом|рано|поздно|высоко|низко|глубоко|тесно|пусто|темно|светло|тихо|шумно|жарко|холодно|тепло|сухо|сыро|больно|трудно|сложно|легко|просто|важно|нужно|возможно|невозможно|видно|слышно|понятно|известно|ясно|очевидно|внезапно|неожиданно|постепенно|недавно|давно|срочно|случайно|успешно|окончательно)$/.test(predicate.lower) &&
    !tokens.slice(j + 1, j + 4).some((t) =>
      t.kind === 'word' &&
      (t.parses.length === 0 ||
        t.parses.some((p) => ['VERB', 'INFN', 'PRTS', 'ADJS', 'PRED'].includes(p.tag.POS ?? '')))
    );

  const verbs = isPureIndicativeVerb(predicate.parses)
    ? predicate.parses
    : adjsWithAdvb
      ? predicate.parses.filter((p) => p.tag.POS === 'ADJS')
      : shortPredicate(predicate.parses);
  if (!verbs.length || QUANTITY_HEADS.has(noun.lower)) return null;
  // «Письма не было», «денег поступило мало», «Соли хватило».
  if (noun.parses.some(p => p.tag.CAse === 'gent') &&
    (tokens[j - 1]?.lower === 'не' || verbs.some(p => p.tag.GNdr === 'neut'))) return null;
  if (noun.parses.some(p => p.tag.CAse === 'accs')) {
    // An apparent subject may actually be an object ("Заказ отправили",
    // "Документы проверяет секретарь", "Деньги перевёл мой знакомый", "Зам. директора подписал").
    // Only allow plural inanimate subject + 3sg non-past transitive verb when no post-verbal animate/pronoun subject exists.
    const hasPostVerbalSingSubject = tokens.slice(j + 1, j + 6).some((t, offset) =>
      !PREP_ALLOWED_CASES[tokens[j + offset]?.lower] &&
      t.kind === 'word' &&
      t.parses.some(
        (p) =>
          (p.tag.POS === 'NOUN' && (p.tag.anim || !t.parses.some(q => q.tag.CAse === 'accs')) && p.tag.CAse === 'nomn' && p.tag.NMbr === 'sing') ||
          (p.tag.POS === 'NPRO' && p.tag.CAse === 'nomn' && p.tag.NMbr === 'sing')
      )
    );
    const isPluralSubjWithSingVerb =
      number === 'plur' &&
      !noun.parses.some((p) => p.tag.CAse === 'gent' && p.tag.NMbr === 'sing') &&
      verbs.every((p) => p.tag.POS === 'VERB' && p.tag.NMbr === 'sing' && p.tag.TEns !== 'past') &&
      tokens[j + 1]?.kind === 'word' &&
      !hasPostVerbalSingSubject;
    const department = ['отдел', 'отделение', 'магазин', 'филиал', 'офис', 'склад'].includes(noun.lower) &&
      verbs.every(p => p.tag.NMbr === 'plur' && p.tag.TEns !== 'past' &&
        ['получать', 'получить', 'принимать', 'предоставлять', 'обслуживать'].includes(p.normalize().word)) &&
      tokens[j + 1]?.parses.some(p => p.tag.CAse === 'accs' && !p.tag.anim);
    const moved = ['отдел', 'офис', 'магазин', 'склад'].includes(noun.lower) &&
      verbs.every(p => p.normalize().word === 'переехать') && ['на', 'в', 'из'].includes(tokens[j + 1]?.lower);
    if (!department && !moved && !isPluralSubjWithSingVerb && verbs.some(p => p.tag.POS === 'VERB' && !p.tag.intr)) return null;
    const isPluralWatch =
      noun.lower === 'часы' &&
      index > 0 &&
      ['эти', 'мои', 'твои', 'наши', 'ваши', 'новые', 'старые', 'наручные', 'настенные'].includes(tokens[index - 1]?.lower);
    if (!isPluralWatch && subjects.some(p => TIME_MEASURES.has(p.normalize().word))) return null;
    for (let k = j + 1; k < j + 6 && tokens[k]?.kind === 'word'; k++) {
      if (tokens[k].parses.some(p => p.tag.POS === 'INFN')) return null;
    }
  }
  if (verbs.some(({ tag }) => {
    if (tag.PErs && tag.PErs !== '3per') return true;
    if (number !== tag.NMbr) return false;
    // Allow Russian profession-noun agreement ("Наш врач согласна", "Старший бухгалтер сообщила"),
    // NEVER feminine subject + masculine predicate ("Стажёрка готов").
    const mascProfessionWithFemnPred =
      number === 'sing' && gender === 'masc' && subjects.some(p => p.tag.anim) && tag.GNdr === 'femn';
    return number === 'plur' || !tag.GNdr || tag.GNdr === gender || mascProfessionWithFemnPred;
  })) return null;
  const forms = new Set(verbs.map(p => {
    const grams = [p.tag.POS!, number];
    if (p.tag.TEns) grams.push(p.tag.TEns);
    if (p.tag.PErs) grams.push('3per');
    else if (number === 'sing' && gender) grams.push(gender);
    return inflectSafe(p, grams);
  }));
  return forms.size === 1 ? [...forms][0] : null;
}

function invertedAgreement(ts: SynToken[], index: number) {
  const predicate = ts[index];
  // «Стояло» and «лежал» can also be short adjectives. Use the past
  // verb only with an initial prepositional group and a following noun.
  const locative = index > 1 && ts[index - 1].kind === 'word' &&
    predicate.parses.some(p => p.tag.POS === 'ADJS') &&
    predicate.parses.some(p => p.tag.POS === 'VERB' && p.tag.TEns === 'past' &&
      ['стоять', 'лежать'].includes(p.normalize().word));
  const parses = locative ? predicate.parses.filter(p => p.tag.POS !== 'ADJS') : predicate.parses;
  if (!parses.length || parses.some(p =>
      p.tag.POS !== 'PRTS' && !(p.tag.POS === 'VERB' && p.tag.TEns === 'past'))) return;
  const auxiliary = /^(?:перестал|начал|продолжил|стал)(?:а|о|и)?$/.test(predicate.lower);
  const objectBefore = /^(?:меня|тебя|его|её|ее|нас|вас|их)$/.test(ts[index - 1]?.lower);
  if (!parses.every(p => p.tag.POS === 'PRTS' || INVERTIBLE.has(p.normalize().word) ||
      (objectBefore && p.tag.stat.includes('tran')) || auxiliary)) return;
  let j = index + 1;
  if (auxiliary) {
    if (!ts[j]?.parses.some(p => p.tag.POS === 'INFN' && p.tag.stat.includes('intr'))) return;
    j++;
  }
  const modifier = ts[j]?.parses.filter(p => p.tag.POS === 'ADJF' && p.tag.CAse === 'nomn') ?? [];
  if (modifier.length) j++;
  const noun = ts[j];
  if (!noun || noun.kind !== 'word' || !isPureNoun(noun.parses) || isMidSentenceCapitalized(ts, j) ||
      QUANTITY_HEADS.has(noun.lower) || ['и', 'или', 'либо', 'да', 'с', 'со'].includes(ts[j + 1]?.lower) ||
      ts[j + 1]?.lower === ',' || ts[index - 1]?.lower === 'не') return;
  const subjects = noun.parses.filter(p => p.tag.CAse === 'nomn');
  if (!subjects.length || (modifier.length && !anyPairAgrees(modifier, subjects)) ||
      subjects.some(p => TIME_MEASURES.has(p.normalize().word))) return;
  // A preceding noun could already be the subject, e.g. «Магазин
  // закрылся год назад». Allow only an introductory prepositional group.
  let start = index - (objectBefore ? 1 : 0);
  while (start && index - start < 7 && ts[start - 1].kind === 'word') start--;
  if (start && !/^[.!?\n]$/.test(ts[start - 1].lower)) return;
  const end = index - (objectBefore ? 1 : 0);
  if (locative && !initialPrepositionalPhrase(ts, start, end)) return;
  if (!locative && end > start && !(end === start + 1 && ADVERBIAL_HEADS.has(ts[start].lower)) &&
      !initialPrepositionalPhrase(ts, start, end)) return;
  const { NMbr: num, GNdr: gender } = subjects[0].tag;
  if (!num || (num === 'sing' && !gender) ||
      subjects.some(p => p.tag.NMbr !== num || p.tag.GNdr !== gender || p.tag['Ms-f']) ||
      (num === 'sing' && gender === 'masc' && subjects.some(p => p.tag.anim) &&
        parses.some(p => p.tag.GNdr === 'femn'))) return;
  if (parses.some(p => p.tag.NMbr === num && (num === 'plur' || p.tag.GNdr === gender))) return;
  const forms = new Set(parses.map(p => inflectSafe(p,
    [p.tag.POS!, 'past', num, ...(num === 'sing' ? [gender!] : []), ...(p.tag.POS === 'PRTS' ? ['pssv'] : [])])));
  const [form] = forms;
  if (forms.size === 1 && form && form !== predicate.lower) return { form, noun };
}

// Preserve full participle tense/voice and ordinal readings (Az normalizes
// «первый» to «один» if asked for an unqualified adjective).
function modifierAgreement(ts: SynToken[], i: number) {
  const t = ts[i];
  if (SUBSTANTIVIZED_ADJ_STOP.has(t.lower)) return;
  const participle = isPureParticiple(t.parses);
  const superlative = /^(?:самый|самая|самое|самые)$/.test(t.lower);
  if (!participle && !superlative) return;
  const post = participle && ts[i - 1]?.lower === ',';
  const noun = ts[post ? i - 2 : superlative ? i + 2 : i + 1];
  if (!noun || !isPureNoun(noun.parses) || isMidSentenceCapitalized(ts, post ? i - 2 : superlative ? i + 2 : i + 1)) return;
  const nom = noun.parses.filter(p => p.tag.CAse === 'nomn');
  if (!nom.length || nom.some(p => p.tag.GNdr !== nom[0].tag.GNdr || p.tag.NMbr !== nom[0].tag.NMbr)) return;
  if (post) {
    if (i !== 2 && !/^[.?!\n]$/.test(ts[i - 3]?.lower)) return;
    if (!ts.slice(i + 1, i + 9).some(q => q.lower === ',')) return;
  } else if (PREP_ALLOWED_CASES[ts[i - 1]?.lower] || NUMERAL_SKIP_RE.test(ts[i - 1]?.lower)) return;
  if (superlative && !anyPairAgrees(ts[i + 1].parses.filter(p => p.tag.POS === 'ADJF'), nom)) return;
  const modifiers = t.parses.filter(p => p.tag.POS === (participle ? 'PRTF' : 'ADJF'));
  if (!modifiers.length || anyPairAgrees(modifiers, noun.parses) || !modifiers.some(p => p.tag.CAse === 'nomn')) return;
  const { NMbr: num, GNdr: gender } = nom[0].tag;
  if (!num || (num === 'sing' && !gender)) return;
  const forms = new Set(modifiers.map(p => inflectModifier(p, ['nomn', num, ...(num === 'sing' ? [gender!] : [])])));
  const [form] = forms;
  if (forms.size === 1 && form && form !== t.lower) return { form, noun };
}

// Work with dictionary readings already collected by the syntax pass. Only
// propose a case when every viable noun interpretation yields the same form.
function contextualForm(ts: SynToken[], i: number, morph: RussianMorphAnalyzer) {
  const t = ts[i], prev = ts[i - 1], left = ts[i - 2], next = ts[i + 1], right = ts[i + 2];
  const fix = (word: string, reason: string, safe = false, end = t.end) => ({
    replacement: matchInitialCase(t.text, word), reason, safe, end,
  });
  const nounCase = (gram: RuCase, reason: string) => {
    if (!isPureNoun(t.parses) || isMidSentenceCapitalized(ts, i) ||
        t.parses.some(p => p.tag.CAse === gram || p.tag.NMbr !== 'sing')) return;
    const forms = new Set(t.parses.map(p => inflectSafe(p, ['NOUN', gram, 'sing'])));
    const [target] = forms;
    if (forms.size === 1 && target && target !== t.lower) return fix(target, reason, true);
  };
  if (left?.lower === 'в' && prev.lower === 'течение' &&
      t.parses.some(p => p.tag.POS === 'NOUN' && PERIOD_UNITS.has(p.normalize().word))) {
    return nounCase('gent', 'После «в течение» единицу времени ставят в родительный падеж.');
  }
  if (ts[i - 3]?.lower === 'в' && left.lower === 'связи' && /^(?:с|со)$/.test(prev.lower)) {
    return nounCase('ablt', 'После «в связи с» нужен творительный падеж.');
  }
  if (prev && /^(?:две|два|три|четыре)$/.test(prev.lower) &&
      !PREP_ALLOWED_CASES[left?.lower] && !/^(?:все|эти|те|ещё|еще)$/.test(left?.lower) &&
      t.parses.some(p => p.tag.CAse === 'nomn' &&
        (prev.lower === 'две' ? p.tag.GNdr === 'femn' : prev.lower !== 'два' || p.tag.GNdr !== 'femn'))) {
    return nounCase('gent', 'После «' + prev.lower + '» в этой позиции нужен родительный падеж единственного числа.');
  }
  // An inverted subject after an impersonal-looking participle. Limit this
  // to a sentence-initial location without a preceding neuter subject.
  if (REPORT_PARTICIPLES.has(t.lower) && next && isPureNoun(next.parses) &&
      next.parses.some(p => p.tag.NMbr === 'plur' && p.tag.CAse === 'nomn') &&
      !next.parses.some(p => p.tag.NMbr === 'sing' && p.tag.CAse === 'nomn') &&
      (i === 0 || /^[.!?\n]$/.test(prev.lower) ||
        (/^(?:в|на)$/.test(left?.lower) && prev.parses.some(p => p.tag.CAse === 'loct') &&
          (i === 2 || /^[.!?\n]$/.test(ts[i - 3].lower))))) {
    const form = t.parses.find(p => p.tag.POS === 'PRTS');
    const plural = form && inflectSafe(form, ['PRTS', 'plur', 'past', 'pssv']);
    if (plural && plural !== t.lower) return fix(plural, 'Согласуйте краткое причастие с подлежащим во множественном числе.');
  }
  if (t.lower === 'крату' && prev?.lower === 'на' && !isMidSentenceCapitalized(ts, i)) {
    for (let k = i - 2; k >= Math.max(0, i - 6) && ts[k].kind === 'word'; k--) {
      if (ts[k].parses.some(p => p.tag.POS === 'VERB' && TRANSFER.has(p.normalize().word))) {
        return fix('карту', 'В сообщении о переводе денег, вероятно, имеется в виду банковская карта.');
      }
    }
  }
  if (t.lower === 'средня' && next && isPureNoun(next.parses) &&
      next.parses.some(p => p.tag.CAse === 'nomn' && p.tag.GNdr === 'femn' && p.tag.NMbr === 'sing')) {
    return fix('средняя', 'Перед существительным нужна полная форма прилагательного.');
  }
  // «Давайте по смотрим» vs «по итогам» or a verb with no prefixed form.
  if (t.lower === 'по' && /^(?:давай|давайте)$/.test(prev?.lower) && next?.kind === 'word' &&
      next.parses.some(p => p.tag.POS === 'VERB' && p.tag.PErs === '1per' && p.tag.NMbr === 'plur')) {
    const joined = 'по' + next.lower;
    if (morph.parse(joined).some(p => p.parser === 'Dictionary' && p.tag.POS === 'VERB' &&
        p.tag.PErs === '1per' && p.tag.NMbr === 'plur')) {
      return fix(joined, 'Приставка «по-» с глаголом пишется слитно.', true, next.end);
    }
  }
  // Compare predicates, not just the two words. Transitive verbs can
  // legitimately take «то же» as an object («и я то же читаю»).
  if (t.lower === 'то' && next?.lower === 'же' && left?.lower === 'и' &&
      /^(?:я|мы|ты|он|она|они|вы)$/.test(prev.lower) && ts[i - 3]?.lower === ',') {
    const verb = right?.parses.find(p => p.tag.POS === 'VERB' && p.tag.stat.includes('intr'));
    if (verb) {
      const lemma = verb.normalize().word;
      for (let k = i - 4; k >= Math.max(0, i - 11) && ts[k].kind === 'word'; k--) {
        if (ts[k].parses.some(p => p.tag.POS === 'VERB' && p.normalize().word === lemma)) {
          return fix('тоже', 'Если оба человека делают одно и то же, в значении «также» пишется «тоже».', false, next.end);
        }
      }
    }
  }
}

export function checkEarlyTokenAgreement(
  tokens: SynToken[],
  i: number,
  text: string,
  morph: RussianMorphAnalyzer,
  pushIssue: PushSyntaxIssue
): void {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];
  const t2 = tokens[i + 2];

  const match = invertedAgreement(tokens, i) ?? modifierAgreement(tokens, i);
  if (match) {
    pushIssue('msc-local-syn-agreement-' + t0.start, 'spelling',
      t0.start, t0.end, t0.text, [matchInitialCase(t0.text, match.form)],
      'Проверьте согласование со словом «' + match.noun.text + '» по роду и числу.');
  }
  const form = contextualForm(tokens, i, morph);
  if (form) {
    const rule = form.safe ? 'form' : 'context';
    pushIssue('msc-local-syn-' + rule + '-' + t0.start, 'spelling',
      t0.start, form.end, text.slice(t0.start, form.end), [form.replacement], form.reason);
  }

  // «Каждая из участниц …» agrees with the singular head, even when
  // the immediately preceding noun is plural. Skip coordinated subjects.
  if (/^(?:каждый|каждая|каждое)$/.test(t0.lower) &&
      t1?.lower === 'из' && t2?.parses.some(p => p.tag.CAse === 'gent' && p.tag.NMbr === 'plur')) {
    let j = i + 3;
    if (tokens[j]?.parses.some(p => p.tag.POS === 'NOUN' && p.tag.CAse === 'gent')) j++;
    const verb = tokens[j];
    if (verb && isPureIndicativeVerb(verb.parses) && verb.parses.every(p => p.tag.NMbr === 'plur' && p.tag.TEns === 'past')) {
      const gender = t0.lower === 'каждая' ? 'femn' : t0.lower === 'каждое' ? 'neut' : 'masc';
      const fixed = inflectSafe(verb.parses[0], ['VERB', 'past', 'sing', gender]);
      if (fixed) pushIssue('msc-local-syn-each-' + verb.start, 'spelling',
        verb.start, verb.end, verb.text, [fixed], 'Согласуйте сказуемое со словом «' + t0.text + '» в единственном числе.');
    }
  }

  const agreement = ABBREVIATION_AGREEMENT[t0.text];
  if (agreement && t1?.kind === 'word' &&
      (t0.text !== 'СМИ' || tokens[i - 1]?.lower === 'все') &&
      (i === 0 || /^[.!?…\n]$/.test(tokens[i - 1].text) || tokens[i - 1].lower === 'все') &&
      isPureIndicativeVerb(t1.parses) && t1.parses.every(p => p.tag.TEns === 'past') &&
      !tokens.slice(i + 2, i + 5).some(t => t.parses.some(p => p.tag.CAse === 'nomn' && p.tag.anim))) {
    const forms = new Set(t1.parses.map(p => inflectSafe(p, ['VERB', 'past', ...agreement])));
    const fixed = forms.size === 1 && [...forms][0];
    if (fixed && fixed !== t1.lower) pushIssue('msc-local-syn-abbr-' + t1.start, 'spelling',
      t1.start, t1.end, t1.text, [matchInitialCase(t1.text, fixed)],
      'Проверьте согласование сказуемого с аббревиатурой «' + t0.text + '».');
  }
}

/**
 * Checks preposition/verb government, ADJF+NOUN agreement, and subject-predicate agreement.
 * Returns true if an early-continue agreement branch consumed this token.
 */
export function checkGovernmentAndAgreement(
  tokens: SynToken[],
  i: number,
  text: string,
  morph: RussianMorphAnalyzer,
  pushIssue: PushSyntaxIssue
): boolean {
  const t0 = tokens[i];
  const t1 = tokens[i + 1];
  const t2 = tokens[i + 2];
  if (!t1 || t1.kind !== 'word') return false;

  // 1. Preposition & verb/noun government. Temporal "по" is handled once in the phrase rules.
  checkDeclarativeGovernment(tokens, i, text, pushIssue);
  if (!isMidSentenceCapitalized(tokens, i + 1)) {
    const object = governedObject(tokens, i, text);
    if (object) {
      pushIssue(
        `msc-local-syn-object-${object.start}`, 'spelling',
        object.start, object.end, text.slice(object.start, object.end), object.replacements, object.reason
      );
    }
    if (STRICT_GOV_PREPS.has(t0.lower)) {
      const allowed = PREP_ALLOWED_CASES[t0.lower];
      const p1 = t1.parses;
      // "благодаря коллег за помощь" may contain a gerund with a direct object.
      const gerund = t0.lower === 'благодаря' && p1.some(p => p.tag.anim && p.tag.CAse === 'accs');
      if (allowed && !gerund && isPureNoun(p1)) {
        const nounParses = p1.filter((p) => p.tag.POS === 'NOUN');
        const matchesCase = nounParses.some((p) => {
          const c = normalizeCase(p.tag.CAse);
          return Boolean(c && allowed.includes(c));
        });
        if (!matchesCase && nounParses.length > 0) {
          const targetCase = allowed[0];
          const bestNoun = nounParses[0];
          const grams = bestNoun.tag.NMbr ? [targetCase, bestNoun.tag.NMbr] : [targetCase];
          const inflected = inflectSafe(bestNoun, grams);
          if (inflected && inflected.replace(/ё/g, 'е') !== t1.lower.replace(/ё/g, 'е')) {
            const fixedWord = matchInitialCase(t1.text, inflected);
            const caseLabel = CASE_LABELS_RU[targetCase] ?? targetCase;
            pushIssue(
              `msc-local-syn-gov-${t1.start}`,
              'spelling',
              t0.start,
              t1.end,
              text.slice(t0.start, t1.end),
              [text.slice(t0.start, t1.start) + fixedWord],
              `После предлога «${t0.lower}» существительное ставится в ${caseLabel} падеже: «${t0.lower} ${inflected}».`
            );
          }
        }
      }
    }
  }

  // 2. Adjective + Noun agreement:
  //    2a) PREP + ADJF + NOUN ("в большой городе", "на следующий неделе", "с новый годом")
  if (
    PREP_ALLOWED_CASES[t0.lower] &&
    !(t0.lower === 'за' && tokens[i - 1]?.lower === 'из') &&
    !(t0.lower === 'ввиду' && tokens[i - 1]?.parses.some(p => p.tag.POS === 'VERB' || p.tag.POS === 'INFN') &&
      tokens[i - 1].parses.some(p => p.normalize().word === 'иметь')) &&
    !(t0.lower === 'за' && tokens[i - 1]?.lower === 'что') &&
    t2 &&
    t2.kind === 'word' &&
    !isMidSentenceCapitalized(tokens, i + 1) &&
    !isMidSentenceCapitalized(tokens, i + 2) &&
    !SUBSTANTIVIZED_ADJ_STOP.has(t1.lower)
  ) {
    const allowedCases = PREP_ALLOWED_CASES[t0.lower];
    const pAdj = t1.parses;
    // A modifier disambiguates a dominant noun reading in «действующих
    // правил», where «правил» is also a past tense verb.
    const strict = STRICT_GOV_PREPS.has(t0.lower);
    const pNoun = strict && t2.parses.some(p => p.tag.POS === 'NOUN' && p.score >= 0.95)
      ? t2.parses.filter(p => p.tag.POS === 'NOUN' || p.score >= 0.05)
      : t2.parses;
    if ((isPureAdj(pAdj) || (strict && isPureParticiple(pAdj))) && isPureNoun(pNoun)) {
      const adjParses = pAdj.filter((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF');
      const nounParses = pNoun.filter((p) => p.tag.POS === 'NOUN');
      const targetNoun = pickBestTargetNounParse(nounParses, allowedCases);
      // Both forms agree with each other, but not with the governing
      // preposition. Re-inflect *both* or abstain, never leave half a fix.
      if (!targetNoun && strict) {
        // In «согласно новому договора» the adjective already supplies
        // the target case. Retain its exact spelling, including е/ё.
        const caseAlreadyChosen = (adj: MorphParse, noun: MorphParse) =>
          adj.tag.POS === 'ADJF' && allowedCases[0] === 'datv' && noun.tag.CAse === 'gent' &&
          adj.tag.CAse === allowedCases[0] && adj.tag.NMbr === noun.tag.NMbr &&
          (noun.tag.NMbr === 'plur' || adj.tag.GNdr === noun.tag.GNdr);
        const pairs = nounParses.flatMap(noun =>
          adjParses.filter(adj => pairAgrees(adj, noun) || caseAlreadyChosen(adj, noun))
            .map(adj => ({ adj, noun }))
        );
        const targets = new Set<string>();
        for (const { adj, noun } of pairs) {
          const { NMbr, GNdr } = noun.tag;
          if (!NMbr || (NMbr === 'sing' && !GNdr)) continue;
          if (t0.lower === 'благодаря' && noun.tag.anim && noun.tag.CAse === 'accs') continue;
          const grams = [allowedCases[0], NMbr];
          const newNoun = inflectSafe(noun, grams);
          const newAdj = caseAlreadyChosen(adj, noun) ? t1.lower :
            inflectModifier(adj, NMbr === 'sing' ? [...grams, GNdr!] : grams);
          if (newNoun && newAdj) {
            targets.add(matchInitialCase(t1.text, newAdj) + text.slice(t1.end, t2.start) + matchInitialCase(t2.text, newNoun));
          }
        }
        if (targets.size === 1) {
          pushIssue(
            `msc-local-syn-group-${t1.start}`, 'spelling',
            t1.start, t2.end, text.slice(t1.start, t2.end), [...targets],
            `После предлога «${t0.lower}» сочетание должно стоять в ${CASE_LABELS_RU[allowedCases[0]]} падеже.`
          );
        }
      }
      // A dependent dative can interrupt a participial phrase:
      // «к отправленным клиенту документам».
      if (targetNoun && isPureAdj(pAdj) && !anyPairAgrees(adjParses, nounParses, allowedCases)) {
        // «в моих глаз» can be either a noun typo or an agreement
        // error. Do not silently replace the possessive with a singular.
        if (adjParses.some(p => p.tag.NMbr === 'plur' && p.tag.Apro && p.tag.CAse === 'loct') &&
            targetNoun.tag.NMbr === 'sing' && allowedCases.includes('loct')) {
          const plural = inflectSafe(targetNoun, ['NOUN', 'plur', 'loct']);
          if (plural && plural !== t2.lower) pushIssue('msc-local-syn-case-review-' + t2.start, 'spelling',
            t2.start, t2.end, t2.text, [plural], 'Проверьте число и падеж существительного после местоимения.');
          return true;
        }
        const targetCase = normalizeCase(targetNoun.tag.CAse);
        const targetNum = targetNoun.tag.NMbr;
        const targetGen = targetNoun.tag.GNdr;
        if (targetCase && targetNum) {
          const grams =
            targetNum === 'sing' && targetGen
              ? [targetCase, targetNum, targetGen]
              : [targetCase, targetNum];
          const fixedAdjRaw = agreeingModifier(adjParses[0], targetNoun, grams);
          if (fixedAdjRaw && fixedAdjRaw !== t1.lower) {
            const fixedAdj = matchInitialCase(t1.text, fixedAdjRaw);
            pushIssue(
              `msc-local-syn-prep-agr-${t1.start}`,
              'spelling',
              t1.start,
              t2.end,
              text.slice(t1.start, t2.end),
              [fixedAdj + text.slice(t1.end, t2.end)],
              `Нарушено согласование прилагательного с существительным: правильно «${fixedAdjRaw} ${t2.lower}».`
            );
            return true;
          }
        }
      }
    }
  }

  //    2b) Direct ADJF + NOUN (no preposition before ADJF): catch nomn/accs gender & number mismatches
  const prev = tokens[i - 1];
  const hasPrepBefore = prev?.kind === 'word' && Boolean(PREP_ALLOWED_CASES[prev.lower]);
  const hasNumeralBefore = Boolean(prev && NUMERAL_SKIP_RE.test(prev.lower));
  const hasLinkingBefore = prev?.kind === 'word' && LINKING_VERBS.has(prev.lower);
  // In an interrogative predicate «такое» agrees with «что», not with
  // the noun being defined. The same applies in indirect questions.
  const definition = prev?.lower === 'что' && t0.lower === 'такое';
  if (
    !definition &&
    !hasPrepBefore &&
    !hasNumeralBefore &&
    !hasLinkingBefore &&
    !SUBSTANTIVIZED_ADJ_STOP.has(t0.lower) &&
    !isMidSentenceCapitalized(tokens, i) &&
    !isMidSentenceCapitalized(tokens, i + 1)
  ) {
    const pAdj = t0.parses;
    const pNoun = t1.parses;
    // «Выходные» also has an adjective reading («выходные данные»).
    // A following finite predicate supports the nominal reading.
    const weekend = t1.lower === 'выходные' && t2?.parses.some(p =>
      p.tag.POS === 'VERB' && p.tag.MOod === 'indc' && p.tag.NMbr === 'plur');
    if (isPureAdj(pAdj) && (isPureNoun(pNoun) || weekend)) {
      const adjParses = pAdj.filter((p) => p.tag.POS === 'ADJF');
      const nounParses = pNoun.filter((p) => p.tag.POS === 'NOUN');
      // Skip if ADJF agrees with the previous noun (postpositive modifier)
      const prevAgreesWithAdj =
        prev?.kind === 'word' &&
        anyPairAgrees(
          prev.parses.filter((p) => p.tag.POS === 'NOUN'),
          adjParses
        );
      if (!prevAgreesWithAdj && !anyPairAgrees(adjParses, nounParses)) {
        // Only flag direct ADJF+NOUN when both are in nomn/accs (avoids oblique complements like "нужный клиенту")
        const adjNomAcc = adjParses.some((p) => p.tag.CAse === 'nomn' || p.tag.CAse === 'accs');
        const nounNomAcc = nounParses.find((p) => p.tag.CAse === 'nomn' || p.tag.CAse === 'accs');
        if (adjNomAcc && nounNomAcc && nounNomAcc.tag.CAse && nounNomAcc.tag.NMbr) {
          // A matching plural predicate can support the modifier
          // instead of the noun («большие окно открыты»).
          const finite = t2?.parses.filter(p => p.tag.POS === 'PRTS' || p.tag.POS === 'ADJS' ||
            (p.tag.POS === 'VERB' && p.tag.intr && p.tag.MOod === 'indc')) ?? [];
          if (nounNomAcc.tag.NMbr === 'sing' && nounNomAcc.tag.CAse === 'nomn' &&
              finite.length && finite.every(p => p.tag.NMbr === 'plur') &&
              !nounParses.some(p => p.tag.NMbr === 'plur' && p.tag.CAse === 'nomn') &&
              adjParses.some(p => p.tag.NMbr === 'plur' && p.tag.CAse === 'nomn')) {
            const plural = inflectSafe(nounNomAcc, ['NOUN', 'plur', 'nomn']);
            if (plural && plural !== t1.lower) {
              pushIssue('msc-local-syn-noun-number-' + t1.start, 'spelling',
                t1.start, t1.end, t1.text, [plural],
                'Прилагательное и сказуемое стоят во множественном числе. Проверьте число существительного.');
              return true;
            }
          }
          const grams =
            nounNomAcc.tag.NMbr === 'sing' && nounNomAcc.tag.GNdr
              ? [nounNomAcc.tag.CAse, nounNomAcc.tag.NMbr, nounNomAcc.tag.GNdr]
              : [nounNomAcc.tag.CAse, nounNomAcc.tag.NMbr];
          const fixedAdjRaw = agreeingModifier(adjParses[0], nounNomAcc, grams);
          if (fixedAdjRaw && fixedAdjRaw !== t0.lower) {
            const fixedAdj = matchInitialCase(t0.text, fixedAdjRaw);
            pushIssue(
              `msc-local-syn-agr-${t0.start}`,
              'spelling',
              t0.start,
              t1.end,
              text.slice(t0.start, t1.end),
              [fixedAdj + text.slice(t0.end, t1.end)],
              `Нарушено согласование в роде или числе: правильно «${fixedAdjRaw} ${t1.lower}».`
            );
          }
        }
      }
    }
  }

  // 3. Personal Pronoun / Noun + Verb Agreement ("Мы сделал", "Они пошёл", "Он работают")
  const spec = PRONOUN_SPEC[t0.lower];
  let verbIndex = i + 1;
  while (verbIndex <= i + 2 && VERB_PARTICLES.has(tokens[verbIndex]?.lower)) verbIndex++;
  if (!spec) {
    // Coordinated plural subjects at clause start: "Яблоки и груши лежит в корзине" -> "лежат"
    if (
      isPureNoun(t0.parses) &&
      t0.parses.some((p) => p.tag.CAse === 'nomn') &&
      atClauseStart(tokens, i, t0.parses.filter((p) => p.tag.CAse === 'nomn')) &&
      t1?.lower === 'и' &&
      t2?.kind === 'word' &&
      isPureNoun(t2.parses) &&
      t2.parses.some((p) => p.tag.CAse === 'nomn')
    ) {
      let vIdx = i + 3;
      while (vIdx <= i + 4 && VERB_PARTICLES.has(tokens[vIdx]?.lower)) vIdx++;
      const vTok = tokens[vIdx];
      if (vTok?.kind === 'word' && isPureIndicativeVerb(vTok.parses)) {
        const vParses = vTok.parses.filter((p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc');
        if (vParses.length && vParses.every((p) => p.tag.NMbr === 'sing')) {
          const grams = ['VERB', 'plur', ...(vParses[0].tag.TEns ? [vParses[0].tag.TEns] : []), ...(vParses[0].tag.PErs ? ['3per'] : [])];
          const fixed = inflectSafe(vParses[0], grams);
          if (fixed && fixed !== vTok.lower) {
            pushIssue(
              `msc-local-syn-coord-subj-${vTok.start}`,
              'spelling',
              vTok.start,
              vTok.end,
              vTok.text,
              [matchInitialCase(vTok.text, fixed)],
              `При однородных подлежащих («${t0.text} и ${t2.text}») сказуемое ставится во множественном числе: «${fixed}».`
            );
          }
        }
      }
    }

    // Manner adverb after passive participle: "Адрес указан неверна." -> "неверно"
    if (
      t0.parses.some((p) => p.tag.POS === 'PRTS') &&
      t1.parses.some((p) => p.tag.POS === 'ADJS' && p.tag.GNdr === 'femn') &&
      t1.parses.every((p) => p.tag.POS === 'ADJS')
    ) {
      const advCand = t1.lower.slice(0, -1) + 'о';
      if (morph.parse(advCand).some((p) => p.parser === 'Dictionary' && (p.tag.POS === 'ADVB' || (p.tag.POS === 'ADJS' && p.tag.GNdr === 'neut')))) {
        pushIssue(
          `msc-local-syn-prts-adv-${t1.start}`,
          'spelling',
          t1.start,
          t1.end,
          t1.text,
          [matchInitialCase(t1.text, advCand)],
          `После краткого причастия «${t0.lower}» употребляется наречие: «${advCand}».`
        );
      }
    }

    const index = nounPredicate(tokens, i);
    const target = tokens[index];
    const fixed = index >= 0 && nounPredicateFix(tokens, i, index);
    if (fixed && fixed !== target.lower) {
      pushIssue(
        `msc-local-syn-subject-${target.start}`, 'spelling',
        target.start, target.end, target.text, [matchInitialCase(target.text, fixed)],
        `Согласуйте сказуемое с подлежащим «${t0.text}» в числе и, если нужно, в роде.`
      );
    }
  }
  if (spec) verbIndex = compoundPredicate(tokens, verbIndex, spec.num, spec.gender);
  const verbTok = tokens[verbIndex];
  // «Мама и я пришли», «он и она работают», «Кто, если не ты, ...».
  const coordinated = ['и', 'да', 'или', 'либо'].includes(tokens[i - 1]?.lower) &&
    tokens[i - 2]?.parses.some(p => p.tag.CAse === 'nomn');
  if (spec && verbTok?.kind === 'word' && !coordinated) {
    const pVerb = verbTok.parses;
    const short = shortPredicate(pVerb);
    if (short.length && !short.some(p => p.tag.NMbr === spec.num &&
      (!spec.gender || !p.tag.GNdr || p.tag.GNdr === spec.gender))) {
      const genders = spec.num === 'plur' ? [undefined] : spec.gender ? [spec.gender] : ['masc', 'femn'];
      const variants = genders.flatMap(gender => {
        const forms = new Set(short.map(p => inflectSafe(p, [
          p.tag.POS!, spec.num, ...(gender ? [gender] : []),
          ...(p.tag.TEns ? [p.tag.TEns] : []),
        ])));
        const [form] = forms;
        return forms.size === 1 && form && form !== verbTok.lower ? [matchInitialCase(verbTok.text, form)] : [];
      });
      if (variants.length) pushIssue(
        `msc-local-syn-short-${verbTok.start}`, 'spelling',
        verbTok.start, verbTok.end, verbTok.text, variants,
        `Согласуйте краткую форму с местоимением «${t0.lower}» по числу и роду.`
      );
    }
    if (isPureIndicativeVerb(pVerb)) {
      // If the verb ends in -тся and there is a modal governor in this clause ("Могу ли я обучатся"),
      // it is a missing soft sign (-ться), NOT a person agreement error!
      const isModalGovernedTsya =
        verbTok.lower.endsWith('тся') &&
        tokens.slice(Math.max(0, i - 4), i).some((tk) => tokenIsModalGovernor(tk));
      if (!isModalGovernedTsya) {
        const verbParses = pVerb.filter((p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc');
        const agrees = verbParses.some((vp) => {
          if (vp.tag.NMbr !== spec.num) return false;
          if (vp.tag.TEns === 'past') {
            if (spec.num === 'sing' && spec.gender && vp.tag.GNdr && vp.tag.GNdr !== spec.gender) {
              return false;
            }
            return true;
          }
          return !vp.tag.PErs || vp.tag.PErs === spec.pers;
        });
        if (!agrees && verbParses.length > 0) {
          const vp = verbParses[0];
          const targetGrams: string[] = [];
          if (vp.tag.TEns === 'past') {
            targetGrams.push('past', spec.num);
            if (spec.num === 'sing' && spec.gender) {
              targetGrams.push(spec.gender);
            } else if (spec.num === 'sing') {
              targetGrams.push('masc');
            }
          } else {
            targetGrams.push(spec.pers, spec.num);
          }
          const fixedVerbRaw = inflectSafe(vp, targetGrams);
          if (fixedVerbRaw && fixedVerbRaw !== verbTok.lower) {
            const fixedVerb = matchInitialCase(verbTok.text, fixedVerbRaw);
            const replacements = [fixedVerb];
            // For "Я/Ты + plural past" also offer feminine form as 2nd option
            if (vp.tag.TEns === 'past' && (t0.lower === 'я' || t0.lower === 'ты')) {
              const femRaw = inflectSafe(vp, ['past', 'sing', 'femn']);
              if (femRaw && femRaw !== fixedVerbRaw) {
                replacements.push(matchInitialCase(verbTok.text, femRaw));
              }
            }
            pushIssue(
              `msc-local-syn-sv-${verbTok.start}`,
              'spelling',
              verbTok.start,
              verbTok.end,
              verbTok.text,
              replacements,
              `Согласуйте глагол с местоимением «${t0.lower}» по числу, лицу или роду.`
            );
          }
        }
      }
    }
  }

  return false;
}
