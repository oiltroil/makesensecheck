import type { MorphParse } from '../russianMorphAnalyzer';
import {
  anyPairAgrees,
  isPureGerund,
  isPureNoun,
  normalizeCase,
  PREP_ALLOWED_CASES,
  type PushSyntaxIssue,
  type SynToken,
} from './syntaxHelpers';

// =============================================================================
// 1. Paired phraseological expressions that NEVER take an internal comma (Розенталь § 13.4)
// =============================================================================
const PHRASEOLOGICAL_NO_COMMA_RE =
  /(?<![А-Яа-яЁё])(ни\s+(?:свет|рыба|жив(?:а|о|ы)?|пуха|слуху|конца|то|туда|взад|дать|с\s+того|шатко|себе|кола|ответа|два|много|за\s+что|богу|кожи|к\s+селу|холодно)|и\s+(?:так|туда|стар|смех|день|холод|нашим|в\s+хвост|в\s+огонь|в\s+пир))\s*,\s*((?:ни\s+(?:заря|мясо|м[ёе]ртв(?:а|о|ы)?|пера|духу|края|с[ёе]|сюда|впер[ёе]д|взять|с\s+сего|валко|людям|двора|привета|полтора|мало|про\s+что|ч[ёе]рту|рожи|к\s+городу|жарко)|и\s+(?:сяк|эдак|сюда|млад|грех|ночь|голод|вашим|в\s+гриву|в\s+воду|в\s+мир)))(?![А-Яа-яЁё])/gi;

const OTHER_PHRASE_NO_COMMA_RE =
  /(?<![А-Яа-яЁё])(как\s+ни\s+в\s+ч[ёе]м|во\s+что|от\s+мала|из\s+огня)\s*,\s*(не\s+бывало|бы\s+то\s+ни\s+стало|до\s+велика|да\s+в\s+полымя)(?![А-Яа-яЁё])/gi;

// Phraseological pairs that repeating-conjunction comma insertion MUST NEVER split
const PHRASE_PAIRS = new Set([
  'ни:свет|заря', 'ни:рыба|мясо', 'ни:жив|мёртв', 'ни:жив|мертв', 'ни:жива|мертва', 'ни:живы|мертвы',
  'ни:пуха|пера', 'ни:слуху|духу', 'ни:конца|края', 'ни:то|сё', 'ни:то|се',
  'ни:туда|сюда', 'ни:взад|вперёд', 'ни:взад|вперед', 'ни:дать|взять', 'ни:шатко|валко',
  'ни:себе|людям', 'ни:кола|двора', 'ни:ответа|привета', 'ни:два|полтора', 'ни:много|мало',
  'ни:холодно|жарко', 'ни:богу|чёрту', 'ни:богу|черту', 'ни:кожи|рожи',
  'и:так|сяк', 'и:так|эдак', 'и:туда|сюда', 'и:стар|млад', 'и:смех|грех',
  'и:день|ночь', 'и:днём|ночью', 'и:днем|ночью', 'и:холод|голод', 'и:нашим|вашим',
  'и:там|тут', 'и:тут|там', 'и:утром|вечером', 'и:зимой|летом',
]);

// Fixed «как» idioms that NEVER take a comma before «как»
const KAK_FIXED_IDIOM_RE =
  /(?<![А-Яа-яЁё])([А-Яа-яЁё]{2,})\s*,\s*(как\s+(?:две\s+капли|свои\s+пять\s+пальцев|белка\s+в\s+колесе|снег\s+на\s+голову|из\s+ведра|рукой\s+сняло|сквозь\s+землю|рыба\s+в\s+воде|кот\s+наплакал|на\s+иголках|по\s+маслу|в\s+воду\s+глядел|гром\s+среди\s+ясного\s+неба))(?![А-Яа-яЁё])/gi;

// Parenthetical commas around «, как раз,» (never parenthetical!)
const KAK_RAZ_EXTRA_COMMAS_RE =
  /(?<![А-Яа-яЁё])([А-Яа-яЁё]{2,})\s*,\s*(как\s+раз)\s*,\s*([а-яё]{2,})/gi;

// Indecomposable (цельные) expressions with relative words that NEVER take a preceding comma (Розенталь § 41.2)
const INDECOMPOSABLE_NO_COMMA_RE =
  /(?<![А-Яа-яЁё])([А-Яа-яЁё]{2,})\s*,\s*(где\s+(?:нужно|надо)\s+и\s+не\s+(?:нужно|надо)|кто\s+во\s+что\s+горазд|что\s+(?:есть|было)\s+(?:силы|сил|мочи|духу)|куда\s+ни\s+(?:шло|кинь)|куда\s+глаза\s+глядят|(?:как|где|куда|кому|чем|что|кто|с\s+кем)\s+попало|(?:кто|что|где|куда|когда|как|сколько|кому|чем|как(?:ой|ая|ое|ие))\s+угодно)(?![А-Яа-яЁё])/gi;

const VO_CHTO_BY_TO_NI_STALO_RE =
  /(?<![А-Яа-яЁё])([А-Яа-яЁё]{2,})\s*,\s*(во\s+что\s+бы\s+то\s+ни\s+стало)(?:\s*,)?(?![А-Яа-яЁё])/gi;

const EXISTENTIAL_INDEC_HEADS = new Set([
  'есть', 'нет', 'было', 'будет', 'найти', 'нашёл', 'нашел', 'нашла', 'нашли',
  'найдётся', 'найдется', 'осталось', 'остаётся', 'остается',
]);

const EXISTENTIAL_INTERROGATIVES = new Set([
  'что', 'чего', 'чему', 'чем', 'чём', 'кто', 'кого', 'кому', 'кем', 'ком',
  'где', 'куда', 'откуда', 'когда', 'как', 'зачем',
]);

const DETACHED_LINKING_VERBS = new Set([
  'быть', 'стать', 'оказаться', 'казаться', 'выглядеть', 'оставаться', 'являться', 'считаться',
]);

// Idiomatic / adverbialized gerunds that are NOT set off by commas
const GERUND_IDIOM_STOP = new Set([
  'молча', 'стоя', 'сидя', 'лёжа', 'лежа', 'шутя', 'нехотя', 'глядя', 'спеша',
  'сломя', 'спустя', 'покладая', 'смыкая', 'затаив', 'положа', 'скрепя',
  'несмотря', 'благодаря', 'включая', 'исключая', 'начиная', 'кончая',
  'играючи', 'припеваючи', 'крадучись', 'очертя', 'разинув',
  'говоря', 'выражаясь', 'судя', 'исходя', 'погодя',
]);

// Verbs whose «X как Y» argument means «в качестве» (NO comma before «как», Розенталь § 42.4)
const AS_VALENCY_VERBS = new Set([
  'рассматривать', 'рассмотреть', 'рассматриваться',
  'расценивать', 'расценить', 'расцениваться',
  'воспринимать', 'воспринять', 'восприниматься',
  'квалифицировать', 'позиционировать', 'трактовать',
  'использовать', 'использоваться', 'применять', 'применить', 'применяться',
]);

// Conjunctions before a gerund phrase (NEVER «а» — Розенталь § 20.6!)
const GERUND_CONJ_LEAD = new Set(['и', 'но', 'что', 'чтобы', 'если', 'когда', 'хотя', 'поскольку', 'пока']);
const INNER_JUNC_CONJ = new Set(['если', 'когда', 'хотя', 'пока']);
const NOM_PERSONAL_PRONOUNS = new Set(['я', 'ты', 'он', 'она', 'оно', 'мы', 'вы', 'они']);

// Subordinating conjunctions eligible for homogeneous subordinate clause rule (Розенталь § 35.3)
const HOMOG_SUBORD_CONJS = new Set([
  'что', 'чтобы', 'если', 'когда', 'как', 'где', 'куда', 'откуда', 'почему', 'поскольку', 'хотя',
]);

// Unambiguous sentence-initial time/place adverbs that can be shared across ССП clauses (Розенталь § 30.2)
const SHARED_TIME_PLACE_ADVS = new Set([
  'утром', 'вечером', 'ночью', 'днём', 'днем', 'зимой', 'летом', 'весной', 'осенью',
  'вчера', 'сегодня', 'завтра', 'вскоре', 'здесь', 'там', 'вдали', 'вокруг', 'снаружи', 'внутри',
]);

// Words at the start of the 2nd ССП clause that BREAK sharing of the sentence-initial adverbial
const BREAKS_SHARED_ADV = new Set([
  'потом', 'затем', 'поэтому', 'тогда', 'вдруг', 'уже', 'вскоре', 'наконец', 'снова', 'опять',
  'только', 'ещё', 'еще', 'также', 'тоже', 'сразу', 'теперь', 'сейчас', 'позже', 'позднее',
  'вечером', 'утром', 'ночью', 'днём', 'днем', 'завтра', 'сегодня', 'вчера', 'там', 'здесь', 'тут',
]);

// Clean 2-word / 3-word sentence-initial time/place PPs («В лесу», «За окном», «После дождя», «В этом году»)
const SHARED_PP_TWO = new Set([
  'в лесу', 'в саду', 'в доме', 'в комнате', 'в городе', 'в парке', 'в офисе', 'в зале', 'в небе',
  'на улице', 'на небе', 'на дворе', 'на берегу', 'на площади', 'на горизонте', 'на востоке', 'на западе',
  'за окном', 'за рекой', 'за домом', 'за горами',
  'после дождя', 'после работы', 'после ужина', 'после обеда', 'после грозы', 'после встречи', 'после заката',
  'к вечеру', 'к утру', 'к ночи', 'к обеду', 'к полудню', 'к осени', 'к зиме', 'к весне',
  'через час', 'через день', 'через неделю', 'через месяц', 'через минуту',
]);
const SHARED_PP_THREE = new Set([
  'в этом году', 'в прошлом году', 'в следующем году', 'в начале года', 'в конце дня', 'в конце недели',
  'на следующий день', 'в ту ночь', 'в тот день', 'в тот вечер',
]);

function cleanParses(parses: MorphParse[]): MorphParse[] {
  const nonAbbr = parses.filter((p) => !p.tag.stat.includes('Abbr'));
  return nonAbbr.length > 0 ? nonAbbr : parses;
}

function isPurePreposition(t: SynToken | undefined): boolean {
  if (!t || t.kind !== 'word') return false;
  if (PREP_ALLOWED_CASES[t.lower]) {
    if (t.lower.length === 1) return true;
    const ps = cleanParses(t.parses);
    return ps.some((p) => p.tag.POS === 'PREP') && !ps.some((p) => p.tag.POS === 'VERB');
  }
  return false;
}

function isIndicativeVerb(t: SynToken | undefined): boolean {
  if (!t || t.kind !== 'word') return false;
  const ps = cleanParses(t.parses);
  return ps.length > 0 && ps.some((p) => p.tag.POS === 'VERB' && p.tag.MOod === 'indc' && p.score >= 0.1);
}

function isClausePredicate(t: SynToken | undefined): boolean {
  if (!t || t.kind !== 'word') return false;
  const ps = cleanParses(t.parses);
  return ps.some(
    (p) =>
      p.score >= 0.1 &&
      ((p.tag.POS === 'VERB' && p.tag.MOod === 'indc') ||
        p.tag.POS === 'PRTS' ||
        p.tag.POS === 'ADJS' ||
        p.tag.POS === 'PRED')
  );
}

function isContentNoun(t: SynToken | undefined): boolean {
  if (!t || t.kind !== 'word' || t.lower.length < 2) return false;
  if (isPurePreposition(t)) return false;
  return cleanParses(t.parses).some((p) => p.tag.POS === 'NOUN');
}

function sharesPosAndCase(a: SynToken, b: SynToken): boolean {
  const pa = cleanParses(a.parses);
  const pb = cleanParses(b.parses);
  if (pa.length === 0 || pb.length === 0) return false;
  for (const x of pa) {
    for (const y of pb) {
      if (x.tag.POS !== y.tag.POS) continue;
      if (x.tag.POS === 'NOUN' || x.tag.POS === 'ADJF' || x.tag.POS === 'PRTF' || x.tag.POS === 'NPRO') {
        if (normalizeCase(x.tag.CAse) && normalizeCase(x.tag.CAse) === normalizeCase(y.tag.CAse)) return true;
      } else if (['VERB', 'INFN', 'ADVB', 'ADJS', 'PRTS', 'PREP'].includes(x.tag.POS ?? '')) {
        return true;
      }
    }
  }
  return false;
}

function pronounMatchesParticiple(pron: string, prtfParses: MorphParse[]): boolean {
  const nomPrtf = prtfParses.filter((p) => p.tag.POS === 'PRTF' && normalizeCase(p.tag.CAse) === 'nomn');
  if (nomPrtf.length === 0) return false;
  if (pron === 'мы' || pron === 'вы' || pron === 'они') return nomPrtf.some((p) => p.tag.NMbr === 'plur');
  if (pron === 'он') return nomPrtf.some((p) => p.tag.NMbr === 'sing' && p.tag.GNdr === 'masc');
  if (pron === 'она') return nomPrtf.some((p) => p.tag.NMbr === 'sing' && p.tag.GNdr === 'femn');
  if (pron === 'оно') return nomPrtf.some((p) => p.tag.NMbr === 'sing' && p.tag.GNdr === 'neut');
  if (pron === 'я' || pron === 'ты') {
    return nomPrtf.some((p) => p.tag.NMbr === 'sing' && (p.tag.GNdr === 'masc' || p.tag.GNdr === 'femn'));
  }
  return false;
}

/**
 * Whole-text regex pass for paired phraseological expressions without internal commas
 * and fixed «как» idioms (all comma removals stay manual-review in `isBatchFixable`).
 */
export function checkPhraseologicalAndIdiomCommas(text: string, pushIssue: PushSyntaxIssue): void {
  let m: RegExpExecArray | null;

  PHRASEOLOGICAL_NO_COMMA_RE.lastIndex = 0;
  while ((m = PHRASEOLOGICAL_NO_COMMA_RE.exec(text)) !== null) {
    const fixed = `${m[1]} ${m[2]}`;
    pushIssue(
      `msc-local-syn-phrase-nocomma-${m.index}`,
      'punctuation',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      'Внутри цельного фразеологического выражения запятая не ставится.'
    );
  }

  OTHER_PHRASE_NO_COMMA_RE.lastIndex = 0;
  while ((m = OTHER_PHRASE_NO_COMMA_RE.exec(text)) !== null) {
    const fixed = `${m[1]} ${m[2]}`;
    pushIssue(
      `msc-local-syn-phrase-nocomma-${m.index}`,
      'punctuation',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      'Внутри устойчивого фразеологического оборота запятая не ставится.'
    );
  }

  KAK_FIXED_IDIOM_RE.lastIndex = 0;
  while ((m = KAK_FIXED_IDIOM_RE.exec(text)) !== null) {
    const fixed = `${m[1]} ${m[2]}`;
    pushIssue(
      `msc-local-syn-kak-idiom-${m.index}`,
      'punctuation',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      'Перед устойчивым фразеологическим сравнением с «как» запятая не ставится.'
    );
  }

  KAK_RAZ_EXTRA_COMMAS_RE.lastIndex = 0;
  while ((m = KAK_RAZ_EXTRA_COMMAS_RE.exec(text)) !== null) {
    const fixed = `${m[1]} ${m[2]} ${m[3]}`;
    pushIssue(
      `msc-local-syn-kak-raz-${m.index}`,
      'punctuation',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      'Выражение «как раз» не является вводным и не выделяется запятыми.'
    );
  }

  INDECOMPOSABLE_NO_COMMA_RE.lastIndex = 0;
  while ((m = INDECOMPOSABLE_NO_COMMA_RE.exec(text)) !== null) {
    const fixed = `${m[1]} ${m[2]}`;
    pushIssue(
      `msc-local-syn-indec-nocomma-${m.index}`,
      'punctuation',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      'Цельное по смыслу сочетание запятой не отделяется.'
    );
  }

  VO_CHTO_BY_TO_NI_STALO_RE.lastIndex = 0;
  while ((m = VO_CHTO_BY_TO_NI_STALO_RE.exec(text)) !== null) {
    const fixed = `${m[1]} ${m[2]}`;
    pushIssue(
      `msc-local-syn-indec-nocomma-${m.index}`,
      'punctuation',
      m.index,
      m.index + m[0].length,
      m[0],
      [fixed],
      'Устойчивое выражение «во что бы то ни стало» запятыми не выделяется.'
    );
  }
}

/**
 * Per-token systemic complex punctuation rules:
 *  - P2: Repeating conjunctions («ни ... ни», «то ... то», «либо ... либо», «или ... или», «не то ... не то», guarded «и ... и»)
 *  - P3: Gerund phrases after conjunctions («что, проверив документы, ...», «и, взяв сумку, ...», never after «а»)
 *  - P4: Missing comma at conjunction junction when NO «то / так / но» follows («что, если ..., ...»)
 *  - P5: Detached participial modifier of a personal pronoun («Уставший после дороги, он...», «Он, уставший после дороги, уснул»)
 *  - P6: Unambiguous «как» = «в качестве» after valency verbs («рассматривать X как Y»)
 */
export function checkComplexPunctuation(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const t0 = tokens[i];
  if (t0.kind !== 'word') return;

  checkRepeatingConjunctions(tokens, i, text, pushIssue);
  checkGerundAfterConjunction(tokens, i, text, pushIssue);
  checkConjunctionJunctionAddComma(tokens, i, text, pushIssue);
  checkPronounParticiplePunctuation(tokens, i, text, pushIssue);
  checkKakAsValency(tokens, i, text, pushIssue);
  checkHomogeneousSubordinates(tokens, i, text, pushIssue);
  checkSharedAdverbialSSP(tokens, i, text, pushIssue);
  checkExistentialIndecomposable(tokens, i, text, pushIssue);
  checkDetachedParticipleToNoun(tokens, i, text, pushIssue);
}

// =============================================================================
// P2: Repeating coordinating conjunctions (Розенталь § 13.1)
// =============================================================================
function checkRepeatingConjunctions(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const t0 = tokens[i];
  const w0 = t0.lower;

  // Determine repeating conjunction type & length (1 or 2 tokens)
  let conjKind: 'ни' | 'то' | 'то ли' | 'либо' | 'или' | 'не то' | 'и' | null = null;
  let c1End = i;

  if (w0 === 'ни' || w0 === 'либо' || w0 === 'или' || w0 === 'и') {
    conjKind = w0;
  } else if (w0 === 'то') {
    if (tokens[i + 1]?.kind === 'word' && tokens[i + 1].lower === 'ли') {
      conjKind = 'то ли';
      c1End = i + 1;
    } else {
      conjKind = 'то';
    }
  } else if (w0 === 'не' && tokens[i + 1]?.kind === 'word' && tokens[i + 1].lower === 'то') {
    conjKind = 'не то';
    c1End = i + 1;
  }
  if (!conjKind) return;

  const prev = tokens[i - 1];
  const afterC1 = tokens[c1End + 1];
  if (!afterC1 || afterC1.kind !== 'word') return;

  // Strict guards for «то» (never demonstrative «то письмо», «за то», «то же», «то есть», «если ..., то»)
  if (conjKind === 'то') {
    if (prev?.kind === 'word' && (isPurePreposition(prev) || prev.lower === 'не' || prev.lower === 'а')) return;
    if (prev?.kind === 'punct' && prev.text === ',') return; // likely «..., то» correlative
    if (['же', 'есть', 'и', 'самое', 'ли', 'что', 'как'].includes(afterC1.lower)) return;
    if (
      !isIndicativeVerb(afterC1) &&
      cleanParses(afterC1.parses).some(
        (p) => (p.tag.POS === 'NOUN' || p.tag.POS === 'ADJF') && p.tag.GNdr === 'neut' && p.tag.NMbr === 'sing'
      )
    ) {
      return;
    }
  }

  // Strict guard for «ни»: skip «во что бы то ни стало», «как ни крути», «ни с того ни с сего»
  if (conjKind === 'ни') {
    if (prev?.kind === 'word' && (prev.lower === 'то' || prev.lower === 'как' || prev.lower === 'что' || prev.lower === 'кто' || prev.lower === 'где' || prev.lower === 'куда')) {
      return;
    }
  }

  // Strict guard for «и» / «или»: do NOT treat binary «A и B» followed by «и C» as «и B, и C»
  // (e.g. «взял хлеб и сыр и пошёл домой» — first «и» connects «хлеб» and «сыр»!)
  // Ignore verbs with rare noun homographs like «были» (быть / быль) before a noun conjunct.
  if (conjKind === 'и' || conjKind === 'или') {
    const prevIsVerbBeforeNoun = isIndicativeVerb(prev) && !isIndicativeVerb(afterC1);
    if (prev?.kind === 'word' && !prevIsVerbBeforeNoun && sharesPosAndCase(prev, afterC1)) return;
  }

  // Scan 1..4 words forward to locate the matching second conjunction (WITHOUT an intervening comma!)
  const maxSpan = conjKind === 'и' ? 3 : 5;
  let c2Start = -1;
  for (let k = c1End + 2; k <= Math.min(tokens.length - 2, c1End + 1 + maxSpan); k++) {
    const tk = tokens[k];
    if (tk.kind !== 'word') break; // punctuation already present or sentence end!
    if (conjKind === 'то ли') {
      if (tk.lower === 'то' && tokens[k + 1]?.kind === 'word' && tokens[k + 1].lower === 'ли') {
        c2Start = k;
        break;
      }
    } else if (conjKind === 'не то') {
      if (tk.lower === 'не' && tokens[k + 1]?.kind === 'word' && tokens[k + 1].lower === 'то') {
        c2Start = k;
        break;
      }
    } else if (tk.lower === conjKind) {
      c2Start = k;
      break;
    }
    // Stop on unrelated clause splitters
    if (['что', 'чтобы', 'если', 'когда', 'хотя', 'но', 'а', 'зато', 'потому'].includes(tk.lower)) break;
  }
  if (c2Start < 0) return;

  const c2End = conjKind === 'то ли' || conjKind === 'не то' ? c2Start + 1 : c2Start;
  const afterC2 = tokens[c2End + 1];
  if (!afterC2 || afterC2.kind !== 'word') return;

  // Guard second «то» against demonstrative «то»
  if (conjKind === 'то') {
    if (['же', 'есть', 'ли', 'что', 'как', 'самое'].includes(afterC2.lower)) return;
    if (
      !isIndicativeVerb(afterC2) &&
      cleanParses(afterC2.parses).some(
        (p) => (p.tag.POS === 'NOUN' || p.tag.POS === 'ADJF') && p.tag.GNdr === 'neut' && p.tag.NMbr === 'sing'
      )
    ) {
      return;
    }
  }

  // Never insert comma into phraseological pairs («ни свет ни заря», «и так и сяк», etc.)
  const span1Len = c2Start - (c1End + 1);
  if (span1Len === 1 && (conjKind === 'ни' || conjKind === 'и')) {
    if (PHRASE_PAIRS.has(`${conjKind}:${afterC1.lower}|${afterC2.lower}`)) return;
  }
  if (
    conjKind === 'ни' &&
    afterC1.lower === 'с' &&
    tokens[c1End + 2]?.lower === 'того' &&
    afterC2.lower === 'с' &&
    tokens[c2End + 2]?.lower === 'сего'
  ) {
    return;
  }
  if (
    conjKind === 'ни' &&
    afterC1.lower === 'за' &&
    tokens[c1End + 2]?.lower === 'что' &&
    afterC2.lower === 'про' &&
    tokens[c2End + 2]?.lower === 'что'
  ) {
    return;
  }
  if (
    conjKind === 'ни' &&
    afterC1.lower === 'к' &&
    tokens[c1End + 2]?.lower === 'селу' &&
    afterC2.lower === 'к' &&
    tokens[c2End + 2]?.lower === 'городу'
  ) {
    return;
  }
  if (
    conjKind === 'и' &&
    afterC1.lower === 'в' &&
    afterC2.lower === 'в' &&
    ((tokens[c1End + 2]?.lower === 'хвост' && tokens[c2End + 2]?.lower === 'гриву') ||
      (tokens[c1End + 2]?.lower === 'огонь' && tokens[c2End + 2]?.lower === 'воду') ||
      (tokens[c1End + 2]?.lower === 'пир' && tokens[c2End + 2]?.lower === 'мир'))
  ) {
    return;
  }

  // Require morphological parallelism between the first and second conjunct heads!
  const parallel =
    sharesPosAndCase(afterC1, afterC2) ||
    // «ни нового плана ни старого отчёта» or «ни в городе ни на даче» (PP || PP)
    (isPurePreposition(afterC1) && isPurePreposition(afterC2)) ||
    // «ни один человек ни одна компания» / «то шёл дождь то светило солнце»
    (isIndicativeVerb(afterC1) && isIndicativeVerb(afterC2)) ||
    // «не то дым не то густой туман» (NOUN || ADJF+NOUN)
    (isContentNoun(afterC1) &&
      cleanParses(afterC2.parses).some((p) => p.tag.POS === 'ADJF') &&
      tokens[c2End + 2]?.kind === 'word' &&
      sharesPosAndCase(afterC1, tokens[c2End + 2])) ||
    (cleanParses(afterC1.parses).some((p) => p.tag.POS === 'ADJF') &&
      tokens[c1End + 2]?.kind === 'word' &&
      isContentNoun(afterC2) &&
      sharesPosAndCase(tokens[c1End + 2], afterC2));

  if (!parallel) return;

  // Extra strictness for «и ... и»:
  // 1) Disallow finite verbs inside either conjunct (avoid clause coordination ambiguity).
  // 2) Two bare single words («и X и Y» with no modifiers and no 3rd «и») often form
  //    close semantic unity (Розенталь § 13.4: «и отец и мать», «и день и ночь») —
  //    require either an expanded conjunct (modifier/PP) or a 3rd repeating «и»!
  if (conjKind === 'и') {
    const hasVerbInSpan = tokens.slice(c1End + 1, c2Start).some((tk) => isIndicativeVerb(tk));
    if (hasVerbInSpan || isIndicativeVerb(afterC2)) return;
    const isExpanded1 = span1Len >= 2;
    const hasThirdI = tokens
      .slice(c2End + 2, Math.min(tokens.length, c2End + 6))
      .some((tk) => tk.kind === 'word' && tk.lower === 'и');
    const isExpanded2 =
      tokens[c2End + 2]?.kind === 'word' &&
      !isIndicativeVerb(tokens[c2End + 2]) &&
      (cleanParses(afterC2.parses).some((p) => p.tag.POS === 'ADJF') || isPurePreposition(afterC2));
    if (!isExpanded1 && !isExpanded2 && !hasThirdI) return;
  }

  const leftTok = tokens[c2Start - 1];
  const conjStartTok = tokens[c2Start];
  const conjEndTok = tokens[c2End];
  if (leftTok.kind !== 'word') return;

  pushIssue(
    `msc-local-syn-repeat-conj-${leftTok.start}`,
    'punctuation',
    leftTok.start,
    conjEndTok.end,
    text.slice(leftTok.start, conjEndTok.end),
    [`${leftTok.text}, ${text.slice(conjStartTok.start, conjEndTok.end)}`],
    `При повторяющемся союзе «${conjKind} … ${conjKind}» между однородными членами ставится запятая.`
  );
}

// =============================================================================
// P3: Gerund phrase immediately after a conjunction (Розенталь § 20.6)
// =============================================================================
function checkGerundAfterConjunction(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const t0 = tokens[i];
  if (!GERUND_CONJ_LEAD.has(t0.lower)) return;

  const t1 = tokens[i + 1];
  const t2 = tokens[i + 2];
  if (!t1 || t1.kind !== 'word') return;

  const hasNeg = t1.lower === 'не' && t2?.kind === 'word';
  const grndIdx = hasNeg ? i + 2 : i + 1;
  const grndTok = tokens[grndIdx];
  const depTok = tokens[grndIdx + 1];

  if (!grndTok || grndTok.kind !== 'word' || !depTok || depTok.kind !== 'word') return;
  if (GERUND_IDIOM_STOP.has(grndTok.lower) || !isPureGerund(grndTok.parses)) return;

  // Critical guard for «и»: if «и» coordinates two homogeneous gerunds
  // («Прочитав письмо и проверив цифры, он подписал акт»), NEVER put a comma after «и»!
  if (t0.lower === 'и') {
    for (let k = i - 1; k >= Math.max(0, i - 8); k--) {
      const tk = tokens[k];
      if (tk.kind === 'punct' && /^[.!?;:\n]$/.test(tk.text)) break;
      if (tk.kind === 'word') {
        if (isIndicativeVerb(tk)) break;
        if (isPureGerund(tk.parses) && !GERUND_IDIOM_STOP.has(tk.lower)) return;
      }
    }
  }

  // Verify `depTok` is a valid dependent start (not a finite verb or conjunction)
  const depPs = cleanParses(depTok.parses);
  if (isIndicativeVerb(depTok)) return;
  if (!depPs.some((p) => ['NOUN', 'NPRO', 'PREP', 'ADJF', 'ADVB', 'NUMR', 'PRCL'].includes(p.tag.POS ?? ''))) {
    return;
  }

  // Walk right up to 6 tokens after `grndIdx` to find either:
  //  Case A: existing closing comma followed by main clause continuation
  //  Case B: missing closing comma right before finite indicative verb (or nominative pronoun + verb)
  for (let k = grndIdx + 2; k <= Math.min(tokens.length - 1, grndIdx + 7); k++) {
    const tk = tokens[k];
    if (tk.kind === 'punct') {
      if (tk.text === ',' && tokens[k + 1]?.kind === 'word') {
        // Case A: Closing comma ALREADY present! Only opening comma after conjunction is missing.
        pushIssue(
          `msc-local-syn-grnd-conj-${t0.start}`,
          'punctuation',
          t0.start,
          grndTok.end,
          text.slice(t0.start, grndTok.end),
          [`${t0.text}, ${text.slice(t1.start, grndTok.end)}`],
          `Деепричастный оборот после союза «${t0.lower}» выделяется запятыми с обеих сторон.`
        );
      }
      return;
    }

    // Never split right after a preposition or conjunction
    const prevW = tokens[k - 1];
    if (prevW.kind !== 'word' || isPurePreposition(prevW) || ['и', 'а', 'но', 'или', 'что', 'чтобы', 'если', 'когда'].includes(prevW.lower)) {
      continue;
    }

    // Case B: Finite indicative verb (or «не» / adverb + finite verb, or nomn pronoun + finite verb)
    const isMainVerbBoundary =
      isIndicativeVerb(tk) ||
      (tk.lower === 'не' && isIndicativeVerb(tokens[k + 1])) ||
      (cleanParses(tk.parses).some((p) => p.tag.POS === 'ADVB') &&
        !isContentNoun(tk) &&
        isIndicativeVerb(tokens[k + 1])) ||
      (NOM_PERSONAL_PRONOUNS.has(tk.lower) &&
        (isIndicativeVerb(tokens[k + 1]) || (tokens[k + 1]?.lower === 'не' && isIndicativeVerb(tokens[k + 2]))));

    if (isMainVerbBoundary) {
      const phraseEnd = prevW;
      pushIssue(
        `msc-local-syn-grnd-conj-${t0.start}`,
        'punctuation',
        t0.start,
        phraseEnd.end,
        text.slice(t0.start, phraseEnd.end),
        [`${t0.text}, ${text.slice(t1.start, phraseEnd.end)},`],
        `Деепричастный оборот после союза «${t0.lower}» выделяется запятыми с обеих сторон.`
      );
      return;
    }
  }
}

// =============================================================================
// P4: Missing comma at conjunction junction when NO «то / так / но» follows (Розенталь § 36.3)
// =============================================================================
function checkConjunctionJunctionAddComma(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const c1 = tokens[i];
  const c2 = tokens[i + 1];
  if (!c2 || c2.kind !== 'word') return;

  // Match outer conjunction `c1`
  const prev = tokens[i - 1];
  const isSubordC1 =
    (c1.lower === 'что' && prev && ((prev.kind === 'punct' && prev.text === ',') || prev.lower === 'потому')) ||
    (c1.lower === 'как' && prev?.kind === 'word' && prev.lower === 'так' && tokens[i - 2]?.text === ',');
  const isCoordAndC1 =
    c1.lower === 'и' &&
    prev?.kind === 'punct' &&
    prev.text === ',' &&
    tokens.slice(Math.max(0, i - 10), i - 1).some((tk) => isIndicativeVerb(tk));

  if (!isSubordC1 && !isCoordAndC1) return;

  // Match inner conjunction `c2` (single word or «как только»)
  let innerStart = i + 2;
  if (INNER_JUNC_CONJ.has(c2.lower)) {
    innerStart = i + 2;
  } else if (c2.lower === 'как' && tokens[i + 2]?.kind === 'word' && tokens[i + 2].lower === 'только') {
    innerStart = i + 3;
  } else {
    return;
  }

  // Scan inner subordinate clause: must contain a predicate (verbal or nominal «NOUN.nomn + ADJF.nomn»)
  // and close with «,» within 2..12 words
  let seenInnerPred = false;
  let seenNomNoun = false;
  let closeCommaIdx = -1;
  for (let k = innerStart; k < Math.min(tokens.length - 1, innerStart + 13); k++) {
    const tk = tokens[k];
    if (tk.kind === 'punct') {
      if (tk.text === ',') {
        closeCommaIdx = k;
      }
      break;
    }
    if (isClausePredicate(tk)) {
      seenInnerPred = true;
    } else if (
      seenNomNoun &&
      cleanParses(tk.parses).some((p) => p.tag.POS === 'ADJF' && normalizeCase(p.tag.CAse) === 'nomn')
    ) {
      seenInnerPred = true;
    }
    if (isContentNoun(tk) && cleanParses(tk.parses).some((p) => normalizeCase(p.tag.CAse) === 'nomn')) {
      seenNomNoun = true;
    }
  }
  if (!seenInnerPred || closeCommaIdx < 0) return;

  const afterClose = tokens[closeCommaIdx + 1];
  if (!afterClose || afterClose.kind !== 'word') return;

  // If «то / так / но / тем / тогда» follows, NO comma is placed at the junction!
  if (['то', 'так', 'но', 'тем', 'тогда', 'а'].includes(afterClose.lower)) return;

  // Confirm outer clause continues with its own predicate after the closing comma
  let seenOuterPred = false;
  for (let k = closeCommaIdx + 1; k < Math.min(tokens.length, closeCommaIdx + 12); k++) {
    const tk = tokens[k];
    if (tk.kind === 'punct' && /^[.!?;:\n]$/.test(tk.text)) break;
    if (isClausePredicate(tk) || (tk.kind === 'word' && cleanParses(tk.parses).some((p) => p.tag.POS === 'INFN'))) {
      seenOuterPred = true;
      break;
    }
  }
  if (!seenOuterPred) return;

  pushIssue(
    `msc-local-syn-junc-add-${c1.start}`,
    'punctuation',
    c1.start,
    c2.end,
    text.slice(c1.start, c2.end),
    [`${c1.text}, ${c2.text}`],
    `На стыке союзов «${c1.lower} ${c2.lower}» ставится запятая, так как дальше нет второй части «то / так / но».`
  );
}

// =============================================================================
// P5: Detached participial modifier referring to a personal pronoun (Розенталь § 18.2)
// =============================================================================
function checkPronounParticiplePunctuation(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const t0 = tokens[i];

  // Pattern 5A: Sentence-initial «<PRTF> [0..4 deps] <Pronoun:nomn> <Verb:indc>»
  // («Уставший после дороги он сразу уснул» -> «Уставший после дороги, он сразу уснул»)
  const atSentenceStart =
    i === 0 || (tokens[i - 1]?.kind === 'punct' && /^[.!?\n]$/.test(tokens[i - 1].text));
  const t0Prtf = cleanParses(t0.parses).filter((p) => p.tag.POS === 'PRTF');
  if (atSentenceStart && t0Prtf.length > 0 && cleanParses(t0.parses).every((p) => p.tag.POS === 'PRTF' || p.tag.POS === 'ADJF')) {
    for (let k = i + 1; k <= Math.min(tokens.length - 2, i + 5); k++) {
      const tk = tokens[k];
      if (tk.kind !== 'word') break;
      if (isIndicativeVerb(tk)) break;
      // If a noun agrees with `t0` before the pronoun («Высушенные листья он собрал»), `t0` modifies that noun, NOT the pronoun!
      if (isContentNoun(tk) && anyPairAgrees(t0Prtf, cleanParses(tk.parses))) break;

      if (NOM_PERSONAL_PRONOUNS.has(tk.lower) && pronounMatchesParticiple(tk.lower, t0Prtf)) {
        const prevW = tokens[k - 1];
        if (prevW.kind !== 'word' || isPurePreposition(prevW)) break;
        // Require a finite indicative verb (or adverb/particle + verb) right after the pronoun
        const next1 = tokens[k + 1];
        const next2 = tokens[k + 2];
        const hasFollowingVerb =
          isIndicativeVerb(next1) ||
          (next1?.kind === 'word' &&
            cleanParses(next1.parses).some((p) => p.tag.POS === 'ADVB' || p.tag.POS === 'PRCL') &&
            isIndicativeVerb(next2));
        if (hasFollowingVerb) {
          pushIssue(
            `msc-local-syn-pron-prtf-${prevW.start}`,
            'punctuation',
            prevW.start,
            tk.end,
            text.slice(prevW.start, tk.end),
            [`${prevW.text}, ${tk.text}`],
            'Определение, относящееся к личному местоимению, всегда обособляется запятой.'
          );
        }
        break;
      }
    }
    return;
  }

  // Pattern 5B: Post-pronoun «<Pronoun:nomn>[,] <PRTF> [1..4 deps][,] <Verb:indc>»
  // («Он уставший после дороги сразу уснул» -> «Он, уставший после дороги, сразу уснул»)
  if (!NOM_PERSONAL_PRONOUNS.has(t0.lower)) return;
  const hasOpenComma = tokens[i + 1]?.kind === 'punct' && tokens[i + 1].text === ',';
  const prtfIdx = hasOpenComma ? i + 2 : i + 1;
  const prtfTok = tokens[prtfIdx];
  if (!prtfTok || prtfTok.kind !== 'word') return;

  const prtfPs = cleanParses(prtfTok.parses);
  if (!prtfPs.some((p) => p.tag.POS === 'PRTF') || !prtfPs.every((p) => p.tag.POS === 'PRTF' || p.tag.POS === 'ADJF')) {
    return;
  }
  if (!pronounMatchesParticiple(t0.lower, prtfPs)) return;

  // Require at least 1 dependent word after `prtfTok` and an explicit finite indicative verb after the phrase
  const depStart = tokens[prtfIdx + 1];
  if (!depStart || depStart.kind !== 'word' || isIndicativeVerb(depStart)) return;

  for (let k = prtfIdx + 2; k <= Math.min(tokens.length - 1, prtfIdx + 6); k++) {
    const tk = tokens[k];
    if (tk.kind === 'punct') {
      if (tk.text === ',' && !hasOpenComma) {
        // Closing comma exists, only opening comma after pronoun is missing!
        const afterComma = tokens[k + 1];
        const hasVerb =
          isIndicativeVerb(afterComma) ||
          (afterComma?.kind === 'word' && isIndicativeVerb(tokens[k + 2]));
        if (hasVerb) {
          pushIssue(
            `msc-local-syn-pron-prtf-${t0.start}`,
            'punctuation',
            t0.start,
            prtfTok.end,
            text.slice(t0.start, prtfTok.end),
            [`${t0.text}, ${prtfTok.text}`],
            'Причастный оборот, относящийся к личному местоимению, выделяется запятыми с обеих сторон.'
          );
        }
      }
      return;
    }

    const prevW = tokens[k - 1];
    if (prevW.kind !== 'word' || isPurePreposition(prevW)) continue;

    // Look for main clause finite verb (or adverb/«не» + finite verb)
    const isMainVerb =
      isIndicativeVerb(tk) ||
      (tk.lower === 'не' && isIndicativeVerb(tokens[k + 1])) ||
      (cleanParses(tk.parses).some((p) => p.tag.POS === 'ADVB') &&
        !cleanParses(tk.parses).some((p) => p.tag.POS === 'NOUN' || p.tag.POS === 'ADJF') &&
        isIndicativeVerb(tokens[k + 1]) &&
        k >= prtfIdx + 2);

    if (isMainVerb) {
      if (hasOpenComma) {
        // Opening comma already exists, closing comma before verb is missing
        pushIssue(
          `msc-local-syn-pron-prtf-${prevW.start}`,
          'punctuation',
          prevW.start,
          tk.end,
          text.slice(prevW.start, tk.end),
          [`${prevW.text}, ${tk.text}`],
          'Закройте запятой причастный оборот, относящийся к личному местоимению.'
        );
      } else {
        // Neither comma exists
        pushIssue(
          `msc-local-syn-pron-prtf-${t0.start}`,
          'punctuation',
          t0.start,
          prevW.end,
          text.slice(t0.start, prevW.end),
          [`${t0.text}, ${text.slice(prtfTok.start, prevW.end)},`],
          'Причастный оборот, относящийся к личному местоимению, выделяется запятыми с обеих сторон.'
        );
      }
      return;
    }
  }
}

// =============================================================================
// P6: Unambiguous «как» = «в качестве» after valency verbs (Розенталь § 42.4)
// =============================================================================
function checkKakAsValency(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const t0 = tokens[i];
  const comma = tokens[i + 1];
  const kak = tokens[i + 2];
  const afterKak = tokens[i + 3];
  if (
    !comma ||
    comma.kind !== 'punct' ||
    comma.text !== ',' ||
    !kak ||
    kak.kind !== 'word' ||
    kak.lower !== 'как' ||
    !afterKak ||
    afterKak.kind !== 'word'
  ) {
    return;
  }

  // Guard: «как» must introduce a nominal phrase, NOT a verb clause («как вы и просили»)
  // and NOT a paired comparison («так же ..., как», «такой же ..., как»)
  if (['и', 'бы', 'будто', 'словно', 'только', 'правило', 'минимум', 'максимум', 'раз', 'обычно', 'всегда'].includes(afterKak.lower)) {
    return;
  }
  const afterPs = cleanParses(afterKak.parses);
  const startsNominal =
    isPureNoun(afterPs) ||
    afterPs.some((p) => p.tag.POS === 'ADJF' || p.tag.POS === 'PRTF' || p.tag.POS === 'NOUN');
  if (!startsNominal) return;

  // Ensure NO finite verb/predicate appears inside the «как» phrase
  for (let k = i + 3; k < Math.min(tokens.length, i + 10); k++) {
    const tk = tokens[k];
    if (tk.kind === 'punct') break;
    if (['и', 'но', 'а', 'что', 'чтобы', 'если', 'когда', 'хотя', 'который', 'которая', 'которое', 'которые'].includes(tk.lower)) {
      break;
    }
    if (isClausePredicate(tk)) return;
  }

  // Look back 1..5 words in the same clause for a valency verb («рассматривать», «расценивать», «воспринимать», «использовать», ...)
  let foundValencyVerb = false;
  for (let k = i; k >= Math.max(0, i - 5); k--) {
    const tk = tokens[k];
    if (tk.kind === 'punct') break;
    if (['так', 'такой', 'такая', 'такое', 'такие', 'столь', 'настолько'].includes(tk.lower)) return;
    if (
      cleanParses(tk.parses).some(
        (p) =>
          ['VERB', 'INFN', 'PRTF', 'PRTS', 'GRND'].includes(p.tag.POS ?? '') &&
          AS_VALENCY_VERBS.has(p.normalize().word)
      )
    ) {
      foundValencyVerb = true;
      break;
    }
  }
  if (!foundValencyVerb) return;

  pushIssue(
    `msc-local-syn-kak-valency-${comma.start}`,
    'punctuation',
    t0.start,
    kak.end,
    text.slice(t0.start, kak.end),
    [`${t0.text} ${kak.text}`],
    'Оборот с «как» в значении «в качестве» при этом глаголе запятой не выделяется.'
  );
}

// =============================================================================
// P7: Homogeneous subordinate clauses joined by single «и / или» (Розенталь § 35.3)
// =============================================================================
function checkHomogeneousSubordinates(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const sub1 = tokens[i];
  if (!HOMOG_SUBORD_CONJS.has(sub1.lower)) return;

  // Must start a subordinate clause (at sentence start or right after «,»)
  const beforeSub1 = tokens[i - 1];
  const startsSub =
    i === 0 ||
    (beforeSub1?.kind === 'punct' && /^[,.\n!?]$/.test(beforeSub1.text));
  if (!startsSub) return;

  // Protect repeating conjunctions («и что ..., и что ...» DOES need a comma!)
  if (beforeSub1?.kind === 'punct' && beforeSub1.text === ',' && tokens[i - 2]?.lower === 'и') return;
  if (tokens[i - 1]?.lower === 'и' || tokens[i - 1]?.lower === 'или') return;

  // Scan clause 1 (no inner commas allowed, must contain a predicate, must end with «, и/или <SAME SUB>»)
  let seenPred1 = false;
  let commaIdx = -1;
  for (let k = i + 1; k < Math.min(tokens.length - 3, i + 14); k++) {
    const tk = tokens[k];
    if (tk.kind === 'punct') {
      if (tk.text === ',') commaIdx = k;
      break;
    }
    if (isClausePredicate(tk) || cleanParses(tk.parses).some((p) => p.tag.POS === 'INFN')) {
      seenPred1 = true;
    }
  }
  if (!seenPred1 || commaIdx < 0) return;

  const coord = tokens[commaIdx + 1];
  const sub2 = tokens[commaIdx + 2];
  if (!coord || coord.kind !== 'word' || (coord.lower !== 'и' && coord.lower !== 'или')) return;
  if (!sub2 || sub2.kind !== 'word' || sub2.lower !== sub1.lower) return;

  // Confirm clause 2 has a predicate and is NOT followed by a 3rd repeated «, и»
  let seenPred2 = false;
  for (let k = commaIdx + 3; k < Math.min(tokens.length, commaIdx + 15); k++) {
    const tk = tokens[k];
    if (tk.kind === 'punct') {
      if (tk.text === ',' && tokens[k + 1]?.lower === coord.lower) return;
      break;
    }
    if (isClausePredicate(tk) || cleanParses(tk.parses).some((p) => p.tag.POS === 'INFN')) {
      seenPred2 = true;
    }
  }
  if (!seenPred2) return;

  const prevTok = tokens[commaIdx - 1];
  if (!prevTok || prevTok.kind !== 'word') return;

  pushIssue(
    `msc-local-syn-homog-sub-${commaIdx}`,
    'punctuation',
    prevTok.start,
    sub2.end,
    text.slice(prevTok.start, sub2.end),
    [`${prevTok.text} ${coord.text} ${sub2.text}`],
    `Между однородными придаточными с одиночным союзом «${coord.lower}» запятая не ставится.`
  );
}

// =============================================================================
// P8: Compound sentence (ССП) with a shared sentence-initial time/place adverbial (Розенталь § 30.2)
// =============================================================================
function checkSharedAdverbialSSP(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const atSentenceStart =
    i === 0 || (tokens[i - 1]?.kind === 'punct' && /^[.!?\n]$/.test(tokens[i - 1].text));
  if (!atSentenceStart) return;

  // Match unambiguous sentence-initial time/place adverbial (1, 2, or 3 words) WITHOUT a comma after it
  let advEnd = -1;
  const w0 = tokens[i].lower;
  const w1 = tokens[i + 1]?.kind === 'word' ? tokens[i + 1].lower : '';
  const w2 = tokens[i + 2]?.kind === 'word' ? tokens[i + 2].lower : '';

  if (w1 && w2 && SHARED_PP_THREE.has(`${w0} ${w1} ${w2}`)) {
    advEnd = i + 2;
  } else if (w1 && SHARED_PP_TWO.has(`${w0} ${w1}`)) {
    advEnd = i + 1;
  } else if (SHARED_TIME_PLACE_ADVS.has(w0)) {
    advEnd = i;
  }
  if (advEnd < 0) return;

  // Must NOT be followed by a comma (detached/parenthetical) or subordinating conjunction
  const afterAdv = tokens[advEnd + 1];
  if (!afterAdv || afterAdv.kind !== 'word') return;
  if (HOMOG_SUBORD_CONJS.has(afterAdv.lower) || afterAdv.lower === 'и' || afterAdv.lower === 'а' || afterAdv.lower === 'но') {
    return;
  }

  // Scan Clause 1 up to «, и»: must contain a finite indicative verb, NO inner commas, NO subordinators
  let seenVerb1 = false;
  let commaIdx = -1;
  for (let k = advEnd + 1; k < Math.min(tokens.length - 3, advEnd + 10); k++) {
    const tk = tokens[k];
    if (tk.kind === 'punct') {
      if (tk.text === ',') commaIdx = k;
      break;
    }
    if (HOMOG_SUBORD_CONJS.has(tk.lower) || tk.lower === 'но' || tk.lower === 'а' || tk.lower === 'и') return;
    if (isIndicativeVerb(tk)) seenVerb1 = true;
  }
  if (!seenVerb1 || commaIdx < 0) return;

  const conj = tokens[commaIdx + 1];
  const c2Start = tokens[commaIdx + 2];
  if (!conj || conj.kind !== 'word' || conj.lower !== 'и') return;
  if (!c2Start || c2Start.kind !== 'word') return;
  if (BREAKS_SHARED_ADV.has(c2Start.lower) || HOMOG_SUBORD_CONJS.has(c2Start.lower)) return;

  // Guard (Розенталь § 30.2): if Clause 2 has a personal pronoun agent («я/мы/ты/вы/он/она/они»)
  // after a perfective verb in Clause 1 («К вечеру усталость прошла, и мы доделали работу»),
  // the relation is sequential / cause-effect rather than simultaneous sharing -> comma IS needed!
  const c1HasPerf = tokens
    .slice(advEnd + 1, commaIdx)
    .some((tk) => tk.kind === 'word' && cleanParses(tk.parses).some((p) => p.tag.POS === 'VERB' && p.tag.stat.includes('perf')));

  // Scan Clause 2: must have a nominative subject + finite indicative verb (or pred),
  // NO own time/place adverbial breaking sharing, and NO repeating «и»
  let seenSubj2 = false;
  let seenVerb2 = false;
  let c2HasPersonalPronoun = false;
  for (let k = commaIdx + 2; k < Math.min(tokens.length, commaIdx + 12); k++) {
    const tk = tokens[k];
    if (tk.kind === 'punct') {
      if (tk.text === ',' && tokens[k + 1]?.lower === 'и') return;
      break;
    }
    if (BREAKS_SHARED_ADV.has(tk.lower) || HOMOG_SUBORD_CONJS.has(tk.lower)) return;
    if (NOM_PERSONAL_PRONOUNS.has(tk.lower)) {
      seenSubj2 = true;
      c2HasPersonalPronoun = true;
    } else if (isContentNoun(tk) && cleanParses(tk.parses).some((p) => normalizeCase(p.tag.CAse) === 'nomn')) {
      seenSubj2 = true;
    }
    if (isIndicativeVerb(tk)) seenVerb2 = true;
  }
  if (!seenSubj2 || !seenVerb2) return;
  if (c1HasPerf && c2HasPersonalPronoun) return;

  const prevTok = tokens[commaIdx - 1];
  if (!prevTok || prevTok.kind !== 'word') return;

  pushIssue(
    `msc-local-syn-shared-ssp-${commaIdx}`,
    'punctuation',
    prevTok.start,
    conj.end,
    text.slice(prevTok.start, conj.end),
    [`${prevTok.text} ${conj.text}`],
    'В сложносочинённом предложении с общим второстепенным членом запятая перед союзом «и» не ставится.'
  );
}

// =============================================================================
// P9: Existential indecomposable «есть / нет / найти, [prep] <interrogative> <INFN>» (Розенталь § 41.2)
// =============================================================================
function checkExistentialIndecomposable(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const head = tokens[i];
  const comma = tokens[i + 1];
  if (!EXISTENTIAL_INDEC_HEADS.has(head.lower) || !comma || comma.kind !== 'punct' || comma.text !== ',') {
    return;
  }

  let cur = i + 2;
  const first = tokens[cur];
  if (!first || first.kind !== 'word') return;
  if (isPurePreposition(first)) {
    cur++;
  }
  const inter = tokens[cur];
  const inf = tokens[cur + 1];
  if (!inter || inter.kind !== 'word' || !EXISTENTIAL_INTERROGATIVES.has(inter.lower)) return;
  if (!inf || inf.kind !== 'word') return;
  if (!cleanParses(inf.parses).some((p) => p.tag.POS === 'INFN')) return;

  pushIssue(
    `msc-local-syn-indec-inf-${comma.start}`,
    'punctuation',
    head.start,
    first.end,
    text.slice(head.start, first.end),
    [`${head.text} ${first.text}`],
    'В цельном сочетании с инфинитивом («есть чем заняться», «найти где переночевать») запятая не ставится.'
  );
}

// =============================================================================
// P10: Detached participial phrase separated from its head noun by the predicate (Розенталь § 18.3)
// =============================================================================
function checkDetachedParticipleToNoun(
  tokens: SynToken[],
  i: number,
  text: string,
  pushIssue: PushSyntaxIssue
): void {
  const t0 = tokens[i];
  const t0Clean = cleanParses(t0.parses);
  const t0Prtf = t0Clean.filter((p) => p.tag.POS === 'PRTF' && normalizeCase(p.tag.CAse) === 'nomn');
  if (t0Prtf.length === 0) return;
  if (!t0Clean.every((p) => p.tag.POS === 'PRTF' || p.tag.POS === 'ADJF')) return;

  // Pattern 10A: Sentence-initial «<PRTF:nomn> <1..4 deps> <VERB:indc> [0..1 ADJF] <NOUN:nomn agreeing with PRTF & VERB>»
  // («Покрытая снегом стояла изба.» -> «Покрытая снегом, стояла изба.»)
  const atSentenceStart =
    i === 0 || (tokens[i - 1]?.kind === 'punct' && /^[.!?\n]$/.test(tokens[i - 1].text));
  if (atSentenceStart) {
    for (let k = i + 2; k <= Math.min(tokens.length - 2, i + 5); k++) {
      const tk = tokens[k];
      if (tk.kind !== 'word') break;
      const prevW = tokens[k - 1];
      if (prevW.kind !== 'word') break;
      // If an earlier noun already agrees with `t0` («Покрытая снегом изба стояла»), it is NOT detached!
      if (isContentNoun(prevW) && anyPairAgrees(t0Prtf, cleanParses(prevW.parses))) break;

      if (isIndicativeVerb(tk) && !isPurePreposition(prevW)) {
        // Skip linking verbs where initial participle/adj may be inverted predicate
        if (cleanParses(tk.parses).some((p) => DETACHED_LINKING_VERBS.has(p.normalize().word))) break;
        // Locate nominative head noun right after verb (allow 0..1 agreeing ADJF)
        let nounIdx = k + 1;
        if (
          tokens[nounIdx]?.kind === 'word' &&
          !isContentNoun(tokens[nounIdx]) &&
          cleanParses(tokens[nounIdx].parses).some((p) => p.tag.POS === 'ADJF' && normalizeCase(p.tag.CAse) === 'nomn')
        ) {
          nounIdx++;
        }
        const subj = tokens[nounIdx];
        if (!isContentNoun(subj)) break;
        const subjNom = cleanParses(subj!.parses).filter((p) => p.tag.POS === 'NOUN' && normalizeCase(p.tag.CAse) === 'nomn');
        if (subjNom.length === 0) break;
        if (!anyPairAgrees(t0Prtf, subjNom)) break;

        // Also confirm the verb agrees with the subject noun in number (and gender if past singular)
        const verbAgrees = cleanParses(tk.parses).some(
          (vp) =>
            vp.tag.POS === 'VERB' &&
            vp.tag.MOod === 'indc' &&
            subjNom.some(
              (np) =>
                np.tag.NMbr === vp.tag.NMbr &&
                (vp.tag.NMbr === 'plur' || vp.tag.TEns !== 'past' || !np.tag.GNdr || !vp.tag.GNdr || np.tag.GNdr === vp.tag.GNdr)
            )
        );
        if (!verbAgrees) break;

        pushIssue(
          `msc-local-syn-detached-prtf-${prevW.start}`,
          'punctuation',
          prevW.start,
          tk.end,
          text.slice(prevW.start, tk.end),
          [`${prevW.text}, ${tk.text}`],
          'Причастный оборот, оторванный от определяемого существительного, обособляется запятой.'
        );
        return;
      }
    }
    return;
  }

  // Pattern 10B: Post-verb detached «<Subj:NOUN.nomn> ... <VERB:indc> [PP/obj] <PRTF:nomn> <1..4 deps>»
  // («Солдат шёл по дороге покрытый пылью.» -> «дороге, покрытый пылью.»)
  const prev = tokens[i - 1];
  if (!prev || prev.kind !== 'word' || isPurePreposition(prev)) return;
  if (NOM_PERSONAL_PRONOUNS.has(prev.lower)) return; // handled by P5
  // Require pure PRTF (not ADJF homonym) and at least 1 dependent word to the right
  if (!t0Clean.every((p) => p.tag.POS === 'PRTF')) return;
  const dep = tokens[i + 1];
  if (!dep || dep.kind !== 'word' || isIndicativeVerb(dep)) return;
  if (['и', 'или', 'но', 'а', 'что', 'чтобы', 'если', 'когда'].includes(dep.lower)) return;

  // Must NOT agree with immediately preceding noun (otherwise handled by post-nominal participle rule)
  if (isContentNoun(prev) && anyPairAgrees(t0Prtf, cleanParses(prev.parses))) return;
  // Must NOT agree with any following noun within 3 tokens (pre-nominal modifier!)
  for (let m = i + 1; m <= Math.min(tokens.length - 1, i + 4); m++) {
    const tk = tokens[m];
    if (tk.kind !== 'word') break;
    if (isContentNoun(tk) && anyPairAgrees(t0Prtf, cleanParses(tk.parses))) return;
  }

  // Scan left within the same clause for a non-linking finite verb and an earlier agreeing nominative subject
  let seenVerb = false;
  let foundAgreeingSubj = false;
  for (let k = i - 1; k >= Math.max(0, i - 10); k--) {
    const tk = tokens[k];
    if (tk.kind === 'punct') break;
    if (isIndicativeVerb(tk)) {
      if (cleanParses(tk.parses).some((p) => DETACHED_LINKING_VERBS.has(p.normalize().word))) return;
      seenVerb = true;
      continue;
    }
    if (seenVerb && isContentNoun(tk)) {
      const nom = cleanParses(tk.parses).filter((p) => p.tag.POS === 'NOUN' && normalizeCase(p.tag.CAse) === 'nomn');
      if (nom.length > 0 && anyPairAgrees(t0Prtf, nom)) {
        foundAgreeingSubj = true;
        break;
      }
    }
  }
  if (!seenVerb || !foundAgreeingSubj) return;

  pushIssue(
    `msc-local-syn-detached-prtf-${prev.start}`,
    'punctuation',
    prev.start,
    t0.end,
    text.slice(prev.start, t0.end),
    [`${prev.text}, ${t0.text}`],
    'Причастный оборот, оторванный от определяемого существительного, обособляется запятой.'
  );
}
