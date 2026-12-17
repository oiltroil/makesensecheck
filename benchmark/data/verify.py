"""Audit frozen benchmark integrity offline. Usage: python benchmark/data/verify.py."""
from hashlib import sha256
import json

from build import ROOT, features, normalize, signatures, similar, split

FILES = {
    'dev': 'd72507d9bace420c07bbcb0d59cf5c7b07d23f75b32b97cc68be7abd53c3546c',
    'holdout': '7132b913b6f8c73dc2452c545c351c85a93b946ada8bad3c61dc7fde5999104c',
}


def require(condition, label):
    if not condition:
        raise ValueError(f'Corpus invariant failed: {label}')


def recover(row):
    """Check all spans in the uncorrected UTF-16 string before applying edits."""
    data = row['text'].encode('utf-16-le')
    last = 0
    gold = b''
    for e in row['errors']:
        left, right = 2 * e['start'], 2 * e['end']
        require(last <= left <= right <= len(data), row['id'])
        raw = data[left:right].decode('utf-16-le')
        require(e['category'] in ('spelling', 'punctuation', 'logic', 'style'), row['id'])
        require(e['fixes'] and raw not in e['fixes'], row['id'])
        gold += data[last:left] + e['fixes'][0].encode('utf-16-le')
        last = right
    return (gold + data[last:]).decode('utf-16-le')


def audit():
    ids, inputs, targets = set(), set(), set()
    fingerprints = {}
    reference = []
    for group, digest in FILES.items():
        data = (ROOT / f'{group}.json').read_text(encoding='utf-8')
        require(sha256(data.encode()).hexdigest() == digest, f'{group}.json sha256')
        rows = json.loads(data)
        for row in rows:
            key = row['id']
            require(key not in ids, key)
            ids.add(key)
            require(split(row['family']) == group, key)
            gold = recover(row)
            target, source = normalize(gold), normalize(row['text'])
            require(source not in inputs and target not in targets, key)
            inputs.add(source)
            targets.add(target)
            for sig in signatures(row, gold):
                require(fingerprints.setdefault(sig, group) == group, key)
            vector = features(target)
            if group == 'dev':
                reference.append((key, vector))
            else:
                for other, ref in reference:
                    require(not similar(vector, ref), (key, other))
        print(group, len(rows), 'rows,', sum(len(r['errors']) for r in rows), 'labels')
    require(len(ids) >= 3000, 'too few unique rows')
    print('OK:', len(ids), 'unique rows, no matching cross-split signatures or templates')


if __name__ == '__main__':
    audit()
