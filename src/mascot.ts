// The little pixel guy, drawn after Ocho Tootmorsel (The Amazing World of Gumball): a stepped 8-bit block with a dark
// side face, two tall white eyes with a bar pupil, a wide base and six stubby legs. It shows on the lens what the app is
// doing while you wait (listening, working out what you said, sending to OKX, done, didn't get it).
// Like Ocho he is deadpan: only the pupils, the legs and a hop move. Frames are plain data so they can be checked
// without a canvas; it only animates while something is happening, so it costs no Bluetooth at rest.

export type MascotState = 'listening' | 'thinking' | 'sending' | 'done' | 'oops';

/**
 * Body, 19 x 11 cells, measured on the reference sprite. 'g' front face (grey), 'k' side face (dark),
 * 'w' eye white. Pupils are cut per frame; legs are drawn below.
 */
const BODY = [
  '...ggggggggkkkk....', // top tier: the side face starts further left up here (the block is seen at an angle)
  '...ggggggggkkkk....',
  '.ggggggggggggkkkk..', // main block
  '.gggwwwgwwwggkkkk..', // eyes: 3 wide, 6 tall
  '.gggwwwgwwwggkkkk..',
  '.gggwwwgwwwggkkkk..',
  '.gggwwwgwwwggkkkk..',
  '.gggwwwgwwwggkkkk..',
  '.gggwwwgwwwggkkkk..',
  '.ggggggggggggkkkk..',
  'ggggggggggggggggggg', // base, wider than the block (more on the right, like the reference)
];
/** Legs, 1 row: three under each side; the step pose shifts them one cell so it reads as scuttling. */
const LEGS_A = 'g.g.g.........g.g.g';
const LEGS_B = '.g.g.g.......g.g.g.';
export const W = 19;
export const H = 13; // hop room (1) + body (11) + legs (1)

const EYES = [4, 8]; // left column of each 3-wide eye
const EYE_TOP = 3, EYE_BOTTOM = 8;

/**
 * open: bar pupil, rows 4-7 · up: the pupil reaches the top of the eye, the "u u" look · low: pupil sunk to the
 * bottom (didn't get it) · shut: the eye closes to one white line (blink)
 */
export type Eyes = 'open' | 'up' | 'low' | 'shut';
export type Prop =
  | null
  | { kind: 'waves'; n: number }   // sound coming in
  | { kind: 'dots'; n: number }    // working it out
  | { kind: 'coin'; x: number }    // carrying it to OKX
  | { kind: 'check' }              // done
  | { kind: 'ask' };               // didn't get it

/** look: pupil to the left / middle / right of the eye · hop: the whole body one cell up, legs off the ground */
export type Frame = { look: -1 | 0 | 1; eyes: Eyes; pose: 0 | 1; hop: boolean; prop: Prop };

const base: Frame = { look: 0, eyes: 'open', pose: 0, hop: false, prop: null };

/** Frames per state, played in a loop at FRAME_MS. */
export function frames(s: MascotState): Frame[] {
  switch (s) {
    case 'listening':
      // staring at you, legs shuffling in place, sound waves come in
      return [1, 2, 3, 2].map((n, i) => ({ ...base, pose: (i % 2) as 0 | 1, prop: { kind: 'waves', n } }));
    case 'thinking':
      return [
        { ...base, look: 1, prop: { kind: 'dots', n: 1 } },
        { ...base, look: 1, prop: { kind: 'dots', n: 2 } },
        { ...base, look: 1, prop: { kind: 'dots', n: 3 } },
        { ...base, look: -1, prop: { kind: 'dots', n: 3 } },
        { ...base, look: -1, eyes: 'shut', prop: { kind: 'dots', n: 0 } },
        { ...base, look: 0, prop: { kind: 'dots', n: 0 } },
      ];
    case 'sending':
      return [0, 1, 2, 3].map((x, i) => ({ ...base, look: 1, pose: (i % 2) as 0 | 1, prop: { kind: 'coin', x } }));
    case 'done':
      return [
        { ...base, eyes: 'up', hop: true, prop: { kind: 'check' } },
        { ...base, eyes: 'up', prop: { kind: 'check' } },
      ];
    case 'oops':
      return [
        { ...base, eyes: 'low', prop: { kind: 'ask' } },
        { ...base, eyes: 'low', look: -1, prop: { kind: 'ask' } },
      ];
  }
}

/** Tones, dark to light: 0 nothing (black), 1 side face, 2 front face, 3 eye white. */
export const Tone = { Off: 0, Side: 1, Face: 2, White: 3 } as const;

/** Lit cells: [col, row, tone]. Eye cells outside the white (pupil, shut lids) come back as Off so the eye reads. */
export function cells(f: Frame): [number, number, number][] {
  const out: [number, number, number][] = [];
  const top = f.hop ? 0 : 1; // row 0 is the hop room
  const eyeTone = (x: number, y: number): number => {
    const e = EYES.find((c) => x >= c && x < c + 3)!;
    if (f.eyes === 'shut') return y === 6 ? Tone.White : Tone.Face; // lids down: one white line left
    const pupilX = e + 1 + f.look;
    const [p0, p1] = f.eyes === 'up' ? [EYE_TOP, 7] : f.eyes === 'low' ? [5, EYE_BOTTOM] : [4, 7];
    return x === pupilX && y >= p0 && y <= p1 ? Tone.Off : Tone.White;
  };
  BODY.forEach((line, y) => {
    [...line].forEach((c, x) => {
      if (c === '.') return;
      const tone = c === 'k' ? Tone.Side : c === 'w' ? eyeTone(x, y) : Tone.Face;
      out.push([x, top + y, tone]);
    });
  });
  [...(f.pose ? LEGS_B : LEGS_A)].forEach((c, x) => { if (c !== '.') out.push([x, top + BODY.length, Tone.Face]); });
  return out;
}

export const FRAME_MS = 280;      // ~3.5 frames/s: flat images go out in ~100 ms (bench), leaves room for everything else
export const SCALE = 5;
export const SIZE = { w: 192, h: 80 }; // Ocho (95 x 65) + room for the prop on the right

/** On the lens grey becomes dimmer green: side face dim, front face mid, eye whites full, like the sprite's values. */
const TONES = ['#000', '#4a4a4a', '#9c9c9c', '#ffffff'];

/** One frame as an image for the lens. */
export function drawMascot(s: MascotState, i: number): HTMLCanvasElement {
  const list = frames(s);
  const f = list[i % list.length];
  const c = document.createElement('canvas');
  c.width = SIZE.w; c.height = SIZE.h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, SIZE.w, SIZE.h);
  const E = SCALE, x0 = 4, y0 = Math.floor((SIZE.h - H * E) / 2);
  for (const [x, y, t] of cells(f)) {
    if (t === Tone.Off) continue;
    ctx.fillStyle = TONES[t]; ctx.fillRect(x0 + x * E, y0 + y * E, E, E);
  }
  // the prop, drawn in the same chunky cells
  const px = x0 + W * E + 8; // left edge of the prop area (~107)
  const P = 5;
  const cell = (cx: number, cy: number, tone: number = Tone.White) => { ctx.fillStyle = TONES[tone]; ctx.fillRect(px + cx * P, y0 + cy * P, P, P); };
  const p = f.prop;
  if (p?.kind === 'waves') {
    ctx.strokeStyle = TONES[Tone.White]; ctx.lineWidth = 4;
    for (let k = 0; k < p.n; k++) { ctx.beginPath(); ctx.arc(px - 6, 40, 12 + k * 12, -Math.PI / 3.2, Math.PI / 3.2); ctx.stroke(); }
  } else if (p?.kind === 'dots') {
    for (let k = 0; k < p.n; k++) { cell(k * 3, 5); cell(k * 3 + 1, 5); cell(k * 3, 6); cell(k * 3 + 1, 6); }
  } else if (p?.kind === 'coin') {
    // a coin with a notch, rolling out to the right
    const cx = px + 14 + p.x * 16, cy = 42;
    ctx.fillStyle = TONES[Tone.White]; ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = TONES[Tone.Face]; ctx.fillRect(cx - 2, cy - 6, 4, 12);
  } else if (p?.kind === 'check') {
    // a pixel check mark
    for (const [kx, ky] of [[1, 6], [2, 7], [3, 8], [4, 7], [5, 6], [6, 5], [7, 4], [8, 3], [9, 2]]) { cell(kx, ky); cell(kx, ky + 1); }
  } else if (p?.kind === 'ask') {
    // a pixel question mark
    for (const [qx, qy] of [[1, 3], [2, 2], [3, 2], [4, 2], [5, 3], [5, 4], [4, 5], [3, 6], [3, 7], [3, 10]]) cell(qx, qy);
  }
  return c;
}
