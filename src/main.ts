// G2 app: one card per screen. Card 0 is the portfolio, then one card per coin you hold.
//
//   Cards     scroll: next/previous card · tap (on a coin): quick actions · double tap: exit dialog (root page)
//   Actions   native list, firmware moves the highlight · tap: preview · double tap: back
//   Confirm   tap: send · double tap: cancel · expires in 15 s
//   Note      alert / result / question · tap: open the coin or dismiss · goes away by itself
// Works with the ring alone (Even QA). The system contextual menu (tap, then hold) has refresh, news, alerts.
import { OsEventTypeList, waitForEvenAppBridge, type EvenAppBridge, type EvenHubEvent } from '@evenrealities/even_hub_sdk';
import { Screens, L_ACTIONS, L_CARD, L_CONFIRM, L_LIST, L_LOADING, L_NOTE, type MenuItem } from './screens';
import { areaChart, hero, loadFont } from './render';
import { api, bus, type Portfolio, type Summary } from './bus';
import { initPhone } from './phone';

type Preview = { id: string; summary: Summary; expiresInMs: number };
type State = 'CARD' | 'ACTIONS' | 'CONFIRM' | 'NOTE' | 'LIST';
type Gesture = 'tap' | 'double' | 'up' | 'down';
type Action = { label: string; run: () => Promise<void> };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- formatting for a glance (glyphs the G2 font has: no "≈", no "−")
const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: n >= 10_000 ? 0 : 2, maximumFractionDigits: n >= 10_000 ? 0 : 2 });
const price = (n: number) => '$' + n.toLocaleString('en-US', { maximumFractionDigits: n >= 1000 ? 1 : n >= 1 ? 2 : 6 });
const move = (r: number) => Math.abs(r) < 0.0005 ? '0.0%' : `${r > 0 ? '△' : '▽'} ${(Math.abs(r) * 100).toFixed(1)}%`;
const qty = (n: number) => String(Number(n.toPrecision(4)));
const bar = (left: number, total: number, width = 12) => { const n = Math.round((left / total) * width); return '█'.repeat(n) + '▒'.repeat(width - n); };
const NAMES: Record<string, string> = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana', XRP: 'XRP', DOGE: 'Dogecoin', OKB: 'OKB', TON: 'Toncoin' };
const log = (s: string) => bus.emit('log', s);

// ---------- state
let screens: Screens;
let bridge: EvenAppBridge | null = null;
let state: State = 'CARD';
let portfolio: Portfolio | null = null;
let page = 0;                      // 0 = portfolio, then coins
let actionSel = 0;
let actions: Action[] = [];
let pending: { preview: Preview; until: number } | null = null;
let note: { onTap?: () => void; timer?: ReturnType<typeof setTimeout> } = {};
let confirmTimer: ReturnType<typeof setInterval> | undefined;
const live = new Map<string, { last: number; open24h: number }>();
const history = new Map<string, { at: number; closes: number[] }>(); // 24 hourly closes per coin

const coins = () => (portfolio?.rows ?? []).filter((r) => r.ccy !== 'USDT' && r.qty > 0);
const cardCoin = () => (page > 0 ? coins()[page - 1] : undefined);
const last = (ccy: string) => live.get(`${ccy}-USDT`)?.last;
const chg = (ccy: string, fallback: number) => { const l = live.get(`${ccy}-USDT`); return l ? l.last / l.open24h - 1 : fallback; };

const CARD_MENU: MenuItem[] = [{ id: 1, label: 'Refresh' }, { id: 2, label: 'OKX news' }, { id: 3, label: 'My alerts' }];

// ---------- data

async function loadPortfolio() {
  portfolio = await api<Portfolio>('/api/portfolio').catch((e) => { log('portfolio: ' + e.message); return portfolio; });
  if (portfolio) { page = Math.min(page, coins().length); bus.emit('portfolio', portfolio); }
}

async function closes(ccy: string): Promise<number[]> {
  const h = history.get(ccy);
  if (h && Date.now() - h.at < 5 * 60_000) return h.closes;
  const rows = await api<{ close: number }[]>(`/api/candles?coin=${ccy}&bar=1H&limit=24`).catch(() => []);
  const c = rows.map((r) => r.close);
  if (c.length) history.set(ccy, { at: Date.now(), closes: c });
  return c;
}

/** Portfolio value over the last 24h: what you hold now, priced at each hour. */
async function portfolioSeries(): Promise<number[]> {
  const cs = coins();
  const series = await Promise.all(cs.map((r) => closes(r.ccy)));
  const n = Math.min(...series.map((s) => s.length).filter(Boolean), 24);
  if (!Number.isFinite(n) || n < 2) return [];
  const cash = portfolio?.rows.find((r) => r.ccy === 'USDT')?.usd ?? 0;
  return Array.from({ length: n }, (_, i) => cash + cs.reduce((sum, r, k) => sum + r.qty * (series[k][series[k].length - n + i] ?? 0), 0));
}

// ---------- cards

function totals() {
  let total = 0, open = 0;
  for (const r of portfolio?.rows ?? []) {
    const l = live.get(`${r.ccy}-USDT`);
    total += l ? r.qty * l.last : r.usd;
    open += l ? r.qty * l.open24h : r.usd / (1 + r.chg24h);
  }
  return { total, chg: open ? total / open - 1 : 0 };
}

const dots = () => Array.from({ length: coins().length + 1 }, (_, i) => (i === page ? '●' : '○')).join(' ');

function cardTexts() {
  const c = cardCoin();
  if (!c) {
    const t = totals();
    const movers = coins().slice(0, 3).map((r) => `${r.ccy} ${move(chg(r.ccy, r.chg24h))}`).join('     ');
    return { label: portfolio?.mode === 'demo' ? 'PORTFOLIO  ·  DEMO' : 'PORTFOLIO', dots: dots(), chg: `${move(t.chg)}  24h`, foot: movers };
  }
  const p = last(c.ccy) ?? c.usd / c.qty;
  return {
    label: `${c.ccy}  ·  ${NAMES[c.ccy] ?? c.ccy}`,
    dots: dots(),
    chg: `${move(chg(c.ccy, c.chg24h))}  24h`,
    foot: `${qty(c.qty)} ${c.ccy}  ·  ${money(c.qty * p)}  ·  P&L ${move(c.uplRatio)}`,
  };
}

let heroAt = 0, chartAt = 0, heroText = '';
async function drawCard(full = true) {
  state = 'CARD';
  await screens.show(L_CARD(CARD_MENU), cardTexts());
  const c = cardCoin();
  const text = c ? price(last(c.ccy) ?? c.usd / c.qty) : money(totals().total);
  if (full || (text !== heroText && Date.now() - heroAt > 2000)) {   // the big number: at most every 2 s on live prices
    heroText = text; heroAt = Date.now();
    screens.image('hero', hero(text, 288, 84));
  }
  if (full || Date.now() - chartAt > 15_000) {                       // the chart: when the card opens, then every 15 s
    chartAt = Date.now();
    const shown = page;
    const values = c ? [...await closes(c.ccy)] : await portfolioSeries();
    if (state !== 'CARD' || page !== shown) return;
    if (c && last(c.ccy) && values.length) values[values.length - 1] = last(c.ccy)!;
    const avg = c && c.qty > 0 ? (last(c.ccy) ?? 0) - c.upl / c.qty : undefined;
    const [l, r] = areaChart(values, 576, 108, avg && avg > 0 ? avg : undefined);
    screens.image('chartL', l); screens.image('chartR', r);
  }
}

// ---------- actions (native list)

function actionsFor(ccy: string): Action[] {
  const p = last(ccy) ?? 0;
  const round = (x: number) => Number(x.toPrecision(3));
  return [
    { label: 'Buy $25', run: () => command(`buy 25 dollars of ${ccy}`) },
    { label: 'Buy $100', run: () => command(`buy 100 dollars of ${ccy}`) },
    { label: 'Sell 25%', run: () => command(`sell 25% of ${ccy}`) },
    { label: 'Sell all', run: () => command(`sell all ${ccy}`) },
    ...(p ? [
      { label: `Alert below ${price(round(p * 0.95))}`, run: () => command(`alert ${ccy} below ${round(p * 0.95)}`) },
      { label: `Alert above ${price(round(p * 1.05))}`, run: () => command(`alert ${ccy} above ${round(p * 1.05)}`) },
    ] : []),
  ];
}

async function openActions() {
  const c = cardCoin();
  if (!c) return;
  actions = actionsFor(c.ccy);
  actionSel = 0;
  state = 'ACTIONS';
  await screens.show(L_ACTIONS(actions.map((a) => a.label)), { title: `${c.ccy}   ${price(last(c.ccy) ?? 0)}` });
  screens.previewSelect(0);
}

// ---------- confirm

function drawConfirm() {
  if (!pending) return;
  const s = pending.preview.summary;
  const left = Math.max(0, pending.until - Date.now());
  bus.emit('preview', { summary: s, until: pending.until, total: pending.preview.expiresInMs });
  const first = !screens.showing('confirm');
  const p = screens.show(L_CONFIRM, {
    frame: '',
    verb: `${s.side === 'buy' ? 'BUY' : 'SELL'}  ${s.coin}`,
    detail: `${s.byUsd ? `~${qty(s.qty)} ${s.coin}` : `~${money(s.usd)}`} at ${price(s.price)}\nFee ~${money(s.fee)}`,
    bar: `${bar(left, pending.preview.expiresInMs)}   ${Math.ceil(left / 1000)}s`,
    foot: 'tap to confirm      double tap to cancel',
  });
  if (first) screens.image('hero', hero(s.byUsd ? money(s.usd) : `${qty(s.qty)} ${s.coin}`, 288, 80));
  return p;
}

// ---------- notes (alert / result / question)

async function showNote(text: string, foot = '', ms = 4000, onTap?: () => void) {
  state = 'NOTE';
  clearTimeout(note.timer);
  note = { onTap, timer: ms ? setTimeout(() => void drawCard(), ms) : undefined };
  await screens.show(L_NOTE(text.split('\n').length), { card: text, foot });
}

async function showList(title: string, lines: string[]) {
  state = 'LIST';
  await screens.show(L_LIST, { title, body: lines.join('\n') || 'Nothing here yet.', foot: '' });
}

// ---------- commands (actions, phone, or typed; voice will use the same path)

async function command(text: string) {
  log(`> ${text}`);
  try {
    const r = await api<any>('/api/command', { text });
    if (r.kind === 'preview') {
      pending = { preview: r, until: Date.now() + r.expiresInMs };
      state = 'CONFIRM';
      clearInterval(confirmTimer);
      confirmTimer = setInterval(() => {
        if (!pending || state !== 'CONFIRM') return clearInterval(confirmTimer);
        if (Date.now() > pending.until) { void cancel('Time is up. Nothing was sent.'); return; }
        void drawConfirm();
      }, 1000);
      await drawConfirm();
    } else if (r.kind === 'portfolio') { portfolio = r; page = 0; await drawCard(); }
    else if (r.kind === 'price') await showNote(`${r.coin}  ${price(r.last)}\n${move(r.chg24h)}  24h`);
    else if (r.kind === 'info') await showNote(`● ${r.lines[0]}`, 'shows here and on your phone', 3500);
    else await showNote(r.lines?.[0] ?? 'OK', '', 4000);
  } catch (e: any) {
    log('error: ' + e.message);
    await showNote(`Can't do that\n${e.message}`, '', 4500);
  }
}

async function confirm() {
  if (!pending) return;
  const { id, summary: s } = pending.preview;
  pending = null; clearInterval(confirmTimer);
  bus.emit('preview', null);
  await showNote('Sending to OKX...', '', 0);
  try {
    const r = await api<{ filled?: string; qty?: number; usd?: number; avgPx?: number }>('/api/order/confirm', { id });
    log('filled: ' + (r.filled ?? 'sent'));
    const done = r.qty && r.avgPx
      ? `● ${s.side === 'buy' ? 'Bought' : 'Sold'} ${qty(r.qty)} ${s.coin}\n${money(r.usd ?? r.qty * r.avgPx)} at ${price(r.avgPx)}`
      : `● Order sent\n${s.side === 'buy' ? 'Buy' : 'Sell'} ${s.coin}, waiting for the fill`;
    await showNote(done, '', 3500);
    await loadPortfolio();
    bus.emit('order', { coin: s.coin });
  } catch (e: any) { await showNote(`Not sent\n${e.message}`, '', 4500); }
}

async function cancel(why = 'Cancelled. Nothing was sent.') {
  if (pending) void api('/api/order/cancel', { id: pending.preview.id }).catch(() => {});
  pending = null; clearInterval(confirmTimer);
  bus.emit('preview', null);
  await showNote(why, '', 2500);
}

async function menuItem(id: number) {
  if (id === 1) { await loadPortfolio(); history.clear(); return drawCard(); }
  if (id === 2) {
    const news = await api<{ title: string }[]>('/api/news').catch(() => []);
    return showList('OKX news on your coins', news.slice(0, 3).map((n) => `• ${n.title.length > 64 ? n.title.slice(0, 63) + '...' : n.title}`));
  }
  if (id === 3) {
    const alerts = await api<any[]>('/api/alerts').catch(() => []);
    return showList('Your alerts', alerts.slice(0, 6).map((a) => a.kind === 'price' ? `• ${a.coin} ${a.direction} ${price(a.price)}` : `• ${a.coin} moves ${(a.pct * 100).toFixed(0)}% in ${Math.round(a.windowMs / 60000)} min`));
  }
}

// ---------- gestures

function gesture(g: Gesture, listIndex?: number) {
  switch (state) {
    case 'CARD': {
      const n = coins().length + 1;
      if (g === 'down') { page = (page + 1) % n; void drawCard(); }
      else if (g === 'up') { page = (page - 1 + n) % n; void drawCard(); }
      else if (g === 'tap') { if (page === 0) { page = Math.min(1, n - 1); void drawCard(); } else void openActions(); }
      else if (g === 'double') bridge ? bridge.shutDownPageContainer(1) : log('(exit dialog on glasses)'); // root page contract
      return;
    }
    case 'ACTIONS':
      // on glasses the firmware moves the highlight and reports the index; in the browser we move it
      if (g === 'up' || g === 'down') { if (!bridge) { actionSel = (actionSel + (g === 'down' ? 1 : -1) + actions.length) % actions.length; screens.previewSelect(actionSel); } }
      else if (g === 'tap') void actions[listIndex ?? actionSel]?.run();
      else if (g === 'double') void drawCard();
      return;
    case 'CONFIRM':
      if (g === 'tap') void confirm(); else if (g === 'double') void cancel();
      return;
    case 'NOTE':
      clearTimeout(note.timer);
      if (g === 'tap' && note.onTap) note.onTap(); else if (g === 'tap' || g === 'double') void drawCard();
      return;
    case 'LIST':
      if (g === 'double' || g === 'tap') void drawCard();
      return;
  }
}

function onEvent(ev: EvenHubEvent) {
  const anyEv = ev as any;
  if (anyEv.menuItemClickEvent?.itemID) { void menuItem(anyEv.menuItemClickEvent.itemID); return; }
  if (ev.audioEvent) return; // voice input: next step
  const t = ev.listEvent?.eventType ?? ev.textEvent?.eventType ?? ev.sysEvent?.eventType;
  const idx = ev.listEvent?.currentSelectItemIndex;
  if (t === undefined || t === OsEventTypeList.CLICK_EVENT) gesture('tap', idx); // CLICK arrives without eventType
  else if (t === OsEventTypeList.DOUBLE_CLICK_EVENT) gesture('double');
  else if (t === OsEventTypeList.SCROLL_TOP_EVENT) gesture('up');
  else if (t === OsEventTypeList.SCROLL_BOTTOM_EVENT) gesture('down');
}

// ---------- server events

function listen() {
  const es = new EventSource('/api/events');
  let lastDraw = 0;
  es.addEventListener('tick', (e) => {
    const t = JSON.parse((e as MessageEvent).data);
    live.set(t.instId, t);
    bus.emit('tick', t);
    if (state !== 'CARD' || Date.now() - lastDraw < 1000) return;
    const c = cardCoin();
    if (c && t.instId !== `${c.ccy}-USDT`) return;
    lastDraw = Date.now();
    void drawCard(false);
  });
  es.addEventListener('alert', (e) => {
    const a = JSON.parse((e as MessageEvent).data);
    log('ALERT ' + a.text);
    bus.emit('alert', a);
    if (state === 'CONFIRM') return; // never cover an order being confirmed
    const l = live.get(`${a.coin}-USDT`);
    const day = l ? `   ${move(l.last / l.open24h - 1)} 24h` : '';
    const text = a.kind === 'price'
      ? `● ${a.coin} ${a.direction === 'above' ? 'rose above' : 'fell below'} ${price(a.level)}\nnow ${price(a.px)}${day}`
      : `● ${a.coin} ${move(a.change)} in ${a.minutes} min\nnow ${price(a.px)}${day}`;
    void showNote(text, `tap to open ${a.coin}`, 8000, () => {
      const i = coins().findIndex((r) => r.ccy === a.coin);
      page = i >= 0 ? i + 1 : 0;
      void drawCard();
    });
  });
  es.onerror = () => log('server connection lost, retrying...');
}

async function connectBridge(): Promise<EvenAppBridge | null> {
  // outside the Even app (plain browser) there is no Flutter host: run with the preview only
  if (!(window as any).flutter_inappwebview) return null;
  return Promise.race([waitForEvenAppBridge(), new Promise<null>((r) => setTimeout(() => r(null), 1500))]);
}

async function start() {
  bridge = await connectBridge();
  screens = new Screens(bridge, $('lens'));
  screens.onError = (m) => log('glasses: ' + m);
  await screens.show(L_LOADING, { title: 'OKX on G2', sub: 'Connecting to OKX...' }); // never a black screen
  bridge?.onEvenHubEvent(onEvent);
  bus.actions = {
    command, confirm, cancel: () => cancel(), gesture: (g) => gesture(g), menuItem,
    focusCoin: (ccy) => { const i = coins().findIndex((r) => r.ccy === ccy); if (i >= 0 && state === 'CARD') { page = i + 1; void drawCard(); } },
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
  if (!portfolio) return showNote("Can't reach the server", 'Check that the backend is running', 0);
  await drawCard();
}

void start();
