// G2 app, in layers. Tap goes in, double tap goes back one level, everywhere.
//
//   1 Home      portfolio value, 24h, allocation between assets        tap: your assets · double tap: exit dialog
//   2 Assets    wheel picker: each asset, Watchlist, All coins          scroll: move · tap: open
//     Watchlist coins you saved (● = you hold it) · All coins: every coin, paged, ★ = saved
//   3 Coin      price, candles (TradingView style), what you hold      tap: actions · scroll: timeframe 15m/1H/4H/1D/1W
//   4 Actions   wheel picker: chart reading / buy / sell / watchlist / alert   tap: open
//     Amount    the value BIG; ring scroll steps it, the phone shows a  tap: preview · double tap: back
//               keypad to type any value (both stay in sync)
//     Reading   zones + trend line on the candles, 3 plain sentences   scroll: timeframe · tap / double tap: back
//   5 Confirm   the order, amount big                                  tap: send · double tap: cancel (15 s)
// Notes (alert / result / question) sit on top and go away by themselves.
// Works with the ring alone (Even QA). Contextual menu (tap, then hold): refresh, news, alerts.
// Voice: HOLD to talk, release to send. The backend transcribes (Whisper) and the same grammar runs the command.
import { AudioInputSource, OsEventTypeList, waitForEvenAppBridge, type EvenAppBridge, type EvenHubEvent } from '@evenrealities/even_hub_sdk';
import { Screens, L_AMOUNT, L_ARTICLE, L_BUSY, L_COIN, L_CONFIRM, L_HOME, L_LIST, L_NEWS, L_NOTE, L_PICK, L_READ, L_TILES, ARTICLE_LINES, NEWS_ROWS, PICK_ROWS, type MenuItem } from './screens';
import { drawMascot, frames, FRAME_MS, type MascotState } from './mascot';
import { setLang, savedLang, watchPage, cash, cashUsd, fxRate, setFx, fmt as fmtAny, fmtSig as fmtSigAny, lensLocale, trLens } from './i18n';
import { drawTile, drawCoinCard, coinStrip, type Glyph, type Tile } from './tiles';
// numbers drawn on the lens: in a locale the G2 font can draw
const fmt = (n: number, min = 0, max = min) => fmtAny(n, min, max, lensLocale());
const fmtSig = (n: number, sig: number) => fmtSigAny(n, sig, lensLocale());
import { allocation, candleChart, hero, loadFont, type Candle, type Overlay } from './render';
import { api, bus, quiet, loadQuiet, noteQuiet, chg24, type Amount, type Portfolio, type Row, type Summary } from './bus';
import { initPhone } from './phone';
import { streamLens } from './mirror';
import { ensureSignedIn } from './auth';
import { call, url } from './config';

type Preview = { id: string; summary: Summary; expiresInMs: number };
type Screen = 'HOME' | 'TILES' | 'PICK' | 'ASSETS' | 'MARKET' | 'CATS' | 'ALL' | 'COIN' | 'ACTIONS' | 'TRADETO' | 'TRADEAMT' | 'AMOUNT' | 'CONFIRM' | 'NOTE' | 'INFO' | 'READ' | 'NEWS' | 'ARTICLE' | 'SETUP';
type From = 'ASSETS' | 'MARKET' | 'ALL';
type Gesture = 'tap' | 'double' | 'up' | 'down';
type Item = { label: string; run: () => unknown };
type MarketCoin = { coin: string; last: number; chg24h: number; quiet?: boolean };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- formatting for a glance (glyphs the G2 font has: no "≈", no "−")
// numbers and dollars the way the interface language writes them (i18n.ts)
const money = (n: number) => { const v = n * fxRate(); return cash(n, v >= 10_000 ? 0 : 2, undefined, true); };  // display currency
const moneyUsd = (n: number) => cashUsd(n, n >= 10_000 ? 0 : 2, undefined, true);                               // amounts you confirm
// fixed decimals so the big number doesn't change width as the price moves
// tiny prices (PEPE ~0.0000037) keep 3 significant digits instead of rounding to $0.0000
const decimals = (n: number) => (n >= 1000 ? 1 : n >= 1 ? 2 : n > 0 ? Math.min(12, 2 - Math.floor(Math.log10(n))) : 2);
const price = (n: number) => cash(n, decimals(n * fxRate()), undefined, true);
const priceUsd = (n: number) => cashUsd(n, decimals(n), undefined, true);
const move = (r: number) => Math.abs(r) < 0.0005 ? `${fmt(0, 1)}%` : `${r > 0 ? '△' : '▽'} ${fmt(Math.abs(r) * 100, 1)}%`;
const qty = (n: number) => fmtSig(n, 4);
const bar = (left: number, total: number, width = 12) => { const n = Math.round((left / total) * width); return '█'.repeat(n) + '▒'.repeat(width - n); };
const NAMES: Record<string, string> = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana', XRP: 'XRP', DOGE: 'Dogecoin', OKB: 'OKB', TON: 'Toncoin', ADA: 'Cardano', USDT: 'Tether' };
const log = (s: string) => bus.emit('log', s);

// ---------- state
let screens: Screens;
let bridge: EvenAppBridge | null = null;
let screen: Screen = 'HOME';
let portfolio: Portfolio | null = null;
let market: MarketCoin[] = [];
let items: Item[] = [];                 // the native list on screen (assets, market, actions)
let sel = 0;                            // browser preview only: the firmware tracks it on the glasses
let coin: { ccy: string; from: From } | null = null;
let watch: string[] = [];      // your watchlist (saved on the backend, shared with the phone)
let allOffset = 0;               // page of "All coins" you came from
let allCat = { id: 'top', name: 'Top 100' }; // section of "All coins" (top 100, a category, all)
let pending: { preview: Preview; until: number } | null = null;
let note: { onTap?: () => void; timer?: ReturnType<typeof setTimeout>; back: () => void; busy?: boolean } | null = null;
let confirmTimer: ReturnType<typeof setInterval> | undefined;
const live = new Map<string, { last: number; open24h: number }>();
const history = new Map<string, { at: number; closes: number[] }>();

const held = () => (portfolio?.rows ?? []).filter((r) => r.ccy !== 'USDT' && r.qty > 0);
const rowOf = (ccy: string): Row | undefined => portfolio?.rows.find((r) => r.ccy === ccy && r.qty > 0);
const last = (ccy: string) => live.get(`${ccy}-USDT`)?.last ?? market.find((m) => m.coin === ccy)?.last ?? (portfolio?.rows.find((r) => r.ccy === ccy)?.px || undefined);
const chg = (ccy: string, fallback = 0) => { const l = live.get(`${ccy}-USDT`); return l ? chg24(l) : market.find((m) => m.coin === ccy)?.chg24h ?? fallback; };
const valueOf = (r: Row) => (r.ccy === 'USDT' ? r.usd : r.qty * (last(r.ccy) ?? r.usd / r.qty));

/** The 24h move, or "frozen" when the demo market has had no trade on the coin in 24 h (its price is stale). */
const move24 = (coin: string, c: number) => (quiet.has(coin) ? 'frozen' : move(c));

const MENU: MenuItem[] = [{ id: 1, label: 'Refresh' }, { id: 2, label: 'OKX news' }, { id: 3, label: 'My alerts' }];

// ---------- data

async function loadPortfolio() {
  portfolio = await api<Portfolio>('/api/portfolio').catch((e) => { log('portfolio: ' + e.message); return portfolio; });
  if (portfolio) bus.emit('portfolio', portfolio);
}

async function closes(ccy: string): Promise<number[]> {
  const h = history.get(ccy);
  if (h && Date.now() - h.at < 5 * 60_000) return h.closes;
  const rows = await api<{ close: number }[]>(`/api/candles?coin=${ccy}&bar=1H&limit=24`).catch(() => []);
  const c = rows.map((r) => r.close);
  if (c.length) history.set(ccy, { at: Date.now(), closes: c });
  return c;
}

function totals() {
  let total = 0, open = 0;
  for (const r of portfolio?.rows ?? []) {
    const v = valueOf(r);
    total += v;
    open += r.ccy === 'USDT' ? v : v / (1 + chg(r.ccy, r.chg24h));
  }
  return { total, chg: open ? total / open - 1 : 0 };
}

// ---------- 1 Home

let heroAt = 0, heroText = '', allocAt = 0;
/** Home: the total big, its 24h move, and the coins you hold the most (logo, ticker, 24h / worth / quantity). */
let homeStripAt = 0;
async function home(full = true) {
  screen = 'HOME';
  const t = totals();
  const rows = [...(portfolio?.rows ?? [])].filter((r) => r.qty > 0).sort((a, b) => valueOf(b) - valueOf(a));
  const shown = rows.length > 4 ? rows.slice(0, 3) : rows;
  const rest = rows.length > 4 ? rows.slice(3) : [];
  const texts: Record<string, string> = {
    label: portfolio?.mode === 'demo' ? 'Portfolio  ·  demo' : 'Portfolio',
    chg: `${move(t.chg)}  24h`,
  };
  for (let i = 0; i < 4; i++) {
    const r = shown[i];
    texts[`col${i}`] = r ? `${money(valueOf(r))}\n${qty(r.qty)} ${r.ccy}` : i === 3 && rest.length ? `${money(rest.reduce((a, x) => a + valueOf(x), 0))}\n${rest.length} more` : ' ';
  }
  await screens.show(L_HOME(MENU), texts);
  if (screen !== 'HOME') return; // the screen changed while the text went out (e.g. a confirm opened): no images here
  const text = money(t.total);
  if (full || (text !== heroText && Date.now() - heroAt > 2000)) { heroText = text; heroAt = Date.now(); screens.image('hero', hero(text, 288, 84)); }
  if (full || Date.now() - homeStripAt > 30_000) {
    homeStripAt = Date.now();
    if (full) await Promise.race([loadLogos(rows.slice(0, 4).map((r) => r.ccy)), new Promise((r) => setTimeout(r, 600))]);
    if (screen !== 'HOME') return;
    const head = shown.map((r) => ({ ccy: r.ccy, change: r.ccy === 'USDT' ? null : move(chg(r.ccy, r.chg24h)), icon: logos.get(r.ccy) }));
    if (rest.length) head[3] = { ccy: `+${rest.length}`, change: null, icon: null };
    screens.image('coinsL', coinStrip(head.slice(0, 2))); screens.image('coinsR', coinStrip(head.slice(2, 4)));
  }
}

// ---------- 2 Assets / Market (native lists)

/** Candles in the display currency (OKX gives them in USDT): the chart's axis and price tag match the price above it. */
function shown<T extends Candle>(rows: T[]): T[] {
  const k = fxRate();
  return k === 1 ? rows : rows.map((r) => ({ ...r, open: r.open * k, high: r.high * k, low: r.low * k, close: r.close * k }));
}

/** The screens drawn by showPick/drawPick. */
const PICK_SCREENS = new Set<Screen>(['PICK', 'MARKET', 'CATS', 'ALL', 'ACTIONS', 'TRADETO', 'TRADEAMT']);
let pickTitle = '';
let pickFirst = 0; // first visible row
let pickKey = '';
const lastSel = new Map<string, number>();
/** How to open the list on the glasses again from scratch (set by each list's own function, with its arguments). */
let reopen: (() => unknown) | null = null;
/** back: where a double tap goes (else the fixed map in gesture()); memo: remembers the row per list; start: first row. */
type PickOpts = { back?: () => unknown; memo?: string; start?: number };
let pickBack: (() => unknown) | null = null;
async function showPick(key: Screen, title: string, list: Item[], o: PickOpts = {}) {
  screen = key;
  items = list;
  pickBack = o.back ?? null;
  // coming back to a list (double tap from a coin) lands on the item you opened, not on the top
  pickKey = o.memo ?? (key === 'ALL' ? `ALL:${allCat.id}:${allOffset}` : key); // not the title: it carries live values
  sel = key === 'ACTIONS' ? 0 : Math.max(0, Math.min(lastSel.get(pickKey) ?? o.start ?? 0, list.length - 1));
  pickFirst = Math.max(0, sel - PICK_ROWS + 1);
  pickTitle = title;
  await drawPick();
}

/** A list from the top with a frame that moves down; rows scroll only when the frame passes the last visible one. */
let picking = false, pickDirty = false;
async function drawPick() {
  if (picking) { pickDirty = true; return; } // fast scrolling: draw the latest position once the bridge is free
  picking = true;
  try {
    do {
      pickDirty = false;
      // always the latest list: one opened while the last was going out (a fast tap, a new language) is drawn here,
      // since its own call found the bridge busy. Something that isn't a list opened meanwhile: draw nothing over it.
      if (!PICK_SCREENS.has(screen)) break;
      if (sel < pickFirst) pickFirst = sel;
      if (sel >= pickFirst + PICK_ROWS) pickFirst = sel - PICK_ROWS + 1;
      const rows = Math.min(PICK_ROWS, items.length - pickFirst);
      const texts: Record<string, string> = { title: items.length > PICK_ROWS ? `${pickTitle}   ·   ${sel + 1}/${items.length}` : pickTitle };
      for (let i = 0; i < rows; i++) texts[`row${i}`] = items[pickFirst + i].label;
      await screens.show(L_PICK(pickFirst, sel - pickFirst, rows), texts);
    } while (pickDirty);
  } finally { picking = false; }
}

/** Token logos for the portfolio cards (null = none on OKX: the card draws the first letter). */
const logos = new Map<string, HTMLImageElement | null>();
function loadLogos(coins: string[]): Promise<unknown> {
  return Promise.all(coins.filter((c) => !logos.has(c)).map((c) => new Promise<void>((done) => {
    const img = new Image();
    img.onload = () => { logos.set(c, img); done(); };
    img.onerror = () => { logos.set(c, null); done(); };
    img.crossOrigin = 'anonymous'; // drawn on a canvas for the lens: a cross-origin image without CORS would taint it
    img.src = url(`/api/icon/${c}`);
  })));
}

/** The portfolio as cards: one per coin you hold (logo, value, 24h, slice of the total); the selected one in words under them. */
let assetsBack: () => unknown = () => mainMenu();
async function assets(fresh = true, back?: () => unknown): Promise<void> {
  reopen = () => assets(true, back);
  if (back) assetsBack = back; else if (fresh && screen !== 'COIN' && screen !== 'INFO') assetsBack = () => mainMenu();
  const rows = [...(portfolio?.rows ?? [])].filter((r) => r.qty > 0).sort((a, b) => valueOf(b) - valueOf(a));
  if (fresh) await Promise.race([loadLogos(rows.map((r) => r.ccy)), new Promise((r) => setTimeout(r, 800))]);
  const { total } = totals();
  const list: TileItem[] = rows.map((r) => {
    const v = valueOf(r), share = total ? v / total : 0, ch = r.ccy === 'USDT' ? null : chg(r.ccy, r.chg24h);
    const p = last(r.ccy);
    const pnl = r.ccy !== 'USDT' && r.upl ? `  ·  P&L ${r.upl >= 0 ? '+' : '−'}${money(Math.abs(r.upl))}` : '';
    return {
      name: r.ccy, glyph: 'coins',
      desc: r.ccy === 'USDT'
        ? `${qty(r.qty)} USDT ready to buy with`
        : `${p ? `${price(p)}  ·  ` : ''}${fmt(share * 100, 0, 0)}% of the portfolio${pnl}`,
      draw: () => drawCoinCard({ ccy: r.ccy, value: money(v), change: ch === null ? null : move(ch), qty: `${qty(r.qty)} ${r.ccy}`, icon: logos.get(r.ccy) }),
      run: () => (r.ccy !== 'USDT' ? openCoin(r.ccy, 'ASSETS') : info('USDT', [`${money(r.usd)} ready to buy with`])),
    };
  });
  if (!list.length) list.push({ name: 'Empty', glyph: 'wallet', desc: 'No coins yet  ·  buy one by voice or from Coins', run: () => openCats() });
  const title = `PORTFOLIO  ·  ${money(total)}${pnlTitle()}`;
  // live: texts every tick, the cards (images) at most every 20 s
  if (!fresh && screen === 'ASSETS') { tiles = list; tilesTitle = title; tileSel = Math.min(tileSel, list.length - 1); return drawTiles(Date.now() - tilesImagesAt > 20_000); }
  return showTiles(title, list, assetsBack, 'assets', 'ASSETS');
}

/** Your watchlist: only the coins you saved (● = you also hold it). */
async function openMarket(): Promise<void> {
  reopen = () => openMarket();
  const at = screen;
  market = await api<MarketCoin[]>('/api/watchlist').catch(() => market);
  if (screen !== at) return; // you moved on while it loaded
  watch = market.map((m) => m.coin);
  return showPick('MARKET', 'PORTFOLIO  /  WATCHLIST', market.length
    ? market.map((m) => ({ label: `${rowOf(m.coin) ? '●' : '○'}  ${m.coin}     ${price(m.last)}     ${move24(m.coin, m.chg24h)}`, run: (): Promise<void> => openCoin(m.coin, 'MARKET') }))
    : [{ label: 'Empty  ·  add coins from All coins', run: (): Promise<void> => openCats() }]);
}

/** Every coin on OKX, most traded first, in pages (the lens list holds at most 20 items). ★ = in your watchlist. */
const PAGE = 17;
/** All coins, by catalog: Top 100 by market cap, then categories (Layer 1, Meme, AI...), then everything. */
async function openCats(): Promise<void> {
  reopen = () => openCats();
  const at = screen;
  const r = await api<{ sections: { id: string; name: string }[] }>('/api/catalog').catch(() => ({ sections: [{ id: 'all', name: 'All' }] }));
  if (screen !== at) return;
  return showPick('CATS', 'ALL COINS  ·  by market cap', r.sections.map((c) => ({
    label: c.id === 'top' ? 'Top 100' : c.id === 'all' ? 'Every coin on OKX' : c.name,
    run: (): Promise<void> => { allCat = c; return openAllCoins(0); },
  })));
}

async function openAllCoins(offset: number): Promise<void> {
  reopen = () => openAllCoins(offset);
  const atAll = screen;
  allOffset = offset;
  let err = '';
  const r = await api<{ total: number; rows: (MarketCoin & { fav: boolean })[] }>(`/api/coins?cat=${allCat.id}&offset=${offset}&limit=${PAGE}`)
    .catch((e) => { err = e.message; return { total: 0, rows: [] }; });
  if (screen !== atAll) return;
  if (err) return showNote(`${allCat.name}\n${err}`, '', 3500); // back to the list of sections
  noteQuiet(r.rows);
  for (const c of r.rows) { const i = market.findIndex((m) => m.coin === c.coin); if (i < 0) market.push(c); else market[i] = c; } // prices for the coin screen, fresh
  const pages = Math.max(1, Math.ceil(r.total / PAGE)), page = Math.floor(offset / PAGE) + 1;
  return showPick('ALL', `${allCat.name.toUpperCase()}  ·  page ${page} of ${pages}  ·  ★ = watchlist`, [
    ...r.rows.map((c) => ({ label: `${c.fav ? '★' : '☆'}  ${c.coin}     ${price(c.last)}     ${move24(c.coin, c.chg24h)}`, run: (): Promise<void> => openCoin(c.coin, 'ALL') })),
    ...(offset + PAGE < r.total ? [{ label: '▶  Next page', run: (): Promise<void> => openAllCoins(offset + PAGE) }] : []),
    ...(offset > 0 ? [{ label: '◀  First page', run: (): Promise<void> => openAllCoins(0) }] : []),
  ]);
}

async function toggleWatch(ccy: string) {
  const on = !watch.includes(ccy);
  const at = screen;
  const rows = await api<MarketCoin[]>('/api/watchlist', { coin: ccy, on }).catch((e) => { if (screen === at) void showNote(`Can't do that\n${e.message}`, '', 3500); return null; });
  if (!rows || screen !== at) { if (rows) { market = rows; watch = rows.map((m) => m.coin); bus.emit('watchlist', watch); } return; }
  market = rows; watch = rows.map((m) => m.coin);
  bus.emit('watchlist', watch);
  await showNote(on ? `★ ${ccy} added to your watchlist` : `${ccy} removed from your watchlist`, '', 2500);
}

// ---------- 3 Coin: price + TradingView-style candles. Scroll changes the timeframe.

const TFS = ['15m', '1H', '4H', '1D', '1W'] as const;
const TF_MS: Record<(typeof TFS)[number], number> = { '15m': 900_000, '1H': 3_600_000, '4H': 14_400_000, '1D': 86_400_000, '1W': 604_800_000 };
let tf: (typeof TFS)[number] = '1H';
let bars: (Candle & { time: number })[] = [];
let barsKey = '';
let chartAt = 0, chartLast = 0;

async function openCoin(ccy: string, from: From) {
  coin = { ccy, from };
  reading = null;
  return drawCoin(true);
}

async function loadBars(ccy: string) {
  const key = `${ccy}:${tf}`;
  const rows = await api<(Candle & { time: number })[]>(`/api/candles?coin=${ccy}&bar=${tf}&limit=36`).catch(() => []);
  if (coin?.ccy !== ccy || `${ccy}:${tf}` !== key) return false;
  bars = rows; barsKey = key;
  return true;
}

async function drawCoin(full = true) {
  if (!coin) return;
  screen = 'COIN';
  const { ccy } = coin;
  const r = rowOf(ccy);
  const p = last(ccy) ?? 0;
  void loadQuiet(); // usually loaded already; never awaited here: a confirm may open while it loads
  const frozen = quiet.has(ccy);
  await screens.show(L_COIN(MENU), {
    label: `${ccy}   ${tf}`,
    chg: frozen ? 'frozen' : `${move(chg(ccy, r?.chg24h))}  24h`,
    // a frozen demo price says so, unless the line is needed for what you hold
    foot: r ? `You hold ${qty(r.qty)} ${ccy}  ·  ${money(r.qty * p)}  ·  P&L ${move(r.uplRatio)}` : frozen ? 'No trades on OKX demo in 24 h: price frozen' : '',
  });
  const text = price(p);
  if (screen !== 'COIN' || coin?.ccy !== ccy) return; // a confirm or another coin opened while the text went out
  if (full || (text !== heroText && Date.now() - heroAt > 2000)) { heroText = text; heroAt = Date.now(); screens.image('hero', hero(text, 280, 58)); }
  // candles: full redraw when the coin/timeframe changes or a new candle opens; otherwise only the last candle moves,
  // which lives in the right tile, so Screens resends just that tile (the left one is byte-identical and skipped)
  const newCandle = bars.length && Date.now() >= bars.at(-1)!.time * 1000 + TF_MS[tf];
  if (full || barsKey !== `${ccy}:${tf}` || newCandle) {
    if (!(await loadBars(ccy))) return;
    chartAt = 0;
  }
  if (screen !== 'COIN' || coin?.ccy !== ccy || !bars.length) return;
  if (chartAt && (Date.now() - chartAt < 3000 || p === chartLast)) return;
  chartAt = Date.now(); chartLast = p;
  const [a, b] = candleChart(shown(bars), 576, 144, p ? p * fxRate() : undefined);
  screens.image('chartL', a); screens.image('chartR', b);
}

// ---------- 4 Actions

function actions() {
  reopen = () => actions();
  if (!coin) return;
  const { ccy } = coin;
  const p = last(ccy) ?? 0;
  const round = (x: number) => Number(x.toPrecision(3));
  const mine = Boolean(rowOf(ccy));
  return showPick('ACTIONS', `${ccy}  ·  ${price(p)}`, [
    { label: `Chart reading  ·  support, resistance, trend`, run: () => openReading(ccy) },
    { label: `Buy ${ccy}  ·  choose the amount`, run: () => openAmount('buy') },
    ...(mine ? [{ label: `Sell ${ccy}  ·  amount or %`, run: () => openAmount('sell') }] : []),
    ...(mine ? [{ label: `Trade ${ccy} for another coin`, run: () => tradeTo(ccy) }] : []),
    { label: watch.includes(ccy) ? `★  In your watchlist  ·  remove` : `☆  Add ${ccy} to your watchlist`, run: () => toggleWatch(ccy) },
    ...(p ? [
      { label: `Alert me below ${priceUsd(round(p * 0.95))}`, run: () => command(`alert ${ccy} below ${round(p * 0.95)}`) },
      { label: `Alert me above ${priceUsd(round(p * 1.05))}`, run: () => command(`alert ${ccy} above ${round(p * 1.05)}`) },
    ] : []),
  ]);
}

// ---------- 0 Menu: everything the phone has, by section. Home -> tap -> here; a double tap always goes back one level.

let counts = { alerts: 0, auto: 0, at: 0 };
/** Alerts on and auto-buys waiting, for the menu (cached; refreshed when the menu opens, at most every 10 s). */
async function refreshCounts() {
  if (Date.now() - counts.at < 10_000) return;
  const [al, tr] = await Promise.all([api<any[]>('/api/alerts').catch(() => null), api<{ items: any[] }>('/api/triggers').catch(() => null)]);
  if (al) counts.alerts = al.filter((r) => r.kind !== 'buy' && r.active).length;
  if (tr) counts.auto = tr.items.filter((t) => t.status === 'waiting').length;
  counts.at = Date.now();
}

// ---------- tiles: the menu and "what can I say" as cards with an icon (like the hub's gallery), 4 per page

type TileItem = Tile & { desc: string; run: () => unknown; /** a card drawn its own way (the portfolio's coins) */ draw?: () => HTMLCanvasElement };
let tiles: TileItem[] = [], tileSel = 0, tilesTitle = '', tilesKey = '';
let tilesBack: () => unknown = () => home();
let tilesDrawing = false, tilesDirty = false;

async function showTiles(title: string, list: TileItem[], back: () => unknown, memo: string, key: 'TILES' | 'ASSETS' = 'TILES'): Promise<void> {
  screen = key;
  tiles = list; tilesTitle = title; tilesBack = back; tilesKey = memo;
  tileSel = Math.min(lastSel.get(memo) ?? 0, list.length - 1);
  tilesPage = -1;
  await drawTiles(true);
}

const MARK = '━━━━';
let tilesImagesAt = 0;
/** images: false = only the texts (moving the ring, live values between image refreshes). */
async function drawTiles(images = true): Promise<void> {
  if (tilesDrawing) { tilesDirty = true; tilesDirtyImages ||= images; return; } // fast ring: draw the latest position when the bridge is free
  tilesDrawing = true;
  try {
    await loadFont();
    do {
      tilesDirty = false;
      if (screen !== 'TILES' && screen !== 'ASSETS') break;
      const page = Math.floor(tileSel / 4), pages = Math.ceil(tiles.length / 4);
      const dots = pages > 1 ? `  ·  ${Array.from({ length: pages }, (_, i) => (i === page ? '●' : '○')).join(' ')}` : '';
      const texts: Record<string, string> = { title: tilesTitle + dots, desc: tiles[tileSel].desc };
      // a space, not '': the glasses may ignore an empty update and leave the old mark where it was
      for (let i = 0; i < 4; i++) texts[`mark${i}`] = page * 4 + i === tileSel ? MARK : ' ';
      await screens.show(L_TILES, texts);
      // the same PNG is never resent (Screens dedups per box): moving inside a page costs no image at all
      if (images || tilesDirtyImages || page !== tilesPage) {
        tilesDirtyImages = false; tilesPage = page; tilesImagesAt = Date.now();
        for (let i = 0; i < 4; i++) {
          const it = tiles[page * 4 + i];
          screens.image(`tile${i}`, it?.draw ? it.draw() : drawTile(it ? { glyph: it.glyph, badge: it.badge, name: trLens(it.name), sub: it.sub && trLens(it.sub) } : null));
        }
      }
    } while (tilesDirty);
  } finally { tilesDrawing = false; }
}
let tilesPage = -1, tilesDirtyImages = false;

async function mainMenu(): Promise<void> {
  reopen = () => mainMenu();
  await Promise.race([refreshCounts(), new Promise((r) => setTimeout(r, 700))]); // a slow OKX never holds the menu
  const { total, chg: day } = totals();
  const held = (portfolio?.rows ?? []).filter((r) => r.qty > 0).length;
  return showTiles('MENU', [
    { name: 'Portfolio', glyph: 'wallet', sub: money(total), desc: `${held} coins  ·  ${move(day)} today${pnlTitle()}`, run: () => assets() },
    { name: 'Swap', glyph: 'swap', desc: 'Trade one coin for another',
      run: () => chooseCoin('TRADE  ·  which coin you give', (c) => tradeTo(c, () => mainMenu()), () => mainMenu(), { heldOnly: true, memo: 'tradefrom' }) },
    { name: 'History', glyph: 'clock', desc: 'What you bought, sold and traded', run: () => historyMenu() },
    { name: 'Coins', glyph: 'coins', desc: 'Every coin on OKX, by section', run: () => openCats() },
    { name: 'Watchlist', glyph: 'star', badge: watch.length, desc: `${watch.length} coins you follow`, run: () => openMarket() },
    { name: 'Auto-buy', glyph: 'bolt', badge: counts.auto, desc: `${counts.auto} waiting  ·  a buy that waits for a price, on OKX`, run: () => autoMenu() },
    { name: 'Alerts', glyph: 'bell', badge: counts.alerts, desc: `${counts.alerts} on  ·  when a coin crosses a price or moves fast`, run: () => alertsMenu() },
    { name: 'OKX news', glyph: 'news', desc: 'OKX news on your coins, with OKX sentiment', run: () => openNews(() => mainMenu()) },
    { name: 'Settings', glyph: 'gear', desc: 'Language, currency and voice', run: () => settingsMenu() },
    { name: 'What can I say?', glyph: 'chat', desc: 'What you can ask by voice', run: () => helpScreen() },
  ], () => home(), 'main');
}

/** Unrealized P&L of the whole portfolio, for the portfolio title (what the phone shows under the total). */
function pnlTitle() {
  const rows = portfolio?.rows ?? [];
  const upl = rows.reduce((t, r) => t + (r.upl ?? 0), 0);
  return upl ? `  ·  P&L ${upl >= 0 ? '+' : '−'}${money(Math.abs(upl))}` : '';
}

/** A note, then back to a given screen (a tap or its timer). */
async function noteThen(text: string, back: () => unknown, mascot?: MascotState, ms = 3000): Promise<void> {
  await showNote(text, '', ms, undefined, mascot);
  if (note) note.back = () => void back();
}

// ---------- choosing a coin on the lens: what you hold, your watchlist, then every coin on OKX by section

type ChooseOpts = { heldOnly?: boolean; exclude?: string[]; first?: string[]; memo?: string };
function chooseCoin(title: string, done: (c: string) => unknown, back: () => unknown, o: ChooseOpts = {}): Promise<void> {
  reopen = () => chooseCoin(title, done, back, o);
  const held = (portfolio?.rows ?? []).filter((r) => r.qty > 0).sort((a, b) => valueOf(b) - valueOf(a)).map((r) => r.ccy);
  const pool = [...new Set([...(o.first ?? []), ...held, ...(o.heldOnly ? [] : watch)])].filter((c) => !o.exclude?.includes(c));
  const again = () => chooseCoin(title, done, back, o);
  return showPick('PICK', title, [
    ...pool.map((c) => {
      // what you hold: ticker | quantity | worth; a coin you don't hold: ticker | price
      const r = rowOf(c), p = last(c);
      const label = r && r.qty > 0 ? `${c}  │  ${qty(r.qty)}  │  ${money(valueOf(r))}` : `${c}${p && c !== 'USDT' ? `  │  ${price(p)}` : ''}`;
      return { label, run: () => done(c) };
    }),
    ...(o.heldOnly ? [] : [{ label: '+  All coins on OKX', run: () => chooseFromCats(title, done, again, o) }]),
  ], { back, memo: o.memo ?? `choose:${title}` });
}

async function chooseFromCats(title: string, done: (c: string) => unknown, back: () => unknown, o: ChooseOpts): Promise<void> {
  reopen = () => chooseFromCats(title, done, back, o);
  const at = screen;
  const r = await api<{ sections: { id: string; name: string }[] }>('/api/catalog').catch(() => ({ sections: [{ id: 'all', name: 'All' }] }));
  if (screen !== at) return;
  const again = () => chooseFromCats(title, done, back, o);
  return showPick('PICK', title, r.sections.map((c) => ({
    label: c.id === 'top' ? 'Top 100' : c.id === 'all' ? 'Every coin on OKX' : c.name,
    run: () => chooseFromCat(title, c, 0, done, again, o),
  })), { back, memo: `cats:${title}` });
}

async function chooseFromCat(title: string, cat: { id: string; name: string }, offset: number, done: (c: string) => unknown, back: () => unknown, o: ChooseOpts): Promise<void> {
  reopen = () => chooseFromCat(title, cat, offset, done, back, o);
  const at = screen;
  const r = await api<{ total: number; rows: MarketCoin[] }>(`/api/coins?cat=${cat.id}&offset=${offset}&limit=${PAGE}`).catch(() => ({ total: 0, rows: [] as MarketCoin[] }));
  if (screen !== at) return;
  noteQuiet(r.rows);
  // prices for the coin screen: a list's price replaces an older list's, never a live tick
  for (const m of r.rows) { const k = `${m.coin}-USDT`, cur = live.get(k) as any; if (!cur || cur.fromList) live.set(k, { last: m.last, open24h: m.last / (1 + m.chg24h), fromList: true } as any); }
  const rows = r.rows.filter((m) => !o.exclude?.includes(m.coin));
  const more = offset + PAGE < r.total;
  return showPick('PICK', `${cat.name.toUpperCase()}  ·  ${title}`, [
    ...rows.map((m) => ({ label: `${m.coin}     ${price(m.last)}     ${move24(m.coin, m.chg24h)}`, run: () => done(m.coin) })),
    ...(more ? [{ label: '▶  Next page', run: () => chooseFromCat(title, cat, offset + PAGE, done, back, o) }] : []),
  ], { back: offset ? () => chooseFromCat(title, cat, 0, done, back, o) : back, memo: `cat:${title}:${cat.id}:${offset}` });
}

/** The price now, also for coins not followed live (one call). */
async function priceOf(c: string): Promise<number | null> {
  const p = last(c);
  if (p) return p;
  const r = await api<{ rows: MarketCoin[] }>(`/api/coins?q=${encodeURIComponent(c)}&limit=5`).catch(() => ({ rows: [] as MarketCoin[] }));
  return r.rows.find((m) => m.coin === c)?.last ?? null;
}

/** Levels around a price, as a list: "▲ +5%  ·  US$ 66,000". Rounded to 4 significant digits (the way people say them). */
function levels(p: number, steps: number[], pick: (v: number) => unknown): Item[] {
  return steps.map((k) => {
    const v = Number((p * (1 + k / 100)).toPrecision(4));
    return { label: `${k > 0 ? '▲' : '▼'}  ${k > 0 ? '+' : '−'}${fmt(Math.abs(k), 0, 1)}%  ·  ${priceUsd(v)}`, run: () => pick(v) };
  });
}

// ---------- alerts on the lens: the list, each one's switches, and a new one in a few taps

const ruleText = (r: any) => r.kind === 'price'
  ? `${r.coin} ${r.direction === 'above' ? 'rises above' : 'falls below'} ${priceUsd(r.price)}`
  : `${r.coin} ${r.direction === 'up' ? 'rises' : r.direction === 'down' ? 'falls' : 'moves'} ${fmt(r.pct * 100, 0, 2)}% in ${r.window}`;

async function alertsMenu(): Promise<void> {
  reopen = () => alertsMenu();
  const at = screen;
  const rules = (await api<any[]>('/api/alerts').catch(() => [])).filter((r) => r.kind !== 'buy');
  if (screen !== at && screen !== 'NOTE') return;
  counts.alerts = rules.filter((r) => r.active).length;
  return showPick('PICK', `ALERTS  ·  ${counts.alerts} on`, [
    { label: '+  New alert', run: () => chooseCoin('NEW ALERT  ·  which coin', (c) => alertKind(c), () => alertsMenu(), { memo: 'alertcoin' }) },
    ...rules.map((r) => ({ label: `${r.active ? '●' : '○'}  ${ruleText(r)}`, run: () => alertItem(r) })),
  ], { back: () => mainMenu(), memo: 'alerts' });
}

function alertItem(r: any): Promise<void> {
  reopen = () => alertItem(r);
  const set = async (fields: object, msg: string) => {
    try { await api('/api/alerts/update', { id: r.id, ...fields }); await noteThen(msg, () => alertsMenu(), 'done', 2000); }
    catch (e: any) { await noteThen(`Can't do that\n${e.message}`, () => alertsMenu(), 'oops'); }
  };
  return showPick('PICK', ruleText(r), [
    { label: r.active ? 'Turn off' : 'Turn on', run: () => set({ active: !r.active }, r.active ? 'Alert off' : 'Alert on') },
    ...(r.kind === 'price' ? [{ label: r.repeat ? 'Alert once, then turn off' : 'Alert every time it crosses', run: () => set({ repeat: !r.repeat }, 'Alert saved') }] : []),
    { label: 'Delete', run: async () => {
      try { await api('/api/alerts/remove', { id: r.id }); await noteThen('Alert deleted', () => alertsMenu(), 'done', 2000); }
      catch (e: any) { await noteThen(`Can't do that\n${e.message}`, () => alertsMenu(), 'oops'); }
    } },
  ], { back: () => alertsMenu(), memo: `alert:${r.id}` });
}

function alertKind(c: string): Promise<void> {
  reopen = () => alertKind(c);
  return showPick('PICK', `NEW ALERT  ·  ${c}`, [
    { label: 'Price crosses a level', run: () => alertLevel(c) },
    { label: 'Moves %  ·  up, down or either way', run: () => alertMoveDir(c) },
  ], { back: () => alertsMenu(), memo: 'alertkind' });
}

async function alertLevel(c: string): Promise<void> {
  reopen = () => alertLevel(c);
  const p = await priceOf(c);
  if (!p) return noteThen(`No price for ${c} now`, () => alertsMenu(), 'oops');
  return showPick('PICK', `${c}  ·  now ${priceUsd(p)}  ·  alert at`, levels(p, [20, 10, 5, 3, 2, 1, -1, -2, -3, -5, -10, -20], (v) => alertRepeat(c, v, p)),
    { back: () => alertKind(c), memo: `alertlevel:${c}`, start: 5 });
}

function alertRepeat(c: string, level: number, p: number): Promise<void> {
  reopen = () => alertRepeat(c, level, p);
  const make = (repeat: boolean) => createAlert({ kind: 'price', coin: c, direction: level >= p ? 'above' : 'below', price: level, repeat });
  return showPick('PICK', `${c}  ·  ${priceUsd(level)}`, [
    { label: 'Once, then it turns off', run: () => make(false) },
    { label: 'Every time it crosses', run: () => make(true) },
  ], { back: () => alertLevel(c), memo: 'alertrepeat' });
}

function alertMoveDir(c: string): Promise<void> {
  reopen = () => alertMoveDir(c);
  return showPick('PICK', `${c}  ·  when it`, [
    { label: 'Rises', run: () => alertMovePct(c, 'up') }, { label: 'Falls', run: () => alertMovePct(c, 'down') },
    { label: 'Either way', run: () => alertMovePct(c, 'any') },
  ], { back: () => alertKind(c), memo: 'movedir' });
}

function alertMovePct(c: string, dir: string): Promise<void> {
  reopen = () => alertMovePct(c, dir);
  return showPick('PICK', `${c}  ·  by`, [1, 2, 3, 5, 10, 20].map((k) => ({ label: `${fmt(k, 0)}%`, run: () => alertMoveWindow(c, dir, k / 100) })),
    { back: () => alertMoveDir(c), memo: 'movepct', start: 1 });
}

function alertMoveWindow(c: string, dir: string, pct: number): Promise<void> {
  reopen = () => alertMoveWindow(c, dir, pct);
  return showPick('PICK', `${c}  ·  ${fmt(pct * 100, 0)}%  ·  within`, [['15m', '15 min'], ['1h', '1 hour'], ['24h', '24 hours']].map(([w, l]) => ({
    label: l, run: () => createAlert({ kind: 'move', coin: c, direction: dir, pct, window: w }),
  })), { back: () => alertMovePct(c, dir), memo: 'movewin', start: 1 });
}

async function createAlert(spec: any): Promise<void> {
  try {
    await api('/api/alerts/add', spec);
    counts.at = 0;
    await noteThen(`Alert set\n${ruleText(spec)}`, () => alertsMenu(), 'done');
  } catch (e: any) { await noteThen(`Can't do that\n${e.message}`, () => alertsMenu(), 'oops'); }
}

// ---------- auto-buy on the lens: waiting ones (cancel), the last results, and a new one (confirmed like an order)

/** An auto-buy in one lens row (the full sentence doesn't fit 544 px): "BTC  ·  US$ 150  ·  ▼ US$ 62.000". No words, nothing to translate. */
const autoText = (i: any) => {
  const now = last(i.coin);
  return `${i.coin}  ·  ${dollars(i.usd ?? 0)}  ·  ${now && i.price > now ? '▲' : '▼'} ${priceUsd(i.price)}`;
};

async function autoMenu(): Promise<void> {
  reopen = () => autoMenu();
  const at = screen;
  const r = await api<{ items: any[] }>('/api/triggers').catch(() => ({ items: [] as any[] }));
  if (screen !== at && screen !== 'NOTE') return;
  const waiting = r.items.filter((i) => i.status === 'waiting');
  const past = r.items.filter((i) => i.status === 'done' || i.status === 'failed').sort((a, b) => (b.firedAt ?? 0) - (a.firedAt ?? 0)).slice(0, 5);
  counts.auto = waiting.length;
  return showPick('PICK', `AUTO-BUY  ·  ${waiting.length} waiting`, [
    { label: '+  New auto-buy', run: () => chooseCoin('AUTO-BUY  ·  which coin', (c) => autoAmount(c), () => autoMenu(), { memo: 'autocoin' }) },
    ...waiting.map((i) => ({ label: `●  ${autoText(i)}`, run: () => autoItem(i) })),
    ...past.map((i) => ({
      label: i.status === 'done' && i.fill ? `·  Bought ${qty(i.fill.qty)} ${i.coin} at ${priceUsd(i.fill.avgPx)}` : `·  Not bought: ${i.error ?? i.coin}`,
      run: () => autoMenu(),
    })),
  ], { back: () => mainMenu(), memo: 'auto' });
}

function autoItem(i: any): Promise<void> {
  reopen = () => autoItem(i);
  return showPick('PICK', autoText(i), [
    { label: 'Cancel this auto-buy', run: async () => {
      try { await api('/api/triggers/cancel', { id: i.id, coin: i.coin }); counts.at = 0; await noteThen('Auto-buy canceled', () => autoMenu(), 'done', 2000); }
      catch (e: any) { await noteThen(`Can't do that\n${e.message}`, () => autoMenu(), 'oops'); }
    } },
  ], { back: () => autoMenu(), memo: `autoitem:${i.id}` });
}

function autoAmount(c: string): Promise<void> {
  reopen = () => autoAmount(c);
  if (isSample()) return noteThen(SAMPLE_NOTE, () => autoMenu(), 'oops', 4000);
  const cash = portfolio?.rows.find((r) => r.ccy === 'USDT')?.qty ?? 0;
  const steps = [10, 25, 50, 100, 250, 500, 1000].filter((v) => v <= cash);
  if (!steps.length) return noteThen('No USDT to buy with\nadd USDT to your OKX account first', () => autoMenu(), 'oops');
  return showPick('PICK', `AUTO-BUY ${c}  ·  how much`, steps.map((v) => ({ label: moneyUsd(v), run: () => autoLevel(c, v) })),
    { back: () => autoMenu(), memo: 'autoamount', start: Math.min(2, steps.length - 1) });
}

async function autoLevel(c: string, usd: number): Promise<void> {
  reopen = () => autoLevel(c, usd);
  const p = await priceOf(c);
  if (!p) return noteThen(`No price for ${c} now`, () => autoMenu(), 'oops');
  // usually "buy the dip": the levels below come first
  return showPick('PICK', `${c}  ·  now ${priceUsd(p)}  ·  buy at`, levels(p, [-1, -2, -3, -5, -10, -15, -20, 1, 2, 5, 10], async (v) => {
    await showNote('Checking...', '', 0, undefined, 'thinking');
    afterPreview = () => autoMenu();
    try { await handleResult(await api<any>('/api/triggers/preview', { coin: c, usd, price: v })); } // the confirm screen, like an order
    catch (e: any) { afterPreview = null; note = null; await noteThen(`Can't do that\n${e.message}`, () => autoMenu(), 'oops'); }
  }), { back: () => autoAmount(c), memo: `autolevel:${c}` });
}

// ---------- settings on the lens: language, display currency, voice language (the same as on the phone)

/** Language names the lens font can draw (Chinese and Russian written in English). */
const LENS_LANG: Record<string, string> = { en: 'English', pt: 'Português', es: 'Español', zh: 'Chinese', fr: 'Français', it: 'Italiano', de: 'Deutsch', tr: 'Türkçe', ru: 'Russian', vi: 'Tieng Viet', id: 'Bahasa Indonesia' };

async function settingsMenu(): Promise<void> {
  reopen = () => settingsMenu();
  const at = screen;
  const s = await api<{ lang: string; voice: string; currency: string }>('/api/settings').catch(() => null);
  if (!s || (screen !== at && screen !== 'NOTE')) return;
  return showPick('PICK', 'SETTINGS', [
    { label: `Language  ·  ${LENS_LANG[s.lang] ?? s.lang}`, run: () => settingList('Language', 'lang', s.lang, Object.entries(LENS_LANG)) },
    { label: `Show values in  ·  ${s.currency}`, run: async () => {
      const cur = await api<string[]>('/api/currencies').catch(() => ['USD']);
      return settingList('Show values in', 'currency', s.currency, cur.map((c) => [c, c]));
    } },
    { label: `Voice  ·  ${s.voice === 'app' ? 'Same as the app' : LENS_LANG[s.voice] ?? s.voice}`, run: () => settingList('Voice', 'voice', s.voice, [['app', 'Same as the app'], ...Object.entries(LENS_LANG)]) },
  ], { back: () => mainMenu(), memo: 'settings' });
}

function settingList(title: string, key: string, current: string, options: string[][]): Promise<void> {
  reopen = () => settingList(title, key, String((settingsNow as any)?.[key] ?? current), options);
  return showPick('PICK', title.toUpperCase(), options.map(([v, l]) => ({
    label: `${v === current ? '●' : '○'}  ${l}`,
    run: async () => {
      try { await api('/api/settings', { [key]: v }); await noteThen('Saved', () => settingsMenu(), 'done', 1500); }
      catch (e: any) { await noteThen(`Can't do that\n${e.message}`, () => settingsMenu(), 'oops'); }
    },
  })), { back: () => settingsMenu(), memo: `set:${key}`, start: Math.max(0, options.findIndex(([v]) => v === current)) });
}

/** "What can I say": the kinds of operation as tiles; a tap shows phrases in the language you speak to the glasses. */
const HELP: { key: string; name: string; glyph: Glyph; desc: string }[] = [
  { key: 'trade', name: 'Buy and sell', glyph: 'cart', desc: 'Ask to buy or sell any coin, by amount or by part of what you hold' },
  { key: 'swap', name: 'Swap', glyph: 'swap', desc: 'Ask to trade one coin for another, in one step' },
  { key: 'alerts', name: 'Alerts', glyph: 'bell', desc: 'Ask to be warned when a coin crosses a price or moves fast' },
  { key: 'auto', name: 'Auto-buy', glyph: 'bolt', desc: 'Ask to buy when a coin reaches a price; it waits on OKX' },
  { key: 'charts', name: 'Charts', glyph: 'candles', desc: 'Ask to open a coin, change the timeframe or read the chart' },
  { key: 'portfolio', name: 'Portfolio', glyph: 'wallet', desc: 'Ask what you hold or what a coin is worth' },
  { key: 'watch', name: 'Watchlist', glyph: 'star', desc: 'Ask to add or remove coins you follow' },
  { key: 'ask', name: 'Questions', glyph: 'news', desc: 'Ask how your coins did, what moved the most, news and OKX sentiment' },
];
async function helpScreen(): Promise<void> {
  reopen = () => helpScreen();
  const r = await api<{ guide?: Record<string, string[]> }>('/api/help').catch(() => null);
  if (!r?.guide) return;
  const guide = r.guide;
  return showTiles('WHAT CAN I SAY', HELP.filter((h) => guide[h.key]?.length).map((h) => ({
    name: h.name, glyph: h.glyph, desc: h.desc,
    run: async () => {
      await info(h.name, ['Hold to talk, then say:', ...(guide[h.key] ?? []).map((p) => `"${p}"`)]);
      infoBack = () => helpScreen();
    },
  })), () => mainMenu(), 'help');
}

// ---------- 4c Trade: a coin you hold for another one (OKX Convert, or two orders via USDT), then the same confirm

let tradeFrom = '', tradeBack: () => unknown = () => mainMenu();
function tradeTo(from: string, back: () => unknown = screen === 'ACTIONS' ? () => actions() : tradeBack): Promise<void> {
  reopen = () => tradeTo(from, back);
  if (isSample()) return noteThen(SAMPLE_NOTE, back, 'oops', 4000);
  tradeFrom = from; tradeBack = back;
  return chooseCoin(`TRADE ${from} FOR`, (to) => tradeAmount(from, to), back, { exclude: [from], first: ['USDT'], memo: `tradeto:${from}` });
}

function tradeAmount(from: string, to: string): Promise<void> {
  reopen = () => tradeAmount(from, to);
  const row = rowOf(from), have = row?.qty ?? 0, worth = row ? valueOf(row) : 0;
  return showPick('TRADEAMT', `${from} → ${to}  ·  how much`, [0.1, 0.25, 0.5, 0.75, 1].map((f) => ({
    label: `${f === 1 ? 'All' : `${f * 100}%`}  │  ${qty(have * f)} ${from}  │  ${money(worth * f)}`,
    run: async () => {
      await showNote('Getting a quote from OKX...', '', 0, undefined, 'thinking');
      afterPreview = tradeBack;
      try { await handleResult(await api<any>('/api/swap/preview', { from, to, fraction: f })); }
      catch (e: any) { afterPreview = null; note = null; await showNote(`Can't trade\n${e.message}`, '', 4500, undefined, 'oops'); }
    },
  })));
}

// ---------- 4b Amount: ring steps on the glasses, keypad on the phone, same value

const BUY_STEPS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
const PCT_STEPS = [10, 25, 50, 75, 100];
let amount: Amount | null = null;

/** Sample portfolio (no OKX key): looking works, buying, selling and trading don't. Says so instead of a flow that can't end. */
const SAMPLE_NOTE = 'Sample portfolio\nConnect your OKX account on the phone to trade';
const isSample = () => portfolio?.mode === 'rehearsal';

/**
 * No OKX key yet: the lens says where to go and stays there (the phone shows the setup guide). Connecting the key
 * reloads the app (server event), which then opens on Home. Only the double tap works: it closes the app.
 */
const SETUP_TEXT = 'Connect your OKX account\nOpen this app on your phone\nand follow the steps';
async function setupLens() {
  screen = 'SETUP';
  clearTimeout(note?.timer);
  note = null;
  await screens.show(L_BUSY, { card: SETUP_TEXT, foot: '' });
  animate('done');
}

function openAmount(side: 'buy' | 'sell'): Promise<void> | void {
  if (!coin) return;
  if (isSample()) { const back: () => unknown = screen === 'ACTIONS' ? () => actions() : () => drawCoin(); return noteThen(SAMPLE_NOTE, back, 'oops', 4000); }
  const ccy = coin.ccy;
  const p = last(ccy) ?? 0;
  const cash = portfolio?.rows.find((r) => r.ccy === 'USDT')?.qty ?? 0;
  const holdQty = rowOf(ccy)?.qty ?? 0;
  const max = side === 'buy' ? Math.floor(cash * 100) / 100 : 100;
  if (side === 'buy' && max < 1) return showNote('No USDT to buy with', 'add USDT to your OKX account first', 3500);
  amount = { side, coin: ccy, mode: side === 'buy' ? 'usd' : 'pct', value: side === 'buy' ? Math.min(25, max) : 25, max, price: p, holdQty, cash };
  return drawAmount(true);
}

const capUsd = (a: Amount) => (a.side === 'buy' ? a.max : Math.floor(a.holdQty * a.price * 100) / 100);
const steps = (a: Amount) => {
  if (a.mode === 'pct') return PCT_STEPS;
  const cap = capUsd(a);
  return BUY_STEPS.filter((v) => v < cap).concat(cap > 0 ? [cap] : []); // the last step is "all you have"
};
const usdOf = (a: Amount) => (a.mode === 'usd' ? a.value : (a.value / 100) * a.holdQty * a.price);
const coinOf = (a: Amount) => (a.price ? usdOf(a) / a.price : 0);
/** "$37", "$12.50", "$1,000": no ".00" on whole amounts. */
const dollars = (n: number) => cashUsd(n, n % 1 ? 2 : 0, 2, true);
const showAmount = (a: Amount) => (a.mode === 'pct' ? `${a.value}%` : dollars(a.value));

let amountHero = '';
async function drawAmount(full = false) {
  const a = amount;
  if (!a) return;
  screen = 'AMOUNT';
  bus.emit('amount', { ...a });
  const st = steps(a);
  const i = st.findIndex((v) => v >= a.value);
  const around = st.slice(Math.max(0, i - 2), Math.max(0, i - 2) + 5);
  await screens.show(L_AMOUNT, {
    label: `${a.side === 'buy' ? 'BUY' : 'SELL'}  ${a.coin}  ·  how much?`,
    sub: a.side === 'buy'
      ? `~${qty(coinOf(a))} ${a.coin}   ·   you have ${moneyUsd(a.cash)}`
      : `~${qty(coinOf(a))} ${a.coin}   ·   ~${moneyUsd(usdOf(a))}   ·   of ${qty(a.holdQty)}`,
    steps: around.map((v) => { const t = a.mode === 'pct' ? `${v}%` : dollars(v); return v === a.value ? `[${t}]` : t; }).join('    '),
    foot: 'scroll: change   ·   tap: continue   ·   or type on phone',
  });
  const h = showAmount(a);
  if (full || h !== amountHero) { amountHero = h; screens.image('hero', hero(h, 288, 88)); }
}

function stepAmount(dir: 1 | -1) {
  const a = amount;
  if (!a) return;
  const st = steps(a);
  if (!st.length) return;
  let i = st.findIndex((v) => v >= a.value);
  if (i < 0) i = st.length - 1;
  else if (st[i] !== a.value && dir < 0) i -= 1; // between two steps: going down lands on the lower one
  else i += dir;
  a.value = st[Math.max(0, Math.min(st.length - 1, i))];
  void drawAmount();
}

/** From the phone keypad: any value, clamped to what you have. */
function setAmount(value: number, mode?: 'usd' | 'pct') {
  const a = amount;
  if (!a) return;
  if (mode && a.side === 'sell') a.mode = mode;
  const max = a.mode === 'pct' ? 100 : capUsd(a);
  a.value = Math.max(0, Math.min(max, Number.isFinite(value) ? value : 0));
  void drawAmount();
}

function submitAmount() {
  const a = amount;
  if (!a || !a.value) return;
  amount = null;
  bus.emit('amount', null);
  const text = a.side === 'buy' ? `buy ${a.value} dollars of ${a.coin}`
    : a.mode === 'pct' ? `sell ${a.value}% of ${a.coin}` : `sell ${a.value} dollars of ${a.coin}`;
  return command(text);
}

function closeAmount() {
  if (!amount) return;
  amount = null;
  bus.emit('amount', null);
  if (screen === 'AMOUNT') void actions();
}

// ---------- 5 Confirm

let heroFor = '';
function drawConfirm() {
  if (!pending) return;
  const s = pending.preview.summary;
  const left = Math.max(0, pending.until - Date.now());
  bus.emit('preview', { summary: s, until: pending.until, total: pending.preview.expiresInMs });
  // the big number is drawn for one preview: a different preview (made on the phone while this one was up) redraws it
  const first = !screens.showing('confirm') || heroFor !== pending.preview.id;
  heroFor = pending.preview.id;
  if (s.kind === 'swap') {
    const p = screens.show(L_CONFIRM, {
      frame: '',
      verb: `TRADE  ${s.from}  →  ${s.to}`,
      detail: `for ~${qty(s.get ?? 0)} ${s.to}   (~${moneyUsd(s.usd)})\n${s.route === 'convert' ? 'OKX Convert, price locked' : s.route === 'order' ? 'one market order' : 'two orders through USDT'}`,
      bar: `${bar(left, pending.preview.expiresInMs)}   ${Math.ceil(left / 1000)}s`,
      foot: 'tap to confirm      double tap to cancel',
    });
    if (first) screens.image('hero', hero(`${qty(s.qty)} ${s.from}`, 288, 80));
    return p;
  }
  const p = screens.show(L_CONFIRM, {
    frame: '',
    verb: s.trigger ? `AUTO-BUY  ${s.coin}` : `${s.side === 'buy' ? 'BUY' : 'SELL'}  ${s.coin}`,
    detail: s.trigger
      ? `when the price ${s.direction === 'above' ? 'rises' : 'falls'} to ${priceUsd(s.trigger)}\nan OKX trigger order, it waits on OKX`
      : `${s.byUsd ? `~${qty(s.qty)} ${s.coin}` : `~${moneyUsd(s.usd)}`} at ${priceUsd(s.price)}\nFee ~${moneyUsd(s.fee)}`,
    bar: `${bar(left, pending.preview.expiresInMs)}   ${Math.ceil(left / 1000)}s`,
    foot: 'tap to confirm      double tap to cancel',
  });
  if (first) screens.image('hero', hero(s.byUsd ? moneyUsd(s.usd) : `${qty(s.qty)} ${s.coin}`, 288, 80));
  return p;
}

// ---------- notes and info

/** Where "back" goes from a note: the coin if one is open, Home from Home, else the screen the note covered. */
const backTarget = (): (() => unknown) => {
  if (coin && (screen === 'COIN' || screen === 'ACTIONS' || screen === 'CONFIRM' || screen === 'NOTE')) return () => drawCoin();
  if (['HOME', 'NOTE', 'CONFIRM', 'AMOUNT', 'SETUP'].includes(screen)) return () => home();
  const was = screen;
  return () => { screen = was; return redrawScreen(); };
};

async function showNote(text: string, foot = '', ms = 4000, onTap?: () => void, mascot?: MascotState) {
  const back = note?.back ?? backTarget();
  clearTimeout(note?.timer);
  screen = 'NOTE';
  const me: NonNullable<typeof note> = { onTap, back, timer: undefined, busy: !ms && !onTap };
  // the timer goes back only if this note is still the one on screen (a confirm may have taken its place)
  if (ms) me.timer = setTimeout(() => { if (note !== me || screen !== 'NOTE') return; note = null; void me.back(); }, ms);
  note = me;
  // lines as the lens wraps them (~42 characters on the 544 px card), not just the line breaks
  const lines = text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 42)), 0);
  if (!mascot) return screens.show(L_NOTE(lines), { card: text, foot });
  await screens.show(L_BUSY, { card: text, foot });
  animate(mascot);
}

// ---------- Ocho, the pixel guy: animates only while something happens; results play a few frames and stop

let anim: { state: MascotState; i: number; timer: ReturnType<typeof setInterval> } | null = null;

function animate(state: MascotState) {
  if (anim?.state === state && screens.showing('busy')) return; // already playing
  clearInterval(anim?.timer);
  const once = state === 'done' || state === 'oops';
  const stopAt = once ? frames(state).length * 3 - 1 : Infinity;
  const a = { state, i: 0, timer: setInterval(() => {
    if (!screens.showing('busy') || anim !== a || a.i >= stopAt) { clearInterval(a.timer); if (anim === a) anim = null; return; }
    screens.image('mascot', drawMascot(state, ++a.i));
  }, FRAME_MS) };
  anim = a;
  screens.image('mascot', drawMascot(state, 0));
}

let infoBack: () => void = () => home();
/** A text page that was written already translated (asIs): how to write it again in a new language. */
let infoAgain: (() => unknown) | null = null;
// ---------- OKX news on the lens: one outlined card per story; the ring walks them, a tap opens the whole story

type NewsItem = { id: string; time: number; title: string; summary: string; url: string; coins?: { ccy: string; sentiment: string }[] };
let newsItems: NewsItem[] = [], newsSel = 0, newsFirst = 0;
let newsBack: () => unknown = () => home();
let article: { pages: string[]; page: number; head: string } | null = null;

/** Characters per lens line, on the safe side: a line the firmware has to wrap again overflows the box (scrollbar). */
const LENS_CHARS = 44;
function wrapLines(text: string, width = LENS_CHARS): string[] {
  const out: string[] = [];
  let line = '';
  for (let w of text.split(/\s+/).filter(Boolean)) {
    while (w.length > width) { if (line) { out.push(line); line = ''; } out.push(w.slice(0, width)); w = w.slice(width); }
    if (!line) line = w;
    else if (line.length + 1 + w.length <= width) line += ' ' + w;
    else { out.push(line); line = w; }
  }
  if (line) out.push(line);
  return out;
}
/** At most n lines; the last one ends in "..." when the text goes on. */
function clampLines(lines: string[], n: number): string[] {
  if (lines.length <= n) return lines;
  const kept = lines.slice(0, n);
  kept[n - 1] = kept[n - 1].slice(0, LENS_CHARS - 3).trimEnd() + '...';
  return kept;
}
/** "BTC ▲ ETH": the coins a story is about, with OKX's sentiment on each (▲ bullish, ▼ bearish). */
const newsTag = (n: NewsItem) => (n.coins ?? []).slice(0, 2).map((c) => `${c.ccy}${c.sentiment === 'bullish' ? ' ▲' : c.sentiment === 'bearish' ? ' ▼' : ''}`).join('  ');
const newsAge = (t: number) => {
  const m = Math.max(0, Math.round((Date.now() - t) / 60_000));
  return !t ? '' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};

async function openNews(back: () => unknown): Promise<void> {
  const at = screen;
  const news = await api<NewsItem[]>('/api/news').catch(() => [] as NewsItem[]);
  if (screen !== at) return; // you moved on while it loaded
  newsBack = back;
  if (!news.length) { infoBack = back as () => void; screen = 'INFO'; await screens.show(L_LIST, { title: 'OKX news on your coins', body: 'No news on your coins right now.', foot: '' }); return; }
  // same stories as before (back from one): stay on the one you read
  const keep = newsItems[newsSel]?.id;
  newsItems = news.slice(0, 20);
  newsSel = Math.max(0, newsItems.findIndex((n) => n.id === keep));
  newsFirst = Math.max(0, newsSel - NEWS_ROWS + 1);
  screen = 'NEWS';
  await drawNews();
}

let drawingNews = false, newsDirty = false;
async function drawNews() {
  if (drawingNews) { newsDirty = true; return; } // fast scrolling: draw the latest position once the bridge is free
  drawingNews = true;
  try {
    do {
      newsDirty = false;
      if (screen !== 'NEWS') break;
      if (newsSel < newsFirst) newsFirst = newsSel;
      if (newsSel >= newsFirst + NEWS_ROWS) newsFirst = newsSel - NEWS_ROWS + 1;
      const rows = Math.min(NEWS_ROWS, newsItems.length - newsFirst);
      const texts: Record<string, string> = { title: `${trLens('OKX news on your coins')}   ·   ${newsSel + 1}/${newsItems.length}` };
      for (let i = 0; i < rows; i++) {
        const n = newsItems[newsFirst + i], tag = newsTag(n);
        texts[`card${i}`] = clampLines(wrapLines(`${tag ? tag + '  ·  ' : ''}${n.title}`), 2).join('\n');
      }
      await screens.show(L_NEWS(newsFirst, newsSel - newsFirst, rows), texts);
    } while (newsDirty);
  } finally { drawingNews = false; }
}

/** The whole story: title, then OKX's summary, in pages of the frame's height; where it is from on top. */
async function openArticle() {
  const n = newsItems[newsSel];
  if (!n) return;
  let host = '';
  try { host = n.url ? new URL(n.url).hostname.replace(/^www\./, '') : ''; } catch { /* no source */ }
  const lines = [...wrapLines(n.title), '', ...wrapLines(n.summary || trLens('OKX has no summary for this one. The source link is in News on the phone.'))];
  const pages: string[] = [];
  for (let i = 0; i < lines.length; i += ARTICLE_LINES) {
    const page = lines.slice(i, i + ARTICLE_LINES);
    while (page.length && !page[0]) page.shift(); // a page never starts with the blank line
    if (page.length) pages.push(page.join('\n'));
  }
  const head = [newsTag(n), newsAge(n.time), host].filter(Boolean).join('  ·  ');
  article = { pages, page: 0, head };
  screen = 'ARTICLE';
  await drawArticle();
}

async function drawArticle() {
  if (!article || screen !== 'ARTICLE') return;
  const many = article.pages.length > 1;
  await screens.show(L_ARTICLE, {
    head: `${article.head}${many ? `${article.head ? '   ·   ' : ''}${article.page + 1}/${article.pages.length}` : ''}`,
    body: article.pages[article.page],
    foot: many ? 'Ring: next page  ·  Double tap: back' : 'Double tap: back',
  });
}

// ---------- history: what was bought, sold and traded (read from OKX, 3 months), newest first

type HistRow = {
  id: string; cursor: string; kind: 'buy' | 'sell' | 'swap'; time: number; origin: string;
  coin?: string; quote?: string; qty: number; avgPx?: number; usd: number | null; value?: number; fee?: number; feeCcy?: string; feeUsd: number | null;
  from?: string; to?: string; getQty?: number; rate?: number; legs?: { id: string }[];
};
const HIST_ORIGIN: Record<string, string> = { app: 'Blick', autobuy: 'Auto-buy', 'okx-trigger': 'OKX trigger order', okx: 'OKX app' };
const HIST_PAGE = 20;
const shortWhen = (t: number) => new Date(t).toLocaleString(lensLocale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

async function historyMenu(pages: HistRow[][] = []): Promise<void> {
  reopen = () => historyMenu(pages);
  const at = screen;
  const after = pages.at(-1)?.at(-1)?.cursor;
  const r = await api<{ rows: HistRow[]; more: boolean }>(`/api/history?limit=${HIST_PAGE}${after ? `&after=${encodeURIComponent(after)}` : ''}`).catch((e) => e as Error);
  if (screen !== at && screen !== 'NOTE') return;
  if (r instanceof Error) return noteThen(`Can't read your trades\n${r.message}`, () => mainMenu(), 'oops');
  const all = [...pages, r.rows], rows = all.flat();
  if (!rows.length) return noteThen('No trades yet\nwhat you buy, sell or trade shows here', () => mainMenu(), undefined, 3500);
  const again = () => historyMenu(pages); // back from a trade: the same pages, read again
  const worth = (x: HistRow) => (x.usd !== null ? moneyUsd(x.usd) : `${qty(x.value!)} ${x.quote}`);
  return showPick('PICK', 'HISTORY', [
    ...rows.map((x) => ({
      label: x.kind === 'swap'
        ? `${x.from} → ${x.to}  │  ${worth(x)}  │  ${shortWhen(x.time)}`
        : `${x.kind === 'buy' ? '+' : '-'} ${x.coin}  │  ${worth(x)}  │  ${shortWhen(x.time)}`,
      run: () => historyItem(x, again),
    })),
    ...(r.more && r.rows.length ? [{ label: '▶  Older', run: () => historyMenu(all) }] : []),
  ], { back: () => mainMenu(), memo: `history:${all.length}` });
}

/** The list layout with a body translated here line by line (a template like "Gave: {x}" must not take the whole body). */
const L_LIST_LINES = { ...L_LIST, name: 'list-lines', boxes: L_LIST.boxes.map((b) => (b.name === 'body' ? { ...b, asIs: true } : b)) };

async function historyItem(x: HistRow, back: () => unknown) {
  const worth = x.usd !== null ? moneyUsd(x.usd) : `${qty(x.value!)} ${x.quote}`;
  const lines = (x.kind === 'swap'
    ? [`Gave: ${qty(x.qty)} ${x.from}`, `Got: ${qty(x.getQty!)} ${x.to}`, `Rate: 1 ${x.from} = ${qty(x.rate!)} ${x.to}`,
      ...(x.usd !== null ? [`Worth: ${worth}`] : []), ...(x.feeUsd ? [`Fees: ${moneyUsd(x.feeUsd)}`] : [])]
    : [`Amount: ${qty(x.qty)} ${x.coin}`, `Price: ${x.quote === 'USDT' || x.quote === 'USDC' ? priceUsd(x.avgPx!) : `${fmtSigAny(x.avgPx!, 6)} ${x.quote}`}`,
      `Total: ${worth}`, ...(x.feeUsd ? [`Fee: ${moneyUsd(x.feeUsd)}`] : [])]).map(trLens);
  lines.push(`${new Date(x.time).toLocaleString(lensLocale(), { dateStyle: 'short', timeStyle: 'short' })}  ·  ${trLens(HIST_ORIGIN[x.origin] ?? x.origin)}`);
  const title = x.kind === 'swap' ? `TRADED ${x.from} → ${x.to}` : `${x.kind === 'buy' ? 'BOUGHT' : 'SOLD'} ${x.coin}`;
  infoBack = () => void back();
  infoAgain = () => historyItem(x, back);
  screen = 'INFO';
  await screens.show(L_LIST_LINES, { title, body: lines.join('\n'), foot: '' });
}

async function info(title: string, lines: string[]) {
  infoAgain = null;
  infoBack = screen === 'COIN' ? () => drawCoin() : screen === 'ASSETS' ? () => assets() : () => home();
  screen = 'INFO';
  await screens.show(L_LIST, { title, body: lines.join('\n') || 'Nothing here yet.', foot: '' });
}

// ---------- commands (lists, phone, typed; voice will use the same path)

async function command(text: string) {
  log(`> ${text}`);
  try {
    await handleResult(await api<any>('/api/command', { text, coin: coin?.ccy }));
  } catch (e: any) {
    log('error: ' + e.message);
    await showNote(`Can't do that\n${e.message}`, '', 4500);
  }
}

/** One place for what a command (typed, list, phone or voice) turns into. */
/** What you said, cut to fit one line of the busy card (the answer needs the other two). */
const clip = (t: string) => (t.length > 34 ? t.slice(0, 33).trimEnd() + '...' : t);

async function handleResult(r: any, heard?: string) {
  if (amount) { amount = null; bus.emit('amount', null); } // a new command replaces an amount being chosen
  if (r?.kind !== 'preview') afterPreview = null; // no preview came: nothing will come back to where it was asked
  {
    if (r.kind === 'preview') {
      // one preview at a time: a newer one replaces the old, which is cancelled on the server too
      if (pending && pending.preview.id !== r.id) void api('/api/order/cancel', { id: pending.preview.id }).catch(() => {});
      clearTimeout(note?.timer); note = null;
      pending = { preview: r, until: Date.now() + r.expiresInMs };
      screen = 'CONFIRM';
      clearInterval(confirmTimer);
      confirmTimer = setInterval(() => {
        if (!pending) return clearInterval(confirmTimer);
        if (screen !== 'CONFIRM') { // left by another path (a phone command, the chart's Buy/Sell): nothing waits for a tap any more
          clearInterval(confirmTimer);
          void api('/api/order/cancel', { id: pending.preview.id }).catch(() => {});
          pending = null; bus.emit('preview', null);
          return;
        }
        if (Date.now() > pending.until) { void cancel('Time is up. Nothing was sent.'); return; }
        void drawConfirm();
      }, 1000);
      await drawConfirm();
    } else if (r.kind === 'portfolio') { portfolio = r; await home(); }
    else if (r.kind === 'price') await showNote(`${r.coin}  ${price(r.last)}\n${move(r.chg24h)}  24h`);
    else if (r.kind === 'info') await showNote(r.lines[0], 'shows here and on your phone', 3500, undefined, 'done');
    else if (r.kind === 'list') await info(r.title, r.lines);
    else if (r.kind === 'view') {
      note = null;
      if (r.view === 'watchlist') await openMarket();
      else if (r.view === 'market') await openCats();
      else await home();
    }
    else if (r.kind === 'show') {
      if (r.tf) tf = r.tf;
      note = null;
      await openCoin(r.coin, rowOf(r.coin) ? 'ASSETS' : 'MARKET');
    } else if (r.kind === 'analysis') { note = null; await openReading(r.coin, r.tf); }
    else if (r.kind === 'timeframe') {
      tf = r.tf;
      note = null;
      if (reading) await openReading(reading); else if (coin) await drawCoin(true); else await showNote('Open a coin first', 'say: show bitcoin weekly', 3000);
    } else if (r.kind === 'back') { const b = note?.back; clearTimeout(note?.timer); note = null; await b?.(); }
    else if (r.kind === 'error') await showNote(`Can't do that\n${r.error}`, '', 4500, undefined, 'oops');
    // 'ask' = didn't get it, or needs one more thing (how much?): Ocho with a question mark
    // a question waits for the answer (the server reads it together with this phrase): longer on screen, "hold to answer"
    else if (r.kind === 'ask' && r.waiting) await showNote(heard ? `"${clip(heard)}"\n${r.lines[0]}` : r.lines[0], 'hold to answer', 12000, undefined, 'oops');
    else await showNote(heard ? `"${clip(heard)}"\n${r.lines?.[0] ?? ''}` : r.lines?.[0] ?? 'OK', heard ? 'hold to try again' : '', 4500, undefined, r.kind === 'ask' ? 'oops' : undefined);
  }
}

// ---------- chart reading: zones + trend line from the backend (plain code, no AI), drawn on the candles

let reading: string | null = null; // coin being read

async function openReading(ccy?: string, t?: (typeof TFS)[number]) {
  const c = ccy ?? coin?.ccy;
  if (!c) return showNote('Which coin?', 'say: chart reading of bitcoin', 3500);
  if (!coin || coin.ccy !== c) coin = { ccy: c, from: rowOf(c) ? 'ASSETS' : 'MARKET' };
  if (t) tf = t;
  reading = c;
  screen = 'READ';
  const label = `${c}  ${tf}  ·  chart reading`;
  await screens.show(L_READ, { label, lines: 'Reading the chart...' });
  const [r, rows] = await Promise.all([
    api<{ lines: string[]; zones: { lo: number; hi: number; name: string }[]; trend: Overlay['trend'] }>(`/api/analysis?coin=${c}&bar=${tf}`).catch(() => null),
    api<(Candle & { time: number })[]>(`/api/candles?coin=${c}&bar=${tf}&limit=60`).catch(() => []),
  ]);
  if (screen !== 'READ' || reading !== c || label !== `${c}  ${tf}  ·  chart reading`) return; // a newer coin or timeframe
  if (!r) return screens.show(L_READ, { label, lines: "Couldn't read this chart now." });
  await screens.show(L_READ, { label: `${label}  ·  not advice`, lines: r.lines.slice(0, 3).join('\n') || 'Nothing clear on this chart.' });
  const k = fxRate(), lp = last(c);
  const trend = r.trend && { from: { ...r.trend.from, price: r.trend.from.price * k }, to: { ...r.trend.to, price: r.trend.to.price * k } };
  const [a, b] = candleChart(shown(rows), 576, 144, lp ? lp * k : undefined, { zones: r.zones.map((z) => ({ lo: z.lo * k, hi: z.hi * k, name: z.name })), trend });
  screens.image('chartL', a); screens.image('chartR', b);
}

// ---------- voice: hold to talk on the glasses (or the phone), release to send

let rec: { parts: Uint8Array[]; size: number; t0: number; timer?: ReturnType<typeof setTimeout> } | null = null;

async function startListening(source: 'glasses' | 'phone' = 'glasses') {
  if (!bridge || rec || screen === 'CONFIRM' || screen === 'SETUP') return; // never talk over an order being confirmed
  const me: { parts: Uint8Array[]; size: number; t0: number; timer?: ReturnType<typeof setTimeout> } = { parts: [], size: 0, t0: Date.now() };
  rec = me;
  me.timer = setTimeout(() => void stopListening(), 15_000);
  await showNote('Listening...', 'release to send', 0, undefined, 'listening');
  if (rec !== me) return; // released already: stopListening ran, the mic stays off
  await screens.run(() => bridge!.audioControl(true, source === 'phone' ? AudioInputSource.Phone : AudioInputSource.Glasses)).catch((e) => log('mic: ' + e));
  if (rec !== me) await screens.run(() => bridge!.audioControl(false)).catch(() => {}); // released during the call
}

function onAudio(pcm: Uint8Array) { if (rec) { rec.parts.push(pcm); rec.size += pcm.length; } }

async function stopListening() {
  if (!rec) return;
  const r = rec; rec = null; clearTimeout(r.timer);
  await screens.run(() => bridge!.audioControl(false)).catch(() => {});
  // 16 kHz, 16-bit mono = 32 kB/s: much less than that means audio got lost on the way (e.g. Bluetooth busy)
  const secs = (Date.now() - r.t0) / 1000;
  log(`mic: ${r.size} bytes in ${secs.toFixed(1)} s (${Math.round(r.size / secs / 1000)} kB/s, expected 32)`);
  if (r.size < 16_000) return showNote("Didn't hear anything", 'hold, speak, then release', 2500, undefined, 'oops'); // < 0.5 s
  const pcm = new Uint8Array(r.size);
  let off = 0; for (const p of r.parts) { pcm.set(p, off); off += p.length; }
  await showNote('Got it...', '', 0, undefined, 'thinking');
  const res = await call(`/api/voice${coin ? `?coin=${coin.ccy}` : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: pcm })
    .then((x) => x.json()).catch((e) => ({ error: String(e) }));
  if (res.error) return showNote(`Couldn't understand\n${res.error}`, '', 3500, undefined, 'oops');
  log(`heard: "${res.text}"`);
  bus.emit('log', `voice -> ${res.result?.kind}`);
  await handleResult(res.result, res.text);
}

/** Where the result of a confirm screen goes back to: the screen the flow started from (a lens menu, a coin...). */
let afterPreview: (() => unknown) | null = null;
const backAfter = () => { const b = afterPreview; afterPreview = null; if (note && b) note.back = () => void b(); };

async function confirm() {
  if (!pending) return;
  const { id, summary: s } = pending.preview;
  pending = null; clearInterval(confirmTimer);
  bus.emit('preview', null);
  await showNote('Sending to OKX...', '', 0, undefined, 'sending');
  try {
    const r = await api<{ filled?: string; qty?: number; usd?: number; avgPx?: number; autobuy?: boolean; price?: number }>('/api/order/confirm', { id });
    if ((r as any).swapped) { const t = r as any; note = null; await loadPortfolio(); await showNote(`Traded ${qty(t.gave)} ${t.from}\nfor ${qty(t.got)} ${t.to}`, '', 4000, undefined, 'done'); return backAfter(); }
    if (r.autobuy) { note = null; counts.at = 0; bus.emit('rules', null); await showNote(`Auto-buy set\n${moneyUsd(r.usd ?? 0)} of ${s.coin} at ${priceUsd(r.price ?? 0)}`, '', 3500, undefined, 'done'); return backAfter(); }
    log('filled: ' + (r.filled ?? 'sent'));
    await loadPortfolio();
    if (coin) coin.from = rowOf(coin.ccy) ? 'ASSETS' : coin.from; // a coin you just bought now lives in your assets
    const done = r.qty && r.avgPx
      ? `${s.side === 'buy' ? 'Bought' : 'Sold'} ${qty(r.qty)} ${s.coin}\n${moneyUsd(r.usd ?? r.qty * r.avgPx)} at ${priceUsd(r.avgPx)}`
      : `Order sent\n${s.side === 'buy' ? 'Buy' : 'Sell'} ${s.coin}, waiting for the fill`;
    note = null;
    await showNote(done, '', 3500, undefined, 'done');
    backAfter();
    bus.emit('order', { coin: s.coin });
  } catch (e: any) { note = null; await showNote(`Not sent\n${e.message}`, '', 4500, undefined, 'oops'); backAfter(); }
}

async function cancel(why = 'Cancelled. Nothing was sent.') {
  if (pending) void api('/api/order/cancel', { id: pending.preview.id }).catch(() => {});
  pending = null; clearInterval(confirmTimer);
  bus.emit('preview', null);
  await showNote(why, '', 2500);
  backAfter();
}

async function menuItem(id: number) {
  const at = screen;
  if (id === 1) { await loadPortfolio(); history.clear(); if (screen !== at) return; return screen === 'COIN' ? drawCoin() : home(); }
  if (id === 2) return openNews(screen === 'COIN' ? () => drawCoin() : screen === 'ASSETS' ? () => assets() : () => home());
  if (id === 3) {
    const alerts = await api<any[]>('/api/alerts').catch(() => []);
    // auto-buys are OKX trigger orders (also the ones made in the OKX app); alerts run on this app's server
    const trig = (await api<{ items: any[] }>('/api/triggers').catch(() => ({ items: [] }))).items.filter((t) => t.status === 'waiting');
    if (screen !== at) return;
    const on = [...trig.map((t) => ({ ...t, kind: 'buy' })), ...alerts.filter((a) => a.active && a.kind !== 'buy')];
    if (!on.length) return info('Alerts and auto-buys', ['None on. Set them on the phone.']);
    return info('Alerts and auto-buys', on.slice(0, 6).map((a) => a.kind === 'buy' ? `· ${a.side === 'sell' ? 'Sell' : 'Buy'} ${a.usd != null ? dollars(a.usd) + ' ' : ''}${a.coin} at ${priceUsd(a.price)}`
      : a.kind === 'price' ? `· ${a.coin} ${a.direction === 'above' ? 'rises above' : 'falls below'} ${priceUsd(a.price)}${a.repeat ? ' (repeats)' : ''}`
      : `· ${a.coin} ${a.direction === 'up' ? '+' : a.direction === 'down' ? '-' : 'moves '}${fmt(a.pct * 100, 0, 2)}% in ${a.window}`));
  }
}

// ---------- gestures: tap goes in, double tap goes back one level

function gesture(g: Gesture, listIndex?: number) {
  switch (screen) {
    case 'SETUP':
      if (g === 'double') bridge ? bridge.shutDownPageContainer(1) : log('(exit dialog on glasses)');
      return;
    case 'HOME':
      if (g === 'tap') void mainMenu();
      else if (g === 'up' || g === 'down') void assets(true, () => home());
      else if (g === 'double') bridge ? bridge.shutDownPageContainer(1) : log('(exit dialog on glasses)'); // root page contract
      return;
    case 'TILES': case 'ASSETS':
      if (g === 'up' || g === 'down') { const n = Math.max(0, Math.min(tiles.length - 1, tileSel + (g === 'down' ? 1 : -1))); if (n !== tileSel) { tileSel = n; void drawTiles(false); } }
      else if (g === 'tap') { lastSel.set(tilesKey, tileSel); void tiles[tileSel]?.run(); }
      else if (g === 'double') void tilesBack();
      return;
    case 'PICK': case 'MARKET': case 'CATS': case 'ALL': case 'ACTIONS': case 'TRADETO': case 'TRADEAMT':
      if (g === 'up' || g === 'down') {
        const next = Math.max(0, Math.min(items.length - 1, sel + (g === 'down' ? 1 : -1))); // stops at the ends, no wrap
        if (next !== sel) { sel = next; void drawPick(); }
      } else if (g === 'tap') { lastSel.set(pickKey, sel); void items[sel]?.run(); }
      else if (g === 'double' && pickBack) void pickBack();
      else if (g === 'double') void (screen === 'ALL' ? openCats() : screen === 'MARKET' || screen === 'CATS' ? mainMenu()
        : screen === 'TRADEAMT' ? tradeTo(tradeFrom) : screen === 'TRADETO' ? actions() : drawCoin());
      return;
    case 'COIN': {
      if (g === 'up' || g === 'down') {
        tf = TFS[(TFS.indexOf(tf) + (g === 'down' ? 1 : -1) + TFS.length) % TFS.length];
        void drawCoin(true);
      } else if (g === 'tap') void actions();
      else if (g === 'double') void (coin?.from === 'MARKET' ? openMarket() : coin?.from === 'ALL' ? openAllCoins(allOffset) : assets());
      return;
    }
    case 'AMOUNT':
      if (g === 'up') stepAmount(1); else if (g === 'down') stepAmount(-1);
      else if (g === 'tap') void submitAmount();
      else if (g === 'double') closeAmount();
      return;
    case 'READ':
      if (g === 'up' || g === 'down') { tf = TFS[(TFS.indexOf(tf) + (g === 'down' ? 1 : -1) + TFS.length) % TFS.length]; void openReading(reading ?? undefined); }
      else if (g === 'tap' || g === 'double') { reading = null; void drawCoin(); }
      return;
    case 'CONFIRM':
      if (g === 'tap') void confirm(); else if (g === 'double') void cancel();
      return;
    case 'NOTE': {
      const n = note;
      if (n?.busy) return; // in progress: a second tap of the confirm would jump away while the order is out
      clearTimeout(n?.timer);
      note = null;
      if (g === 'tap' && n?.onTap) n.onTap(); else if (g === 'tap' || g === 'double') void n?.back();
      return;
    }
    case 'INFO':
      if (g === 'tap' || g === 'double') infoBack();
      return;
    case 'NEWS':
      if (g === 'up' || g === 'down') {
        const next = Math.max(0, Math.min(newsItems.length - 1, newsSel + (g === 'down' ? 1 : -1)));
        if (next !== newsSel) { newsSel = next; void drawNews(); }
      } else if (g === 'tap') void openArticle();
      else if (g === 'double') void newsBack();
      return;
    case 'ARTICLE':
      if ((g === 'up' || g === 'down') && article) {
        const next = Math.max(0, Math.min(article.pages.length - 1, article.page + (g === 'down' ? 1 : -1)));
        if (next !== article.page) { article.page = next; void drawArticle(); }
      } else if (g === 'tap' || g === 'double') { article = null; screen = 'NEWS'; void drawNews(); }
      return;
  }
}

let lastScroll = 0;
function onEvent(ev: EvenHubEvent) {
  const anyEv = ev as any;
  if (anyEv.menuItemClickEvent?.itemID) { void menuItem(anyEv.menuItemClickEvent.itemID); return; }
  if (ev.audioEvent) { onAudio(ev.audioEvent.audioPcm as Uint8Array); return; } // many chunks per second: never a gesture
  const t = ev.listEvent?.eventType ?? ev.textEvent?.eventType ?? ev.sysEvent?.eventType;
  if (t === OsEventTypeList.LONG_PRESS_EVENT) { void startListening('glasses'); return; }
  if (t === OsEventTypeList.LONG_PRESS_RELEASE_EVENT) { void stopListening(); return; }
  if (t === undefined || t === OsEventTypeList.CLICK_EVENT) gesture('tap'); // CLICK arrives without eventType
  else if (t === OsEventTypeList.DOUBLE_CLICK_EVENT) gesture('double');
  else if (t === OsEventTypeList.SCROLL_TOP_EVENT || t === OsEventTypeList.SCROLL_BOTTOM_EVENT) {
    // one swipe can arrive as two events back to back (seen in earlier G2 work): only the first one counts
    if (Date.now() - lastScroll < 150) return;
    lastScroll = Date.now();
    gesture(t === OsEventTypeList.SCROLL_TOP_EVENT ? 'up' : 'down');
  }
}

// ---------- server events

/**
 * Live updates from the server. Anything changed from any surface (voice on the glasses, the phone, another device)
 * reaches every open app. A browser EventSource gives up for good when the server answers with an error (backend
 * restarting behind the Vite proxy, a network drop on the phone), so this reconnects itself, and after a reconnect
 * or when the phone screen comes back it fetches everything again (events sent meanwhile were missed).
 */
let fxCodeNow = 'USD';
function listen() {
  let lastDraw = 0, retry = 1000, connectedOnce = false, heard = Date.now(), es: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined, attempt = 0;
  const connect = async () => {
    const me = ++attempt; // a newer connect() while this one waits for its ticket wins: never two links
    clearTimeout(retryTimer);
    es?.close(); // the old one, if any: never two
    es = null;
    // a one-use ticket for the link (an EventSource can't send the session header, and the token stays out of URLs)
    const tk = await call('/api/events/ticket', { method: 'POST' }).then(async (r) => {
      if (r.status === 401) { location.reload(); return null; } // signed out elsewhere: back to the sign-in page
      return r.ok ? ((await r.json()) as { ticket: string }).ticket : null;
    }).catch(() => null);
    if (me !== attempt) return;
    if (!tk) { retryTimer = setTimeout(() => void connect(), retry); retry = Math.min(retry * 2, 15_000); return; }
    const mine = new EventSource(url(`/api/events?ticket=${tk}`));
    es = mine;
    heard = Date.now();
    // the server pings every 5 s: 12 s of silence = a dead link the browser didn't notice (seen behind the Vite proxy
    // after a backend restart: the page stayed "connected" and missed every update)
    for (const type of ['ping', 'tick', 'alerts', 'watchlist', 'order', 'alert']) mine.addEventListener(type, () => { heard = Date.now(); });
    mine.addEventListener('settings', (e) => bus.emit('settings', JSON.parse((e as MessageEvent).data)));
    mine.addEventListener('fx', (e) => { const f = JSON.parse((e as MessageEvent).data); const changed = f.code !== fxCodeNow; fxCodeNow = f.code; setFx(f.code, f.rate); bus.emit('fx', f); if (changed) void redrawScreen(); });
    mine.addEventListener('hello', (e) => {
      const h = JSON.parse((e as MessageEvent).data ?? '{}');
      if (h.settings) bus.emit('settings', h.settings);
      if (h.fx) { setFx(h.fx.code, h.fx.rate); bus.emit('fx', h.fx); }
      retry = 1000;
      if (connectedOnce) { log('server connection back'); void resync(); }
      connectedOnce = true;
    });
    mine.addEventListener('tick', (e) => {
      const t = JSON.parse((e as MessageEvent).data);
      live.set(t.instId, t);
      bus.emit('tick', t);
      if (Date.now() - lastDraw < 1000) return;
      if (screen === 'HOME') { lastDraw = Date.now(); void home(false); }
      else if (screen === 'COIN' && t.instId === `${coin?.ccy}-USDT`) { lastDraw = Date.now(); void drawCoin(false); }
      else if (screen === 'ASSETS' && rowOf(t.instId.split('-')[0])) { lastDraw = Date.now(); void assets(false); }
    });
    mine.addEventListener('alert', (e) => {
      const a = JSON.parse((e as MessageEvent).data);
      log('ALERT ' + a.text);
      bus.emit('alert', a);
      if (screen === 'SETUP') return; // alerts left from before the key was removed: the lens stays on the setup screen
      if (screen === 'CONFIRM' || amount || rec || note?.busy) return; // never over a confirm, an amount, the mic or an order going out
      const l = live.get(`${a.coin}-USDT`);
      const day = l ? `   ${move(chg24(l))} 24h` : '';
      const text = a.kind === 'buy'
        ? (a.ok ? `● Auto-buy ${a.coin} done\nbought ${dollars(a.usd)} at ${price(a.avgPx)}` : `● Auto-buy ${a.coin} not done\n${a.error}`)
        : a.kind === 'price'
          ? `● ${a.coin} ${a.direction === 'above' ? 'rose above' : 'fell below'} ${priceUsd(a.level)}\nnow ${price(a.px)}${day}`
          : `● ${a.coin} ${move(a.change)} in ${a.minutes >= 60 ? `${a.minutes / 60} h` : `${a.minutes} min`}\nnow ${price(a.px)}${day}`;
      void showNote(text, `tap to open ${a.coin}`, 8000, () => void openCoin(a.coin, rowOf(a.coin) ? 'ASSETS' : 'MARKET'));
    });
    mine.addEventListener('alerts', () => bus.emit('rules', null));
    // the account's OKX key was connected or removed (here or on another phone): everything loads again
    mine.addEventListener('reload', () => location.reload());
    mine.addEventListener('watchlist', (e) => { watch = JSON.parse((e as MessageEvent).data); bus.emit('watchlist', watch); });
    // an order filled anywhere (this app, the other surface, an auto-buy): balances changed
    mine.addEventListener('order', (e) => {
      const o = JSON.parse((e as MessageEvent).data ?? '{}');
      void loadPortfolio().then(() => { if (screen === 'HOME') void home(false); });
      bus.emit('order', { coin: o.coin });
    });
    mine.onerror = () => {
      if (mine.readyState !== EventSource.CLOSED || es !== mine) return; // the browser is retrying, or this one was replaced
      mine.close();
      log(`server connection lost, retrying in ${retry / 1000} s`);
      retryTimer = setTimeout(() => void connect(), retry);
      retry = Math.min(retry * 2, 15_000);
    };
  };
  void connect();
  setInterval(() => {
    if (Date.now() - heard < 12_000) return;
    heard = Date.now(); // one reconnect at a time while the ticket is fetched
    log('server silent for 12 s, reconnecting');
    void connect();
  }, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void resync(); });
}

/** Everything the server holds, fetched again (after a reconnect, or the phone screen coming back). */
/**
 * The screen on the glasses drawn again from what opened it: after a new interface language or display currency every
 * word and number changes (and the hold menu's labels go out only with a page rebuild). The selection stays where it was.
 */
let settingsNow: { lang: string; voice: string; currency: string } | null = null;
async function redrawScreen() {
  screens.forget();
  switch (screen) {
    case 'HOME': return home(true);
    case 'SETUP': return setupLens();
    case 'COIN': return drawCoin(true);
    case 'AMOUNT': return drawAmount(true);
    case 'CONFIRM': return drawConfirm();
    case 'NEWS': return drawNews();
    case 'ARTICLE': return drawArticle();
    case 'READ': return reading ? openReading(reading) : screens.refresh();
    case 'NOTE': return screens.refresh();
    case 'INFO': return infoAgain ? infoAgain() : screens.refresh();
    case 'TILES': case 'ASSETS': lastSel.set(tilesKey, tileSel); return reopen ? reopen() : drawTiles(true);
    default: if (screen !== 'ACTIONS') lastSel.set(pickKey, sel); return reopen ? reopen() : drawPick();
  }
}

async function resync() {
  await loadPortfolio();
  bus.emit('rules', null);
  const m = await api<MarketCoin[]>('/api/watchlist').catch(() => null);
  if (m) { market = m; watch = m.map((x) => x.coin); bus.emit('watchlist', watch); }
  if (screen === 'HOME') void home(false);
}

async function connectBridge(): Promise<EvenAppBridge | null> {
  // outside the Even app (plain browser) there is no Flutter host: run with the preview only
  if (!(window as any).flutter_inappwebview) return null;
  return Promise.race([waitForEvenAppBridge(), new Promise<null>((r) => setTimeout(() => r(null), 1500))]);
}

async function start() {
  // interface language: the last one used here at once, then whatever the server says (Settings)
  watchPage();
  setLang(savedLang());
  bus.on('settings', (s) => { settingsNow = s; const was = document.documentElement.lang; setLang(s.lang); if (was && was !== s.lang) void redrawScreen(); });
  bridge = await connectBridge();
  screens = new Screens(bridge, $('lens'));
  if (import.meta.env.DEV) streamLens($('lens'));
  screens.onError = (m) => log('glasses: ' + m);
  await screens.show(L_BUSY, { card: 'Blick\nConnecting to OKX...', foot: '' }); // never a black screen
  animate('thinking');
  // the app's password first: the phone shows the page, the lens says so (it has no keyboard)
  if (!(await ensureSignedIn((text) => void screens.show(L_BUSY, { card: text, foot: '' })))) {
    return showNote("Can't reach the server", 'Check that the backend is running', 0, undefined, 'oops');
  }
  await screens.show(L_BUSY, { card: 'Blick\nConnecting to OKX...', foot: '' });
  bridge?.onEvenHubEvent(onEvent);
  bus.actions = {
    command, confirm, cancel: () => cancel(), gesture: (g) => gesture(g), menuItem,
    listen: (on) => void (on ? startListening('phone') : stopListening()),
    hasMic: () => Boolean(bridge),
    setAmount, submitAmount: () => void submitAmount(), closeAmount,
    showPreview: (r) => handleResult(r),
    photo: bridge ? async (from) => {
      const a = await (from === 'camera' ? bridge!.captureImageFromCamera() : bridge!.pickImageFromAlbum());
      return a ? { base64: a.base64, mimeType: a.mimeType || 'image/jpeg' } : null;
    } : undefined,
    amountFor: (side, ccy) => { coin = { ccy, from: rowOf(ccy) ? 'ASSETS' : 'MARKET' }; reading = null; void openAmount(side); },
    focusCoin: (ccy) => { if (screen === 'HOME' || screen === 'ASSETS' || screen === 'COIN') void openCoin(ccy, rowOf(ccy) ? 'ASSETS' : 'MARKET'); },
  };
  initPhone();
  document.addEventListener('keydown', (e) => {
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) return;
    const k: Record<string, Gesture> = { Enter: 'tap', Escape: 'double', ArrowUp: 'up', ArrowDown: 'down' };
    if (k[e.key]) { e.preventDefault(); gesture(k[e.key]); }
  });
  listen();
  await loadFont();
  await loadPortfolio();
  void api<MarketCoin[]>('/api/watchlist').then((m) => { market = m; watch = m.map((x) => x.coin); bus.emit('watchlist', watch); }).catch(() => {});
  if (!portfolio) return showNote("Can't reach the server", 'Check that the backend is running', 0, undefined, 'oops');
  if (isSample()) return setupLens();
  await home();
}

void start();
