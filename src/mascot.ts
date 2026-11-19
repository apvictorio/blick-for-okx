// The little bull: an original pixel-art character that shows on the lens what the app is doing while you wait
// (listening, working out what you said, sending to OKX, done, didn't get it). Frames are plain data so the test can
// check them without a canvas; it only animates while something is happening, so it costs no Bluetooth at rest.

export type MascotState = 'listening' | 'thinking' | 'sending' | 'done' | 'oops';

/** Head + horns, 17 x 12 cells. '#' body, 's' snout (grey), 'n' nostril (hole). Eyes and legs vary per frame. */
const HEAD = [
  '#...............#',
  '##.............##',
  '.###.........###.',
  '...###########...',
  '..#############..',
  '..#############..', // eyes, top row
  '..#############..', // eyes, bottom row
  '..#############..',
  '..###sssssss###..',
  '..###snsssns###..',
  '..###sssssss###..',
  '...###########...',
];
export const W = 17;
export const H = 15; // head (12) + jump room (1) + legs (2)

const EYES = [5, 11];
const FEET = [4, 5, 11, 12];
const STEP = [3, 4, 12, 13];

export type Eyes = 'open' | 'blink' | 'happy' | 'down';
export type Prop =
  | null
  | { kind: 'waves'; n: number }   // sound coming in
  | { kind: 'dots'; n: number }    // working it out
  | { kind: 'coin'; x: number }    // carrying it to OKX
  | { kind: 'spark'; n: number }   // done
  | { kind: 'ask' };               // didn't get it

export type Frame = { look: -1 | 0 | 1; eyes: Eyes; legs: number[]; jump: boolean; prop: Prop };

const base: Frame = { look: 0, eyes: 'open', legs: FEET, jump: false, prop: null };

/** Frames per state, played in a loop at FRAME_MS. */
export function frames(s: MascotState): Frame[] {
  switch (s) {
    case 'listening':
      return [1, 2, 3, 2].map((n) => ({ ...base, prop: { kind: 'waves', n } }));
    case 'thinking':
      // looks up to one side, then the other, dots fill in, a blink now and then
      return [
        { ...base, look: 1, prop: { kind: 'dots', n: 1 } },
        { ...base, look: 1, prop: { kind: 'dots', n: 2 } },
        { ...base, look: 1, prop: { kind: 'dots', n: 3 } },
        { ...base, look: -1, prop: { kind: 'dots', n: 3 } },
        { ...base, look: -1, eyes: 'blink', prop: { kind: 'dots', n: 0 } },
        { ...base, look: 0, prop: { kind: 'dots', n: 0 } },
      ];
    case 'sending':
      // trots with the coin, which moves out to the right
      return [0, 1, 2, 3].map((x, i) => ({ ...base, look: 1, legs: i % 2 ? STEP : FEET, jump: i % 2 === 1, prop: { kind: 'coin', x } }));
    case 'done':
      return [
        { ...base, eyes: 'happy', jump: true, legs: STEP, prop: { kind: 'spark', n: 1 } },
        { ...base, eyes: 'happy', prop: { kind: 'spark', n: 2 } },
      ];
    case 'oops':
      return [
        { ...base, eyes: 'down', prop: { kind: 'ask' } },
        { ...base, eyes: 'down', look: -1, prop: { kind: 'ask' } },
      ];
  }
}

/** Lit cells of the bull: [col, row, tone]. Tone 2 = body, 1 = snout (grey), 0 = hole (eye, nostril). */
export function cells(f: Frame): [number, number, number][] {
  const out: [number, number, number][] = [];
  const dy = f.jump ? 0 : 1; // standing, the head sits one cell lower; on a step it rises and the legs stretch
  const holes = new Set<string>();
  for (const e of EYES) {
    const x = e + f.look;
    if (f.eyes === 'open') { holes.add(`${x},5`); holes.add(`${x},6`); }
    else if (f.eyes === 'blink' || f.eyes === 'down') holes.add(`${x},6`);
    else { holes.add(`${x},5`); holes.add(`${x - 1},6`); holes.add(`${x + 1},6`); } // happy: ^ ^
  }
  HEAD.forEach((line, y) => {
    [...line].forEach((c, x) => {
      if (c === '.') return;
      const tone = c === 'n' || holes.has(`${x},${y}`) ? 0 : c === 's' ? 1 : 2;
      out.push([x, y + dy, tone]);
    });
  });
  for (const x of f.legs) for (const y of f.jump ? [12, 13, 14] : [13, 14]) out.push([x, y, 2]);
  return out;
}

export const FRAME_MS = 280;      // ~3.5 frames/s: flat images go out in ~100 ms (bench), leaves room for everything else
export const SCALE = 5;
export const SIZE = { w: 192, h: 80 }; // bull (85 x 75) + room for the prop on the right

const TONES = ['#000', '#7a7a7a', '#e8e8e8'];

/** One frame as an image for the lens: white on black, grey becomes a dimmer green on the glasses. */
export function drawMascot(s: MascotState, i: number): HTMLCanvasElement {
  const list = frames(s);
  const f = list[i % list.length];
  const c = document.createElement('canvas');
  c.width = SIZE.w; c.height = SIZE.h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, SIZE.w, SIZE.h);
  const E = SCALE, x0 = 8, y0 = 3;
  for (const [x, y, t] of cells(f)) { ctx.fillStyle = TONES[t]; ctx.fillRect(x0 + x * E, y0 + y * E, E, E); }
  // the prop, drawn in the same chunky cells
  const px = x0 + W * E + 10; // left edge of the prop area (~103)
  const cell = (cx: number, cy: number, tone = 2) => { ctx.fillStyle = TONES[tone]; ctx.fillRect(px + cx * E, y0 + cy * E, E, E); };
  const p = f.prop;
  if (p?.kind === 'waves') {
    ctx.strokeStyle = TONES[2]; ctx.lineWidth = 4;
    for (let k = 0; k < p.n; k++) { ctx.beginPath(); ctx.arc(px - 6, 40, 12 + k * 12, -Math.PI / 3.2, Math.PI / 3.2); ctx.stroke(); }
  } else if (p?.kind === 'dots') {
    for (let k = 0; k < p.n; k++) { cell(k * 3, 3); cell(k * 3 + 1, 3); cell(k * 3, 4); cell(k * 3 + 1, 4); }
  } else if (p?.kind === 'coin') {
    // a coin with a notch, rolling out to the right
    const cx = px + 14 + p.x * 16, cy = 44;
    ctx.fillStyle = TONES[2]; ctx.beginPath(); ctx.arc(cx, cy, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = TONES[1]; ctx.fillRect(cx - 2, cy - 6, 4, 12);
  } else if (p?.kind === 'spark') {
    const at = p.n === 1 ? [[2, 2], [10, 8]] : [[6, 1], [3, 9], [12, 5]];
    for (const [sx, sy] of at) { cell(sx, sy); cell(sx - 1, sy); cell(sx + 1, sy); cell(sx, sy - 1); cell(sx, sy + 1); }
  } else if (p?.kind === 'ask') {
    // a pixel question mark
    for (const [qx, qy] of [[1, 2], [2, 1], [3, 1], [4, 1], [5, 2], [5, 3], [4, 4], [3, 5], [3, 6], [3, 9]]) cell(qx, qy);
  }
  return c;
}
