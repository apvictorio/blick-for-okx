// Images for the lens: white on black, grey levels become green levels on the glasses.
import { fmt as fmtAny, fmtSig as fmtSigAny, lensLocale } from './i18n';
const fmt = (n: number, min = 0, max = min) => fmtAny(n, min, max, lensLocale());
const fmtSig = (n: number, sig: number) => fmtSigAny(n, sig, lensLocale());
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

export type Candle = { open: number; high: number; low: number; close: number; time?: number };
/** Chart reading drawn over the candles: zones as bands, a trend line between two (time, price) points. */
export type Overlay = {
  zones?: { lo: number; hi: number; name: string }[];
  trend?: { from: { time: number; price: number }; to: { time: number; price: number } } | null;
};

/** Round price levels inside [lo, hi]: steps of 1, 2, 2.5 or 5 x 10^k, about `count` of them. */
export function niceLevels(lo: number, hi: number, count: number): number[] {
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

/**
 * TradingView-style candles for the lens, as two 288-wide tiles (left = older candles, right = recent + price axis).
 * One colour, so the classic convention: HOLLOW = up, FILLED = down. The last price is a dashed line ending in an
 * inverted tag on the axis. Only the right tile changes while the last candle moves: send just that one.
 */
export function candleChart(rows: Candle[], w = 576, h = 144, livePrice?: number, overlay?: Overlay): [HTMLCanvasElement, HTMLCanvasElement] {
  const { c, ctx } = canvas(w, h);
  const axisW = 84, pad = 8;
  const plotW = w - axisW - pad;
  if (rows.length > 1) {
    const data = rows.map((r, i) => (i === rows.length - 1 && livePrice ? { ...r, close: livePrice, high: Math.max(r.high, livePrice), low: Math.min(r.low, livePrice) } : r));
    let lo = Math.min(...data.map((d) => d.low)), hi = Math.max(...data.map((d) => d.high));
    // a reading's nearest zones should be visible even if the candles don't reach them
    for (const z of overlay?.zones ?? []) { if (z.hi > hi && z.lo < hi + (hi - lo) * 0.5) hi = z.hi; if (z.lo < lo && z.hi > lo - (hi - lo) * 0.5) lo = z.lo; }
    const span = hi - lo || hi * 0.01;
    lo -= span * 0.06; hi += span * 0.06;
    const y = (v: number) => pad + (1 - (v - lo) / (hi - lo)) * (h - pad * 2);
    const label = (v: number) => (v >= 1000 ? fmt(Math.round(v)) : v >= 1 ? fmt(v, 2) : fmtSig(v, 3));
    const lastV = data.at(-1)!.close, ly = y(lastV);
    const levels = niceLevels(lo, hi, 4).map((v) => ({ v, gy: Math.round(y(v)) + 0.5 })).filter((l) => l.gy > pad + 4 && l.gy < h - pad - 2);

    // 1. grid: round price levels, faint, behind everything
    ctx.strokeStyle = '#3c3c3c'; ctx.lineWidth = 1; ctx.setLineDash([2, 4]);
    for (const l of levels) { ctx.beginPath(); ctx.moveTo(pad, l.gy); ctx.lineTo(w - axisW, l.gy); ctx.stroke(); }
    ctx.setLineDash([]);

    const step = plotW / data.length;

    // 1b. reading: zones as dim bands with their name, then the trend line (under the candles)
    for (const z of overlay?.zones ?? []) {
      const top = y(z.hi), bot = y(z.lo);
      if (bot < 0 || top > h) continue;
      ctx.fillStyle = '#262626'; ctx.fillRect(pad, Math.max(0, top), plotW, Math.min(h, bot) - Math.max(0, top));
      ctx.fillStyle = '#9a9a9a'; ctx.font = `600 15px ${FONT}, sans-serif`; ctx.textBaseline = 'middle';
      ctx.fillText(z.name, pad + 4, Math.min(h - 8, Math.max(8, (top + bot) / 2)));
    }
    const tr = overlay?.trend;
    if (tr && rows[0]?.time && rows.length > 1) {
      // x by time: candles are evenly spaced, so time maps linearly onto the candle index
      const t0 = rows[0].time!, dt = (rows.at(-1)!.time! - t0) / (rows.length - 1);
      const xAt = (t: number) => pad + ((t - t0) / dt) * step + step / 2;
      const pAt = (t: number) => tr.from.price + ((tr.to.price - tr.from.price) * (t - tr.from.time)) / (tr.to.time - tr.from.time || 1);
      const tStart = Math.max(tr.from.time, t0), tEnd = rows.at(-1)!.time! + dt;
      ctx.strokeStyle = '#d0d0d0'; ctx.lineWidth = 2; ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(xAt(tStart), y(pAt(tStart))); ctx.lineTo(Math.min(w - axisW, xAt(tEnd)), y(pAt(tEnd))); ctx.stroke();
    }

    // 2. candles: hollow = up, filled = down
    const body = Math.max(3, Math.floor(step * 0.62));
    data.forEach((d, i) => {
      const cx = Math.round(pad + i * step + step / 2);
      const up = d.close >= d.open;
      const top = y(Math.max(d.open, d.close)), bot = y(Math.min(d.open, d.close));
      const bh = Math.max(2, bot - top);
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff';
      ctx.fillRect(cx - 1, y(d.high), 2, Math.max(1, top - y(d.high)));        // upper wick
      ctx.fillRect(cx - 1, top + bh, 2, Math.max(1, y(d.low) - (top + bh)));   // lower wick
      if (up) { ctx.lineWidth = 2; ctx.strokeRect(cx - body / 2 + 1, top + 1, body - 2, Math.max(1, bh - 2)); }
      else ctx.fillRect(cx - body / 2, top, body, bh);
    });

    // 3. axis labels on the levels, then the last price: dashed line + inverted tag (the tag wins over a label)
    ctx.font = `500 17px ${FONT}, sans-serif`; ctx.textBaseline = 'middle';
    const ax = w - axisW + 6;
    ctx.fillStyle = '#8a8a8a';
    for (const l of levels) if (Math.abs(l.gy - ly) >= 18) ctx.fillText(label(l.v), ax, l.gy);
    ctx.setLineDash([4, 5]); ctx.strokeStyle = '#9a9a9a'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pad, ly); ctx.lineTo(w - axisW, ly); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect(w - axisW + 1, ly - 12, axisW - 3, 24, 4); ctx.fill();
    ctx.fillStyle = '#000'; ctx.font = `700 17px ${FONT}, sans-serif`; ctx.fillText(label(lastV), ax, ly + 1);
  }
  const half = (sx: number) => {
    const t = canvas(w / 2, h);
    t.ctx.drawImage(c, sx, 0, w / 2, h, 0, 0, w / 2, h);
    return t.c;
  };
  return [half(0), half(w / 2)];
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
