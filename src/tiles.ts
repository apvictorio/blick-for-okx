// Tiles for the lens menus: square cards with a glyph drawn in code and a name, the selected one lit, the others dim.
// Same idea as the G2 hub's gallery: 4 per screen (the lens takes 4 images, at most 144 px tall), 136 px squares.
// White on black; grey becomes a dimmer green on the glasses.

export type Glyph = 'wallet' | 'swap' | 'coins' | 'star' | 'bolt' | 'bell' | 'news' | 'gear' | 'chat' | 'cart' | 'candles' | 'back' | 'eye' | 'clock';
export const TILE = 136;

const FONT = 'FunnelSans';

/** A glyph centred on (cx, cy), about 44 px. */
function glyph(ctx: CanvasRenderingContext2D, g: Glyph, cx: number, cy: number) {
  ctx.beginPath();
  switch (g) {
    case 'wallet': // a wallet with its clasp
      ctx.roundRect(cx - 22, cy - 15, 44, 32, 5);
      ctx.moveTo(cx - 22, cy - 6); ctx.lineTo(cx + 22, cy - 6);
      ctx.roundRect(cx + 8, cy + 1, 14, 9, 3);
      break;
    case 'swap': // two arrows, one each way
      ctx.moveTo(cx - 20, cy - 8); ctx.lineTo(cx + 18, cy - 8); ctx.moveTo(cx + 10, cy - 16); ctx.lineTo(cx + 19, cy - 8); ctx.lineTo(cx + 10, cy);
      ctx.moveTo(cx + 20, cy + 9); ctx.lineTo(cx - 18, cy + 9); ctx.moveTo(cx - 10, cy + 1); ctx.lineTo(cx - 19, cy + 9); ctx.lineTo(cx - 10, cy + 17);
      break;
    case 'coins': // a stack of coins
      for (const dy of [10, 2, -6]) { ctx.moveTo(cx + 17, cy + dy); ctx.ellipse(cx, cy + dy, 17, 6, 0, 0, Math.PI * 2); }
      ctx.moveTo(cx - 17, cy - 6); ctx.lineTo(cx - 17, cy + 10); ctx.moveTo(cx + 17, cy - 6); ctx.lineTo(cx + 17, cy + 10);
      break;
    case 'star': {
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 9 : 21, a = -Math.PI / 2 + (i * Math.PI) / 5;
        const x = cx + r * Math.cos(a), y = cy + 1 + r * Math.sin(a);
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.closePath();
      break;
    }
    case 'bolt': // the phone's Auto-buy icon
      ctx.moveTo(cx + 4, cy - 22); ctx.lineTo(cx - 14, cy + 3); ctx.lineTo(cx, cy + 3); ctx.lineTo(cx - 4, cy + 22);
      ctx.lineTo(cx + 14, cy - 3); ctx.lineTo(cx, cy - 3); ctx.closePath();
      break;
    case 'bell':
      ctx.moveTo(cx - 15, cy + 10); ctx.lineTo(cx - 15, cy - 3); ctx.arc(cx, cy - 3, 15, Math.PI, 0); ctx.lineTo(cx + 15, cy + 10);
      ctx.lineTo(cx + 19, cy + 14); ctx.lineTo(cx - 19, cy + 14); ctx.closePath();
      ctx.moveTo(cx - 5, cy + 19); ctx.lineTo(cx + 5, cy + 19);
      break;
    case 'clock': { // history: a clock face whose rim turns back, an arrowhead at its open end
      const a0 = Math.PI * 0.85, a1 = a0 + Math.PI * 1.7;
      ctx.arc(cx, cy, 19, a0, a1);
      const ex = cx + 19 * Math.cos(a0), ey = cy + 19 * Math.sin(a0);
      ctx.moveTo(ex - 9, ey + 1); ctx.lineTo(ex, ey); ctx.lineTo(ex + 1, ey - 9);
      ctx.moveTo(cx, cy - 11); ctx.lineTo(cx, cy); ctx.lineTo(cx + 8, cy + 6);
      break;
    }
    case 'news': // a page with a headline and lines
      ctx.roundRect(cx - 18, cy - 20, 36, 40, 4);
      ctx.moveTo(cx - 11, cy - 11); ctx.lineTo(cx + 11, cy - 11);
      for (const dy of [-2, 6, 14]) { ctx.moveTo(cx - 11, cy + dy); ctx.lineTo(cx + 11, cy + dy); }
      break;
    case 'gear':
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        ctx.moveTo(cx + 15 * Math.cos(a), cy + 15 * Math.sin(a)); ctx.lineTo(cx + 21 * Math.cos(a), cy + 21 * Math.sin(a));
      }
      ctx.moveTo(cx + 15, cy); ctx.arc(cx, cy, 15, 0, Math.PI * 2);
      ctx.moveTo(cx + 6, cy); ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      break;
    case 'chat': // a speech bubble with three dots
      ctx.roundRect(cx - 21, cy - 16, 42, 28, 8);
      ctx.moveTo(cx - 8, cy + 12); ctx.lineTo(cx - 13, cy + 21); ctx.lineTo(cx - 1, cy + 12);
      for (const dx of [-9, 0, 9]) { ctx.moveTo(cx + dx + 2.5, cy - 2); ctx.arc(cx + dx, cy - 2, 2.5, 0, Math.PI * 2); }
      break;
    case 'cart':
      ctx.moveTo(cx - 22, cy - 15); ctx.lineTo(cx - 15, cy - 15); ctx.lineTo(cx - 9, cy + 7); ctx.lineTo(cx + 15, cy + 7); ctx.lineTo(cx + 20, cy - 9); ctx.lineTo(cx - 13, cy - 9);
      ctx.moveTo(cx - 3, cy + 15); ctx.arc(cx - 6, cy + 15, 3, 0, Math.PI * 2); ctx.moveTo(cx + 15, cy + 15); ctx.arc(cx + 12, cy + 15, 3, 0, Math.PI * 2);
      break;
    case 'candles': // three candles
      for (const [dx, top, bot] of [[-13, -8, 14], [0, -18, 6], [13, -12, 10]]) {
        ctx.moveTo(cx + dx, cy + top - 5); ctx.lineTo(cx + dx, cy + bot + 5);
        ctx.rect(cx + dx - 4, cy + top, 8, bot - top);
      }
      break;
    case 'back': // a return arrow
      ctx.moveTo(cx - 10, cy - 14); ctx.lineTo(cx - 19, cy - 5); ctx.lineTo(cx - 10, cy + 4);
      ctx.moveTo(cx - 19, cy - 5); ctx.lineTo(cx + 8, cy - 5); ctx.arc(cx + 8, cy + 6, 11, -Math.PI / 2, Math.PI / 2); ctx.lineTo(cx - 6, cy + 17);
      break;
    case 'eye': // the price you watch
      ctx.moveTo(cx - 22, cy); ctx.quadraticCurveTo(cx, cy - 22, cx + 22, cy); ctx.quadraticCurveTo(cx, cy + 22, cx - 22, cy);
      ctx.moveTo(cx + 7, cy); ctx.arc(cx, cy, 7, 0, Math.PI * 2);
      break;
  }
  ctx.stroke();
}

/** Text that fits the width: shrinks a little, then wraps to two lines (the second ellipsized). */
function fitText(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, w: number, size: number, weight = 600, oneLine = false) {
  let s = size;
  ctx.font = `${weight} ${s}px ${FONT}, sans-serif`;
  while (ctx.measureText(text).width > w && s > size - (oneLine ? 6 : 3)) { s--; ctx.font = `${weight} ${s}px ${FONT}, sans-serif`; }
  if (oneLine) { let t = text; while (t.length > 1 && ctx.measureText(t).width > w) t = t.slice(0, -2) + '…'; ctx.fillText(t, cx, y); return; }
  if (ctx.measureText(text).width <= w) { ctx.fillText(text, cx, y); return; }
  const words = text.split(' ');
  let a = '';
  while (words.length && ctx.measureText(`${a} ${words[0]}`.trim()).width <= w) a = `${a} ${words.shift()}`.trim();
  let b = words.join(' ');
  while (b && ctx.measureText(b).width > w) b = b.slice(0, -2) + '…';
  ctx.fillText(a || text, cx, y - s * 0.55); ctx.fillText(b, cx, y + s * 0.55);
}

export type Tile = { name: string; glyph: Glyph; /** a line under the name, e.g. the portfolio total */ sub?: string; /** a count in the corner */ badge?: number };

/** One tile as an image: lit and framed when selected, dimmed otherwise. */
export function drawTile(t: Tile | null, selected = true): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = TILE; c.height = TILE;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, TILE, TILE);
  if (!t) return c;
  const ink = selected ? '#ffffff' : '#4e4e4e';
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.roundRect(2, 2, TILE - 4, TILE - 4, 16);
  ctx.lineWidth = 1.5; ctx.strokeStyle = '#5a5a5a'; ctx.stroke();
  ctx.strokeStyle = ink; ctx.fillStyle = ink; ctx.lineWidth = 3;
  glyph(ctx, t.glyph, TILE / 2, t.sub ? 44 : 50);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (t.sub) {
    fitText(ctx, t.name, TILE / 2, 90, TILE - 16, 16, 500, true);
    fitText(ctx, t.sub, TILE / 2, 114, TILE - 14, 19, 700, true);
  } else {
    fitText(ctx, t.name, TILE / 2, 101, TILE - 14, 17, 600);
  }
  if (t.badge) {
    const r = 12, x = TILE - 24, y = 24;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#000'; ctx.font = `700 15px ${FONT}, sans-serif`;
    ctx.fillText(t.badge > 99 ? '99' : String(t.badge), x, y + 1);
  }
  return c;
}

/** The token logo in grey (the lens is one colour): brightest pixel -> white, dimmed when not selected. */
function greyIcon(img: CanvasImageSource, size: number, level: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2); ctx.clip();
  ctx.drawImage(img, 0, 0, size, size);
  // logos are a coloured disc with a light mark: stretch the disc's tone to black so only the mark shows, then a ring for the disc
  const d = ctx.getImageData(0, 0, size, size);
  const lum = (i: number) => (0.3 * d.data[i] + 0.59 * d.data[i + 1] + 0.11 * d.data[i + 2]) * d.data[i + 3] / 255;
  const tones: number[] = [];
  for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3] > 200) tones.push(lum(i));
  tones.sort((a, b) => a - b);
  const lo = tones[Math.floor(tones.length * 0.5)] ?? 0, hi = tones[tones.length - 1] ?? 255; // the disc is most of the logo
  const flat = hi - lo < 40; // one-tone logo: keep it as it is
  for (let i = 0; i < d.data.length; i += 4) {
    const t = flat ? lum(i) / Math.max(1, hi) : Math.max(0, (lum(i) - lo) / (hi - lo));
    d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.min(1, t) * 255 * level; d.data[i + 3] = 255;
  }
  ctx.putImageData(d, 0, 0);
  if (!flat) {
    ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
    ctx.lineWidth = 2; const g = Math.round(255 * level * 0.7); ctx.strokeStyle = `rgb(${g},${g},${g})`; ctx.stroke();
  }
  return c;
}

export type CoinCard = { ccy: string; value: string; change: string | null; qty: string; icon?: CanvasImageSource | null };

/** One line: logo, ticker, then the 24h move ("▼2,7%"), shrunk together until it fits w. Returns nothing; draws at (x, cy). */
export function coinHeader(ctx: CanvasRenderingContext2D, k: { ccy: string; change: string | null; icon?: CanvasImageSource | null }, x: number, cy: number, w: number, ink: string) {
  const chg = k.change?.replace(/\s+/g, '') ?? '';
  let s = 17, logo = 24;
  const width = () => {
    ctx.font = `700 ${s}px ${FONT}, sans-serif`; const a = ctx.measureText(k.ccy).width;
    ctx.font = `600 ${s - 3}px ${FONT}, sans-serif`; const b = chg ? ctx.measureText(chg).width + 6 : 0;
    return logo + 6 + a + b;
  };
  while (width() > w && s > 11) { s--; logo = Math.max(18, logo - 1); }
  if (k.icon) ctx.drawImage(greyIcon(k.icon, logo, 1), x, cy - logo / 2);
  else {
    ctx.beginPath(); ctx.arc(x + logo / 2, cy, logo / 2 - 1, 0, Math.PI * 2); ctx.lineWidth = 2; ctx.strokeStyle = ink; ctx.stroke();
    ctx.fillStyle = ink; ctx.font = `700 ${Math.round(logo * 0.55)}px ${FONT}, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(k.ccy.replace(/^\+/, '')[0] ?? '', x + logo / 2, cy + 1);
  }
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = ink;
  ctx.font = `700 ${s}px ${FONT}, sans-serif`;
  const tx = x + logo + 6;
  ctx.fillText(k.ccy, tx, cy + 1);
  if (chg) { const a = ctx.measureText(k.ccy).width; ctx.font = `600 ${s - 3}px ${FONT}, sans-serif`; ctx.fillText(chg, tx + a + 6, cy + 1); }
}

/** A coin in the portfolio: logo, ticker and 24h move on top; what it is worth, big; how much you hold under it. */
export function drawCoinCard(k: CoinCard): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = TILE; c.height = TILE;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, TILE, TILE);
  ctx.beginPath(); ctx.roundRect(2, 2, TILE - 4, TILE - 4, 16); ctx.lineWidth = 1.5; ctx.strokeStyle = '#5a5a5a'; ctx.stroke();
  const L = 12, W = TILE - 2 * L;
  coinHeader(ctx, k, L, 32, W, '#ffffff');
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  let s = 22;
  do { ctx.font = `700 ${s}px ${FONT}, sans-serif`; } while (ctx.measureText(k.value).width > W && --s > 13);
  ctx.fillText(k.value, L, 76);
  ctx.fillStyle = '#9a9a9a';
  s = 15;
  do { ctx.font = `500 ${s}px ${FONT}, sans-serif`; } while (ctx.measureText(k.qty).width > W && --s > 11);
  ctx.fillText(k.qty, L, 106);
  return c;
}

/** Home: the coins' header lines (logo, ticker, 24h) for two columns 136 apart, as one image. */
export function coinStrip(coins: { ccy: string; change: string | null; icon?: CanvasImageSource | null }[], w = 272, h = 32): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  coins.slice(0, 2).forEach((k, i) => coinHeader(ctx, k, i * 136 + 2, h / 2, 128, '#ffffff'));
  return c;
}
