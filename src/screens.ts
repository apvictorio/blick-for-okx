// Screen layer: draws on the G2 (when the Even bridge exists) and mirrors on a 576x288 HTML preview.
// Every bridge call goes through one queue with a timeout: the bridge can't take two calls at once,
// and a call that never answers must not freeze the ones after it.
//
// What the lens can't do, and how this file deals with it (Even docs, community G2 notes, earlier G2 work):
// - one proportional font, one size: anything big (a price, a chart) is an IMAGE (max 288x144, 4 per page)
// - characters missing from the font are dropped silently: lensSafe() drops them here too
// - no background fill: borders, brightness (textColor 0-4) and images are the only hierarchy
// - images cost Bluetooth time (~100 ms flat, +~35 ms per kB of detail): one queue, latest wins, never resend
import {
  CreateStartUpPageContainer,
  ImageContainerProperty,
  ImageRawDataUpdate,
  ListContainerProperty,
  ListItemContainerProperty,
  MenuContainerProperty,
  MenuItemProperty,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk';
import { trLens as tr } from './i18n';

const CALL_TIMEOUT_MS = 8000;

/** pad: inner padding without a border, so text doesn't move when a border comes and goes (list rows). */
/** asIs: shown as written, never translated (news titles from OKX). borderColor: 0-4, a dim frame for cards not selected. */
export type Box = { id: number; name: string; x: number; y: number; w: number; h: number; brightness?: number; border?: boolean; borderColor?: number; pad?: number; asIs?: boolean };
export type Img = { id: number; name: string; x: number; y: number; w: number; h: number };
export type List = { id: number; name: string; x: number; y: number; w: number; h: number; items: string[] };
export type MenuItem = { id: number; label: string };
export type Layout = { name: string; boxes: Box[]; images?: Img[]; list?: List; menu?: MenuItem[] };

/** Glyphs the G2 firmware font has (community glyph table). Anything else renders as nothing on the lens. */
const SAFE = /[\n\x20-\x7E -§©-®°-³¶-·¹-ÿ←-↙⇒⇔─-┃┌-╋═╞╡╪╭-╳▁-▏▒▔▕■□▣-▩▲△▶▷▼▽◀◁◆-◈◊○◌◎●◐◑◢-◥◯★☆☉☎☏☜☞♠♡♣♤♥♧†※™∞⁰⁴-⁹₀-₉⅛]/u;

/** Characters the font lacks but that carry meaning: written with one it has (a dropped minus turns a loss into a gain). */
const LENS_SUB: Record<string, string> = { '\u2212': '-', '\u2013': '-', '\u2014': '-', '\u2009': ' ', '\u202f': ' ', '\u2026': '...', '\u2018': "'", '\u2019': "'", '\u201c': '"', '\u201d': '"' };

export function lensSafe(s: string): string {
  s = s.replace(/[\u2212\u2013\u2014\u2009\u202f\u2026\u2018\u2019\u201c\u201d]/g, (c) => LENS_SUB[c]);
  let out = '';
  const dropped = new Set<string>();
  for (const ch of s) { if (SAFE.test(ch)) out += ch; else dropped.add(ch); }
  if (dropped.size) console.warn('not in the G2 font, dropped:', [...dropped].join(' '));
  return out;
}

const BORDER = { borderWidth: 2, borderColor: 4, borderRadius: 8, paddingLength: 8 };

/** Empty full-screen text box behind everything that receives the gestures (the firmware scrolls the capturing box's text). */
const GESTURES: Box = { id: 1, name: 'gestures', x: 0, y: 0, w: 576, h: 288 };

export class Screens {
  private created = false;
  private current = '';
  private layout: Layout | null = null;
  private content = new Map<number, string>();
  private queue: Promise<unknown> = Promise.resolve();
  private generation = 0;
  private sentImg = new Map<string, string>();      // last PNG the glasses accepted, per image box
  private pendingImg = new Map<string, string>();   // latest PNG requested (the ones in between are dropped)
  private sendingImg = false;
  onError?: (msg: string) => void;

  constructor(private bridge: EvenAppBridge | null, private preview: HTMLElement) {}

  private call<T>(fn: () => Promise<T>): Promise<T> {
    const limited = () => Promise.race([
      fn(),
      new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`no answer in ${CALL_TIMEOUT_MS} ms`)), CALL_TIMEOUT_MS)),
    ]);
    const p = this.queue.then(limited, limited);
    this.queue = p.catch(() => {});
    return p;
  }

  showing(name: string) { return this.current === name; }

  /** Other bridge calls (microphone) go through the same queue as drawing. */
  run<T>(fn: () => Promise<T>): Promise<T> { return this.call(fn); }

  private lastRaw: Record<string, string> = {};

  /** The next show() rebuilds the whole page (a new language: the menu labels go out only with a rebuild). */
  forget() { this.current = ''; }

  /** The page on the glasses again from its English texts, in the interface language now (a note, a text page). */
  async refresh() { if (this.layout) { this.forget(); await this.show(this.layout, this.lastRaw); } }

  /** Same layout: only changed texts are sent (~50-95 ms each, no flicker). New layout: page rebuilt (~100 ms) and images resent. */
  async show(l: Layout, raw: Record<string, string>) {
    this.lastRaw = raw;
    // every text goes out in the interface language (i18n.ts), then through the G2 font filter
    const asIs = new Set(l.boxes.filter((b) => b.asIs).map((b) => b.name));
    const texts = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, lensSafe(asIs.has(k) ? v : tr(v))]));
    if (this.current === l.name) {
      for (const b of l.boxes) await this.text(b, texts[b.name] ?? '');
      return;
    }
    this.current = l.name;
    this.layout = l;
    this.generation++;
    this.content.clear();
    this.sentImg.clear();
    this.pendingImg.clear();
    for (const b of l.boxes) this.content.set(b.id, texts[b.name] ?? '');
    this.drawPreview(l, texts);
    if (!this.bridge) return;
    const bridge = this.bridge;
    // a list captures gestures itself (and moves its selection in firmware, no Bluetooth); otherwise the empty box does
    const boxes = l.list ? l.boxes : [GESTURES, ...l.boxes];
    const textObject = boxes.map((b) => new TextContainerProperty({
      xPosition: b.x, yPosition: b.y, width: b.w, height: b.h,
      containerID: b.id, containerName: b.name, zOrderIndex: b === GESTURES ? 0 : b.id,
      content: b === GESTURES ? '' : (texts[b.name] ?? ''), textColor: b.brightness ?? 4,
      isEventCapture: b === GESTURES ? 1 : 0,
      ...(b.border ? { ...BORDER, ...(b.borderColor !== undefined ? { borderColor: b.borderColor } : {}), ...(b.pad !== undefined ? { paddingLength: b.pad } : {}) } : b.pad ? { borderWidth: 0, paddingLength: b.pad } : {}),
    } as any));
    const imageObject = (l.images ?? []).map((q) => new ImageContainerProperty({
      xPosition: q.x, yPosition: q.y, width: q.w, height: q.h, containerID: q.id, containerName: q.name, zOrderIndex: q.id,
    } as any));
    const listObject = l.list ? [new ListContainerProperty({
      xPosition: l.list.x, yPosition: l.list.y, width: l.list.w, height: l.list.h,
      containerID: l.list.id, containerName: l.list.name, zOrderIndex: l.list.id,
      isEventCapture: 1, borderWidth: 0, paddingLength: 4,
      itemContainer: new ListItemContainerProperty({ itemCount: l.list.items.length, itemWidth: l.list.w - 8, isItemSelectBorderEn: 1, itemName: l.list.items.map((x) => lensSafe(tr(x))) } as any),
    } as any)] : [];
    const menuObject = l.menu?.length
      ? new MenuContainerProperty({ menuItems: l.menu.map((m) => new MenuItemProperty({ itemID: m.id, itemName: lensSafe(tr(m.label)) } as any)) })
      : undefined;
    const page: any = {
      containerTotalNum: textObject.length + imageObject.length + listObject.length,
      textObject, imageObject, listObject, ...(menuObject ? { menuObject } : {}),
    };
    await this.call(async () => {
      if (!this.created) {
        const r = await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page));
        // the page can only be created once per session; after a reload it already exists
        this.created = r === StartUpPageCreateResult.success || await bridge.rebuildPageContainer(new RebuildPageContainer(page));
      } else {
        this.created = await bridge.rebuildPageContainer(new RebuildPageContainer(page));
      }
      if (!this.created) this.onError?.(`glasses refused screen "${l.name}"`);
    }).catch((e) => this.onError?.(`screen "${l.name}": ${e}`));
  }

  /** Sends a canvas (white on black) to an image box of the current layout. Same image twice is never resent. */
  image(name: string, canvas: HTMLCanvasElement) {
    const q = this.layout?.images?.find((i) => i.name === name);
    if (!q) return;
    const png = canvas.toDataURL('image/png');
    this.mirror(q, canvas);
    if (!this.bridge) return;
    if (this.sentImg.get(name) === png) { this.pendingImg.delete(name); return; }
    this.pendingImg.set(name, png);
    if (!this.sendingImg) void this.drainImages();
  }

  private async drainImages() {
    const bridge = this.bridge!;
    this.sendingImg = true;
    try {
      while (this.pendingImg.size) {
        const [name, png] = this.pendingImg.entries().next().value as [string, string];
        this.pendingImg.delete(name);
        const q = this.layout?.images?.find((i) => i.name === name);
        if (!q) continue;
        const gen = this.generation;
        // a list of bytes: the Even app refuses base64 for images on device (earlier G2 work)
        const bytes = Array.from(atob(png.slice(png.indexOf(',') + 1)), (c) => c.charCodeAt(0));
        const ok = await this.call(() => bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: q.id, containerName: q.name, imageData: bytes } as any)))
          .then(() => true, () => false);
        if (gen === this.generation && ok) this.sentImg.set(name, png);
      }
    } finally { this.sendingImg = false; }
  }

  private async text(b: Box, s: string) {
    if (this.content.get(b.id) === s) return;
    this.content.set(b.id, s);
    const el = this.preview.querySelector<HTMLElement>(`[data-id="${b.id}"]`);
    if (el) el.textContent = s;
    const bridge = this.bridge;
    if (!bridge) return;
    await this.call(() => bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: b.id, containerName: b.name, content: s })))
      .catch(() => this.content.delete(b.id)); // retried on the next update
  }

  private mirror(q: Img, canvas: HTMLCanvasElement) {
    const target = this.preview.querySelector<HTMLCanvasElement>(`canvas[data-img="${q.name}"]`);
    const ctx = target?.getContext('2d');
    if (ctx) { ctx.clearRect(0, 0, q.w, q.h); ctx.drawImage(canvas, 0, 0); target!.dataset.v = String((Number(target!.dataset.v) || 0) + 1); } // tells the dev mirror (pixels make no mutation)
  }

  private drawPreview(l: Layout, texts: Record<string, string>) {
    const els: HTMLElement[] = [];
    for (const q of l.images ?? []) {
      const c = document.createElement('canvas');
      c.width = q.w; c.height = q.h; c.dataset.img = q.name; c.className = 'img';
      Object.assign(c.style, { left: `${q.x}px`, top: `${q.y}px`, width: `${q.w}px`, height: `${q.h}px` });
      els.push(c);
    }
    for (const b of l.boxes) {
      const el = document.createElement('div');
      el.dataset.id = String(b.id);
      el.className = 'box' + (b.border ? ' bordered' : b.pad ? ' padded' : '');
      if (b.pad !== undefined) el.style.padding = `${b.pad}px`;
      if (b.border && b.borderColor !== undefined) el.style.borderColor = `color-mix(in srgb, var(--lens) ${[18, 35, 55, 78, 100][b.borderColor]}%, transparent)`;
      Object.assign(el.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, opacity: String([0.18, 0.35, 0.55, 0.78, 1][b.brightness ?? 4]) });
      el.textContent = texts[b.name] ?? '';
      els.push(el);
    }
    if (l.list) {
      const el = document.createElement('div');
      el.className = 'box list';
      Object.assign(el.style, { left: `${l.list.x}px`, top: `${l.list.y}px`, width: `${l.list.w}px`, height: `${l.list.h}px` });
      el.replaceChildren(...l.list.items.map((t, i) => { const d = document.createElement('div'); d.textContent = lensSafe(t); d.dataset.item = String(i); return d; }));
      els.push(el);
    }
    this.preview.replaceChildren(...els);
    const menu = document.getElementById('menu');
    if (menu) menu.replaceChildren(...(l.menu ?? []).map((m) => {
      const btn = document.createElement('button');
      btn.className = 'btn'; btn.textContent = m.label; btn.dataset.menu = String(m.id);
      return btn;
    }));
  }

  /** Browser preview only: on the glasses the firmware moves the list highlight. */
  previewSelect(i: number) {
    this.preview.querySelectorAll<HTMLElement>('[data-item]').forEach((d) => d.classList.toggle('sel', d.dataset.item === String(i)));
  }
}

// ---------- layouts (576 x 288; 16 px safe margin). Up to 4 images + 8 other containers.
const M = 16;

export const L_LOADING: Layout = { name: 'loading', boxes: [
  { id: 2, name: 'title', x: M, y: 110, w: 544, h: 40 },
  { id: 3, name: 'sub', x: M, y: 150, w: 544, h: 40, brightness: 2 },
] };

/** Level 1, Home: what the portfolio is worth, how it moved, and how it is split between assets. Nothing else. */
// The total big; under it up to four coins: logo, ticker and 24h as images (redrawn at most every 30 s), worth and
// quantity as text (follows the price at text cost).
export const L_HOME = (menu: MenuItem[]): Layout => ({ name: 'home', menu, boxes: [
  { id: 2, name: 'label', x: M, y: 8, w: 300, h: 32, brightness: 2 },
  { id: 3, name: 'chg', x: 360, y: 8, w: 200, h: 32, brightness: 3 },
  ...[0, 1, 2, 3].map((i): Box => ({ id: 4 + i, name: `col${i}`, x: M + i * 136, y: 182, w: 134, h: 72, brightness: 3 })),
], images: [
  { id: 8, name: 'hero', x: M, y: 40, w: 288, h: 84 },
  { id: 9, name: 'coinsL', x: M, y: 140, w: 272, h: 32 },
  { id: 10, name: 'coinsR', x: M + 272, y: 140, w: 272, h: 32 },
] });

/** Levels 2 and 4 (your assets, market, actions): a title that says where you are + the native list. */
/**
 * Levels 2 and 4 (your assets, watchlist, all coins, actions): a list that starts at the top and a frame that moves
 * down it; the rows scroll only when the frame passes the last visible row. Built from one box per row instead of
 * the firmware's native list, which moves its highlight without telling the app (only the ends of the list send an
 * event), so neither the app nor the phone mirror could know what was selected. Moving the frame rebuilds the page
 * (~0.1 s): the border is set when a box is created.
 */
export const PICK_ROWS = 5;
export const L_PICK = (first: number, selRow: number, rows: number): Layout => ({
  name: `pick:${first}:${selRow}:${rows}`,
  boxes: [
    { id: 2, name: 'title', x: M, y: 8, w: 544, h: 34, brightness: 2 },
    ...Array.from({ length: rows }, (_, i): Box => ({
      // 44 px rows: inner height 44 - 2x6 = 32 holds one line (at 38 px with padding 10 the text overflowed and the
      // firmware drew a scrollbar on every row). 6 = border 2 + padding 4, so the text never moves with the frame.
      id: 3 + i, name: `row${i}`, x: M, y: 46 + i * 46, w: 544, h: 44,
      ...(i === selRow ? { border: true, pad: 4 } : { pad: 6, brightness: 3 }),
    })),
  ],
});

/** Level 3, a coin: name + timeframe and 24h on one quiet line, the price BIG, the candles, a dim line of what you hold. */
export const L_COIN = (menu: MenuItem[]): Layout => ({ name: 'coin', menu, boxes: [
  { id: 2, name: 'label', x: M, y: 6, w: 300, h: 32, brightness: 2 },
  { id: 3, name: 'chg', x: 400, y: 6, w: 160, h: 32, brightness: 3 },
  { id: 4, name: 'foot', x: M, y: 252, w: 544, h: 32, brightness: 2 },
], images: [
  { id: 5, name: 'hero', x: M, y: 36, w: 280, h: 60 },
  { id: 6, name: 'chartL', x: 0, y: 104, w: 288, h: 144 },
  { id: 7, name: 'chartR', x: 288, y: 104, w: 288, h: 144 },
] });

/** Chart reading: the candles with zones and trend line, and up to three plain sentences under them. */
export const L_READ: Layout = { name: 'read', boxes: [
  { id: 2, name: 'label', x: M, y: 6, w: 544, h: 30, brightness: 2 },
  { id: 3, name: 'lines', x: M, y: 186, w: 544, h: 98, brightness: 3 },
], images: [
  { id: 4, name: 'chartL', x: 0, y: 36, w: 288, h: 144 },
  { id: 5, name: 'chartR', x: 288, y: 36, w: 288, h: 144 },
] };

/** Amount: how much to buy or sell. The value BIG, what it means under it, the steps the ring moves through. */
export const L_AMOUNT: Layout = { name: 'amount', boxes: [
  { id: 2, name: 'label', x: M, y: 8, w: 544, h: 32, brightness: 3 },
  { id: 3, name: 'sub', x: M, y: 136, w: 544, h: 34, brightness: 3 },
  { id: 4, name: 'steps', x: M, y: 186, w: 544, h: 34, brightness: 2 },
  { id: 5, name: 'foot', x: M, y: 248, w: 544, h: 34, brightness: 2 },
], images: [
  { id: 6, name: 'hero', x: M, y: 42, w: 288, h: 88 },
] };

/** Order confirmation: what you do in words, the amount BIG, details, countdown. */
export const L_CONFIRM: Layout = { name: 'confirm', boxes: [
  { id: 2, name: 'frame', x: M, y: 8, w: 544, h: 196, border: true },
  { id: 3, name: 'verb', x: 34, y: 22, w: 508, h: 36, brightness: 3 },
  { id: 4, name: 'detail', x: 34, y: 136, w: 508, h: 60, brightness: 3 },
  { id: 5, name: 'bar', x: M, y: 214, w: 544, h: 34, brightness: 2 },
  { id: 6, name: 'foot', x: M, y: 250, w: 544, h: 34, brightness: 2 },
], images: [
  { id: 7, name: 'hero', x: 30, y: 54, w: 288, h: 80 },
] };

/** Alert / result / question: a bordered card as tall as its text, centred, a hint under it. */
export const L_NOTE = (lines: number): Layout => {
  const h = 26 + Math.max(1, Math.min(5, lines)) * 30;
  const y = Math.round((288 - h - 44) / 2);
  return { name: `note${lines}`, boxes: [
    { id: 2, name: 'card', x: M, y, w: 544, h, border: true },
    { id: 3, name: 'foot', x: M, y: y + h + 12, w: 544, h: 32, brightness: 2 },
  ] };
};

/**
 * Waiting and results of voice / orders: the little alien on the left (animated image), what is happening on the right.
 * One layout for every state, so going listening -> working -> done only changes text and the image, never rebuilds.
 */
export const L_BUSY: Layout = { name: 'busy', boxes: [
  { id: 2, name: 'card', x: 216, y: 82, w: 344, h: 96 },
  { id: 3, name: 'foot', x: M, y: 236, w: 544, h: 32, brightness: 2 },
], images: [
  { id: 4, name: 'mascot', x: M, y: 88, w: 192, h: 80 },
] };

/**
 * Menus as tiles (like the hub's gallery): a row of four 136 px cards (the lens takes 4 images, at most 144 tall),
 * the selected one lit; what it does in a line under the row. The ring moves one tile; past the 4th, the next page.
 */
// The cards are static images; the selection is a text mark under the card, so the ring only changes text (~0.1 s)
// and never resends an image (each one is ~0.3 s over Bluetooth).
export const L_TILES: Layout = { name: 'tiles', boxes: [
  { id: 2, name: 'title', x: M, y: 4, w: 544, h: 34, brightness: 2 },
  // 4 x 20 px of '━' = 80 px, centred under the 136 px card
  ...[0, 1, 2, 3].map((i): Box => ({ id: 3 + i, name: `mark${i}`, x: M + i * 136 + 28, y: 176, w: 88, h: 30 })),
  { id: 7, name: 'desc', x: M, y: 208, w: 544, h: 76, brightness: 3 },
], images: [0, 1, 2, 3].map((i) => ({ id: 8 + i, name: `tile${i}`, x: M + i * 136, y: 40, w: 136, h: 136 })) };

export const L_LIST: Layout ={ name: 'list', boxes: [
  { id: 2, name: 'title', x: M, y: 12, w: 544, h: 40, brightness: 3 },
  { id: 3, name: 'body', x: M, y: 60, w: 544, h: 184 },
  { id: 4, name: 'foot', x: M, y: 252, w: 544, h: 32, brightness: 2 },
] };

/**
 * OKX news: one outlined card per story, three on the lens. Every card has a frame (the stories never run into each
 * other); the selected one is lit (bright frame, bright text), the others dim. 76 px cards hold two lines
 * (border 2 + padding 4 each side: 64 px inside). The frame moves by rebuilding the page, like L_PICK.
 */
export const NEWS_ROWS = 3;
export const L_NEWS = (first: number, selRow: number, rows: number): Layout => ({
  name: `news:${first}:${selRow}:${rows}`,
  boxes: [
    { id: 2, name: 'title', x: M, y: 4, w: 544, h: 32, brightness: 2, asIs: true },
    ...Array.from({ length: rows }, (_, i): Box => ({
      id: 3 + i, name: `card${i}`, x: M, y: 40 + i * 82, w: 544, h: 76, border: true, pad: 4, asIs: true,
      ...(i === selRow ? {} : { borderColor: 1, brightness: 2 }),
    })),
  ],
});

/** One story, whole: where it is from on a quiet line, the title and OKX's summary in a frame (pages), a hint. */
export const ARTICLE_LINES = 6;
export const L_ARTICLE: Layout = { name: 'article', boxes: [
  { id: 2, name: 'head', x: M, y: 4, w: 544, h: 32, brightness: 2, asIs: true },
  { id: 3, name: 'body', x: M, y: 40, w: 544, h: 204, border: true, asIs: true },
  { id: 4, name: 'foot', x: M, y: 250, w: 544, h: 32, brightness: 2 },
] };
