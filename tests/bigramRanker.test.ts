import { beforeAll, describe, expect, it } from 'vitest';
import {
  ensureRussianMorphLoaded,
  type RussianMorphAnalyzer,
} from '../src/core/russianMorphAnalyzer';
import { rankInContext } from '../src/core/spellingContext';

let morph: RussianMorphAnalyzer;

beforeAll(async () => {
  const instance = await ensureRussianMorphLoaded();
  if (!instance) throw new Error('Не загружен словарь Az');
  morph = instance;
});

describe('Statistical POS & Lemma Bigram Candidate Ranker', () => {
  it('prefers NOUN over dangling ADJF after preposition before clause boundary', () => {
    const ranked = rankInContext(
      ['предложные', 'предложение', 'предложное'],
      'за',
      'предложние',
      morph,
      { following: 'но', clauseLeft: 'Спасибо за ' }
    );
    expect(ranked[0]).toBe('предложение');
  });

  it('prefers transitive verb over intransitive before a bare accusative object', () => {
    expect(
      rankInContext(['возражает', 'возвращает'], 'сервер', 'возращает', morph, {
        following: 'код',
        clauseLeft: 'Сервер ',
      })[0]
    ).toBe('возвращает');

    expect(
      rankInContext(['покивает', 'покидает', 'покинет'], 'неумолимо', 'покиает', morph, {
        following: 'тело',
        clauseLeft: 'энергия медленно и неумолимо ',
      })[0]
    ).toBe('покидает');
  });

  it('resolves negated genitive trigram (нет + ADJF.gent + NOUN.gent)', () => {
    const ranked = rankInContext(
      ['логик', 'лёгки', 'логики'],
      'никакой',
      'логки',
      morph,
      { following: '', clauseLeft: 'Но ведь в этом нет никакой ' }
    );
    expect(ranked[0]).toBe('логики');
  });

  it('prefers particle/adverb between transitive verb and bare accusative noun', () => {
    const ranked = rankInContext(
      ['имена', 'именно', 'имело'],
      'предпочли',
      'имено',
      morph,
      { following: 'профессию', clauseLeft: 'Почему вы предпочли ' }
    );
    expect(ranked[0]).toBe('именно');
  });

  it('prefers clause-initial nominative noun before genitive noun over gerund', () => {
    const ranked = rankInContext(
      ['держа', 'дверца', 'дёрна'],
      '',
      'дерца',
      morph,
      { following: 'шкафа', clauseLeft: '' }
    );
    expect(ranked[0]).toBe('дверца');
  });

  it('prefers preposition governing right-neighbor case over bare genitive noun', () => {
    const ranked = rankInContext(
      ['веста', 'виста', 'весть', 'вместо'],
      '',
      'весто',
      morph,
      { following: 'своего', clauseLeft: '' }
    );
    expect(ranked[0]).toBe('вместо');
  });

  it('prefers instrumental noun after short passive participle before genitive noun', () => {
    const ranked = rankInContext(
      ['жатой', 'жадной', 'жабой', 'жаждой'],
      'наполнены',
      'жадой',
      morph,
      { following: 'мести', clauseLeft: 'Твои глаза наполнены ' }
    );
    expect(ranked[0]).toBe('жаждой');
  });

  it('prefers ditransitive verb after dative pronoun and impersonal verb after negated clause without plural subject', () => {
    expect(
      rankInContext(['приняли', 'принесли', 'привели'], 'ему', 'принели', morph, {
        following: 'закурить',
        clauseLeft: 'чтобы ему ',
      })[0]
    ).toBe('принесли');

    expect(
      rankInContext(['хотят', 'хватит', 'хамит'], 'не', 'хатит', morph, {
        following: 'и',
        clauseLeft: 'Чтобы удовлетворить его жадность, не ',
      })[0]
    ).toBe('хватит');
  });

  it('uses statistical lemma bigrams for everyday collocations', () => {
    expect(
      rankInContext(['точение', 'течение', 'чтение'], 'в', 'тчение', morph, {
        following: 'часа',
        clauseLeft: 'в ',
      })[0]
    ).toBe('течение');

    expect(
      rankInContext(['частой', 'часовой'], 'по', 'часоой', morph, {
        following: 'стрелке',
        clauseLeft: 'по ',
      })[0]
    ).toBe('часовой');

    expect(
      rankInContext(['новом', 'ночном', 'ночам'], 'на', 'ночом', morph, {
        following: 'небе',
        clauseLeft: 'На ',
      })[0]
    ).toBe('ночном');
  });

  it('preserves pure nouns and modern imperatives without homonym or OOV distortion', () => {
    // Homonymous NOUN+VERB.impr ("печаль") must not outscore pure NOUN ("педаль")
    expect(
      rankInContext(['педаль', 'печаль'], 'вдави', 'пеаль', morph, {
        following: 'газа',
        clauseLeft: 'Вдави ',
      })[0]
    ).toBe('педаль');

    // Out-of-OpenCorpora modern imperative ("запушьте") must still beat "запушите"
    expect(
      rankInContext(['запушьте', 'запушите'], '', 'запуште', morph, {
        following: 'ветку',
        clauseLeft: '',
      })[0]
    ).toBe('запушьте');
  });
});
