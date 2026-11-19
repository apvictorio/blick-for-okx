// Local backend for the G2 app. Holds the OKX key, runs the alert engine, and talks to the app over HTTP + SSE.
// Listens on 127.0.0.1 only; the Vite dev server proxies /api to it.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Okx, credsFromEnv } from './okx.mjs';
import { Market } from './market.mjs';
import { Account } from './account.mjs';
import { Orders } from './orders.mjs';
import { Alerts } from './alerts.mjs';
import { MAX_ORDER_USD } from './orders.mjs';
import { Catalog, CATEGORIES } from './catalog.mjs';
import { Triggers } from './triggers.mjs';
import { Swap } from './swap.mjs';
import { parseIntent, buildCoinIndex, askLine, helpLines, answerOnly } from './intent.mjs';
import { fmtUsd } from './orders.mjs';
import { fetchAnnouncements, relevant } from './announcements.mjs';
import { analyze, ADVICE } from './analysis.mjs';
import * as stt from './stt.mjs';
import { icon } from './icons.mjs';
import { Fx, CURRENCIES } from './fx.mjs';
import { Auth, AuthError, tokenOf, cookie } from './auth.mjs';
import { Mail } from './mail.mjs';

try { process.loadEnvFile(new URL('../.env', import.meta.url)); } catch { /* no .env: rehearsal mode */ }

const PORT = Number(process.env.PORT || 8796);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const okx = new Okx(credsFromEnv());
const clients = new Set();
// ---------- display currency (Settings): the rate from OKX, pushed to every open app, refreshed every minute
const fx = new Fx({ okx });
let fxNow = { code: 'USD', rate: 1 };
async function pushFx() {
  const code = settings.currency ?? 'USD';
  try { fxNow = { code, rate: await fx.rate(code), at: Date.now() }; } catch (e) { log('fx', code, e.message); return; } // keep the last one
  send('fx', fxNow);
}
setInterval(() => void pushFx(), 60_000).unref();
const send = (type, data) => { const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(msg); };

// prices go to the app at most once per second per coin (the lens can't use more; the socket gives ~6/s)
const lastSent = new Map();
const DATA_DIR = process.env.DATA_DIR || path.join(os.homedir(), '.local', 'share', 'okx-g2');
const auth = new Auth({ dir: DATA_DIR });
const mail = new Mail({ log: (...a) => log(...a) });
const ALERTS_FILE = path.join(DATA_DIR, 'alerts.json');
const alerts = new Alerts({
  maxUsd: MAX_ORDER_USD,
  emit: (a) => {
    log('alert', a.text);
    if (a.kind === 'buy' && account.mode !== 'rehearsal') { alerts.update(a.rule.id ?? a.id, { active: false }); return; } // a rehearsal rule: OKX triggers rule now
    if (a.kind === 'buy') void autoBuy(a); // the order first; the lens hears about it when it filled (or failed)
    else send('alert', a);
    send('alerts', null);                  // lists on the phone refresh
  },
  save: (rules) => { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(ALERTS_FILE, JSON.stringify(rules, null, 1)); },
});
const firstRun = !fs.existsSync(ALERTS_FILE);
try { alerts.load(JSON.parse(fs.readFileSync(ALERTS_FILE, 'utf8'))); } catch { /* first run */ }

/** Auto-buy: the price crossed the level, buy now through the same checks as any order (balance, minimum, cap). */
async function autoBuy(a) {
  try {
    const p = await orders.preview({ action: 'buy', coin: a.coin, usd: a.usd });
    const out = await orders.confirm(p.id);
    const result = { usd: out.usd ?? a.usd, qty: out.qty, avgPx: out.avgPx, ordId: out.ordId };
    alerts.finish(a.rule, { ok: true, result });
    log('auto-buy done', JSON.stringify(result));
    send('alert', { ...a, ok: true, ...result, text: `Auto-buy: bought $${result.usd.toFixed(2)} of ${a.coin} at ${result.avgPx}` });
  } catch (e) {
    const error = e.okxMsg ?? e.message;
    alerts.finish(a.rule, { ok: false, error });
    log('auto-buy failed', error);
    send('alert', { ...a, ok: false, error, text: `Auto-buy ${a.coin} failed: ${error}` });
  }
  send('alerts', null);
}
const market = new Market(okx, {
  log,
  onTick: (t) => {
    alerts.tick(t.instId, t.last);
    const now = Date.now();
    if (now - (lastSent.get(t.instId) ?? 0) >= 1000) { lastSent.set(t.instId, now); send('tick', { instId: t.instId, last: t.last, open24h: t.open24h }); }
  },
});
const account = new Account(okx, market);

async function placeOrder(body) {
  if (account.mode === 'rehearsal') { const r = account.rehearse(body); send('order', r); return r; }
  let r;
  try { [r] = await okx.post('/api/v5/trade/order', body); }
  catch (e) {
    // no answer is not "not sent": the order may have reached OKX. Look it up by our id before reporting a failure.
    if (e.name !== 'TimeoutError' && !/timeout|aborted/i.test(e.message)) throw e;
    const [found] = await okx.get('/api/v5/trade/order', { instId: body.instId, clOrdId: body.clOrdId }).catch(() => []);
    if (!found) throw new Error('OKX did not answer and has no such order. Nothing was bought or sold');
    r = { ordId: found.ordId, clOrdId: body.clOrdId };
  }
  // market orders fill almost at once; read the fill back (a few tries) to show the real price on the lens
  let o = null;
  for (let i = 0; i < 6; i++) {
    await new Promise((ok) => setTimeout(ok, i ? 500 : 400));
    [o] = await okx.get('/api/v5/trade/order', { instId: body.instId, ordId: r.ordId }).catch(() => [null]);
    if (o && ['filled', 'canceled', 'mmp_canceled'].includes(o.state)) break;
  }
  if (o && !(+o.accFillSz > 0)) o = null; // not filled yet: say "sent", never "bought $0" 
  const coin = body.instId.split('-')[0];
  const out = o
    ? { ordId: r.ordId, clOrdId: r.clOrdId, state: o.state, side: o.side, coin, qty: +o.accFillSz, avgPx: +o.avgPx, usd: +o.accFillSz * +o.avgPx, filled: `${o.side} ${o.accFillSz} ${coin} at ${o.avgPx}` }
    : { ordId: r.ordId, clOrdId: r.clOrdId, side: body.side, coin, filled: 'sent' };
  send('order', out);
  return out;
}
const orders = new Orders({ market, account, place: placeOrder });
const swap = new Swap({ okx, account, market, place: placeOrder, maxUsd: MAX_ORDER_USD, convert: process.env.OKX_CONVERT === '1', log });
/** A trade previewed for the confirm screen (lens and phone): happens only on the tap, like an order. */
async function swapPreview(spec) {
  const { summary, run } = await swap.preview(spec);
  return { kind: 'preview', ...orders.previewAction(summary, async () => {
    const r = await run();
    log('trade', JSON.stringify(r));
    send('order', { coin: r.to });
    return r;
  }) };
}
const catalog = new Catalog({ log, file: path.join(DATA_DIR, 'catalog.json') });
// auto-buys: OKX trigger orders in demo mode (they run on OKX), the local engine in rehearsal
const triggers = new Triggers({
  okx, account, market, alerts, maxUsd: MAX_ORDER_USD, log,
  onChange: () => send('alerts', null),
  onFired: (i) => {
    const ok = i.status === 'done';
    const usd = i.fill?.usd ?? i.usd ?? 0;
    log('auto-buy on OKX', ok ? 'filled' : 'failed', i.id);
    send('alert', { kind: 'buy', coin: i.coin, ok, usd, avgPx: i.fill?.avgPx ?? i.price, error: i.error,
      text: ok ? `Auto-buy: bought $${usd.toFixed(2)} of ${i.coin}` : `Auto-buy ${i.coin} failed: ${i.error}` });
    send('order', { coin: i.coin });
    send('alerts', null);
  },
});

/** What the socket should follow: everything held + everything with an alert. */
async function refreshWatch() {
  const h = await account.holdings().catch(() => ({}));
  // only what has a COIN-USDT pair: a fiat balance (the demo account starts with BRL) made OKX refuse "BRL-USDT"
  const traded = new Set((await allCoins().catch(() => [])).map((c) => c.coin));
  const coins = Object.keys(h).filter((c) => !['USDT', 'USDC'].includes(c) && h[c] > 0 && (!traded.size || traded.has(c)));
  market.watch([...new Set([...coins.map((c) => `${c}-USDT`), ...alerts.instIds()])]);
  return coins;
}

// ---------- voice and typed commands: the grammar (./grammar) turns words into an intent, this runs it

// ---------- settings (phone: Settings): interface language and the language you speak to the glasses
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const LANGS_UI = ['en', 'pt', 'es', 'zh', 'fr', 'it', 'de', 'tr', 'ru', 'vi', 'id'];
/** Spoken languages the grammar has its own words for; the others are translated to English by Whisper first. */
const GRAMMAR_LANGS = ['en', 'pt', 'es', 'fr', 'it', 'de'];
/** Answers ("how much?") are written in en/pt/es on the server; any other interface language translates them on screen. */
const SAY_LANGS = ['en', 'pt', 'es'];
// first run: English interface; voice in the language set in .env (STT_LANG), else the interface's
const DEFAULT_SETTINGS = { lang: 'en', voice: LANGS_UI.includes(stt.LANG_CODE) ? stt.LANG_CODE : 'app', currency: 'USD' };
let settings = (() => { try { return { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; } catch { return { ...DEFAULT_SETTINGS }; } })();
const uiLang = () => (SAY_LANGS.includes(settings.lang) ? settings.lang : 'en');
/** The language Whisper listens for and the grammar tries first ('app' = same as the interface). */
const voiceLang = () => (settings.voice === 'app' ? settings.lang : settings.voice);
function saveSettings(next) {
  const s = { ...settings };
  if (next.lang !== undefined) { if (!LANGS_UI.includes(next.lang)) throw new Error('Unknown language'); s.lang = next.lang; }
  if (next.voice !== undefined) { if (next.voice !== 'app' && !LANGS_UI.includes(next.voice)) throw new Error('Unknown voice language'); s.voice = next.voice; }
  if (next.currency !== undefined) { if (!CURRENCIES.includes(next.currency)) throw new Error('Unknown currency'); s.currency = next.currency; }
  settings = s;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 1));
  send('settings', settings);
  void pushFx();
  return settings;
}
let coinIndex = { at: 0, index: null };
/** Every coin OKX trades + names from the catalog (Top 100), rebuilt every 5 min. */
async function coinsForSpeech() {
  if (coinIndex.index && Date.now() - coinIndex.at < 300_000) return coinIndex.index;
  const tickers = (await allCoins().catch(() => [])).map((c) => c.coin);
  coinIndex = { at: Date.now(), index: buildCoinIndex({ tickers, catalog: [...catalog.top.bySymbol] }) };
  return coinIndex.index;
}

/** "bitcoin at 70" said meaning 70 thousand: a level 100x+ below the price that fits once x1000 is taken as thousands. */
function fixScale(price, last) {
  if (!(last > 0) || price >= last / 100) return price;
  const k = price * 1000;
  return k >= last * 0.2 && k <= last * 5 ? k : price;
}

const lastOf = async (coin) => (await market.ticker(`${coin}-USDT`)).last;

// A question asked back ("how much?", "which coin?", "at what price?") waits for its answer: what comes next, if it is
// not a command of its own ("150 dólares", "solana", "no caso, US$150 em bitcoin"), is read together with the question's
// phrase. A full new command replaces the question. Everything still goes through the grammar and the tap to confirm.
const FOLLOW_UP_MS = 60_000;
const QUESTIONS = new Set(['coin', 'amount', 'price', 'autobuy_pct', 'swap_to']);
let waiting = null; // { text, reason, at }

async function understand(text, ctx) {
  // the spoken language first (its words win a tie), the others still understood
  const spoken = voiceLang(), native = GRAMMAR_LANGS.includes(spoken);
  const langs = native ? [spoken, ...GRAMMAR_LANGS.filter((l) => l !== spoken)] : ['en', ...GRAMMAR_LANGS.filter((l) => l !== 'en')];
  const opts = { langs, coins: await coinsForSpeech(), coin: ctx.coin ? String(ctx.coin).toUpperCase() : undefined };
  let intent = parseIntent(text, opts), used = text;
  const answer = (intent.action === 'unknown' && intent.reason !== 'empty' || intent.action === 'price' && intent.bare) && answerOnly(text, opts);
  if (waiting && Date.now() - waiting.at < FOLLOW_UP_MS && answer) {
    const joined = `${waiting.text} ${text}`;
    const both = parseIntent(joined, opts);
    if (both.action !== 'unknown' || both.reason !== waiting.reason) { intent = both; used = joined; }
  }
  waiting = intent.action === 'unknown' && QUESTIONS.has(intent.reason) ? { text: used, reason: intent.reason, at: Date.now() } : null;
  if (used !== text) log('follow-up', JSON.stringify(used));
  return intent;
}

async function command(text, ctx = {}) {
  const intent = await understand(text, ctx);
  log('command', JSON.stringify(text), '->', JSON.stringify(intent));
  const coin = intent.coin;
  switch (intent.action) {
    case 'buy': case 'sell': {
      if (coin) await mustBeTraded(coin);
      // "compra 0,1 bitcoin": buying is in dollars on OKX, so the amount of coin becomes dollars at the ask
      const i = intent.action === 'buy' && intent.qty ? { ...intent, usd: Math.round(intent.qty * (await market.ticker(`${coin}-USDT`)).ask * 100) / 100, qty: undefined } : intent;
      return { kind: 'preview', intent: i, ...(await orders.preview(i)) };
    }
    case 'swap': return { intent, ...(await swapPreview(intent)) };
    case 'autobuy': {
      await mustBeTraded(coin);
      const last = await lastOf(coin);
      const price = fixScale(intent.price, last);
      const usd = intent.usd ?? Math.round(intent.qty * price * 100) / 100;
      const spec = await triggers.validate({ coin, usd, price });
      const summary = { side: 'buy', coin, usd: spec.usd, qty: spec.usd / price, price, fee: 0, byUsd: true, trigger: price, direction: price < last ? 'below' : 'above' };
      return { kind: 'preview', intent, ...orders.previewAction(summary, async () => ({ autobuy: true, ...(await triggers.create(spec)), coin, usd: spec.usd, price })) };
    }
    case 'alert': {
      await mustBeTraded(coin);
      const last = await lastOf(coin);
      const price = fixScale(intent.price, last);
      const direction = intent.direction ?? (price >= last ? 'above' : 'below');
      const r = alerts.add({ kind: 'price', coin, direction, price, repeat: false });
      await refreshWatch();
      send('alerts', null);
      return { kind: 'info', lines: [`Alert: ${coin} ${direction === 'above' ? 'rises to' : 'falls to'} ${fmtUsd(price, price < 1 ? 6 : 2)}`], id: r.id };
    }
    case 'move': {
      await mustBeTraded(coin);
      const r = alerts.add({ kind: 'move', coin, direction: intent.direction, pct: intent.pct, window: intent.window });
      await refreshWatch();
      send('alerts', null);
      const how = { up: 'rises', down: 'falls', any: 'moves' }[intent.direction];
      return { kind: 'info', lines: [`Alert: ${coin} ${how} ${+(intent.pct * 100).toFixed(2)}% in ${intent.window}`], id: r.id };
    }
    case 'alerts': {
      const rows = alerts.list().filter((r) => r.kind !== 'buy' && (!coin || r.coin === coin));
      return { kind: 'list', title: coin ? `${coin} alerts` : 'Your alerts', lines: rows.map(ruleLine) };
    }
    case 'unalert': {
      const rows = alerts.list().filter((r) => r.kind !== 'buy' && (intent.all && !coin ? true : r.coin === coin));
      for (const r of rows) alerts.remove(r.id);
      await refreshWatch();
      send('alerts', null);
      return { kind: 'info', lines: [rows.length ? `Deleted ${rows.length} alert${rows.length > 1 ? 's' : ''}${coin ? ` on ${coin}` : ''}` : 'No alerts to delete'] };
    }
    case 'watch': {
      await mustBeTraded(coin);
      watchlist = intent.on ? [...new Set([...watchlist, coin])] : watchlist.filter((c) => c !== coin);
      saveWatchlist();
      send('watchlist', watchlist);
      return { kind: 'info', lines: [intent.on ? `${coin} added to your watchlist` : `${coin} removed from your watchlist`], coin };
    }
    case 'price': {
      const t = await market.ticker(`${coin}-USDT`);
      return { kind: 'price', coin, last: t.last, chg24h: t.open24h ? t.last / t.open24h - 1 : 0 };
    }
    case 'portfolio': return { kind: 'portfolio', ...(await account.portfolio()) };
    case 'help': return { kind: 'list', ...helpLines(intent.lang, uiLang()) };
    // navigation and chart reading: the app moves; the server only checks the coin exists
    case 'show': case 'analysis': if (coin) await mustBeTraded(coin); return { kind: intent.action, ...intent };
    case 'timeframe': case 'back': case 'view': return { kind: intent.action, ...intent };
    default: return { kind: 'ask', lines: [askLine(intent, uiLang())], waiting: Boolean(waiting) };
  }
}

const ruleLine = (r) => {
  const p = (n) => fmtUsd(n, n < 1 ? 6 : 2);
  const off = r.active === false ? '  (off)' : '';
  if (r.kind === 'price') return `${r.coin} ${r.direction === 'above' ? 'rises to' : 'falls to'} ${p(r.price)}${off}`;
  return `${r.coin} ${{ up: 'rises', down: 'falls', any: 'moves' }[r.direction]} ${+(r.pct * 100).toFixed(2)}% in ${r.window}${off}`;
};

// ---------- watchlist (the coins you follow) and the full list of coins on OKX
const WATCH_FILE = process.env.WATCHLIST_FILE || path.join(DATA_DIR, 'watchlist.json');
const STABLES = new Set(['USDC', 'USDG', 'DAI', 'FDUSD', 'PYUSD', 'TUSD', 'USDE', 'RLUSD', 'EURC', 'USD1']);
let watchlist = (() => { try { return JSON.parse(fs.readFileSync(WATCH_FILE, 'utf8')); } catch { return ['BTC', 'ETH', 'SOL']; } })();
const saveWatchlist = () => { fs.mkdirSync(path.dirname(WATCH_FILE), { recursive: true }); fs.writeFileSync(WATCH_FILE, JSON.stringify(watchlist)); };

let tickersCache = { at: 0, rows: [] };
/** Every spot coin quoted in USDT (no stablecoins), most traded first. Cached 15 s: it is one call for ~500 pairs. */
async function allCoins() {
  if (Date.now() - tickersCache.at > 15_000) {
    const all = await okx.public('/api/v5/market/tickers', { instType: 'SPOT' });
    tickersCache = { at: Date.now(), rows: all
      .filter((t) => t.instId.endsWith('-USDT') && !STABLES.has(t.instId.split('-')[0]))
      .map((t) => ({ coin: t.instId.split('-')[0], last: +t.last, chg24h: +t.open24h ? +t.last / +t.open24h - 1 : 0, vol: +t.volCcy24h || 0 }))
      .sort((a, b) => b.vol - a.vol) };
  }
  return tickersCache.rows;
}
async function mustBeTraded(coin) {
  const c = String(coin ?? '').toUpperCase();
  if (!(await allCoins()).some((x) => x.coin === c)) throw new Error(`${c || 'That coin'} is not traded against USDT on OKX`);
}
async function watchlistRows() {
  const by = new Map((await allCoins()).map((c) => [c.coin, c]));
  return watchlist.map((c) => by.get(c)).filter(Boolean);
}

const candlesOf = async (coin, bar, limit) =>
  (await okx.public('/api/v5/market/candles', { instId: `${coin}-USDT`, bar, limit }))
    .map((r) => ({ time: Math.floor(+r[0] / 1000), open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] })).reverse();

const routes = {
  'GET /api/analysis': async (_, q) => {
    const coin = String(q.get('coin') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const bar = ['15m', '1H', '4H', '1D', '1W'].includes(q.get('bar')) ? q.get('bar') : '1D';
    const c = await candlesOf(coin, bar, 200);
    const last = (await market.ticker(`${coin}-USDT`).catch(() => null))?.last ?? c.at(-1)?.close;
    const r = analyze(c, last);
    r.lines = r.lines.filter((l) => !ADVICE.test(l)); // belt and braces: a reading never reads as advice
    return { coin, bar, ...r };
  },
  'GET /api/status': async () => ({ mode: account.mode, alerts: alerts.list().length }),
  'GET /api/settings': async () => settings,
  'GET /api/fx': async () => fxNow,
  // "what can I say": examples in the language spoken to the glasses (English when speech is translated)
  'GET /api/help': async () => helpLines(GRAMMAR_LANGS.includes(voiceLang()) ? voiceLang() : 'en', uiLang()),
  'GET /api/currencies': async () => CURRENCIES,
  'GET /api/swap/estimate': async (_, q) => swap.estimate({ from: q.get('from'), to: q.get('to'), qty: +q.get('qty') || undefined, fraction: +q.get('fraction') || undefined }),
  'POST /api/swap/preview': async (b) => swapPreview(b),
  'POST /api/settings': async (b) => saveSettings(b),
  'GET /api/portfolio': () => account.portfolio(),
  'POST /api/command': (b) => command(String(b.text ?? ''), { coin: b.coin }),
  'POST /api/order/confirm': (b) => orders.confirm(String(b.id)),
  'POST /api/order/cancel': (b) => ({ cancelled: orders.cancel(String(b.id)) }),
  'GET /api/alerts': async () => alerts.list(),
  'GET /api/market': () => watchlistRows(), // kept for older app builds
  'GET /api/watchlist': () => watchlistRows(),
  'POST /api/watchlist': async (b) => {
    const coin = String(b.coin ?? '').toUpperCase();
    if (!(await allCoins()).some((c) => c.coin === coin)) throw new Error(`${coin} is not traded against USDT on OKX`);
    watchlist = b.on ? [...new Set([...watchlist, coin])] : watchlist.filter((c) => c !== coin);
    saveWatchlist();
    send('watchlist', watchlist);
    return watchlistRows();
  },
  'GET /api/coins': async (_, q) => {
    // all coins, most traded first; ?q= filters by ticker; each row says if it is in the watchlist
    // ?cat= top | <category id> | all (default): sorted by market cap. ?q= searches every coin.
    const term = String(q.get('q') ?? '').toUpperCase().trim();
    const cat = term ? 'all' : String(q.get('cat') ?? 'all');
    const fav = new Set(watchlist);
    const coins = await allCoins();
    const sorted = await catalog.section(coins, cat).catch((e) => { if (cat !== 'all') throw e; return coins; }); // no market caps: volume order
    let rows = sorted.filter((c) => !term || c.coin.includes(term));
    if (term) {
      // by name too ("bitcoin", "arbi"), with the voice's coin index; exact ticker first, then ticker start, then name
      const names = (await coinsForSpeech()).names, low = term.toLowerCase();
      const byName = new Set([...names].filter(([n]) => low.length >= 3 && n.includes(low)).map(([, sym]) => sym));
      const rank = (c) => (c.coin === term ? 0 : c.coin.startsWith(term) ? 1 : byName.has(c.coin) ? 2 : 3);
      rows = sorted.filter((c) => c.coin.includes(term) || byName.has(c.coin)).sort((a, b) => rank(a) - rank(b));
    }
    const offset = Math.max(0, Number(q.get('offset')) || 0), limit = Math.min(500, Number(q.get('limit')) || 500);
    return { total: rows.length, rows: rows.slice(offset, offset + limit).map((c) => ({ ...c, fav: fav.has(c.coin) })) };
  },
  'GET /api/candles': async (_, q) => {
    // OHLCV, oldest first. bar: 15m | 1H | 4H | 1D | 1W.
    // Recent: /market/candles (up to 300). Older than `until` (ms): /market/history-candles (up to 100 per page),
    // which the phone chart calls as you scroll or zoom out past the left edge.
    const coin = String(q.get('coin') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const bar = ['15m', '1H', '4H', '1D', '1W'].includes(q.get('bar')) ? q.get('bar') : '1H';
    const until = Number(q.get('until')) || 0;
    const limit = Math.min(until ? 100 : 300, Math.max(10, Number(q.get('limit')) || 24));
    const rows = until
      ? await okx.public('/api/v5/market/history-candles', { instId: `${coin}-USDT`, bar, limit, after: until })
      : await okx.public('/api/v5/market/candles', { instId: `${coin}-USDT`, bar, limit });
    return rows.map((r) => ({ time: Math.floor(+r[0] / 1000), open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] })).reverse();
  },
  'GET /api/fills': async (_, q) => {
    // your executions on this coin, for markers on the chart
    const coin = String(q.get('coin') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (account.mode === 'rehearsal') return account.fills.filter((f) => f.coin === coin);
    const rows = await okx.get('/api/v5/trade/orders-history', { instType: 'SPOT', instId: `${coin}-USDT`, state: 'filled', limit: 50 }).catch(() => []);
    return rows.map((o) => ({ time: Math.floor(+o.fillTime / 1000), side: o.side, px: +o.avgPx, qty: +o.accFillSz, coin }));
  },
  // alerts and auto-buys: one list, three kinds (see alerts.mjs)
  'POST /api/alerts/add': async (b) => {
    const kind = b.kind ?? 'price';
    if (kind === 'buy') throw new Error('Auto-buys go through /api/triggers');
    await mustBeTraded(b.coin);
    const r = alerts.add({ ...b, kind });
    await refreshWatch();
    send('alerts', null);
    return r;
  },
  'POST /api/alerts/update': async (b) => {
    if (alerts.get(String(b.id))?.kind === 'buy') throw new Error('Auto-buys go through /api/triggers');
    if (b.coin) await mustBeTraded(b.coin);
    const r = alerts.update(String(b.id), b);
    await refreshWatch();
    send('alerts', null);
    return r;
  },
  'GET /api/triggers': async () => ({ native: triggers.native, items: await triggers.list() }),
  // auto-buys: a preview first (shown on the lens and the phone), created only on the tap, like an order
  'POST /api/triggers/preview': async (b) => {
    const spec = await triggers.validate(b, b.replace ? String(b.replace) : null);
    const last = await lastOf(spec.coin);
    const summary = { side: 'buy', coin: spec.coin, usd: spec.usd, qty: spec.usd / spec.price, price: spec.price, fee: 0, byUsd: true, trigger: spec.price, direction: spec.price < last ? 'below' : 'above' };
    return { kind: 'preview', ...orders.previewAction(summary, async () => {
      const r = b.replace ? await triggers.edit(String(b.replace), { ...spec, coin0: b.coin0 }) : await triggers.create(spec);
      return { autobuy: true, ...r, coin: spec.coin, usd: spec.usd, price: spec.price };
    }) };
  },
  'POST /api/triggers/cancel': (b) => triggers.cancel(String(b.id), String(b.coin ?? '')),
  'GET /api/catalog': async () => ({ sections: [{ id: 'top', name: 'Top 100' }, ...CATEGORIES, { id: 'all', name: 'All' }], source: 'CoinGecko' }),
  'POST /api/alerts/remove': async (b) => {
    const ok = alerts.remove(String(b.id));
    await refreshWatch();
    send('alerts', null);
    return { removed: ok };
  },
  'GET /api/news': async () => {
    const coins = await refreshWatch();
    return relevant(await fetchAnnouncements(okx, 3), coins).slice(0, 5);
  },
};

// Who may call: the API changes money, so a web page in some other tab must not be able to. Every write carries the
// app's own header (a custom header makes the browser ask first, and this server never says yes to another origin),
// a foreign Origin is refused, and the Host must be this machine or an IP (a DNS-rebinding page has a domain name).
// On top of that, everything under /api/ needs a session (the app's password, server/auth.mjs).
const APP_HEADER = 'x-okx-g2';
function allowed(req) {
  const host = String(req.headers.host ?? '').replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  if (!/^(localhost|127\.0\.0\.1|::1|\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]+)$/i.test(host)) return 'host';
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host) return 'origin';
  if (req.method !== 'GET' && req.headers[APP_HEADER] !== '1') return 'header';
  return '';
}

const server = http.createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  let why = '';
  try { why = allowed(req); } catch { why = 'origin'; }
  if (why) { log('refused', req.method, path, why); res.writeHead(403, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Not allowed' })); return; }
  // ---- the password gate: /api/auth/* is open (email change checks the session itself), everything else needs one
  const json = (status, out, headers = {}) => res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers }).end(JSON.stringify(out));
  if (path.startsWith('/api/auth/')) {
    try {
      if (req.method === 'GET' && path === '/api/auth/state') return json(200, { hasPassword: auth.hasPassword, signedIn: auth.valid(tokenOf(req)), recovery: auth.maskedEmail });
      if (req.method === 'POST' && path === '/api/auth/logout') { auth.logout(tokenOf(req)); return json(200, { ok: true }, { 'Set-Cookie': cookie('') }); }
      if (req.method !== 'POST') return json(404, { error: 'Not found' });
      let raw = ''; for await (const c of req) { raw += c; if (raw.length > 2_000) throw new AuthError('Too long'); }
      const b = raw ? JSON.parse(raw) : {};
      if (path === '/api/auth/setup' || path === '/api/auth/login') {
        const token = path.endsWith('setup') ? await auth.setup(b.password, b.email) : await auth.login(b.password);
        log(path.endsWith('setup') ? 'password created' : 'signed in');
        return json(200, { ok: true }, { 'Set-Cookie': cookie(token) });
      }
      if (path === '/api/auth/forgot') {
        const { code, email } = auth.startReset();
        await mail.code(email, code, uiLang());
        log('reset code sent', mail.live ? '' : '(to this log: no mail key)');
        return json(200, { ok: true, to: auth.maskedEmail });
      }
      if (path === '/api/auth/reset') {
        const token = await auth.finishReset(b.code, b.password);
        log('password reset by email code; every other session ended');
        void mail.changed(auth.data.email, uiLang()).catch(() => {});
        return json(200, { ok: true }, { 'Set-Cookie': cookie(token) });
      }
      if (path === '/api/auth/email') return json(200, { ok: true, recovery: await auth.setEmail(tokenOf(req), b.password, b.email) });
      return json(404, { error: 'Not found' });
    } catch (e) {
      if (!(e instanceof AuthError)) log('auth error', e.message);
      if (e.status === 401 || e.status === 429) log('sign-in refused', e.message);
      const known = e instanceof AuthError || /^Couldn't send the email/.test(e.message);
      return json(e.status ?? 400, { error: known ? e.message : 'Bad request', retryInMs: e.retryInMs, triesLeft: e.triesLeft });
    }
  }
  if (path.startsWith('/api/') && !auth.valid(tokenOf(req))) return json(401, { error: 'Sign in', signIn: true });
  if (req.method === 'GET' && path === '/api/events') {
    if (clients.size >= 20) { res.writeHead(503).end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`event: hello\ndata: ${JSON.stringify({ mode: account.mode, settings, fx: fxNow })}\n\n`);
    clients.add(res);
    // a real event (not an SSE comment) so the app can tell a live link from a dead one: proxies and phone networks can
    // keep a connection looking open after the server is gone, and the browser never notices
    const keep = setInterval(() => res.write('event: ping\ndata: {}\n\n'), 5_000);
    req.on('close', () => { clearInterval(keep); clients.delete(res); });
    return;
  }
  if (req.method === 'GET' && path.startsWith('/api/icon/')) {
    let name = '';
    try { name = decodeURIComponent(path.slice('/api/icon/'.length)); } catch { /* malformed: no icon */ }
    const png = name ? await icon(name).catch(() => null) : null;
    if (!png) { res.writeHead(404, { 'Cache-Control': 'max-age=86400' }).end(); return; }
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=604800' }).end(png);
    return;
  }
  if (req.method === 'POST' && path === '/api/voice') {
    // raw PCM 16 kHz s16le mono from the glasses (or phone) microphone -> text -> the same command path as typing
    try {
      const parts = []; let size = 0;
      for await (const ch of req) { size += ch.length; if (size > 1_200_000) throw new Error('recording too long'); parts.push(ch); }
      const pcm = Buffer.concat(parts);
      if (pcm.length < 16000) throw new Error('too short');
      const t0 = Date.now();
      const spoken = voiceLang();
      const { text, level } = await stt.transcribe(pcm, { lang: spoken, task: GRAMMAR_LANGS.includes(spoken) ? 'transcribe' : 'translate' });
      log('voice', `${(pcm.length / 32000).toFixed(1)}s audio, ${Date.now() - t0} ms, level ${JSON.stringify(level)} ->`, JSON.stringify(text));
      const coinOnScreen = new URL(req.url, 'http://x').searchParams.get('coin') ?? undefined;
      const result = text ? await command(text, { coin: coinOnScreen }).catch((e) => ({ kind: 'error', error: e.okxMsg ?? e.message })) : { kind: 'ask', lines: ["Didn't hear anything"] };
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ text, result }));
    } catch (e) {
      log('voice error', e.message);
      res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: e.message }));
    }
    return;
  }
  const handler = routes[`${req.method} ${path}`];
  if (!handler) { res.writeHead(404).end(); return; }
  try {
    let body = {};
    if (req.method === 'POST') {
      let raw = ''; for await (const c of req) { raw += c; if (raw.length > 10_000) throw new Error('body too large'); }
      body = raw ? JSON.parse(raw) : {};
    }
    const out = await handler(body, new URL(req.url, 'http://x').searchParams);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(out));
  } catch (e) {
    log('error', path, e.message);
    res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: e.okxMsg ?? e.message }));
  }
});

if (okx.hasKey) await okx.syncClock().catch((e) => log('clock sync failed:', e.message));
const held = await refreshWatch();
// first run only: a 2% move alert on each coin you hold (edit or delete them on the phone, Alerts tab)
if (firstRun) { for (const c of held) alerts.add({ kind: 'move', coin: c, direction: 'any', pct: 0.02, window: '15m' }); await refreshWatch(); }
// load the speech model in the background (first run downloads it once)
stt.warmUp().then(() => log(`speech model ready: ${stt.MODEL}`), (e) => log('speech model failed to load:', e.message));
triggers.start();
void pushFx();
void catalog.warm(); // market caps and categories load in the background (cached on disk)
server.listen(PORT, '127.0.0.1', () => log(`server on http://127.0.0.1:${PORT} · mode: ${account.mode}${account.mode === 'rehearsal' ? ' (no demo key in .env: sample portfolio, orders are not sent)' : ' (OKX demo trading)'}`));
process.on('SIGINT', () => { market.close(); server.close(); process.exit(0); });
process.on('unhandledRejection', (e) => log('unhandled', e?.message ?? e));
process.on('uncaughtException', (e) => log('uncaught', e?.message ?? e));
