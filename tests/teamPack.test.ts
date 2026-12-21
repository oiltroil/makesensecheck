import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { decodeTeamRulesPack, encodeTeamRulesPack } from '../src/core/teamPack';

describe('Shareable Team Rules Pack (msc-pack:v1)', () => {
  it('кодирует и декодирует словарь, стоп-слова, тона сайтов и стиль-гайд без потери данных', async () => {
    const original = {
      customDictionary: ['нейропоиск', 'скрам', 'Скрам'],
      teamStopWords: [
        { word: 'клиент', replacement: 'гость' },
        { word: 'проблемка' },
      ],
      siteTones: {
        'www.mail.yandex.ru': 'formal' as const,
        'app.pachca.com': 'friendly' as const,
      },
      customStyleGuide: 'Пишем на вы с маленькой буквы и без канцелярита.',
    };

    const encoded = await encodeTeamRulesPack(original);
    expect(encoded.startsWith('msc-pack:v1')).toBe(true);
    expect(encoded.length).toBeLessThan(400);

    const decoded = await decodeTeamRulesPack(encoded);
    expect(decoded.customDictionary).toEqual(['нейропоиск', 'скрам']);
    expect(decoded.teamStopWords).toEqual([
      { word: 'клиент', replacement: 'гость' },
      { word: 'проблемка', replacement: undefined },
    ]);
    expect(decoded.siteTones).toEqual({
      'mail.yandex.ru': 'formal',
      'app.pachca.com': 'friendly',
    });
    expect(decoded.customStyleGuide).toBe(original.customStyleGuide);
  });

  it('отклоняет некорректные и повреждённые строки пакета правил', async () => {
    await expect(decodeTeamRulesPack('')).rejects.toThrow();
    await expect(decodeTeamRulesPack('not-a-pack')).rejects.toThrow();
    await expect(decodeTeamRulesPack('msc-pack:v1:!!!invalid!!!')).rejects.toThrow();
  });
});

it('читает оба формата, в том числе пакет от предыдущей версии', async () => {
  const data = Buffer.from(JSON.stringify({ v: 1, d: ['напиток'], s: [['оформить', 'заказать']] }));
  for (const encoded of ['msc-pack:v1:' + deflateRawSync(data).toString('base64url'),
    'msc-pack:v1j:' + data.toString('base64url')]) {
    expect(await decodeTeamRulesPack(encoded)).toMatchObject({
      customDictionary: ['напиток'], teamStopWords: [{ word: 'оформить', replacement: 'заказать' }],
    });
  }
});

it('читает большой поток, отклоняет слишком большой при импорте и при экспорте', async () => {
  const pack = { customDictionary: Array.from({ length: 3000 }, (_, i) => 'слово' + i),
    siteTones: {}, teamStopWords: [], customStyleGuide: '' };
  const compressed = await encodeTeamRulesPack(pack);
  expect(compressed.startsWith('msc-pack:v1:')).toBe(true);
  expect((await decodeTeamRulesPack(compressed)).customDictionary).toHaveLength(3000);
  const tooBig = { ...pack, customDictionary: ['я'.repeat(130000)] };
  await expect(encodeTeamRulesPack(tooBig)).rejects.toThrow(/размер/);
  const bytes = Buffer.from(JSON.stringify({ v: 1, d: tooBig.customDictionary }));
  await expect(decodeTeamRulesPack('msc-pack:v1:' + deflateRawSync(bytes).toString('base64url')))
    .rejects.toThrow(/размер/);
});
