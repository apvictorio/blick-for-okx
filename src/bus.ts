import { call } from './config';
// The phone UI and the glasses UI live in the same WebView. The glasses side owns the flow (main.ts);
// the phone side listens to what happens and calls the same actions. One source of truth, two surfaces.

export type Row = { ccy: string; qty: number; usd: number; upl: number; uplRatio: number; chg24h: number; px?: number };
export type Portfolio = { mode: string; total: number; chg24h: number; rows: Row[] };
/** trigger + direction: an auto-buy said by voice (an OKX trigger order), confirmed like an order. */
export type Summary = {
  side: 'buy' | 'sell'; coin: string; usd: number; qty: number; price: number; fee: number; byUsd: boolean; trigger?: number; direction?: 'above' | 'below';
  /** a trade between two coins: qty of `from` given, about `get` of `to` received */
  kind?: 'swap'; from?: string; to?: string; get?: number; rate?: number; route?: 'convert' | 'legs' | 'order';
};
export type Settings = { lang: string; voice: string; currency: string; maxOrderUsd?: number | null };
export type Tick = { instId: string; last: number; open24h: number };
export type Amount = { side: 'buy' | 'sell'; coin: string; mode: 'usd' | 'pct'; value: number; max: number; price: number; holdQty: number; cash: number };

/** Coins whose OKX demo price is frozen (nothing traded there in 24 h): the app says so next to the price. */
export const quiet = new Set<string>();
let quietAt = 0;
export async function loadQuiet() {
  if (Date.now() - quietAt < 5 * 60_000) return;
  quietAt = Date.now();
  const list = await api<string[]>('/api/quiet').catch(() => null);
  if (!list) { quietAt = 0; return; }
  quiet.clear(); for (const c of list) quiet.add(c);
}

/** Rows from /api/coins carry quiet: true: known without waiting for /api/quiet. */
export function noteQuiet(rows: { coin: string; quiet?: boolean }[]) { for (const r of rows) if (r.quiet) quiet.add(r.coin); }

/** The 24h move from a ticker; 0 when OKX has no opening price yet (a new listing), never Infinity or NaN. */
export const chg24 = (t: { last: number; open24h: number }) => (t.open24h > 0 && t.last > 0 ? t.last / t.open24h - 1 : 0);

export type Events = {
  portfolio: Portfolio;
  tick: Tick;
  alert: { coin: string; text: string };
  preview: { summary: Summary; until: number; total: number } | null; // null = no order waiting
  order: { coin: string };
  /** Choosing how much to buy or sell (glasses and phone at the same time). null = closed. */
  amount: Amount | null;
  watchlist: string[];
  /** alerts or auto-buys changed on the server (added, edited, fired) */
  rules: null;
  log: string;
  /** interface + voice language (Settings), from the server */
  settings: Settings;
  /** display currency: units per US dollar (from OKX) */
  fx: { code: string; rate: number };
};

export type Actions = {
  command(text: string): Promise<void>;
  confirm(): Promise<void>;
  cancel(): Promise<void>;
  gesture(g: 'tap' | 'double' | 'up' | 'down'): void;
  menuItem(id: number): Promise<void>;
  focusCoin(ccy: string): void;
  listen(on: boolean): void;   // phone microphone: press to start, release to send
  hasMic(): boolean;           // only inside the Even app (the SDK owns the microphones)
  setAmount(value: number, mode?: 'usd' | 'pct'): void;
  submitAmount(): void;
  closeAmount(): void;
  amountFor(side: 'buy' | 'sell', ccy: string): void; // open the amount screen for a coin (from the phone chart)
  /** a preview made on the phone (a trade): shown on the lens and the phone, confirmed on either */
  showPreview(r: unknown): Promise<void>;
  /** inside the Even app only: a photo from the phone camera or its gallery (SDK), as base64 */
  photo?(from: 'camera' | 'album'): Promise<{ base64: string; mimeType: string } | null>;
};

const target = new EventTarget();
export const bus = {
  emit<K extends keyof Events>(type: K, detail: Events[K]) { target.dispatchEvent(new CustomEvent(type, { detail })); },
  on<K extends keyof Events>(type: K, fn: (d: Events[K]) => void) { target.addEventListener(type, (e) => fn((e as CustomEvent).detail)); },
  actions: null as Actions | null,
};

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await call(path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && (j as any).signIn) { location.reload(); throw new Error('Sign in'); } // session ended: back to the password page
  if (!r.ok) throw new Error((j as any).error ?? r.statusText);
  return j as T;
}
