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
