// Images for the lens: white on black, grey levels become green levels on the glasses.
// Big shapes and flat fills are cheap to send; thin detail is expensive, so no grids, no axis labels.

const FONT = 'FunnelSans';
let fontReady: Promise<void> | null = null;

/** OKX's typeface is proprietary; Funnel Sans (OFL) is the closest free match measured. */
export function loadFont(): Promise<void> {
  fontReady ??= new FontFace(FONT, 'url(/fonts/FunnelSans-var.woff2)', { weight: '300 800' })
    .load().then((f) => { document.fonts.add(f); }).catch(() => {});
  return fontReady;
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  return { c, ctx };
}

/** A number (or short text) as large as fits: the one thing the eye should land on. */
export function hero(text: string, w: number, h: number, weight = 600): HTMLCanvasElement {
  const { c, ctx } = canvas(w, h);
  let size = Math.round(h * 0.86);
  ctx.textBaseline = 'alphabetic';
  do { ctx.font = `${weight} ${size}px ${FONT}, sans-serif`; } while (ctx.measureText(text).width > w - 4 && --size > 18);
  const m = ctx.measureText(text);
  const y = Math.round((h + m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  ctx.fillStyle = '#fff';
  ctx.fillText(text, 2, y);
  return c;
}

/** Brightness per asset in the allocation: the lens is one colour, so assets differ by level. */
const SHADES = ['#ffffff', '#a8a8a8', '#646464', '#3a3a3a', '#262626'];

/**
 * Allocation across the lens width (two 288-wide tiles): one bar split by asset, and a legend under it
 * with a swatch, the ticker and the share. Up to 4 assets named; the rest are summed as "Other".
 */
export function allocation(rows: { label: string; value: number }[], w = 576, h = 96): [HTMLCanvasElement, HTMLCanvasElement] {
  const { c, ctx } = canvas(w, h);
  const total = rows.reduce((s, r) => s + r.value, 0);
  if (total > 0) {
    const sorted = [...rows].sort((a, b) => b.value - a.value);
    const shown = sorted.length > 4 ? [...sorted.slice(0, 3), { label: 'Other', value: sorted.slice(3).reduce((s, r) => s + r.value, 0) }] : sorted;
    const pad = 16, gap = 4, barY = 6, barH = 18;
    let x = pad;
    const usable = w - pad * 2 - gap * (shown.length - 1);
    shown.forEach((r, i) => {
      const sw = Math.max(4, Math.round((r.value / total) * usable));
      ctx.fillStyle = SHADES[i];
      ctx.beginPath(); ctx.roundRect(x, barY, Math.min(sw, w - pad - x), barH, 4); ctx.fill();
      x += sw + gap;
    });
    // legend: equal slots, so it never collides however small a share is
    const slot = (w - pad * 2) / shown.length;
    shown.forEach((r, i) => {
      const lx = pad + i * slot, ly = 58;
      ctx.fillStyle = SHADES[i];
      ctx.beginPath(); ctx.roundRect(lx, ly - 14, 14, 14, 3); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = `600 24px ${FONT}, sans-serif`; ctx.textBaseline = 'alphabetic';
      ctx.fillText(r.label, lx + 22, ly);
      ctx.fillStyle = '#9a9a9a'; ctx.font = `500 22px ${FONT}, sans-serif`;
      ctx.fillText(`${Math.round((r.value / total) * 100)}%`, lx + 22, ly + 28);
    });
  }
  const half = (sx: number) => {
    const t = canvas(w / 2, h);
    t.ctx.drawImage(c, sx, 0, w / 2, h, 0, 0, w / 2, h);
    return t.c;
  };
  return [half(0), half(w / 2)];
}

/**
 * 24h area chart across the whole lens width, returned as two 288-wide tiles (an image box is at most 288x144).
 * Bright 3 px line, dim flat fill under it, a dot on the last price. A dashed level (avg cost / alert) is optional.
 */
export function areaChart(values: number[], w = 576, h = 108, level?: number): [HTMLCanvasElement, HTMLCanvasElement] {
  const { c, ctx } = canvas(w, h);
  if (values.length > 1) {
    const all = level ? [...values, level] : values;
    let lo = Math.min(...all), hi = Math.max(...all);
    if (hi === lo) { hi += 1; lo -= 1; }
    const pad = 10;
    const x = (i: number) => pad + (i / (values.length - 1)) * (w - pad * 2 - 10);
    const y = (v: number) => pad + (1 - (v - lo) / (hi - lo)) * (h - pad * 2);
    ctx.beginPath();
    ctx.moveTo(x(0), h);
    values.forEach((v, i) => ctx.lineTo(x(i), y(v)));
    ctx.lineTo(x(values.length - 1), h);
    ctx.closePath();
    ctx.fillStyle = '#1c1c1c'; // dim: on the lens a bright area would compete with the number
    ctx.fill();
    ctx.beginPath();
    values.forEach((v, i) => (i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))));
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.stroke();
    const lx = x(values.length - 1), ly = y(values.at(-1)!);
    ctx.beginPath(); ctx.arc(lx, ly, 6, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    if (level) {
      ctx.setLineDash([8, 8]); ctx.strokeStyle = '#8a8a8a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(pad, y(level)); ctx.lineTo(w - pad, y(level)); ctx.stroke();
    }
  }
  const half = (sx: number) => {
    const t = canvas(w / 2, h);
    t.ctx.drawImage(c, sx, 0, w / 2, h, 0, 0, w / 2, h);
    return t.c;
  };
  return [half(0), half(w / 2)];
}
