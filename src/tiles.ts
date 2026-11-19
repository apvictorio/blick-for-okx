// Tiles for the lens menus: square cards with a glyph drawn in code and a name, the selected one lit, the others dim.
// Same idea as the G2 hub's gallery: 4 per screen (the lens takes 4 images, at most 144 px tall), 136 px squares.
// White on black; grey becomes a dimmer green on the glasses.

export type Glyph = 'wallet' | 'swap' | 'coins' | 'star' | 'bolt' | 'bell' | 'news' | 'gear' | 'chat' | 'cart' | 'candles' | 'back' | 'eye';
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
export function drawTile(t: Tile | null, selected: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = TILE; c.height = TILE;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, TILE, TILE);
  if (!t) return c;
  const ink = selected ? '#ffffff' : '#4e4e4e';
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.roundRect(2, 2, TILE - 4, TILE - 4, 16);
  ctx.lineWidth = selected ? 3 : 1.5; ctx.strokeStyle = selected ? ink : '#2c2c2c'; ctx.stroke();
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
