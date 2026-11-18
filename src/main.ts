// G2 app: portfolio at a glance, voice/typed orders with tap-to-confirm, alerts pushed by the server.
import { OsEventTypeList, waitForEvenAppBridge, type EvenAppBridge, type EvenHubEvent } from '@evenrealities/even_hub_sdk';
import { Screens, L_COIN, L_CONFIRM, L_MESSAGE, L_NEWS, L_PORTFOLIO } from './screens';

type Row = { ccy: string; qty: number; usd: number; upl: number; uplRatio: number };
type Portfolio = { mode: string; total: number; changeToday: number; rows: Row[] };
type Preview = { id: string; lens: string[]; expiresInMs: number };
type State = 'PORTFOLIO' | 'COIN' | 'CONFIRM' | 'MESSAGE' | 'NEWS';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const usd = (n: number, d = 2) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (r: number) => (r >= 0 ? '+' : '') + (r * 100).toFixed(1) + '%';
const logLine = (s: string) => { const li = document.createElement('li'); li.textContent = `${new Date().toTimeString().slice(0, 8)} ${s}`; $('log').prepend(li); };

async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? r.statusText);
  return j as T;
}

let screens: Screens;
let bridge: EvenAppBridge | null = null;
let state: State = 'PORTFOLIO';
let portfolio: Portfolio | null = null;
let selected = 0;
let pending: { preview: Preview; until: number } | null = null;
let confirmTimer: ReturnType<typeof setInterval> | undefined;
let messageTimer: ReturnType<typeof setTimeout> | undefined;
let alertLine = '';
let alertTimer: ReturnType<typeof setTimeout> | undefined;
const prices = new Map<string, { last: number; sodUtc0: number }>();

// ---------- screens

function portfolioTexts() {
  if (!portfolio) return { title: 'Loading portfolio...', body: '', foot: '' };
  let total = 0;
  const rows = portfolio.rows.map((r, i) => {
    const live = prices.get(`${r.ccy}-USDT`);
    const value = live ? r.qty * live.last : r.usd;
    total += value;
    return `${i === selected ? '>' : ' '} ${r.ccy.padEnd(5)} ${usd(value).padStart(10)}  ${r.ccy === 'USDT' ? '' : pct(r.uplRatio)}`;
  });
  return {
    title: alertLine || `${usd(total)}   ${pct(portfolio.changeToday)} today`,
    body: rows.slice(0, 6).join('\n'),
    foot: portfolio.mode === 'rehearsal' ? 'REHEARSAL · tap: open · scroll: move' : 'DEMO · tap: open · scroll: move',
  };
}

function coinTexts() {
  const r = portfolio?.rows[selected];
  if (!r) return { title: '', body: '', foot: '' };
  const p = prices.get(`${r.ccy}-USDT`);
  return {
    title: alertLine || (p ? `${r.ccy}  ${usd(p.last)}  ${pct(p.last / p.sodUtc0 - 1)} today` : r.ccy),
    body: `You hold ${r.qty.toPrecision(6).replace(/\.?0+$/, '')} ${r.ccy}\n= ${usd(p ? r.qty * p.last : r.usd)}\nPnL ${r.ccy === 'USDT' ? '-' : `${pct(r.uplRatio)} (${usd(r.upl)})`}`,
    foot: 'double tap: back',
  };
}

async function render() {
  switch (state) {
    case 'PORTFOLIO': return screens.show(L_PORTFOLIO, portfolioTexts());
    case 'COIN': return screens.show(L_COIN, coinTexts());
    case 'CONFIRM': {
      if (!pending) return;
      const left = Math.max(0, Math.ceil((pending.until - Date.now()) / 1000));
      return screens.show(L_CONFIRM, { title: 'Confirm?', body: pending.preview.lens.join('\n'), foot: `tap: confirm · double tap: cancel · ${left}s` });
    }
    default: return;
  }
}

async function message(title: string, body = '', ms = 3500) {
  state = 'MESSAGE';
  clearTimeout(messageTimer);
  await screens.show(L_MESSAGE, { title, body, foot: '' });
  messageTimer = setTimeout(() => void goPortfolio(), ms);
}

async function goPortfolio(reload = true) {
  state = 'PORTFOLIO';
  if (reload) portfolio = await api<Portfolio>('/api/portfolio').catch((e) => { logLine('portfolio: ' + e.message); return portfolio; });
  if (portfolio) selected = Math.min(selected, portfolio.rows.length - 1);
  $('mode').textContent = portfolio?.mode ?? '?';
  await render();
}

async function showNews() {
  state = 'NEWS';
  const news = await api<{ title: string; coins: string[] }[]>('/api/news').catch(() => []);
  await screens.show(L_NEWS, {
    title: 'OKX news on your coins',
    body: news.length ? news.slice(0, 3).map((n) => `• ${n.title.slice(0, 70)}`).join('\n') : 'Nothing about your coins lately.',
    foot: 'double tap: back',
  });
}

// ---------- commands (typed now; voice goes through the same path)

async function runCommand(text: string) {
  logLine(`> ${text}`);
  try {
    const r = await api<any>('/api/command', { text });
    if (r.kind === 'preview') {
      pending = { preview: r, until: Date.now() + r.expiresInMs };
      state = 'CONFIRM';
      clearInterval(confirmTimer);
      confirmTimer = setInterval(() => {
        if (!pending || state !== 'CONFIRM') return clearInterval(confirmTimer);
        if (Date.now() > pending.until) { void cancel('Timed out, nothing sent'); return; }
        void render();
      }, 1000);
      await render();
    } else if (r.kind === 'portfolio') { portfolio = r; await goPortfolio(false); }
    else if (r.kind === 'price') await message(`${r.coin} ${usd(r.last)}`, `${pct(r.changeToday)} today`);
    else await message(r.lines?.[0] ?? 'OK', r.lines?.slice(1).join('\n') ?? '');
  } catch (e: any) {
    logLine('error: ' + e.message);
    await message("Can't do that", e.message);
  }
}

async function confirm() {
  if (!pending) return;
  const id = pending.preview.id;
  pending = null; clearInterval(confirmTimer);
  await screens.show(L_MESSAGE, { title: 'Sending...', body: '', foot: '' });
  try {
    const r = await api<{ filled?: string }>('/api/order/confirm', { id });
    logLine('filled: ' + (r.filled ?? 'sent'));
    await message('Done', r.filled ?? 'Order sent');
  } catch (e: any) { await message('Not sent', e.message); }
}

async function cancel(why = 'Cancelled') {
  if (pending) void api('/api/order/cancel', { id: pending.preview.id }).catch(() => {});
  pending = null; clearInterval(confirmTimer);
  await message(why);
}

// ---------- gestures (glasses or ring) and keyboard (browser)

function gesture(kind: 'tap' | 'double' | 'up' | 'down') {
  if (state === 'CONFIRM') { if (kind === 'tap') void confirm(); else if (kind === 'double') void cancel(); return; }
  if (state === 'PORTFOLIO') {
    const n = portfolio?.rows.length ?? 0;
    if (kind === 'up' && n) { selected = (selected - 1 + n) % n; void render(); }
    else if (kind === 'down' && n) { selected = (selected + 1) % n; void render(); }
    else if (kind === 'tap' && n) { state = 'COIN'; void render(); }
    else if (kind === 'double') bridge?.shutDownPageContainer(1); // root: the system asks to exit
    return;
  }
  if (kind === 'double' || kind === 'tap') void goPortfolio(false);
}

function onEvent(ev: EvenHubEvent) {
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
  es.addEventListener('tick', (e) => {
    const t = JSON.parse((e as MessageEvent).data);
    prices.set(t.instId, t);
    if (state === 'PORTFOLIO' || state === 'COIN') void render();
  });
  es.addEventListener('alert', (e) => {
    const a = JSON.parse((e as MessageEvent).data);
    logLine('ALERT ' + a.text);
    alertLine = '! ' + a.text;
    clearTimeout(alertTimer);
    alertTimer = setTimeout(() => { alertLine = ''; void render(); }, 8000);
    void render();
  });
  es.addEventListener('order', () => { if (state === 'PORTFOLIO') void goPortfolio(); });
  es.onerror = () => logLine('server connection lost, retrying...');
}

async function connectBridge(): Promise<EvenAppBridge | null> {
  // outside the Even app (plain browser) there is no Flutter host: run with the preview only
  if (!(window as any).flutter_inappwebview) return null;
  return Promise.race([waitForEvenAppBridge(), new Promise<null>((r) => setTimeout(() => r(null), 1500))]);
}

async function start() {
  bridge = await connectBridge();
  screens = new Screens(bridge, $('lens'));
  screens.onError = (m) => logLine('glasses: ' + m);
  bridge?.onEvenHubEvent(onEvent);
  $('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $<HTMLInputElement>('cmd');
    if (input.value.trim()) void runCommand(input.value.trim());
    input.value = '';
  });
  document.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach((b) => b.addEventListener('click', () => void runCommand(b.dataset.cmd!)));
  document.querySelectorAll<HTMLButtonElement>('[data-gesture]').forEach((b) => b.addEventListener('click', () => gesture(b.dataset.gesture as any)));
  $('news').addEventListener('click', () => void showNews());
  document.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    const k: Record<string, 'tap' | 'double' | 'up' | 'down'> = { Enter: 'tap', Escape: 'double', ArrowUp: 'up', ArrowDown: 'down' };
    if (k[e.key]) { e.preventDefault(); gesture(k[e.key]); }
  });
  listen();
  await goPortfolio();
}

void start();
