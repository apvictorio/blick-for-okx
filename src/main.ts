// G2 app: portfolio at a glance, orders with tap-to-confirm, alerts pushed by the server.
//
// Interaction model (works with the ring alone, phone locked, as Even's QA asks):
//   Home      scroll: select coin · tap: open · double tap: exit dialog
//   Coin      tap: actions · double tap: back
//   Actions   scroll: select · tap: preview · double tap: back
//   Confirm   tap: send · double tap: cancel · expires in 15 s
//   Card      (alert / result / question) tap: open coin or dismiss · auto-dismiss
// The system contextual menu (tap, then hold) carries secondary things: refresh, news, alerts.
import { OsEventTypeList, waitForEvenAppBridge, type EvenAppBridge, type EvenHubEvent } from '@evenrealities/even_hub_sdk';
import { Screens, L_CARD, L_COIN, L_CONFIRM, L_HOME, L_LIST, L_LOADING, L_PICK, type MenuItem } from './screens';
import { api, bus, type Portfolio, type Summary } from './bus';
import { initPhone } from './phone';

type Preview = { id: string; summary: Summary; expiresInMs: number };
type State = 'HOME' | 'COIN' | 'ACTIONS' | 'CONFIRM' | 'CARD' | 'LIST';
type Gesture = 'tap' | 'double' | 'up' | 'down' | 'hold';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- formatting for a glance: few characters, glyphs the G2 font has
const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: n >= 10_000 ? 0 : 2, maximumFractionDigits: n >= 10_000 ? 0 : 2 });
const price = (n: number) => '$' + n.toLocaleString('en-US', { maximumFractionDigits: n >= 1000 ? 1 : n >= 1 ? 2 : 6 });
// hollow triangles: the filled ones are much heavier than the text on the lens and pull the eye
const move = (r: number) => Math.abs(r) < 0.0005 ? '0.0%' : `${r > 0 ? '△' : '▽'} ${(Math.abs(r) * 100).toFixed(1)}%`;
const qty = (n: number) => String(Number(n.toPrecision(4)));
const BLOCKS = '▁▂▃▄▅▆▇█';
const spark = (v: number[]) => {
  if (v.length < 2) return '';
  const lo = Math.min(...v), hi = Math.max(...v);
  return v.map((x) => BLOCKS[hi === lo ? 3 : Math.round(((x - lo) / (hi - lo)) * 7)]).join('');
};
// ━ and ─ look alike on the lens; a solid block vs. medium shade reads at a glance
const bar = (left: number, total: number, width = 12) => { const n = Math.round((left / total) * width); return '█'.repeat(n) + '▒'.repeat(width - n); };
const cursorCol = (n: number, i: number) => Array.from({ length: n }, (_, k) => (k === i ? '▶' : '')).join('\n');

const log = (s: string) => bus.emit('log', s);

// ---------- state
let screens: Screens;
let bridge: EvenAppBridge | null = null;
let state: State = 'HOME';
let portfolio: Portfolio | null = null;
let sel = 0;                       // selected coin on Home
let actionSel = 0;
let candles: number[] = [];
let pending: { preview: Preview; until: number } | null = null;
let card: { onTap?: () => void; timer?: ReturnType<typeof setTimeout> } = {};
let confirmTimer: ReturnType<typeof setInterval> | undefined;
let lastAlertCoin = '';
const live = new Map<string, { last: number; open24h: number }>();

const coin = () => portfolio?.rows[sel];
const priceOf = (ccy: string) => live.get(`${ccy}-USDT`)?.last;

// ---------- menus (system contextual menu: tap, then hold)
const HOME_MENU: MenuItem[] = [{ id: 1, label: 'Refresh' }, { id: 2, label: 'OKX news' }, { id: 3, label: 'My alerts' }];
const COIN_MENU: MenuItem[] = [{ id: 1, label: 'Refresh' }, { id: 3, label: 'My alerts' }];

/** Quick actions on a coin: smart defaults instead of dictation. Each one still goes through preview + tap. */
const actionsFor = (ccy: string): { label: string; run: () => Promise<void> }[] => {
  const p = priceOf(ccy) ?? 0;
  const round = (x: number) => Number(x.toPrecision(3));
  const list = [
    { label: `Buy $25 of ${ccy}`, run: () => command(`buy 25 dollars of ${ccy}`) },
    { label: `Buy $100 of ${ccy}`, run: () => command(`buy 100 dollars of ${ccy}`) },
  ];
  if ((coin()?.qty ?? 0) > 0) list.push(
    { label: `Sell 25% of my ${ccy}`, run: () => command(`sell 25% of ${ccy}`) },
    { label: `Sell all my ${ccy}`, run: () => command(`sell all ${ccy}`) },
  );
  if (p) list.push(
    { label: `Alert if below ${price(round(p * 0.95))}`, run: () => command(`alert ${ccy} below ${round(p * 0.95)}`) },
    { label: `Alert if above ${price(round(p * 1.05))}`, run: () => command(`alert ${ccy} above ${round(p * 1.05)}`) },
  );
  return list;
};

// ---------- screens

async function home(reload = false) {
  state = 'HOME';
  if (reload || !portfolio) portfolio = await api<Portfolio>('/api/portfolio').catch((e) => { log('portfolio: ' + e.message); return portfolio; });
  if (!portfolio) return showCard('Can\'t reach the server', 'Check that the backend is running', 0);
  sel = Math.min(sel, portfolio.rows.length - 1);
  bus.emit('portfolio', portfolio);
  return drawHome();
}

function drawHome() {
  if (!portfolio) return;
  const rows = portfolio.rows.slice(0, 5);
  let total = 0, open = 0;
  for (const r of portfolio.rows) {
    const l = live.get(`${r.ccy}-USDT`);
    total += l ? r.qty * l.last : r.usd;
    open += l ? r.qty * l.open24h : r.usd / (1 + r.chg24h);
  }
  const more = portfolio.rows.length - rows.length;
  return screens.show(L_HOME(HOME_MENU), {
    total: money(total),
    chg: `${move(open ? total / open - 1 : 0)}  24h`,
    cursor: cursorCol(rows.length, sel),
    names: rows.map((r) => r.ccy).join('\n'),
    values: rows.map((r) => { const l = live.get(`${r.ccy}-USDT`); return money(l ? r.qty * l.last : r.usd); }).join('\n'),
    moves: rows.map((r) => { const l = live.get(`${r.ccy}-USDT`); return r.ccy === 'USDT' ? '' : move(l ? l.last / l.open24h - 1 : r.chg24h); }).join('\n'),
    foot: `${portfolio.mode === 'demo' ? 'DEMO' : 'REHEARSAL'}   ·   tap to open${more > 0 ? `   ·   +${more} more` : ''}`,
  });
}

async function openCoin() {
  const r = coin();
  if (!r) return;
  state = 'COIN';
  candles = [];
  await drawCoin();
  if (r.ccy !== 'USDT') {
    candles = (await api<{ close: number }[]>(`/api/candles?coin=${r.ccy}&bar=1H&limit=24`).catch(() => [])).map((c) => c.close);
    if (state === 'COIN' && coin()?.ccy === r.ccy) await drawCoin();
  }
}

function drawCoin() {
  const r = coin();
  if (!r) return;
  const l = live.get(`${r.ccy}-USDT`);
  const last = l?.last ?? (r.qty ? r.usd / r.qty : 0);
  const stable = r.ccy === 'USDT';
  return screens.show(L_COIN(COIN_MENU), {
    coin: r.ccy,
    price: stable ? money(r.qty) : price(last),
    chg: stable ? '' : `${move(l ? l.last / l.open24h - 1 : r.chg24h)}  24h`,
    spark: stable ? '' : spark(candles) || ' ',
    hold: `You hold  ${qty(r.qty)} ${r.ccy}   ${money(r.qty * (stable ? 1 : last))}` + (stable ? '' : `\nP&L  ${move(r.uplRatio)}   ${r.upl >= 0 ? '+' : '-'}${money(Math.abs(r.upl))}`),
    foot: 'tap: buy · sell · alert      double tap: back',
  });
}

function drawActions() {
  const r = coin();
  if (!r) return;
  const list = actionsFor(r.ccy);
  actionSel = Math.min(actionSel, list.length - 1);
  state = 'ACTIONS';
  return screens.show(L_PICK, {
    title: r.ccy,
    cursor: cursorCol(list.length, actionSel),
    body: list.map((a) => a.label).join('\n'),
    foot: 'tap: choose      double tap: back',
  });
}

function drawConfirm() {
  if (!pending) return;
  const s = pending.preview.summary;
  const left = Math.max(0, pending.until - Date.now());
  bus.emit('preview', { summary: s, until: pending.until, total: pending.preview.expiresInMs });
  const verb = s.side === 'buy' ? 'Buy' : 'Sell';
  const head = s.byUsd ? `${verb} ${money(s.usd)} of ${s.coin}` : `${verb} ${qty(s.qty)} ${s.coin}`;
  const got = s.byUsd ? `~${qty(s.qty)} ${s.coin}` : `~${money(s.usd)}`;
  return screens.show(L_CONFIRM, {
    frame: '',
    head,
    detail: `${got} at ${price(s.price)}\nFee ~${money(s.fee)}`,
    bar: `${bar(left, pending.preview.expiresInMs)}  ${Math.ceil(left / 1000)}s`,
    foot: 'tap: confirm      double tap: cancel',
  });
}

/** One bordered card (alert, result, question). ms = 0 keeps it until a gesture. */
async function showCard(text: string, foot = '', ms = 4000, onTap?: () => void) {
  state = 'CARD';
  clearTimeout(card.timer);
  card = { onTap, timer: ms ? setTimeout(() => void back(), ms) : undefined };
  await screens.show(L_CARD(text.split('\n').length), { card: text, foot });
}

/** Back to wherever makes sense after a card: the coin if one is open, else Home. */
function back() {
  clearTimeout(card.timer);
  if (lastScreen === 'COIN' && coin()) { state = 'COIN'; return drawCoin(); }
  return home();
}
let lastScreen: 'HOME' | 'COIN' = 'HOME';

async function showList(title: string, lines: string[]) {
  state = 'LIST';
  await screens.show(L_LIST, { title, body: lines.join('\n') || 'Nothing here yet.', foot: 'double tap: back' });
}

// ---------- commands (typed or menu now; voice uses the same path)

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
    } else if (r.kind === 'portfolio') { portfolio = r; await home(); }
    else if (r.kind === 'price') await showCard(`${r.coin}  ${price(r.last)}\n${move(r.chg24h)}  24h`);
    else if (r.kind === 'info') await showCard(`● ${r.lines[0]}`, 'it will show here and on your phone', 3500);
    else await showCard(r.lines?.[0] ?? 'OK', 'try again', 4000);
  } catch (e: any) {
    log('error: ' + e.message);
    await showCard(`Can't do that\n${e.message}`, '', 4500);
  }
}

async function confirm() {
  if (!pending) return;
  const { id, summary: s } = pending.preview;
  pending = null; clearInterval(confirmTimer);
  bus.emit('preview', null);
  await showCard('Sending to OKX...', '', 0);
  try {
    const r = await api<{ filled?: string; qty?: number; usd?: number; avgPx?: number }>('/api/order/confirm', { id });
    log('filled: ' + (r.filled ?? 'sent'));
    const done = r.qty && r.avgPx
      ? `● ${s.side === 'buy' ? 'Bought' : 'Sold'} ${qty(r.qty)} ${s.coin}\n${money(r.usd ?? r.qty * r.avgPx)} at ${price(r.avgPx)}`
      : `● Order sent\n${s.side === 'buy' ? 'Buy' : 'Sell'} ${s.coin}, waiting for the fill`;
    await showCard(done, '', 3500);
    void api<Portfolio>('/api/portfolio').then((p) => { portfolio = p; bus.emit('portfolio', p); bus.emit('order', { coin: s.coin }); }).catch(() => {});
  } catch (e: any) { await showCard(`Not sent\n${e.message}`, '', 4500); }
}

async function cancel(why = 'Cancelled. Nothing was sent.') {
  if (pending) void api('/api/order/cancel', { id: pending.preview.id }).catch(() => {});
  pending = null; clearInterval(confirmTimer);
  bus.emit('preview', null);
  await showCard(why, '', 2500);
}

async function menuItem(id: number) {
  if (id === 1) { await (state === 'COIN' ? openCoin() : home(true)); return; }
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

function gesture(g: Gesture) {
  switch (state) {
    case 'HOME': {
      const n = Math.min(5, portfolio?.rows.length ?? 0);
      if (g === 'up' && n) { sel = (sel - 1 + n) % n; void drawHome(); }
      else if (g === 'down' && n) { sel = (sel + 1) % n; void drawHome(); }
      else if (g === 'tap' && n) { lastScreen = 'COIN'; void openCoin(); }
      else if (g === 'double') bridge ? bridge.shutDownPageContainer(1) : log('(exit dialog on glasses)'); // root page contract
      return;
    }
    case 'COIN':
      if (g === 'tap' && coin()?.ccy !== 'USDT') { actionSel = 0; void drawActions(); }
      else if (g === 'double') { lastScreen = 'HOME'; void home(); }
      return;
    case 'ACTIONS': {
      const list = actionsFor(coin()?.ccy ?? '');
      if (g === 'up') { actionSel = (actionSel - 1 + list.length) % list.length; void drawActions(); }
      else if (g === 'down') { actionSel = (actionSel + 1) % list.length; void drawActions(); }
      else if (g === 'tap') void list[actionSel]?.run();
      else if (g === 'double') { state = 'COIN'; void drawCoin(); }
      return;
    }
    case 'CONFIRM':
      if (g === 'tap') void confirm(); else if (g === 'double') void cancel();
      return;
    case 'CARD':
      if (g === 'tap' && card.onTap) { clearTimeout(card.timer); card.onTap(); }
      else if (g === 'tap' || g === 'double') void back();
      return;
    case 'LIST':
      if (g === 'double' || g === 'tap') void back();
      return;
  }
}

function onEvent(ev: EvenHubEvent) {
  const anyEv = ev as any;
  if (anyEv.menuItemClickEvent?.itemID) { void menuItem(anyEv.menuItemClickEvent.itemID); return; }
  if (ev.audioEvent) return; // voice input: next step
  const t = ev.textEvent?.eventType ?? ev.listEvent?.eventType ?? ev.sysEvent?.eventType;
  if (t === undefined || t === OsEventTypeList.CLICK_EVENT) gesture('tap'); // CLICK arrives without eventType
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
    // the lens gets at most ~1 redraw/s; only the screens that show prices
    if (Date.now() - lastDraw < 900) return;
    lastDraw = Date.now();
    if (state === 'HOME') void drawHome();
    else if (state === 'COIN' && t.instId === `${coin()?.ccy}-USDT`) void drawCoin();
  });
  es.addEventListener('alert', (e) => {
    const a = JSON.parse((e as MessageEvent).data);
    log('ALERT ' + a.text);
    bus.emit('alert', a);
    if (state === 'CONFIRM') return; // never cover an order being confirmed
    lastAlertCoin = a.coin;
    const l = live.get(`${a.coin}-USDT`);
    const day = l ? `   ${move(l.last / l.open24h - 1)} 24h` : '';
    const text = a.kind === 'price'
      ? `● ${a.coin} ${a.direction === 'above' ? 'rose above' : 'fell below'} ${price(a.level)}\nnow ${price(a.px)}${day}`
      : `● ${a.coin} ${move(a.change)} in ${a.minutes} min\nnow ${price(a.px)}${day}`;
    void showCard(text, `tap: open ${a.coin}`, 8000, () => {
      const i = portfolio?.rows.findIndex((r) => r.ccy === lastAlertCoin) ?? -1;
      if (i >= 0) { sel = i; lastScreen = 'COIN'; void openCoin(); } else void back();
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
    command, confirm, cancel: () => cancel(), gesture, menuItem,
    focusCoin: (ccy) => { const i = portfolio?.rows.findIndex((r) => r.ccy === ccy) ?? -1; if (i >= 0 && state === 'HOME') { sel = i; void drawHome(); } },
  };
  initPhone();
  document.addEventListener('keydown', (e) => {
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)) return;
    const k: Record<string, Gesture> = { Enter: 'tap', Escape: 'double', ArrowUp: 'up', ArrowDown: 'down' };
    if (k[e.key]) { e.preventDefault(); gesture(k[e.key]); }
  });
  listen();
  await home(true);
}

void start();
