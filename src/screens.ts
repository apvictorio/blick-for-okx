// Screen layer: draws on the G2 (when the Even bridge exists) and mirrors on a 576x288 HTML preview.
// Every bridge call goes through one queue with a timeout: the bridge can't take two calls at once,
// and a call that never answers must not freeze the ones after it.
import {
  CreateStartUpPageContainer,
  RebuildPageContainer,
  StartUpPageCreateResult,
  TextContainerProperty,
  TextContainerUpgrade,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk';

const CALL_TIMEOUT_MS = 8000;

export type Box = { id: number; name: string; x: number; y: number; w: number; h: number; brightness?: number };
export type Layout = { name: string; boxes: Box[] };

/**
 * Gestures are captured by an empty full-screen text box behind everything. The firmware scrolls the text of
 * the box that captures gestures, so it must hold no text (lesson from earlier G2 work).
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

  /** Same layout: only changed texts are sent (~50-95 ms each). New layout: the page is rebuilt (~100 ms). */
  async show(l: Layout, texts: Record<string, string>) {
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
    }));
    const page = { containerTotalNum: textObject.length, textObject, listObject: [], imageObject: [] };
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
      el.className = 'box';
      Object.assign(el.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, opacity: String((b.brightness ?? 4) / 4) });
      el.textContent = texts[b.name] ?? '';
      return el;
    }));
  }
}

// ---------- layouts (576 x 288, keep 16 px from the edges)

const TITLE: Box = { id: 2, name: 'title', x: 16, y: 10, w: 544, h: 44 };
const BODY: Box = { id: 3, name: 'body', x: 16, y: 62, w: 544, h: 170 };
const FOOT: Box = { id: 4, name: 'foot', x: 16, y: 240, w: 544, h: 38, brightness: 2 };

export const L_PORTFOLIO: Layout = { name: 'portfolio', boxes: [TITLE, BODY, FOOT] };
export const L_COIN: Layout = { name: 'coin', boxes: [TITLE, BODY, FOOT] };
export const L_CONFIRM: Layout = { name: 'confirm', boxes: [TITLE, BODY, FOOT] };
export const L_MESSAGE: Layout = { name: 'message', boxes: [TITLE, BODY, FOOT] };
export const L_NEWS: Layout = { name: 'news', boxes: [TITLE, BODY, FOOT] };
