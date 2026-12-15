export interface SummaryExportData {
  periodLabel: string;
  totalPlays: number;
  scoreSortLabel: string;
  topGames: { name: string; plays: number }[];
  topScores: { title: string; subtitle: string }[];
  topCharts: { label: string; subtitle: string }[];
  activityValues: number[];
  activityLabels: string[];
}

const COLORS = {
  bg: '#081625',
  panel: '#102338',
  card: '#13304f',
  text: '#e6f3f4',
  muted: '#aabed0',
  accent: '#5df3ff',
  line: 'rgba(230, 243, 244, 0.16)',
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

function drawCardShell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  subtitle?: string,
) {
  drawRoundedRect(ctx, x, y, w, h, 20);
  ctx.fillStyle = COLORS.panel;
  ctx.fill();
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = COLORS.accent;
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText(title, x + 24, y + 44);

  if (subtitle) {
    const titleW = ctx.measureText(title).width;
    ctx.fillStyle = COLORS.muted;
    ctx.font = '400 17px system-ui, sans-serif';
    ctx.fillText(subtitle, x + 24 + titleW + 10, y + 44);
  }
}

/**
 * Render a 1080x1080 square Data Summary PNG matching the Android
 * SummaryExportContent layout using Ritsu Web's color palette.
 */
export async function renderSummaryPng(data: SummaryExportData): Promise<Blob> {
  const size = 1080;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  // Background
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, size, size);

  // Header
  drawRoundedRect(ctx, 44, 42, 52, 52, 12);
  ctx.fillStyle = COLORS.panel;
  ctx.fill();
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = COLORS.accent;
  ctx.font = '700 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('律', 70, 69);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = COLORS.text;
  ctx.font = '700 34px system-ui, sans-serif';
  ctx.fillText('Ritsu Web — Data Summary', 112, 74);

  ctx.fillStyle = COLORS.muted;
  ctx.font = '500 20px system-ui, sans-serif';
  ctx.fillText(
    `${data.periodLabel} · ${data.totalPlays} ${data.totalPlays === 1 ? 'play' : 'plays'}`,
    112,
    106,
  );

  const pad = 44;
  const gap = 24;
  const cardW = (size - pad * 2 - gap) / 2;
  const cardH = 420;
  const topY = 140;
  const botY = topY + cardH + gap;

  // 1. Top Games
  drawCardShell(ctx, pad, topY, cardW, cardH, 'Top Games');
  const games = data.topGames.slice(0, 5);
  if (games.length === 0) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = '400 18px system-ui, sans-serif';
    ctx.fillText('No plays in this period.', pad + 24, topY + 100);
  } else {
    games.forEach((g, i) => {
      const ry = topY + 94 + i * 62;
      drawRoundedRect(ctx, pad + 20, ry - 26, cardW - 40, 50, 12);
      ctx.fillStyle = COLORS.card;
      ctx.fill();
      ctx.fillStyle = COLORS.accent;
      ctx.font = '700 20px system-ui, sans-serif';
      ctx.fillText(`#${i + 1}`, pad + 36, ry + 6);
      ctx.fillStyle = COLORS.text;
      ctx.font = '600 19px system-ui, sans-serif';
      ctx.fillText(truncateText(ctx, g.name, cardW - 180), pad + 82, ry + 6);
      ctx.fillStyle = COLORS.muted;
      ctx.font = '500 17px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(`${g.plays}p`, pad + cardW - 36, ry + 6);
      ctx.textAlign = 'left';
    });
  }

  // 2. Top Scores
  const rightX = pad + cardW + gap;
  drawCardShell(ctx, rightX, topY, cardW, cardH, 'Top Scores', data.scoreSortLabel);
  const scores = data.topScores.slice(0, 4);
  if (scores.length === 0) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = '400 18px system-ui, sans-serif';
    ctx.fillText('No scores in this period.', rightX + 24, topY + 100);
  } else {
    scores.forEach((s, i) => {
      const ry = topY + 96 + i * 78;
      drawRoundedRect(ctx, rightX + 20, ry - 28, cardW - 40, 66, 12);
      ctx.fillStyle = COLORS.card;
      ctx.fill();
      ctx.fillStyle = COLORS.text;
      ctx.font = '600 18px system-ui, sans-serif';
      ctx.fillText(truncateText(ctx, s.title, cardW - 72), rightX + 36, ry - 2);
      ctx.fillStyle = COLORS.muted;
      ctx.font = '400 16px system-ui, sans-serif';
      ctx.fillText(truncateText(ctx, s.subtitle, cardW - 72), rightX + 36, ry + 22);
    });
  }

  // 3. Top Charts
  drawCardShell(ctx, pad, botY, cardW, cardH, 'Top Charts');
  const charts = data.topCharts.slice(0, 4);
  if (charts.length === 0) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = '400 18px system-ui, sans-serif';
    ctx.fillText('No charts in this period.', pad + 24, botY + 100);
  } else {
    charts.forEach((c, i) => {
      const ry = botY + 96 + i * 78;
      drawRoundedRect(ctx, pad + 20, ry - 28, cardW - 40, 66, 12);
      ctx.fillStyle = COLORS.card;
      ctx.fill();
      ctx.fillStyle = COLORS.text;
      ctx.font = '600 18px system-ui, sans-serif';
      ctx.fillText(truncateText(ctx, `#${i + 1} ${c.label}`, cardW - 72), pad + 36, ry - 2);
      ctx.fillStyle = COLORS.muted;
      ctx.font = '400 16px system-ui, sans-serif';
      ctx.fillText(truncateText(ctx, c.subtitle, cardW - 72), pad + 36, ry + 22);
    });
  }

  // 4. Activity Bar Chart
  drawCardShell(ctx, rightX, botY, cardW, cardH, 'Activity');
  const vals = data.activityValues.slice(-14);
  const lbls = data.activityLabels.slice(-14);
  const chartX = rightX + 28;
  const chartY = botY + 84;
  const chartW = cardW - 56;
  const chartH = cardH - 140;
  const maxVal = Math.max(...vals, 1);

  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(chartX, chartY);
  ctx.lineTo(chartX, chartY + chartH);
  ctx.lineTo(chartX + chartW, chartY + chartH);
  ctx.stroke();

  if (vals.length > 0) {
    const slotW = chartW / vals.length;
    const barW = Math.max(8, Math.min(28, slotW * 0.62));
    vals.forEach((v, i) => {
      const bh = (v / maxVal) * (chartH - 16);
      const bx = chartX + i * slotW + (slotW - barW) / 2;
      const by = chartY + chartH - bh;
      ctx.fillStyle = COLORS.accent;
      ctx.fillRect(bx, by, barW, bh);
      if (vals.length <= 10 || i === 0 || i === vals.length - 1 || i % 3 === 0) {
        ctx.fillStyle = COLORS.muted;
        ctx.font = '400 13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(lbls[i] ?? '', bx + barW / 2, chartY + chartH + 20);
      }
    });
    ctx.textAlign = 'left';
  }

  // Footer
  ctx.fillStyle = COLORS.muted;
  ctx.font = '400 16px system-ui, sans-serif';
  ctx.fillText('Generated locally in Ritsu Web', pad, size - 18);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode summary PNG'));
    }, 'image/png');
  });
}
