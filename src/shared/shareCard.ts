import type { IssueCategory, WeeklyStats } from '../types';

const CATEGORY_RU: Record<IssueCategory, string> = {
  spelling: 'Орфография',
  punctuation: 'Пунктуация',
  logic: 'Логика и анти-вода',
  style: 'Стиль и ритм',
};

/**
 * Generates a crisp 1080x560 PNG summary card of the user's weekly guinea pig stats
 * entirely offline via HTML5 Canvas (0 servers, 0 trackers).
 */
export async function generateWeeklySharePng(
  stats: WeeklyStats,
  rankLabel: string
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 560;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Background (Chistovik warm cream paper)
  ctx.fillStyle = '#FAF8F5';
  ctx.fillRect(0, 0, 1080, 560);

  // Subtle top accent bar (Deep Teal)
  ctx.fillStyle = '#0F766E';
  ctx.fillRect(0, 0, 1080, 14);

  // Main card border
  ctx.strokeStyle = '#E2DCD3';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(36, 44, 1008, 476, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.stroke();

  // Brand title & rank pill
  ctx.fillStyle = '#111816';
  ctx.font = '800 38px "Golos Text", system-ui, -apple-system, sans-serif';
  ctx.fillText('MakeSenseCheck', 84, 122);

  // Rank badge
  ctx.fillStyle = '#CCFBF1';
  ctx.beginPath();
  ctx.roundRect(84, 144, 240, 38, 19);
  ctx.fill();
  ctx.fillStyle = '#0F766E';
  ctx.font = '700 20px "Golos Text", system-ui, sans-serif';
  ctx.fillText(`Ранг: ${rankLabel}`, 104, 170);

  // Cute minimalist orange-white guinea pig face on the right
  ctx.save();
  ctx.translate(820, 96);
  // Ears
  ctx.fillStyle = '#C6652B';
  ctx.beginPath();
  ctx.ellipse(38, 72, 20, 28, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(162, 72, 20, 28, -0.4, 0, Math.PI * 2);
  ctx.fill();
  // Head
  ctx.fillStyle = '#FAF7F2';
  ctx.strokeStyle = 'rgba(17,24,22,0.16)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(100, 90, 68, 62, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Ginger patches
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(100, 90, 68, 62, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#DE7E3C';
  ctx.beginPath();
  ctx.ellipse(46, 56, 42, 46, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(154, 56, 42, 46, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Happy eyes (arcs)
  ctx.strokeStyle = '#111816';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(72, 86, 11, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(128, 86, 11, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
  // Nose & smile
  ctx.fillStyle = '#D97A73';
  ctx.beginPath();
  ctx.ellipse(100, 104, 10, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3B2B26';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(100, 111);
  ctx.lineTo(100, 120);
  ctx.moveTo(100, 120);
  ctx.quadraticCurveTo(92, 127, 84, 122);
  ctx.moveTo(100, 120);
  ctx.quadraticCurveTo(108, 127, 116, 122);
  ctx.stroke();
  ctx.restore();

  // Metrics row (3 cards)
  const metrics = [
    { label: 'Поймано правок за неделю', value: String(stats.fixesApplied) },
    { label: 'Чистых текстов', value: String(stats.cleanChecks) },
    { label: 'Проверено знаков', value: new Intl.NumberFormat('ru-RU').format(stats.charsChecked ?? 0) },
  ];

  metrics.forEach((m, idx) => {
    const x = 84 + idx * 308;
    const y = 230;
    ctx.fillStyle = '#F3EFE9';
    ctx.beginPath();
    ctx.roundRect(x, y, 286, 118, 18);
    ctx.fill();

    ctx.fillStyle = '#111816';
    ctx.font = '800 46px "Golos Text", system-ui, sans-serif';
    ctx.fillText(m.value, x + 22, y + 64);

    ctx.fillStyle = '#52605B';
    ctx.font = '500 17px "Golos Text", system-ui, sans-serif';
    ctx.fillText(m.label, x + 22, y + 96);
  });

  // Top categories line
  const topCats = (Object.entries(stats.byCategory) as Array<[IssueCategory, number]>)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([cat, count]) => `${CATEGORY_RU[cat]}: ${count}`);

  ctx.fillStyle = '#3F4B47';
  ctx.font = '600 20px "Golos Text", system-ui, sans-serif';
  ctx.fillText(
    topCats.length > 0
      ? `Чаще всего правили: ${topCats.join(' · ')}`
      : 'Офлайн-проверка русского текста прямо в полях ввода (0 мс)',
    84,
    396
  );

  // Divider
  ctx.strokeStyle = '#E8E3DC';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(84, 424);
  ctx.lineTo(996, 424);
  ctx.stroke();

  // Signature slogan & URL
  ctx.fillStyle = '#111816';
  ctx.font = 'italic 600 23px "Golos Text", system-ui, sans-serif';
  ctx.fillText('«Морской свинке нужна компания, а тексту — второй взгляд.»', 84, 472);

  ctx.fillStyle = '#0F766E';
  ctx.font = '700 19px "Golos Text", system-ui, sans-serif';
  ctx.fillText('oiltroil.github.io/makesensecheck', 686, 472);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}
