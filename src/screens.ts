// Screen layer: draws on the G2 (when the Even bridge exists) and mirrors on a 576x288 HTML preview.
// Every bridge call goes through one queue with a timeout: the bridge can't take two calls at once,
// and a call that never answers must not freeze the ones after it.
//
// What the lens can't do, and how this file deals with it (Even docs + community G2 notes):
// - one proportional font, no size, no bold, left/top aligned only -> columns are separate boxes, never spaces
// - characters missing from the font are silently dropped -> lensSafe() drops them here too, so the
//   preview shows exactly what the glasses will show
// - no background fill: borders and brightness (textColor 0-4) are the only hierarchy
import {
  CreateStartUpPageContainer,
  MenuContainerProperty,
  MenuItemProperty,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk';

const CALL_TIMEOUT_MS = 8000;

export type Box = { id: number; name: string; x: number; y: number; w: number; h: number; brightness?: number; border?: boolean };
export type MenuItem = { id: number; label: string };
export type Layout = { name: string; boxes: Box[]; menu?: MenuItem[] };

/** Glyphs the G2 firmware font has (community glyph table). Anything else renders as nothing on the lens. */
const SAFE = /[\n\x20-\x7E -§©-®°-³¶-·¹-ÿ←-↙⇒⇔─-┃┌-╋═╞╡╪╭-╳▁-▏▒▔▕■□▣-▩▲△▶▷▼▽◀◁◆-◈◊○◌◎●◐◑◢-◥◯★☆☉☎☏☜☞♠♡♣♤♥♧†※™∞⁰⁴-⁹₀-₉⅛]/u;

export function lensSafe(s: string): string {
  let out = '';
  const dropped = new Set<string>();
  for (const ch of s) { if (SAFE.test(ch)) out += ch; else dropped.add(ch); }
  if (dropped.size) console.warn('not in the G2 font, dropped:', [...dropped].join(' '));
  return out;
}

/** Border used for "this needs your attention" (confirm, alert). Values accepted on device in earlier G2 work. */
const BORDER = { borderWidth: 2, borderColor: 4, borderRadius: 8, paddingLength: 8 };

/**
 * Gestures are captured by an empty full-screen text box behind everything. The firmware scrolls the text of
 * the box that captures gestures, so it must hold no text.
 */
const GESTURES: Box = { id: 1, name: 'gestures', x: 0, y: 0, w: 576, h: 288 };

export class Screens {
  private created = false;
  private current = '';
  private content = new Map<number, string>();
  private queue: Promise<unknown> = Promise.resolve();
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

  /** Same layout: only changed texts are sent (~50-95 ms each, no flicker). New layout: page rebuilt (~100 ms). */
  async show(l: Layout, raw: Record<string, string>) {
    const texts = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, lensSafe(v)]));
    if (this.current === l.name) {
      for (const b of l.boxes) await this.text(b, texts[b.name] ?? '');
      return;
    }
    this.current = l.name;
    this.content.clear();
    for (const b of l.boxes) this.content.set(b.id, texts[b.name] ?? '');
    this.drawPreview(l, texts);
    if (!this.bridge) return;
    const bridge = this.bridge;
    const textObject = [GESTURES, ...l.boxes].map((b) => new TextContainerProperty({
      xPosition: b.x, yPosition: b.y, width: b.w, height: b.h,
      containerID: b.id, containerName: b.name, zOrderIndex: b === GESTURES ? 0 : b.id,
      content: b === GESTURES ? '' : (texts[b.name] ?? ''), textColor: b.brightness ?? 4,
      isEventCapture: b === GESTURES ? 1 : 0,
      ...(b.border ? BORDER : {}),
    } as any));
    const menuObject = l.menu?.length
      ? new MenuContainerProperty({ menuItems: l.menu.map((m) => new MenuItemProperty({ itemID: m.id, itemName: m.label } as any)) })
      : undefined;
    const page: any = { containerTotalNum: textObject.length, textObject, listObject: [], imageObject: [], ...(menuObject ? { menuObject } : {}) };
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

  private drawPreview(l: Layout, texts: Record<string, string>) {
    this.preview.replaceChildren(...l.boxes.map((b) => {
      const el = document.createElement('div');
      el.dataset.id = String(b.id);
      el.className = 'box' + (b.border ? ' bordered' : '');
      Object.assign(el.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, opacity: String([0.18, 0.35, 0.55, 0.78, 1][b.brightness ?? 4]) });
      el.textContent = texts[b.name] ?? '';
      return el;
    }));
    const menu = document.getElementById('menu');
    if (menu) menu.replaceChildren(...(l.menu ?? []).map((m) => {
      const btn = document.createElement('button');
      btn.textContent = m.label; btn.dataset.menu = String(m.id);
      return btn;
    }));
  }
}

// ---------- layouts (576 x 288; 16 px safe margin)
// Brightness: 4 = what you read, 3 = secondary, 2 = hints. Max 8 non-image containers (gestures box included).

const M = 16;
export const L_LOADING: Layout = { name: 'loading', boxes: [
  { id: 2, name: 'title', x: M, y: 110, w: 544, h: 40 },
  { id: 3, name: 'sub', x: M, y: 150, w: 544, h: 40, brightness: 2 },
] };

/** Portfolio: total + 24h on top, then up to 5 coins in aligned columns; the cursor has its own column. */
export const L_HOME = (menu: MenuItem[]): Layout => ({ name: 'home', menu, boxes: [
  { id: 2, name: 'total', x: M, y: 12, w: 300, h: 40 },
  { id: 3, name: 'chg', x: 360, y: 12, w: 200, h: 40, brightness: 3 },
  { id: 4, name: 'cursor', x: M, y: 66, w: 40, h: 176 },
  { id: 5, name: 'names', x: 56, y: 66, w: 120, h: 176 },
  { id: 6, name: 'values', x: 180, y: 66, w: 180, h: 176, brightness: 3 },
  { id: 7, name: 'moves', x: 380, y: 66, w: 180, h: 176, brightness: 3 },
  { id: 8, name: 'foot', x: M, y: 252, w: 544, h: 32, brightness: 2 },
] });

/** One coin: price, 24h sparkline, what you hold. */
export const L_COIN = (menu: MenuItem[]): Layout => ({ name: 'coin', menu, boxes: [
  { id: 2, name: 'coin', x: M, y: 12, w: 120, h: 40, brightness: 3 },
  { id: 3, name: 'price', x: 140, y: 12, w: 220, h: 40 },
  { id: 4, name: 'chg', x: 380, y: 12, w: 180, h: 40, brightness: 3 },
  { id: 5, name: 'spark', x: M, y: 62, w: 544, h: 44, brightness: 3 },
  { id: 6, name: 'hold', x: M, y: 130, w: 544, h: 100 },
  { id: 7, name: 'foot', x: M, y: 252, w: 544, h: 32, brightness: 2 },
] });

/** A list you scroll through (quick actions): cursor column + items. */
export const L_PICK: Layout = { name: 'pick', boxes: [
  { id: 2, name: 'title', x: M, y: 12, w: 544, h: 40, brightness: 3 },
  { id: 3, name: 'cursor', x: M, y: 60, w: 40, h: 184 },
  { id: 4, name: 'body', x: 56, y: 60, w: 504, h: 184 },
  { id: 5, name: 'foot', x: M, y: 252, w: 544, h: 32, brightness: 2 },
] };

/** Order confirmation: bordered card (headline bright, details dimmer), countdown under it. */
export const L_CONFIRM: Layout = { name: 'confirm', boxes: [
  { id: 2, name: 'frame', x: M, y: 12, w: 544, h: 150, border: true },
  { id: 3, name: 'head', x: 34, y: 28, w: 508, h: 40 },
  { id: 4, name: 'detail', x: 34, y: 72, w: 508, h: 80, brightness: 3 },
  { id: 5, name: 'bar', x: M, y: 182, w: 544, h: 40, brightness: 3 },
  { id: 6, name: 'foot', x: M, y: 240, w: 544, h: 40, brightness: 2 },
] };

/** Alert / result / question: a bordered card as tall as its text, centred, a hint under it. */
export const L_CARD = (lines: number): Layout => {
  const h = 26 + Math.max(1, Math.min(5, lines)) * 30;
  const y = Math.round((288 - h - 44) / 2);
  return { name: `card${lines}`, boxes: [
    { id: 2, name: 'card', x: M, y, w: 544, h, border: true },
    { id: 3, name: 'foot', x: M, y: y + h + 12, w: 544, h: 32, brightness: 2 },
  ] };
};

export const L_LIST: Layout = { name: 'list', boxes: [
  { id: 2, name: 'title', x: M, y: 12, w: 544, h: 40, brightness: 3 },
  { id: 3, name: 'body', x: M, y: 60, w: 544, h: 184 },
  { id: 4, name: 'foot', x: M, y: 252, w: 544, h: 32, brightness: 2 },
] };
