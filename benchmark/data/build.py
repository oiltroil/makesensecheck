"""Build a reference corpus. No imports from MakeSenseCheck or access to predictions."""
import argparse
import bz2
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
import random
import re

ROOT = Path(__file__).parent
SOURCE_SHA = 'dd85bafc2181dcd1119a9da9b422786e61d67d154be35b2262e6abe2e539f3da'
# Pre-evaluation source audit. Noisy text, sensitive material or valid alternative readings.
# Apply after sampling to avoid altering unrelated examples through the random seed.
SKIP = set("""
13542844 11593786 13783590 11059654 10076328 9822782 11261583 11341016
9155135 9985392 11225417 11549976 11228713 9576524 11152868 10551337
11175375 9949758 11576484 11431415 10488732 11130990 11240527 11915082
11502725 10607752 9822638 10110772 11074519 13517043 12076356 11247986
11151517 13478714 10009809 11083628 11234065 11419099 9842955 10007648
11229467 9629303 13415518 13415517 11794706 11082606 11203991 9095542
""".split())

RUS = 'йцукенгшщзхъфывапролджэячсмитьбюё'
LAT = "qwertyuiop[]asdfghjkl;'zxcvbnm,.\x60"
LAYOUT = str.maketrans(RUS + RUS.upper(), LAT + LAT.upper())
MISSPELLINGS = dict(pair.split('/') for pair in """
здесь/здесьь сейчас/сейчяс никогда/никогода сегодня/севодня
слишком/слишкам сделать/зделать можешь/можеш ничего/ничево
несколько/нескалько человек/челавек должен/должин делать/делоть
вопрос/вапрос знаете/знаите раньше/ранше
действительно/действитльно своего/своево пожалуйста/пожалуста завтра/завтро
медленно/медлено сердце/серце поздно/позно который/каторый
совсем/савсем нельзя/нелзя вокруг/вокрук календарь/календар
обязательно/обезательно количество/колличество
помочь/помоч сильно/силно вообще/вообщем хорошо/харашо
понимаю/понемаю необходимо/необхадимо невозможно/невозмжно
происходит/происходет спасибо/спосибо использовать/использавать
постоянно/постояно правда/правдо однажды/однажы информация/инфармация
работать/роботать сожалению/сожелению возможность/вазможность
компании/компание новость/новасть множество/множиство
здравствуй/здраствуй здравствуйте/здраствуйте
почему/пачему именно/имено думал/думол хочешь/хочеш
времени/времини работаю/роботаю больше/болше всегда/всигда
""".split())


def units(text):
    return len(text.encode('utf-16-le')) // 2


def record(source, domain, family, text, changes):
    """Changes are expressed in the *correct* source, in Python offsets."""
    output = ''
    end = 0
    errors = []
    for pos, original, wrong, category in sorted(changes):
        assert original != wrong and text.startswith(original, pos) and pos >= end
        output += text[end:pos]
        start = units(output)
        output += wrong
        end = pos + len(original)
        errors.append(dict(start=start, end=units(output), category=category, fixes=[original]))
    return dict(id=source, domain=domain, family=family, text=output + text[end:], errors=errors)


def split(family):
    return 'holdout' if int(sha256(family.encode()).hexdigest(), 16) % 10 < 3 else 'dev'


def normalize(text):
    # Mask proper names inside sentences, identifiers and numbers. Ignore punctuation and ё.
    text = re.sub(r'(?<=\s)[А-ЯЁ][а-яё]+|\b[A-Za-z0-9_]+\b', ' X ', text)
    return ' '.join(re.findall(r'[а-яx]+', text.lower().replace('ё', 'е')))


def features(text):
    words = normalize(text).split()
    # Coarsen inflection and personal pronouns before matching templates.
    stems = ['@' if w in 'я ты вы он она они мы'.split() else w[:5] for w in words]
    shingles = {' '.join(stems[i:i+4]) for i in range(len(stems)-3)}
    grams = {text[i:i+3] for i in range(len(text)-2)}
    return set(stems), shingles, grams


def similar(left, right):
    a, q, m = left
    b, r, n = right
    return (len(a & b) * 2 >= 0.72 * (len(a)+len(b))
            or bool(q & r)
            or len(m & n) * 2 >= 0.67 * (len(m)+len(n)))


def signatures(row, gold):
    keys = set()
    for text in (row['text'], gold):
        words = normalize(text).split()
        keys.add(('full', *words))
        keys.update(('tri', *words[i:i+3]) for i in range(len(words)-2))
    for e in row['errors']:
        if e['category'] != 'punctuation':
            raw = row['text'].encode('utf-16-le')[2*e['start']:2*e['end']].decode('utf-16-le')
            keys.add(('edit', raw.lower(), e['fixes'][0].lower()))
    return keys


class Corpus:
    def __init__(self):
        self.by_word = defaultdict(list)
        self.rows = {'dev': [], 'holdout': []}
        self.all_text = set()
        self.kept = {}

    def add(self, row, gold, *, authored=False):
        group = split(row['family'])
        norm = normalize(gold)
        if norm in self.all_text:
            return False
        vec = features(norm)
        for word in sorted(vec[0], key=lambda w: len(self.by_word[w])):
            for other_group, other in self.by_word[word]:
                if (group != other_group or not authored) and similar(vec, other):
                    return False
        for word in vec[0]:
            self.by_word[word].append((group, vec))
        self.all_text.add(norm)
        if row['id'].startswith('t-') and row['id'][2:] in SKIP:
            return True
        # Also compare the actual corrupted inputs. No shared normalized trigram
        # (even for common expressions), no repeated lexical error/fix pair.
        keys = signatures(row, gold)
        if all(self.kept.get(k, group) == group for k in keys):
            self.rows[group].append(row)
            self.kept.update(dict.fromkeys(keys, group))
        return True

    def authored(self, path):
        # @domain family, then one sentence per line. [wrong|right], [p:|,], [s:...|...].
        index = Counter()
        for line in path.read_text(encoding='utf-8').splitlines():
            if line.startswith('@'):
                domain, name = line[1:].split()
                continue
            if not line or line.startswith('#'):
                continue
            edits, text, cursor = [], '', 0
            for match in re.finditer(r'\[(?:([psl]):)?([^|]*)\|([^\]]*)\]', line):
                text += line[cursor:match.start()]
                category = {'p': 'punctuation', 's': 'style', 'l': 'logic', None: 'spelling'}[match[1]]
                edits.append((len(text), match[3], match[2], category))
                text += match[3]
                cursor = match.end()
            text += line[cursor:]
            assert '[' not in text and ']' not in text
            index[name] += 1
            row = record(f'a-{name}-{index[name]}', domain, f'context-{name}', text, edits)
            if not self.add(row, text, authored=True):
                raise ValueError(f'Check author templates: {name} {text}')

    def save(self):
        for name, rows in self.rows.items():
            random.Random(name).shuffle(rows)
            print(name, len(rows), Counter(r['domain'] for r in rows),
                  Counter(e['category'] for r in rows for e in r['errors']))
            data = ',\n'.join(json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in rows)
            (ROOT / f'{name}.json').write_text('[\n' + data + '\n]\n', encoding='utf-8', newline='\n')


def mutate(kind, w, rng):
    if kind == 'layout':
        return w.translate(LAYOUT)
    if kind == 'orthography':
        return MISSPELLINGS.get(w)
    if kind == 'hyphen':
        if re.fullmatch(r'[а-яё]+-(то|нибудь|либо|таки)|из-(за|под)|кое-[а-яё]+', w):
            return w.replace('-', ' ')
        return
    if kind == 'verb':
        if w.endswith('ться'):
            return w[:-4] + 'тся'
        if w.endswith('тся'):
            return w[:-3] + 'ться'
        return
    i = rng.randrange(1, len(w)-2)
    if kind == 'missing':
        return w[:i] + w[i+1:]
    if kind == 'swap':
        return w[:i] + w[i+1] + w[i] + w[i+2:]
    if kind == 'repeat':
        return w[:i+1] + w[i:]
    if kind == 'neighbor':
        j = RUS.index(w[i])
        step = 1 if j in (0, 12, 23) else -1 if j in (11, 22, 31, 32) else rng.choice([1, -1])
        return w[:i] + RUS[j + step] + w[i+1:]


COMMA = re.compile(r',(?= (?:что|но|а|чтобы|если|когда|где|хотя|котор[а-яё]+|пока|поэтому|почему|потому|пожалуйста|зачем|кто|ведь|как|то)\b)')


def distort(text, kind, rng, vocabulary, counts):
    edits = []
    if kind in ('comma', 'multi'):
        options = list(COMMA.finditer(text))
        if not options:
            return
        edits.append((rng.choice(options).start(), ',', '', 'punctuation'))
        if kind == 'comma':
            return '', edits
        kind = rng.choice(['missing', 'swap', 'repeat', 'neighbor'])
    matches = list(re.finditer(r'[а-яёА-ЯЁ-]+', text))
    rng.shuffle(matches)
    for match in matches:
        word = match[0]
        w = word.lower()
        if kind != 'hyphen' and (len(w) < 6 or '-' in w):
            continue
        if kind == 'layout' and not re.fullmatch(r'[a-z]{6,12}', w.translate(LAYOUT)):
            continue
        wrong = mutate(kind, w, rng)
        if not wrong or wrong == w or wrong in vocabulary:
            continue
        if counts[w] >= (8 if kind in ('verb', 'hyphen', 'orthography') else 2):
            continue
        if word[0].isupper():
            wrong = wrong[0].upper() + wrong[1:]
        edits.append((match.start(), word, wrong, 'spelling'))
        return w, edits


def select(corpus, path):
    compressed = path.read_bytes()
    if sha256(compressed).hexdigest() != SOURCE_SHA:
        raise ValueError('This is not the pinned CC0 export')
    lines = bz2.decompress(compressed).decode().splitlines()
    vocabulary = set(re.findall('[а-яё]+', '\n'.join(lines).lower()))
    pool = {}
    for line in lines:
        idx, lang, text, _ = line.split('\t')
        if (lang == 'rus' and re.fullmatch(r'[А-ЯЁ][а-яё —,-]{19,105}[.!?]', text)
                and len(text.split()) >= 5 and not re.search(
                    r'  | - |хуй|хуё|ебан|ёб|пизд|жоп|бляд|секс|убий|уби[влт]|смерт|войн|кров|суиц|наркот|трах|гитлер|фашис|нацис', text.lower())
                and idx not in SKIP):
            pool[idx] = text
    counts = Counter()
    for kind, size in [
        ('orthography', 175), ('hyphen', 140), ('verb', 150),
        ('multi', 115), ('comma', 385), ('layout', 100),
        ('missing', 205), ('swap', 170), ('repeat', 115), ('neighbor', 145),
        ('clean', 1300),
    ]:
        order = list(pool)
        random.Random(kind).shuffle(order)
        for idx in order:
            text = pool[idx]
            if kind == 'clean':
                target, edits = '', []
            else:
                result = distort(text, kind, random.Random(kind + idx), vocabulary, counts)
                if not result:
                    continue
                target, edits = result
            family = 'lex-' + target.replace('ё', 'е')[:5] if target else 'source-' + idx
            row = record(f't-{idx}', 'conversation', family, text, edits)
            row['phenomenon'] = kind
            if corpus.add(row, text):
                counts[target] += 1
                del pool[idx]
                size -= 1
                if size == 0:
                    break
        if size:
            raise ValueError(f'Insufficient examples: {kind}, {size}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    args = parser.parse_args()
    corpus = Corpus()
    corpus.authored(ROOT / 'messages.txt')
    select(corpus, args.source)
    corpus.save()
