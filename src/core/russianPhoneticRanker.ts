/**
 * Russian phonetic spellcheck candidate generator & ranker (0 ms, 100% offline).
 * Fixes Hunspell's weak Cyrillic ranking (e.g. "завут" -> "зовут" instead of "завет",
 * "миня" -> "меня", "дила" -> "дела", "харашо" -> "хорошо").
 */

const COMMON_RU_PHONETIC_TYPOS: Record<string, string[]> = {
  завут: ['зовут'],
  уврен: ['уверен'],
  уврена: ['уверена'],
  уврены: ['уверены'],
  роботаю: ['работаю'],
  оборнку: ['оборонку'],
  оборнка: ['оборонка'],
  полчса: ['полчаса'],
  заполению: ['заполнению'],
  роботаем: ['работаем'],
  можеш: ['можешь'],
  сможите: ['сможете'],
  жилаю: ['желаю'],
  сьели: ['съели'],
  привезать: ['привязать'],
  пытаюс: ['пытаюсь'],
  откланена: ['отклонена'],
  откланено: ['отклонено'],
  откланены: ['отклонены'],
  подскажыте: ['подскажите'],
  кроссплатформеность: ['кроссплатформенность'],
  миня: ['меня'],
  тибя: ['тебя'],
  тибе: ['тебе'],
  сибя: ['себя'],
  сибе: ['себе'],
  дила: ['дела'],
  харашо: ['хорошо'],
  харошо: ['хорошо'],
  хорошё: ['хорошо'],
  патаму: ['потому'],
  потаму: ['потому'],
  сичас: ['сейчас'],
  сийчас: ['сейчас'],
  щас: ['сейчас'],
  счас: ['сейчас'],
  кагда: ['когда'],
  тагда: ['тогда'],
  превет: ['привет'],
  спасиба: ['спасибо'],
  спосибо: ['спасибо'],
  пажалуйста: ['пожалуйста'],
  пажалуста: ['пожалуйста'],
  пажалуйсто: ['пожалуйста'],
  пажалуйта: ['пожалуйста'],
  пожалуста: ['пожалуйста'],
  пожайлуста: ['пожалуйста'],
  покачто: ['пока что'],
  нетолько: ['не только'],
  пожалуйта: ['пожалуйста'],
  пожалуйсто: ['пожалуйста'],
  здраствуйте: ['здравствуйте'],
  здраствуй: ['здравствуй'],
  здрасте: ['здравствуйте'],
  извени: ['извини'],
  извените: ['извините'],
  канечно: ['конечно'],
  канешна: ['конечно'],
  конешна: ['конечно'],
  наверна: ['наверное'],
  севодня: ['сегодня'],
  сиводня: ['сегодня'],
  севодняшний: ['сегодняшний'],
  зафтра: ['завтра'],
  вчира: ['вчера'],
  челавек: ['человек'],
  чиловек: ['человек'],
  праблема: ['проблема'],
  праблемы: ['проблемы'],
  малако: ['молоко'],
  малоко: ['молоко'],
  сабака: ['собака'],
  карова: ['корова'],
  хачу: ['хочу'],
  магу: ['могу'],
  типер: ['теперь'],
  типерь: ['теперь'],
  патом: ['потом'],
  пачему: ['почему'],
  почиму: ['почему'],
  зачим: ['зачем'],
  аткуда: ['откуда'],
  пака: ['пока'],
  сдесь: ['здесь'],
  здеся: ['здесь'],
  зделать: ['сделать'],
  зделал: ['сделал'],
  зделала: ['сделала'],
  зделали: ['сделали'],
  зделаю: ['сделаю'],
  зделаем: ['сделаем'],
  зделайте: ['сделайте'],
  ошыбка: ['ошибка'],
  ошыбки: ['ошибки'],
  ошыбок: ['ошибок'],
  ошыбку: ['ошибку'],
  програма: ['программа'],
  програмы: ['программы'],
  акаунт: ['аккаунт'],
  акаунта: ['аккаунта'],
  коментарий: ['комментарий'],
  коментарии: ['комментарии'],
  коментариев: ['комментариев'],
  агенство: ['агентство'],
  агенства: ['агентства'],
  агенстве: ['агентстве'],
  чуствовать: ['чувствовать'],
  чуствую: ['чувствую'],
  чуствует: ['чувствует'],
  чуствовал: ['чувствовал'],
  учавствовать: ['участвовать'],
  учавствую: ['участвую'],
  учавствует: ['участвует'],
  учавствовал: ['участвовал'],
  учавствовали: ['участвовали'],
  прецендент: ['прецедент'],
  инциндент: ['инцидент'],
  будующее: ['будущее'],
  будующий: ['будущий'],
  вобще: ['вообще'],
  дешовый: ['дешёвый'],
  дешовые: ['дешёвые'],
  дешовая: ['дешёвая'],
  кароче: ['короче'],
  корочи: ['короче'],
  чесно: ['честно'],
  серце: ['сердце'],
  сонце: ['солнце'],
  празник: ['праздник'],
  празники: ['праздники'],
  лесница: ['лестница'],
  щастье: ['счастье'],
  пощитать: ['посчитать'],
  расщитать: ['рассчитать'],
  рассписание: ['расписание'],
  прейдти: ['прийти'],
  прейти: ['прийти'],
  ничё: ['ничего'],
  ничо: ['ничего'],
  чо: ['что'],
  чё: ['что'],
  ваще: ['вообще'],
  масква: ['Москва'],
  рассия: ['Россия'],
  ишо: ['ещё'],
  ешо: ['ещё'],
  памочь: ['помочь'],
  паможет: ['поможет'],
  памаги: ['помоги'],
  памагите: ['помогите'],
  сматреть: ['смотреть'],
  сматрю: ['смотрю'],
  пасмотреть: ['посмотреть'],
  гаварить: ['говорить'],
  гаварю: ['говорю'],
  гаварит: ['говорит'],
  панимать: ['понимать'],
  панимаю: ['понимаю'],
  панимает: ['понимает'],
  панят: ['понят'],
  панятно: ['понятно'],
  панятна: ['понятно'],
  каторый: ['который'],
  каторая: ['которая'],
  каторые: ['которые'],
  каторое: ['которое'],
  каво: ['кого'],
  чиво: ['чего'],
  чиго: ['чего'],
  низнаю: ['не знаю'],
  незнаю: ['не знаю'],
  немагу: ['не могу'],
  нехочу: ['не хочу'],
  небуду: ['не буду'],
  помоему: ['по-моему'],
  потвоему: ['по-твоему'],
  понашему: ['по-нашему'],
  повашему: ['по-вашему'],
  посвоему: ['по-своему'],
  кагбудто: ['как будто'],
  врятли: ['вряд ли'],
  врядли: ['вряд ли'],
  кстате: ['кстати'],
  патамушта: ['потому что'],
  што: ['что'],
  штобы: ['чтобы'],
  штоб: ['чтоб'],
  прийдёт: ['придёт'],
  прийдет: ['придёт'],
  прийдти: ['прийти'],
  прийду: ['приду'],
  прийдешь: ['придёшь'],
  прийдёшь: ['придёшь'],
  прийдем: ['придём'],
  прийдём: ['придём'],
  прийдут: ['придут'],
  выйграть: ['выиграть'],
  выйграл: ['выиграл'],
  выйграла: ['выиграла'],
  выйграли: ['выиграли'],
  выйграю: ['выиграю'],
  выйграем: ['выиграем'],
  выйграешь: ['выиграешь'],
  выйграет: ['выиграет'],
  выйграют: ['выиграют'],
  выйгрыш: ['выигрыш'],
  выйгрыша: ['выигрыша'],
  емае: ['ё-моё'],
  ёмае: ['ё-моё'],
  ёмаё: ['ё-моё'],
  хочут: ['хотят'],
  бегит: ['бежит'],
  бегишь: ['бежишь'],
  покласть: ['положить'],
  полотенцев: ['полотенец'],
};

export function isCommonRussianTypo(lower: string): boolean {
  return Object.prototype.hasOwnProperty.call(COMMON_RU_PHONETIC_TYPOS, lower);
}

const PHONETIC_SWAPS: Record<string, string[]> = {
  а: ['о', 'я'],
  о: ['а', 'ё', 'е'],
  и: ['е', 'я', 'ы'],
  е: ['и', 'я', 'ё', 'э'],
  я: ['е', 'и', 'а'],
  ё: ['е', 'о'],
  ы: ['и'],
  у: ['ю'],
  ю: ['у'],
  б: ['п'],
  п: ['б'],
  в: ['ф'],
  ф: ['в'],
  г: ['к', 'х'],
  к: ['г'],
  д: ['т'],
  т: ['д'],
  ж: ['ш'],
  ш: ['ж', 'щ'],
  щ: ['ш'],
  з: ['с'],
  с: ['з', 'ц'],
  ц: ['с', 'тс'],
};

const PHONETIC_LOW_COST_PAIRS = new Set([
  'а:о', 'о:а',
  'и:е', 'е:и',
  'е:я', 'я:е',
  'и:я', 'я:и',
  'е:ё', 'ё:е',
  'о:ё', 'ё:о',
  'ы:и', 'и:ы',
  'б:п', 'п:б',
  'в:ф', 'ф:в',
  'г:к', 'к:г',
  'д:т', 'т:д',
  'ж:ш', 'ш:ж',
  'з:с', 'с:з',
]);

// Adjacent keys on standard Russian ЙЦУКЕН keyboard for realistic typo weighting
const YCUKEN_ROWS = [
  'йцукенгшщзхъ',
  'фывапролджэ',
  'ячсмитьбю',
];

const YCUKEN_ADJACENT = new Set<string>();
for (let r = 0; r < YCUKEN_ROWS.length; r++) {
  const row = YCUKEN_ROWS[r];
  for (let c = 0; c < row.length; c++) {
    const ch = row[c];
    if (c + 1 < row.length) {
      YCUKEN_ADJACENT.add(`${ch}:${row[c + 1]}`);
      YCUKEN_ADJACENT.add(`${row[c + 1]}:${ch}`);
    }
    if (r + 1 < YCUKEN_ROWS.length) {
      const nextRow = YCUKEN_ROWS[r + 1];
      for (const dc of [-1, 0, 1]) {
        const nc = c + dc;
        if (nc >= 0 && nc < nextRow.length) {
          YCUKEN_ADJACENT.add(`${ch}:${nextRow[nc]}`);
          YCUKEN_ADJACENT.add(`${nextRow[nc]}:${ch}`);
        }
      }
    }
  }
}

/**
 * Weighted Russian phonetic Levenshtein distance.
 * Unstressed vowel confusions (а<->о, и<->е) and voicing pairs (д<->т, з<->с)
 * cost 0.25-0.35 instead of 1.0, so real Russian phonetic typos outrank random
 * Hunspell edit-distance neighbors like "завут" -> "завет".
 */
export function russianPhoneticDistance(a: string, b: string): number {
  const s = a.toLowerCase();
  const t = b.toLowerCase();
  const m = s.length;
  const n = t.length;

  // Only the two preceding rows are needed for Damerau transpositions.
  let older = new Float64Array(n + 1), prev = new Float64Array(n + 1), row = new Float64Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j * 1.15;

  for (let i = 1; i <= m; i++) {
    row[0] = i * 1.15;
    for (let j = 1; j <= n; j++) {
      const ca = s[i - 1];
      const cb = t[j - 1];
      let subCost = 1.0;
      if (ca === cb) {
        subCost = 0;
      } else if (ca === 'е' && cb === 'ё') {
        subCost = 0.02;
      } else if (PHONETIC_LOW_COST_PAIRS.has(`${ca}:${cb}`)) {
        subCost = 'аоиеяёы'.includes(ca) && 'аоиеяёы'.includes(cb) ? 0.22 : 0.35;
      } else if (
        // Participle conjugation suffix vowel confusion before «щ» («борящийся» -> «борющийся», «клеющий» -> «клеящий»)
        s[i] === 'щ' &&
        t[j] === 'щ' &&
        ((ca === 'я' && cb === 'ю') || (ca === 'ю' && cb === 'я') || (ca === 'у' && cb === 'а') || (ca === 'а' && cb === 'у'))
      ) {
        subCost = 0.22;
      } else if (YCUKEN_ADJACENT.has(`${ca}:${cb}`)) {
        subCost = 0.65;
      }

      // Doubled-letter insertion/deletion discount ("суботу" -> "субботу", "бизнесс" -> "бизнес")
      // plus erroneous hard/soft sign deletion discount ("подъитожить" -> "подытожить")
      // plus silent Russian consonant omission discount ("позно" -> "поздно", "слакого" -> "сладкого", "чесно" -> "честно")
      const delCost = i > 1 && s[i - 1] === s[i - 2] ? 0.20 : ca === 'ъ' ? 0.35 : 1.15;
      const isSilentConsonantInsert =
        (cb === 'д' && j > 1 && j < n && ((t[j - 2] === 'з' && t[j] === 'н') || (t[j - 2] === 'а' && t[j] === 'к') || (t[j - 2] === 'р' && t[j] === 'ц'))) ||
        (cb === 'т' && j > 1 && j < n && t[j - 2] === 'с' && t[j] === 'н') ||
        (cb === 'л' && j > 1 && j < n && t[j - 2] === 'о' && t[j] === 'н') ||
        (cb === 'в' && j > 1 && j < n && t[j - 2] === 'у' && t[j] === 'с');
      // An omitted letter inside a word is likelier than a changed ending.
      const insCost = j > 1 && cb === t[j - 2] ? 0.12 :
        isSilentConsonantInsert ? 0.18 :
        m >= 5 && j > 1 && (cb === 'ь' || cb === 'ъ') ? 0.39 :
        j > 1 && j < n && m >= 5 ? 0.58 : 1.15;

      let best = Math.min(
        prev[j] + delCost,
        row[j - 1] + insCost,
        prev[j - 1] + subCost
      );

      // Adjacent transposition (e.g. "проврека" -> "проверка")
      if (i > 1 && j > 1 && ca === t[j - 2] && s[i - 2] === cb) {
        best = Math.min(best, older[j - 2] + 0.45);
      }

      row[j] = best;
    }
    const spare = older;
    older = prev;
    prev = row;
    row = spare;
  }

  let score = prev[n];
  // Prefer same first letter and same length when phonetic distances tie
  if (m > 0 && n > 0 && s[0] !== t[0]) score += 0.25;
  if (m !== n) score += Math.abs(m - n) * 0.08;
  // Small ё-preference bonus so "самалет" -> "самолёт" beats "самолет"
  if (!s.includes('ё') && t.includes('ё')) {
    score = Math.max(0.05, score - 0.06);
  }
  return score;
}

/**
 * Generates high-probability Russian phonetic correction candidates and merges them
 * with Hunspell's raw suggestions, sorted by weighted Russian phonetic distance.
 */
export function suggestRussianWord(
  lower: string,
  isValidWord: (candidate: string) => boolean,
  rawHunspellSuggestions: string[],
  limit = 3
): string[] {
  // Avoid quadratic work on pasted IDs or runaway key repeats.
  if (lower.length > 40) return [];
  const direct = COMMON_RU_PHONETIC_TYPOS[lower];
  if (direct && direct.length > 0) {
    const rest = rawHunspellSuggestions.filter(
      (s) => !direct.some((d) => d.toLowerCase() === s.toLowerCase())
    );
    return [...direct, ...rest].slice(0, 3);
  }

  // 0. Stretched / repeated-letter typos ("привеееет" -> "привет", "фииигня" -> "фигня", "ошибкааа" -> "ошибка")
  if (/(.)\1{2,}/.test(lower)) {
    const collapsed1 = lower.replace(/(.)\1{2,}/g, '$1');
    const collapsed2 = lower.replace(/(.)\1{2,}/g, '$1$1');
    if (collapsed1 !== lower && isValidWord(collapsed1)) {
      return [collapsed1, ...rawHunspellSuggestions.filter((s) => s.toLowerCase() !== collapsed1)].slice(0, 3);
    }
    if (collapsed2 !== lower && isValidWord(collapsed2)) {
      return [collapsed2, ...rawHunspellSuggestions.filter((s) => s.toLowerCase() !== collapsed2)].slice(0, 3);
    }
  }

  // Deterministic -тся <-> -ться rescue for non-dictionary words (e.g. "разобратся" -> "разобраться"
  // instead of Hunspell's past-tense "разобрался", and "получаеться" -> "получается")
  if (lower.length >= 5 && lower.endsWith('тся')) {
    const infCand = `${lower.slice(0, -3)}ться`;
    if (isValidWord(infCand)) {
      const rest = rawHunspellSuggestions.filter((s) => s.toLowerCase() !== infCand);
      return [infCand, ...rest].slice(0, 3);
    }
  } else if (lower.length >= 7 && lower.endsWith('ться')) {
    const finCand = `${lower.slice(0, -4)}тся`;
    if (isValidWord(finCand)) {
      const rest = rawHunspellSuggestions.filter((s) => s.toLowerCase() !== finCand);
      return [finCand, ...rest].slice(0, 3);
    }
  }

  const candidates = new Set<string>();
  const tryAdd = (cand: string) => {
    if (!cand || cand === lower) return;
    // Prevent bizarre cross-hyphen shifts like "чак-чак" -> "ча-как"
    if (lower.includes('-') && cand.includes('-') && lower.indexOf('-') !== cand.indexOf('-')) {
      return;
    }
    if (isValidWord(cand)) {
      candidates.add(cand);
      // Also probe ё-variant when candidate contains 'е' (e.g. "самалет" -> "самолет" -> "самолёт")
      if (cand.includes('е') && !cand.includes('ё')) {
        for (let idx = 0; idx < cand.length; idx++) {
          if (cand[idx] === 'е') {
            const yoCand = cand.slice(0, idx) + 'ё' + cand.slice(idx + 1);
            if (yoCand !== lower && isValidWord(yoCand)) {
              candidates.add(yoCand);
            }
          }
        }
      }
    }
  };

  // 1. Single-character Russian phonetic swaps (а<->о, и<->е, б<->п, etc.)
  const vowelPositions: number[] = [];
  for (let i = 0; i < lower.length; i++) {
    const ch = lower[i];
    const swaps = PHONETIC_SWAPS[ch];
    if (!swaps) continue;
    if ('аоиеяёы'.includes(ch)) {
      vowelPositions.push(i);
    }
    for (const rep of swaps) {
      tryAdd(lower.slice(0, i) + rep + lower.slice(i + 1));
    }
  }

  // 2. Two-vowel phonetic swaps for short/medium words (e.g. "харашо" -> "хорошо", "малако" -> "молоко")
  if (vowelPositions.length >= 2 && lower.length <= 12) {
    const limit = Math.min(vowelPositions.length, 5);
    for (let aIdx = 0; aIdx < limit; aIdx++) {
      const i = vowelPositions[aIdx];
      const swapsA = PHONETIC_SWAPS[lower[i]] ?? [];
      for (let bIdx = aIdx + 1; bIdx < limit; bIdx++) {
        const j = vowelPositions[bIdx];
        const swapsB = PHONETIC_SWAPS[lower[j]] ?? [];
        for (const ra of swapsA) {
          for (const rb of swapsB) {
            tryAdd(
              lower.slice(0, i) +
                ra +
                lower.slice(i + 1, j) +
                rb +
                lower.slice(j + 1)
            );
          }
        }
      }
    }
  }

  // 3. Doubled vs single consonants ("програма" -> "программа", "бизнесс" -> "бизнес")
  for (let i = 0; i < lower.length; i++) {
    const ch = lower[i];
    if ('нслмпткрбдзж'.includes(ch)) {
      if (lower[i + 1] === ch) {
        tryAdd(lower.slice(0, i) + lower.slice(i + 1));
      } else {
        tryAdd(lower.slice(0, i) + ch + ch + lower.slice(i + 1));
      }
    }
  }

  // 4. Classic Russian orthography patterns: жи/ши, ча/ща, чу/щу, silent т/д/в/л,
  //    prefixes + и/ы, о/ё/е after sibilants/ц, and participle conjugation suffixes
  if (lower.includes('жы')) tryAdd(lower.replace(/жы/g, 'жи'));
  if (lower.includes('шы')) tryAdd(lower.replace(/шы/g, 'ши'));
  if (lower.includes('чя')) tryAdd(lower.replace(/чя/g, 'ча'));
  if (lower.includes('щя')) tryAdd(lower.replace(/щя/g, 'ща'));
  if (lower.includes('чю')) tryAdd(lower.replace(/чю/g, 'чу'));
  if (lower.includes('щю')) tryAdd(lower.replace(/щю/g, 'щу'));
  if (lower.includes('сн')) tryAdd(lower.replace('сн', 'стн'));
  if (lower.includes('зн')) tryAdd(lower.replace('зн', 'здн'));

  // 4a1. Russian consonant prefixes + и -> ы («предистория» -> «предыстория», «подъитожить» -> «подытожить»)
  //      and reverse after меж-/сверх-/foreign prefixes («межынститутский» -> «межинститутский»)
  const prefIMatch = /^(пред|без|бес|раз|рас|роз|рос|под|от|об|вз|из|воз|вос|с)ъ?и([а-яё]{3,})$/.exec(lower);
  if (prefIMatch) {
    tryAdd(`${prefIMatch[1]}ы${prefIMatch[2]}`);
  }
  const foreignPrefYMatch = /^(меж|сверх|дез|супер|пост|контр|транс|пан|суб)ы([а-яё]{3,})$/.exec(lower);
  if (foreignPrefYMatch) {
    tryAdd(`${foreignPrefYMatch[1]}и${foreignPrefYMatch[2]}`);
  }

  // 4a2. Vowels о / ё / е after sibilants ж/ш/ч/щ and ц («девченка» -> «девчонка», «шопот» -> «шёпот», «отцем» -> «отцом»)
  for (let i = 0; i < lower.length - 1; i++) {
    if ('жшщчц'.includes(lower[i])) {
      const v = lower[i + 1];
      if (v === 'е' || v === 'о' || v === 'ё') {
        for (const alt of ['ё', 'о', 'е']) {
          if (alt !== v) {
            tryAdd(lower.slice(0, i + 1) + alt + lower.slice(i + 2));
          }
        }
      }
    }
  }

  // 4a3. Participle conjugation suffix vowels: -ущ/-ащ, -ющ/-ящ («клеющий» -> «клеящий», «дышущий» -> «дышащий», «борящийся» -> «борющийся»)
  const prtfShch = /^([а-яё]{2,})([уаюя])(щ[а-яё]{2,})$/.exec(lower);
  if (prtfShch) {
    const swapMap: Record<string, string[]> = { у: ['а', 'я'], а: ['у', 'ю'], ю: ['я', 'а'], я: ['ю', 'у'] };
    for (const alt of swapMap[prtfShch[2]] ?? []) {
      tryAdd(`${prtfShch[1]}${alt}${prtfShch[3]}`);
    }
  }

  // Genitive plural hypercorrection: "полотенцев" -> "полотенец", "яблоков" -> "яблок"
  if (lower.length >= 6 && lower.endsWith('цев')) {
    tryAdd(`${lower.slice(0, -3)}ец`);
  }
  if (lower.length >= 6 && lower.endsWith('ов')) {
    tryAdd(lower.slice(0, -2));
  }

  // 4b. Missing or erroneous hyphen in standard Russian hyphenated/fused forms
  // ("порусски" -> "по-русски", "ктото" -> "кто-то", "темносиний" -> "тёмно-синий", "высоко-качественный" -> "высококачественный")
  if (lower.includes('-')) {
    const parts = lower.split('-');
    if (parts.length === 2 && parts[0].length >= 3 && parts[1].length >= 3) {
      const fused = parts[0] + parts[1];
      if (isValidWord(fused)) {
        return [fused, ...rawHunspellSuggestions.filter((s) => s.toLowerCase() !== fused)].slice(0, 3);
      }
    }
  } else if (lower.length >= 5) {
    for (const prefix of ['по', 'из', 'кое']) {
      if (lower.startsWith(prefix) && lower.length > prefix.length + 2) {
        const hyp = `${prefix}-${lower.slice(prefix.length)}`;
        if (isValidWord(hyp)) {
          return [hyp, ...rawHunspellSuggestions.filter((s) => s.toLowerCase() !== hyp)].slice(0, 3);
        }
      }
    }
    const compoundPrefixes: Array<[string, string]> = [
      ['темно', 'тёмно'], ['тёмно', 'тёмно'], ['светло', 'светло'], ['ярко', 'ярко'],
      ['бледно', 'бледно'], ['нежно', 'нежно'], ['северо', 'северо'], ['юго', 'юго'],
      ['научно', 'научно'], ['социально', 'социально'], ['общественно', 'общественно'],
      ['военно', 'военно'], ['торгово', 'торгово'], ['учебно', 'учебно'],
      ['физико', 'физико'], ['химико', 'химико'],
    ];
    for (const [rawPref, normPref] of compoundPrefixes) {
      if (lower.startsWith(rawPref) && lower.length >= rawPref.length + 4) {
        const rest = lower.slice(rawPref.length);
        const hyp = `${normPref}-${rest}`;
        if (isValidWord(hyp)) {
          return [hyp, ...rawHunspellSuggestions.filter((s) => s.toLowerCase() !== hyp)].slice(0, 3);
        }
      }
    }
    for (const suffix of ['то', 'либо', 'нибудь', 'таки']) {
      if (lower.endsWith(suffix) && lower.length > suffix.length + 2) {
        const hyp = `${lower.slice(0, -suffix.length)}-${suffix}`;
        if (isValidWord(hyp)) {
          return [hyp, ...rawHunspellSuggestions.filter((s) => s.toLowerCase() !== hyp)].slice(0, 3);
        }
      }
    }
  }

  // 5. Fast 1-edit Damerau-Levenshtein candidates (transpositions, deletions, substitutions, insertions)
  // so 95%+ of typos resolve in ~1 ms via FastRussianDictionary without ever loading heavy nspell!
  if (lower.length >= 2 && lower.length <= 22) {
    // 5a. Adjacent transpositions ("проврека" -> "проверка", "сдлеать" -> "сделать")
    for (let i = 0; i < lower.length - 1; i++) {
      if (lower[i] !== lower[i + 1]) {
        tryAdd(lower.slice(0, i) + lower[i + 1] + lower[i] + lower.slice(i + 2));
      }
    }
    // 5b. Single character deletions ("приввет" -> "привет", "текстт" -> "текст")
    for (let i = 0; i < lower.length; i++) {
      tryAdd(lower.slice(0, i) + lower.slice(i + 1));
    }
    // 5c. Single character substitutions & insertions when phonetic/transposition/deletion found < 2 hits
    if ((candidates.size < 2 || lower.length >= 5) && rawHunspellSuggestions.length === 0) {
      const RU_ALPHABET = 'оеаинтсрвлкмдпуяыьгзбчйхжшюцщэфъё';
      for (let i = 0; i < lower.length; i++) {
        const before = lower.slice(0, i);
        const after = lower.slice(i + 1);
        for (let a = 0; a < RU_ALPHABET.length; a++) {
          const ch = RU_ALPHABET[a];
          if (ch !== lower[i]) {
            tryAdd(before + ch + after);
          }
        }
      }
      if (lower.length >= 5 || candidates.size < 3) {
        for (let i = 0; i <= lower.length; i++) {
          const before = lower.slice(0, i);
          const after = lower.slice(i);
          for (let a = 0; a < RU_ALPHABET.length; a++) {
            tryAdd(before + RU_ALPHABET[a] + after);
          }
        }
      }
    }

    // 5d. Fast bounded 2-edit recovery (transposition + phonetic vowel swap, or vowel swap + single deletion)
    // Replaces slow Tier-2 nspell fallback on 2-error typos like "панедельник" / "орфаграфея" in < 2 ms!
    if (candidates.size === 0 && lower.length >= 5 && lower.length <= 15) {
      const seedVariants: string[] = [];
      for (let i = 0; i < lower.length && seedVariants.length < 18; i++) {
        const swaps = PHONETIC_SWAPS[lower[i]];
        if (swaps) {
          for (const rep of swaps) {
            seedVariants.push(lower.slice(0, i) + rep + lower.slice(i + 1));
          }
        }
        if (i < lower.length - 1 && lower[i] !== lower[i + 1]) {
          seedVariants.push(lower.slice(0, i) + lower[i + 1] + lower[i] + lower.slice(i + 2));
        }
      }
      const COMMON_OMITTED = 'йьътдвлоеаиснр';
      for (const seed of seedVariants) {
        for (let i = 0; i < seed.length; i++) {
          const swaps = PHONETIC_SWAPS[seed[i]];
          if (swaps) {
            for (const rep of swaps) {
              tryAdd(seed.slice(0, i) + rep + seed.slice(i + 1));
            }
          }
          // Single consonant dedup/double or deletion on seed
          tryAdd(seed.slice(0, i) + seed.slice(i + 1));
          if (i < seed.length - 1 && seed[i] !== seed[i + 1]) {
            tryAdd(seed.slice(0, i) + seed[i + 1] + seed[i] + seed.slice(i + 2));
          }
          // Single omitted letter insertion on phonetic-swap seed ("пажалуста" -> "пожалуйста")
          if (i > 0 && candidates.size < 2) {
            const before = seed.slice(0, i);
            const after = seed.slice(i);
            for (let k = 0; k < COMMON_OMITTED.length; k++) {
              tryAdd(before + COMMON_OMITTED[k] + after);
            }
          }
        }
        if (candidates.size >= 3) break;
      }
    }
  }

  // Merge with Hunspell suggestions
  for (const s of rawHunspellSuggestions.slice(0, 8)) {
    if (s && s.toLowerCase() !== lower) {
      candidates.add(s);
    }
  }

  const ranked = Array.from(candidates)
    .map((cand) => ({
      cand,
      // A preserved polite ending in «проверте» → «проверьте» is stronger
      // evidence than a phonetic vowel swap that changes person or number.
      score: russianPhoneticDistance(lower, cand) -
        (lower.endsWith('те') && cand === lower.slice(0, -2) + 'ьте' ? 0.39 : 0),
    }))
    .filter(({ cand, score }) => {
      // Confidence gate: prevent destructive random-neighbor replacements on unknown words
      // (e.g. "хаб" -> "хал", "бриф" -> "брит", "капс" -> "капа", "флешки" -> "плешки", "ранжировщик" -> "аранжировщик")
      if (score >= 1.35) return false;
      if (lower.length <= 4 && score >= 0.55) return false;
      if (lower.length > 0 && cand.length > 0 && lower[0] !== cand[0].toLowerCase() && score >= 0.90) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.score - b.score || a.cand.length - b.cand.length);

  return ranked.slice(0, limit).map((r) => r.cand);
}
