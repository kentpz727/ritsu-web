export type SummaryExportMode = 'combined' | 'topGames' | 'topScores' | 'topCharts' | 'activity';

export interface SummaryExportData {
  periodLabel: string;
  totalPlays: number;
  scoreSortLabel: string;
  topGames: { name: string; plays: number; configId?: number }[];
  topScores: { title: string; subtitle: string; configId?: number }[];
  topCharts: { label: string; subtitle: string; configId?: number }[];
  gameIcons?: Map<number, Blob | null>;
  activityValues: number[];
  activityLabels: string[];
  mode?: SummaryExportMode;
}

interface ThemePalette {
  bg: string;
  panel: string;
  card: string;
  text: string;
  muted: string;
  accent: string;
  rank: string;
  line: string;
}

function getThemeColors(): ThemePalette {
  const s = getComputedStyle(document.documentElement);
  const pick = (name: string, fallback: string) => s.getPropertyValue(name).trim() || fallback;
  return {
    bg: pick('--bg', '#081625'),
    panel: pick('--panel', '#102338'),
    card: pick('--card', '#13304f'),
    text: pick('--text', '#e6f3f4'),
    muted: pick('--muted', '#aabed0'),
    accent: pick('--accent', '#5df3ff'),
    rank: pick('--rank', '#7ed8fa'),
    line: pick('--line', 'rgba(230, 243, 244, 0.16)'),
  };
}

function withAlpha(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    const n = parseInt(hex[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  return color;
}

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

function drawGameIcon(
  ctx: CanvasRenderingContext2D,
  colors: ThemePalette,
  bmp: ImageBitmap | undefined,
  x: number,
  y: number,
  size: number,
  radius = 8,
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, radius);
  ctx.clip();
  if (bmp) {
    const scale = Math.max(size / bmp.width, size / bmp.height);
    const dw = bmp.width * scale;
    const dh = bmp.height * scale;
    ctx.drawImage(bmp, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh);
  } else {
    ctx.fillStyle = colors.panel;
    ctx.fillRect(x, y, size, size);
    // Simple minimal controller mark matching the app's fallback icon.
    const cx = x + size / 2;
    const cy = y + size / 2;
    const gw = size * 0.56;
    const gh = size * 0.34;
    ctx.fillStyle = colors.accent;
    drawRoundedRect(ctx, cx - gw / 2, cy - gh / 2, gw, gh, gh * 0.45);
    ctx.fill();
    ctx.fillStyle = colors.panel;
    ctx.fillRect(cx - gw * 0.3, cy - gh * 0.08, gw * 0.22, gh * 0.16);
    ctx.fillRect(cx - gw * 0.22, cy - gh * 0.24, gw * 0.06, gh * 0.48);
    ctx.beginPath();
    ctx.arc(cx + gw * 0.2, cy - gh * 0.12, Math.max(1.2, size * 0.045), 0, Math.PI * 2);
    ctx.arc(cx + gw * 0.28, cy + gh * 0.12, Math.max(1.2, size * 0.045), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, radius);
  ctx.strokeStyle = colors.line;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

function drawBackground(ctx: CanvasRenderingContext2D, colors: ThemePalette, w: number, h: number) {
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, colors.panel);
  grad.addColorStop(1, colors.bg);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

function drawHeader(
  ctx: CanvasRenderingContext2D,
  colors: ThemePalette,
  w: number,
  title: string,
  periodLabel: string,
  totalPlays: number,
) {
  const pad = 48;
  // Accent bar
  ctx.fillStyle = colors.accent;
  ctx.fillRect(0, 0, w, 6);

  // Brand mark
  drawRoundedRect(ctx, pad, 38, 56, 56, 14);
  ctx.fillStyle = colors.card;
  ctx.fill();
  ctx.strokeStyle = withAlpha(colors.accent, 0.35);
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = colors.accent;
  ctx.font = '700 32px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('律', pad + 28, 67);

  // Play count pill on the right (measure first so header text truncates cleanly)
  const badgeText = `${totalPlays} ${totalPlays === 1 ? 'play' : 'plays'}`;
  ctx.font = '700 20px system-ui, sans-serif';
  const tw = ctx.measureText(badgeText).width;
  const bw = tw + 32;
  const bx = w - pad - bw;
  const maxTextW = Math.max(80, bx - (pad + 72) - 16);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = colors.text;
  ctx.font = '700 34px system-ui, sans-serif';
  ctx.fillText(truncateText(ctx, title, maxTextW), pad + 72, 66);

  ctx.fillStyle = colors.muted;
  ctx.font = '500 20px system-ui, sans-serif';
  ctx.fillText(truncateText(ctx, periodLabel, maxTextW), pad + 72, 95);

  drawRoundedRect(ctx, bx, 46, bw, 42, 21);
  ctx.fillStyle = colors.card;
  ctx.fill();
  ctx.strokeStyle = withAlpha(colors.accent, 0.4);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = colors.accent;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, bx + bw / 2, 67);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function drawFooter(ctx: CanvasRenderingContext2D, colors: ThemePalette, w: number, h: number) {
  ctx.fillStyle = colors.muted;
  ctx.font = '500 16px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Generated by Ritsu', w / 2, h - 20);
  ctx.textAlign = 'left';
}

function drawCardShell(
  ctx: CanvasRenderingContext2D,
  colors: ThemePalette,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  subtitle?: string,
) {
  drawRoundedRect(ctx, x, y, w, h, 22);
  ctx.fillStyle = colors.panel;
  ctx.fill();
  ctx.strokeStyle = colors.line;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = colors.accent;
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText(title, x + 26, y + 46);

  if (subtitle) {
    const titleW = ctx.measureText(title).width;
    ctx.fillStyle = colors.muted;
    ctx.font = '500 17px system-ui, sans-serif';
    ctx.fillText(subtitle, x + 26 + titleW + 10, y + 46);
  }
}

function drawTopGames(
  ctx: CanvasRenderingContext2D,
  colors: ThemePalette,
  data: SummaryExportData,
  icons: Map<number, ImageBitmap>,
  x: number,
  y: number,
  w: number,
  h: number,
  maxItems: number,
) {
  const games = data.topGames.slice(0, maxItems);
  if (games.length === 0) {
    ctx.fillStyle = colors.muted;
    ctx.font = '400 19px system-ui, sans-serif';
    ctx.fillText('No plays in this period.', x + 26, y + 106);
    return;
  }
  const avail = h - 96;
  const rowGap = Math.min(68, Math.floor(avail / Math.max(games.length, 1)));
  const rowH = Math.min(54, rowGap - 10);
  const maxPlays = Math.max(...games.map((g) => g.plays), 1);
  const iconSize = Math.min(38, rowH - 12);

  games.forEach((g, i) => {
    const ry = y + 72 + i * rowGap;
    ctx.save();
    drawRoundedRect(ctx, x + 22, ry, w - 44, rowH, 12);
    ctx.fillStyle = colors.card;
    ctx.fill();
    ctx.clip();

    // Subtle proportional play-share bar clipped to rounded card corners
    const barW = Math.max(6, (w - 44) * (g.plays / maxPlays));
    ctx.fillStyle = withAlpha(colors.accent, 0.25);
    ctx.fillRect(x + 22, ry + rowH - 4, barW, 4);
    ctx.restore();

    ctx.fillStyle = i === 0 ? colors.accent : colors.rank;
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillText(`#${i + 1}`, x + 36, ry + rowH / 2 + 7);

    const ix = x + 78;
    const iy = ry + (rowH - iconSize) / 2;
    drawGameIcon(ctx, colors, g.configId != null ? icons.get(g.configId) : undefined, ix, iy, iconSize, 8);

    const playsText = `${g.plays} ${g.plays === 1 ? 'play' : 'plays'}`;
    ctx.font = '600 17px system-ui, sans-serif';
    const playsW = ctx.measureText(playsText).width;

    const textX = ix + iconSize + 12;
    ctx.fillStyle = colors.text;
    ctx.font = '600 19px system-ui, sans-serif';
    ctx.fillText(truncateText(ctx, g.name, Math.max(40, w - (textX - x) - playsW - 52)), textX, ry + rowH / 2 + 7);

    ctx.fillStyle = colors.muted;
    ctx.font = '600 17px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(playsText, x + w - 38, ry + rowH / 2 + 7);
    ctx.textAlign = 'left';
  });
}

function drawTopScores(
  ctx: CanvasRenderingContext2D,
  colors: ThemePalette,
  data: SummaryExportData,
  icons: Map<number, ImageBitmap>,
  x: number,
  y: number,
  w: number,
  h: number,
  maxItems: number,
) {
  const scores = data.topScores.slice(0, maxItems);
  if (scores.length === 0) {
    ctx.fillStyle = colors.muted;
    ctx.font = '400 19px system-ui, sans-serif';
    ctx.fillText('No scores in this period.', x + 26, y + 106);
    return;
  }
  const avail = h - 96;
  const rowGap = Math.min(82, Math.floor(avail / Math.max(scores.length, 1)));
  const rowH = Math.min(70, rowGap - 10);
  const iconSize = Math.min(46, rowH - 14);

  scores.forEach((s, i) => {
    const ry = y + 72 + i * rowGap;
    drawRoundedRect(ctx, x + 22, ry, w - 44, rowH, 12);
    ctx.fillStyle = colors.card;
    ctx.fill();

    ctx.fillStyle = i === 0 ? colors.accent : colors.rank;
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillText(`#${i + 1}`, x + 36, ry + rowH / 2 + 7);

    const ix = x + 78;
    const iy = ry + (rowH - iconSize) / 2;
    drawGameIcon(ctx, colors, s.configId != null ? icons.get(s.configId) : undefined, ix, iy, iconSize, 9);

    const textX = ix + iconSize + 12;
    const textW = w - (textX - x) - 36;
    ctx.fillStyle = colors.text;
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText(truncateText(ctx, s.title, textW), textX, ry + 28);

    ctx.fillStyle = colors.muted;
    ctx.font = '400 16px system-ui, sans-serif';
    ctx.fillText(truncateText(ctx, s.subtitle, textW), textX, ry + 52);
  });
}

function drawTopCharts(
  ctx: CanvasRenderingContext2D,
  colors: ThemePalette,
  data: SummaryExportData,
  icons: Map<number, ImageBitmap>,
  x: number,
  y: number,
  w: number,
  h: number,
  maxItems: number,
) {
  const charts = data.topCharts.slice(0, maxItems);
  if (charts.length === 0) {
    ctx.fillStyle = colors.muted;
    ctx.font = '400 19px system-ui, sans-serif';
    ctx.fillText('No charts in this period.', x + 26, y + 106);
    return;
  }
  const avail = h - 96;
  const rowGap = Math.min(82, Math.floor(avail / Math.max(charts.length, 1)));
  const rowH = Math.min(70, rowGap - 10);
  const iconSize = Math.min(46, rowH - 14);

  charts.forEach((c, i) => {
    const ry = y + 72 + i * rowGap;
    drawRoundedRect(ctx, x + 22, ry, w - 44, rowH, 12);
    ctx.fillStyle = colors.card;
    ctx.fill();

    ctx.fillStyle = i === 0 ? colors.accent : colors.rank;
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillText(`#${i + 1}`, x + 36, ry + rowH / 2 + 7);

    const ix = x + 78;
    const iy = ry + (rowH - iconSize) / 2;
    drawGameIcon(ctx, colors, c.configId != null ? icons.get(c.configId) : undefined, ix, iy, iconSize, 9);

    const textX = ix + iconSize + 12;
    const textW = w - (textX - x) - 36;
    ctx.fillStyle = colors.text;
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText(truncateText(ctx, c.label, textW), textX, ry + 28);

    ctx.fillStyle = colors.muted;
    ctx.font = '400 16px system-ui, sans-serif';
    ctx.fillText(truncateText(ctx, c.subtitle, textW), textX, ry + 52);
  });
}

function drawActivity(
  ctx: CanvasRenderingContext2D,
  colors: ThemePalette,
  data: SummaryExportData,
  x: number,
  y: number,
  w: number,
  h: number,
  maxBars: number,
) {
  // Bucket/aggregate long spans instead of silently dropping earlier bars.
  let vals = data.activityValues;
  let lbls = data.activityLabels;
  if (vals.length > maxBars) {
    const groupSize = Math.ceil(vals.length / maxBars);
    const nextV: number[] = [];
    const nextL: string[] = [];
    for (let i = 0; i < vals.length; i += groupSize) {
      const chunk = vals.slice(i, i + groupSize);
      nextV.push(chunk.reduce((a, b) => a + b, 0));
      nextL.push(lbls[i] ?? '');
    }
    vals = nextV;
    lbls = nextL;
  }
  const chartX = x + 54;
  const chartY = y + 86;
  const chartW = w - 86;
  const chartH = h - 144;
  const rawMax = Math.max(...vals, 0);
  const step = rawMax <= 4 ? 1 : Math.ceil(rawMax / 4);
  const maxVal = Math.max(step, Math.ceil(rawMax / step) * step);

  ctx.font = '500 12px system-ui, sans-serif';
  ctx.textAlign = 'right';
  for (let t = 0; t <= maxVal; t += step) {
    const ty = chartY + chartH - (t / maxVal) * (chartH - 16);
    ctx.strokeStyle = t === 0 ? colors.muted : colors.line;
    ctx.lineWidth = t === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(chartX, ty);
    ctx.lineTo(chartX + chartW, ty);
    ctx.stroke();
    ctx.fillStyle = colors.muted;
    ctx.fillText(String(t), chartX - 8, ty + 4);
  }
  ctx.textAlign = 'left';

  ctx.strokeStyle = colors.muted;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(chartX, chartY);
  ctx.lineTo(chartX, chartY + chartH);
  ctx.stroke();

  if (vals.length === 0) {
    ctx.fillStyle = colors.muted;
    ctx.font = '400 19px system-ui, sans-serif';
    ctx.fillText('No activity in this period.', chartX + 12, chartY + chartH / 2);
    return;
  }

  const slotW = chartW / vals.length;
  const barW = Math.max(10, Math.min(42, slotW * 0.62));
  const labelStride = vals.length <= 12 ? 1 : Math.max(3, Math.ceil(vals.length / 6));
  vals.forEach((v, i) => {
    const bh = v > 0 ? Math.max(6, (v / maxVal) * (chartH - 28)) : 0;
    const bx = chartX + i * slotW + (slotW - barW) / 2;
    const by = chartY + chartH - bh;
    if (bh > 0) {
      drawRoundedRect(ctx, bx, by, barW, bh, 4);
      ctx.fillStyle = colors.accent;
      ctx.fill();
      if (vals.length <= 12) {
        ctx.fillStyle = colors.text;
        ctx.font = '600 13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(String(v), bx + barW / 2, by - 6);
      }
    }
    const isLast = i === vals.length - 1;
    const tooCloseToLast = vals.length > 12 && !isLast && vals.length - 1 - i < Math.ceil(labelStride / 2);
    if (i === 0 || isLast || (i % labelStride === 0 && !tooCloseToLast)) {
      ctx.fillStyle = colors.muted;
      ctx.font = '500 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(lbls[i] ?? '', bx + barW / 2, chartY + chartH + 22);
    }
  });
  ctx.textAlign = 'left';
}

/**
 * Render either the 1080x1080 combined SummaryExportContent card or a
 * 1080x720 IndividualExportCard PNG using Ritsu Web's color palette.
 */
export async function renderSummaryPng(data: SummaryExportData): Promise<Blob> {
  const mode = data.mode ?? 'combined';
  const w = 1080;
  const h = mode === 'combined' ? 1080 : 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const colors = getThemeColors();

  const icons = new Map<number, ImageBitmap>();
  if (mode !== 'activity' && data.gameIcons && typeof createImageBitmap === 'function') {
    const needed = new Set<number>();
    for (const g of data.topGames) if (g.configId != null) needed.add(g.configId);
    for (const s of data.topScores) if (s.configId != null) needed.add(s.configId);
    for (const c of data.topCharts) if (c.configId != null) needed.add(c.configId);
    await Promise.all(
      [...needed].map(async (id) => {
        const blob = data.gameIcons?.get(id);
        if (!blob) return;
        try {
          icons.set(id, await createImageBitmap(blob));
        } catch {
          // Ignore corrupt/unreadable icon blobs and use the fallback tile.
        }
      }),
    );
  }

  try {
    drawBackground(ctx, colors, w, h);

    const pad = 48;
    const gap = 24;

    if (mode === 'combined') {
      drawHeader(ctx, colors, w, 'Ritsu Summary', data.periodLabel, data.totalPlays);
      const cardW = (w - pad * 2 - gap) / 2;
      const cardH = 420;
      const topY = 132;
      const botY = topY + cardH + gap;
      const rightX = pad + cardW + gap;

      drawCardShell(ctx, colors, pad, topY, cardW, cardH, 'Top Games');
      drawTopGames(ctx, colors, data, icons, pad, topY, cardW, cardH, 5);

      drawCardShell(ctx, colors, rightX, topY, cardW, cardH, 'Top Scores', data.scoreSortLabel);
      drawTopScores(ctx, colors, data, icons, rightX, topY, cardW, cardH, 4);

      drawCardShell(ctx, colors, pad, botY, cardW, cardH, 'Top Charts');
      drawTopCharts(ctx, colors, data, icons, pad, botY, cardW, cardH, 4);

      drawCardShell(ctx, colors, rightX, botY, cardW, cardH, 'Activity');
      drawActivity(ctx, colors, data, rightX, botY, cardW, cardH, 14);
    } else {
      const titles: Record<Exclude<SummaryExportMode, 'combined'>, [string, string?]> = {
        topGames: ['Top Games', undefined],
        topScores: ['Top Scores', data.scoreSortLabel],
        topCharts: ['Top Charts', undefined],
        activity: ['Activity Graph', undefined],
      };
      const [cardTitle, cardSub] = titles[mode];
      drawHeader(ctx, colors, w, cardTitle, data.periodLabel, data.totalPlays);
      const cw = w - pad * 2;
      const ch = h - 184;
      const cy = 132;
      drawCardShell(ctx, colors, pad, cy, cw, ch, cardTitle, cardSub);
      if (mode === 'topGames') drawTopGames(ctx, colors, data, icons, pad, cy, cw, ch, 7);
      else if (mode === 'topScores') drawTopScores(ctx, colors, data, icons, pad, cy, cw, ch, 6);
      else if (mode === 'topCharts') drawTopCharts(ctx, colors, data, icons, pad, cy, cw, ch, 6);
      else drawActivity(ctx, colors, data, pad, cy, cw, ch, 24);
    }

    drawFooter(ctx, colors, w, h);
  } finally {
    for (const bmp of icons.values()) bmp.close();
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode summary PNG'));
    }, 'image/png');
  });
}
