// One account's world: its OKX key (or rehearsal), portfolio, orders, alerts, auto-buys, trades, settings, watchlist,
// voice follow-ups and its open apps (SSE). The server keeps one per account (server.mjs); what every account shares
// (prices socket, coin list, catalog, currency rates, speech model) comes in `shared`.
import fs from 'node:fs';
import path from 'node:path';
import { Okx, OkxError } from './okx.mjs';
import { Account } from './account.mjs';
import { Orders, fmtUsd } from './orders.mjs';
import { Alerts } from './alerts.mjs';
import { Triggers } from './triggers.mjs';
import { Swap } from './swap.mjs';
import { History } from './history.mjs';
import { parseIntent, askLine, helpLines, answerOnly } from './intent.mjs';
import { fetchAnnouncements, relevant } from './announcements.mjs';
import { news, newsFor, sentiment } from './news.mjs';
import { CURRENCIES } from './fx.mjs';
import * as stt from './stt.mjs';

export const LANGS_UI = ['en', 'pt', 'es', 'zh', 'fr', 'it', 'de', 'tr', 'ru', 'vi', 'id'];
/** Spoken languages the grammar has its own words for; the others are translated to English by Whisper first. */
export const GRAMMAR_LANGS = ['en', 'pt', 'es', 'fr', 'it', 'de'];
/** Answers ("how much?") are written in en/pt/es on the server; any other interface language translates them on screen. */
const SAY_LANGS = ['en', 'pt', 'es'];
const FOLLOW_UP_MS = 60_000;
const QUESTIONS = new Set(['coin', 'amount', 'price', 'autobuy_pct', 'swap_to']);
const MAX_APPS = 5; // open apps (SSE) per account

/** "bitcoin at 70" said meaning 70 thousand: a level 100x+ below the price that fits once x1000 is taken as thousands. */
function fixScale(price, last) {
  if (!(last > 0) || price >= last / 100) return price;
  const k = price * 1000;
  return k >= last * 0.2 && k <= last * 5 ? k : price;
}

/**
 * uid, dir: the account and its folder. creds: its OKX key or null (rehearsal: sample portfolio, nothing sent).
 * shared: { market, catalog, allCoins, coinsForSpeech, mustBeTraded, candlesOf, fx, publicOkx, rewatch }
 */
export async function createSpace({ uid, dir, creds, shared, log: baseLog }) {
  const log = (...a) => baseLog(`[${uid.slice(0, 6)}]`, ...a);
  const { market, catalog, allCoins, coinsForSpeech, mustBeTraded } = shared;
  fs.mkdirSync(dir, { recursive: true });
  const okx = new Okx(creds);
  if (okx.hasKey) await okx.syncClock().catch((e) => log('clock sync failed:', e.message));
  const timers = [];

  // ---------- open apps
  const clients = new Set();
  let history = null; // set below; a trade made here makes the next history read go to OKX again
  const send = (type, data) => { if (type === 'order') history?.invalidate(); const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(msg); };
  const lastSent = new Map();

  // ---------- settings: interface language, the language spoken to the glasses, display currency
  const SETTINGS_FILE = path.join(dir, 'settings.json');
  // the voice follows the app's language until the person picks another (not this server's STT_LANG)
  const DEFAULT_SETTINGS = { lang: 'en', voice: 'app', currency: 'USD', maxOrderUsd: null };
  let settings = (() => { try { return { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; } catch { return { ...DEFAULT_SETTINGS }; } })();
  const uiLang = () => (SAY_LANGS.includes(settings.lang) ? settings.lang : 'en');
  const voiceLang = () => (settings.voice === 'app' ? settings.lang : settings.voice);
  let fxNow = { code: 'USD', rate: 1 };
  async function pushFx() {
    const code = settings.currency ?? 'USD';
    try { fxNow = { code, rate: await shared.fx.rate(code), at: Date.now() }; } catch (e) { log('fx', code, e.message); return; }
    send('fx', fxNow);
  }
  timers.push(setInterval(() => void pushFx(), 60_000));
  function saveSettings(next) {
    const s = { ...settings };
    if (next.lang !== undefined) { if (!LANGS_UI.includes(next.lang)) throw new Error('Unknown language'); s.lang = next.lang; }
    if (next.voice !== undefined) { if (next.voice !== 'app' && !LANGS_UI.includes(next.voice)) throw new Error('Unknown voice language'); s.voice = next.voice; }
    if (next.currency !== undefined) { if (!CURRENCIES.includes(next.currency)) throw new Error('Unknown currency'); s.currency = next.currency; }
    if (next.maxOrderUsd !== undefined) {
      // limit per trade (buy, sell, swap, auto-buy) in US$; empty or 0: no limit
      const v = next.maxOrderUsd === null || next.maxOrderUsd === '' ? 0 : Number(next.maxOrderUsd);
      if (!Number.isFinite(v) || v < 0 || v > 1e9) throw new Error('Type a limit in dollars, or leave it empty');
      if (v > 0 && v < 1) throw new Error('The limit is at least $1');
      s.maxOrderUsd = v > 0 ? Math.round(v * 100) / 100 : null;
    }
    settings = s;
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 1));
    send('settings', settings);
    void pushFx();
    return settings;
  }

  // ---------- account, orders
  const account = new Account(okx, market);
  history = new History({ okx, account });

  async function placeOrder(body) {
    if (account.mode === 'rehearsal') { const r = account.rehearse(body); send('order', r); return r; }
    let r;
    try { [r] = await okx.post('/api/v5/trade/order', body); }
    catch (e) {
      // OKX said no (an OKX error code): nothing was placed. Anything else (timeout, dropped connection, a 5xx page) is
      // "no answer", and no answer is not "not sent": look the order up by our id before reporting anything.
      if (e instanceof OkxError) throw e;
      let found, looked = true;
      try { [found] = await okx.get('/api/v5/trade/order', { instId: body.instId, clOrdId: body.clOrdId }); }
      catch (e2) { looked = e2 instanceof OkxError && e2.code === '51603'; } // 51603: order does not exist
      if (!found && looked) throw new Error('OKX did not answer and has no such order. Nothing was bought or sold');
      if (!found) throw new Error('OKX did not answer, so it is not known if the order went through. Check Activity before trying again');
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
  const limit = () => settings.maxOrderUsd ?? null; // Settings > Limit per trade
  const orders = new Orders({ market, account, place: placeOrder, limit });
  // Without an OKX key the portfolio is a sample to look at: prices, charts, alerts and the watchlist work, nothing
  // that buys, sells or trades does (the app says why and where to connect).
  const SAMPLE_ONLY = 'Connect your OKX account to trade. What you see is a sample (Settings > Account)';
  const needsOkx = () => { if (account.mode === 'rehearsal') throw Object.assign(new Error(SAMPLE_ONLY), { status: 403 }); };
  const swap = new Swap({ okx, account, market, place: placeOrder, maxUsd: limit, convert: process.env.OKX_CONVERT === '1', log });
  async function swapPreview(spec) {
    const { summary, run } = await swap.preview(spec);
    return { kind: 'preview', ...orders.previewAction(summary, async () => {
      const r = await run();
      log('trade', JSON.stringify(r));
      send('order', { coin: r.to });
      return r;
    }) };
  }

  // ---------- alerts (local engine) and auto-buys (OKX trigger orders; the local engine in rehearsal)
  // the same alert as a Telegram message (server.mjs: shared.notify), so it reaches the glasses with the app closed
  const pxTxt = (n) => fmtUsd(n, n < 1 ? 6 : 2);
  const notify = (text) => void shared.notify?.(uid, text);
  const alertMessage = (a) => a.kind === 'price'
    ? `🔔 ${a.coin} ${a.direction === 'above' ? 'rose above' : 'fell below'} ${pxTxt(a.level)}\nNow ${pxTxt(a.px)}`
    : `🔔 ${a.coin} ${a.change > 0 ? '+' : ''}${(a.change * 100).toFixed(1)}% in ${a.window}\nNow ${pxTxt(a.px)}`;
  const ALERTS_FILE = path.join(dir, 'alerts.json');
  const alerts = new Alerts({
    maxUsd: limit,
    emit: (a) => {
      log('alert', a.text);
      if (a.kind === 'buy' && account.mode !== 'rehearsal') { alerts.update(a.rule, { active: false }); return; } // a rehearsal rule: OKX triggers rule now
      if (a.kind === 'buy') void autoBuy(a);
      else { send('alert', a); notify(alertMessage(a)); }
      send('alerts', null);
    },
    save: (rules) => fs.writeFileSync(ALERTS_FILE, JSON.stringify(rules, null, 1)),
  });
  const firstRun = !fs.existsSync(ALERTS_FILE);
  try { alerts.load(JSON.parse(fs.readFileSync(ALERTS_FILE, 'utf8'))); } catch { /* first run */ }

  /** Rehearsal auto-buy: the price crossed the level, buy through the same checks as any order. */
  async function autoBuy(a) {
    try {
      const p = await orders.preview({ action: 'buy', coin: a.coin, usd: a.usd });
      const out = await orders.confirm(p.id);
      const result = { usd: out.usd ?? a.usd, qty: out.qty, avgPx: out.avgPx, ordId: out.ordId };
      alerts.finish(a.rule, { ok: true, result });
      send('alert', { ...a, ok: true, ...result, text: `Auto-buy: bought $${result.usd.toFixed(2)} of ${a.coin} at ${result.avgPx}` });
      notify(`✅ Auto-buy ${a.coin} done\nBought ${fmtUsd(result.usd)} at ${pxTxt(result.avgPx)}`);
    } catch (e) {
      const error = e.okxMsg ?? e.message;
      alerts.finish(a.rule, { ok: false, error });
      send('alert', { ...a, ok: false, error, text: `Auto-buy ${a.coin} failed: ${error}` });
      notify(`⚠️ Auto-buy ${a.coin} not done\n${error}`);
    }
    send('alerts', null);
  }
  const triggers = new Triggers({
    okx, account, market, alerts, maxUsd: limit, log,
    onChange: () => send('alerts', null),
    onFired: (i) => {
      const ok = i.status === 'done';
      const usd = i.fill?.usd ?? i.usd ?? 0;
      log('auto-buy on OKX', ok ? 'filled' : 'failed', i.id);
      send('alert', { kind: 'buy', coin: i.coin, ok, usd, avgPx: i.fill?.avgPx ?? i.price, error: i.error,
        text: ok ? `Auto-buy: bought $${usd.toFixed(2)} of ${i.coin}` : `Auto-buy ${i.coin} failed: ${i.error}` });
      send('order', { coin: i.coin });
      send('alerts', null);
      notify(ok ? `✅ Auto-buy ${i.coin} done\nBought ${fmtUsd(usd)}${i.fill?.avgPx ? ` at ${pxTxt(i.fill.avgPx)}` : ''}` : `⚠️ Auto-buy ${i.coin} not done\n${i.error}`);
    },
  });

  // ---------- what the prices socket should follow for this account: everything held + everything with an alert
  let wants = new Set();
  async function refreshWatch() {
    const h = await account.holdings().catch(() => ({}));
    // what has a COIN-USDT pair, plus a fiat balance (the demo account starts with BRL), priced from USDT-BRL by Market
    const traded = new Set((await allCoins().catch(() => [])).map((c) => c.coin));
    const priced = await Promise.all(Object.keys(h).map(async (c) => [c, (await market.route(`${c}-USDT`).catch(() => null))?.invert]));
    const fiat = new Set(priced.filter(([, inv]) => inv).map(([c]) => c));
    const coins = Object.keys(h).filter((c) => !['USDT', 'USDC'].includes(c) && h[c] > 0 && (!traded.size || traded.has(c) || fiat.has(c)));
    wants = new Set([...coins.map((c) => `${c}-USDT`), ...alerts.instIds()]);
    shared.rewatch();
    return coins;
  }

  // ---------- watchlist
  const WATCH_FILE = path.join(dir, 'watchlist.json');
  let watchlist = (() => { try { return JSON.parse(fs.readFileSync(WATCH_FILE, 'utf8')); } catch { return ['BTC', 'ETH', 'SOL']; } })();
  const saveWatchlist = () => fs.writeFileSync(WATCH_FILE, JSON.stringify(watchlist));
  async function watchlistRows() {
    const by = new Map((await allCoins()).map((c) => [c.coin, c]));
    return watchlist.map((c) => by.get(c)).filter(Boolean);
  }

  // ---------- voice and typed commands: the grammar turns words into an intent, this runs it
  const lastOf = async (coin) => (await market.ticker(`${coin}-USDT`)).last;
  // A question asked back ("how much?", "which coin?") waits for its answer: what comes next, if it is not a command of
  // its own, is read together with the question's phrase. Everything still goes through the grammar and the tap.
  let waiting = null;
  async function understand(text, ctx) {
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

  const ruleLine = (r) => {
    const p = (n) => fmtUsd(n, n < 1 ? 6 : 2);
    const off = r.active === false ? '  (off)' : '';
    if (r.kind === 'price') return `${r.coin} ${r.direction === 'above' ? 'rises to' : 'falls to'} ${p(r.price)}${off}`;
    return `${r.coin} ${{ up: 'rises', down: 'falls', any: 'moves' }[r.direction]} ${+(r.pct * 100).toFixed(2)}% in ${r.window}${off}`;
  };

  async function command(text, ctx = {}) {
    const intent = await understand(text, ctx);
    log('command', JSON.stringify(text), '->', JSON.stringify(intent));
    const coin = intent.coin;
    switch (intent.action) {
      case 'buy': case 'sell': {
        needsOkx();
        if (coin) await mustBeTraded(coin);
        // "compra 0,1 bitcoin": buying is in dollars on OKX, so the amount of coin becomes dollars at the ask
        const i = intent.action === 'buy' && intent.qty ? { ...intent, usd: Math.round(intent.qty * (await market.ticker(`${coin}-USDT`)).ask * 100) / 100, qty: undefined } : intent;
        return { kind: 'preview', intent: i, ...(await orders.preview(i)) };
      }
      case 'swap': needsOkx(); return { intent, ...(await swapPreview(intent)) };
      case 'autobuy': {
        needsOkx();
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
        // "if bitcoin goes up 2000" read as a level: already on the other side, it would never fire. Said, not saved
        if ((direction === 'above' && price <= last) || (direction === 'below' && price >= last))
          return { kind: 'info', lines: [`${coin} is already ${direction} ${fmtUsd(price, price < 1 ? 6 : 2)} (now ${pxTxt(last)}). Say the price to be told at`] };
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
      case 'perf': return perfAnswer(intent);
      case 'pnl': return pnlAnswer(intent.days);
      case 'movers': return moversAnswer(intent.order);
      case 'news': return newsAnswer(intent.coin);
      case 'sentiment': return sentimentAnswer(intent.coin);
      case 'holding': return holdingAnswer(intent.coin);
      default: return { kind: 'ask', lines: [askLine(intent, uiLang())], waiting: Boolean(waiting) };
    }
  }

  // ---------- questions by voice: numbers from OKX, said plainly, never advice
  const CASH = new Set(['USDT', 'USDC', 'BRL', 'EUR', 'USD', 'TRY', 'AUD', 'AED', 'PLN', 'GBP', 'JPY', 'CNY']);
  const pctTxt = (r) => `${r >= 0 ? '+' : '-'}${Math.abs(r * 100).toFixed(2)}%`;
  const usdTxt = (n) => `${n < 0 ? '-' : ''}${fmtUsd(Math.abs(n), Math.abs(n) < 1 ? 4 : 2)}`;
  /** The price `days` ago: hourly candles up to 10 days, daily after. null when OKX has no candles for it. */
  async function priceAgo(coin, days) {
    const hourly = days <= 10;
    const c = await shared.candlesOf(coin, hourly ? '1H' : '1D', hourly ? days * 24 + 1 : Math.min(300, days + 1)).catch(() => []);
    return c[0]?.open ?? null;
  }
  const nowPx = async (coin) => (await market.ticker(`${coin}-USDT`).catch(() => null))?.last ?? null;
  async function heldCoins() {
    const p = await account.portfolio();
    return { p, rows: p.rows.filter((r) => !CASH.has(r.ccy) && r.qty > 0) };
  }

  async function perfAnswer({ order, days }) {
    const { rows } = await heldCoins();
    if (!rows.length) return { kind: 'info', lines: ['You hold no coins yet'] };
    const ranked = (await Promise.all(rows.map(async (r) => {
      const [then, now] = await Promise.all([priceAgo(r.ccy, days), nowPx(r.ccy)]);
      return then && now ? { coin: r.ccy, chg: now / then - 1 } : null;
    }))).filter(Boolean).sort((a, b) => b.chg - a.chg);
    if (!ranked.length) return { kind: 'info', lines: ['No price history for your coins now'] };
    const pick = order === 'best' ? ranked.slice(0, 3) : order === 'worst' ? ranked.slice(-3).reverse() : ranked.slice(0, 8);
    const span = days === 1 ? 'last 24 hours' : `last ${days} days`;
    const title = order === 'best' ? `Your best coins, ${span}` : order === 'worst' ? `Your worst coins, ${span}` : `Your coins, ${span}`;
    return { kind: 'list', title, lines: pick.map((x) => `${x.coin}   ${pctTxt(x.chg)}`) };
  }

  /** The portfolio now against the same holdings priced `days` ago (trades in between are not counted: said so). */
  async function pnlAnswer(days) {
    const { p } = await heldCoins();
    let then = 0, now = 0;
    for (const r of p.rows) {
      if (CASH.has(r.ccy)) { then += r.usd; now += r.usd; continue; }
      const [a, b] = await Promise.all([priceAgo(r.ccy, days), nowPx(r.ccy)]);
      const px = b ?? r.usd / (r.qty || 1);
      now += r.qty * px; then += r.qty * (a ?? px);
    }
    if (!(then > 0)) return { kind: 'info', lines: ['Your portfolio is empty'] };
    return { kind: 'list', title: `Your portfolio, ${days === 1 ? 'last 24 hours' : `last ${days} days`}`, lines: [
      `Now ${usdTxt(now)}`, `${days === 1 ? '24 hours' : `${days} days`} ago ${usdTxt(then)}`, `Change ${usdTxt(now - then)} (${pctTxt(now / then - 1)})`, 'With what you hold today',
    ] };
  }

  /** The real market's biggest 24h moves among its 100 most traded coins (thin coins swing on nothing). */
  async function moversAnswer(order) {
    const top = (await shared.liveCoins()).slice(0, 100).sort((a, b) => b.chg24h - a.chg24h);
    const line = (c) => `${c.coin}   ${pctTxt(c.chg24h)}`;
    if (order === 'best') return { kind: 'list', title: 'Biggest gainers, 24h', lines: top.slice(0, 5).map(line) };
    if (order === 'worst') return { kind: 'list', title: 'Biggest losers, 24h', lines: top.slice(-5).reverse().map(line) };
    return { kind: 'list', title: 'Biggest moves, 24h', lines: [...top.slice(0, 3), ...top.slice(-3).reverse()].map(line) };
  }

  async function newsAnswer(coin) {
    const held = (await heldCoins()).rows.map((r) => r.ccy);
    const items = okx.hasKey
      ? (coin ? await news(okx, { coin, limit: 6 }) : await newsFor(okx, [...new Set([...held, ...watchlist])]))
      : relevant(await fetchAnnouncements(shared.publicOkx, 3), coin ? [coin] : [...new Set([...held, ...watchlist])]).map((a) => ({ title: a.title, coins: [] }));
    if (!items.length) return { kind: 'info', lines: [coin ? `No recent news on ${coin}` : 'No recent news on your coins'] };
    const mark = (n) => (n.coins ?? []).slice(0, 2).map((c) => `${c.ccy}${c.sentiment === 'bullish' ? ' ▲' : c.sentiment === 'bearish' ? ' ▼' : ''}`).join(' ');
    return { kind: 'list', title: coin ? `News on ${coin}` : 'News on your coins',
      lines: items.slice(0, 3).map((n) => { const l = `${mark(n)}  ${n.title}`.trim(); return l.length > 90 ? l.slice(0, 89) + '...' : l; }) };
  }

  async function sentimentAnswer(coin) {
    if (!okx.hasKey) return { kind: 'info', lines: ['Connect your OKX account to see OKX sentiment'] };
    const st = await sentiment(okx, coin).catch(() => null);
    if (!st) return { kind: 'info', lines: [`OKX has no sentiment on ${coin} now`] };
    return { kind: 'list', title: `OKX sentiment on ${coin}`, lines: [
      `Mostly ${st.label}`, `${Math.round(st.bullish * 100)}% bullish, ${Math.round(st.bearish * 100)}% bearish`, `${st.mentions} mentions`,
    ] };
  }

  async function holdingAnswer(coin) {
    const r = (await account.portfolio()).rows.find((x) => x.ccy === coin);
    if (!r || !(r.qty > 0)) return { kind: 'info', lines: [`You don't hold ${coin} yet.`] };
    const qty = Number(r.qty.toPrecision(6));
    return { kind: 'info', lines: [`You hold ${qty} ${coin}  ·  ${usdTxt(r.usd)}  ·  P&L ${usdTxt(r.upl ?? 0)}`] };
  }

  // ---------- this account's routes (server.mjs adds the shared ones and the sign-in)
  const routes = {
    'GET /api/status': async () => ({ mode: account.mode, alerts: alerts.list().length }),
    'GET /api/settings': async () => settings,
    'GET /api/fx': async () => fxNow,
    // "what can I say": examples in the language spoken to the glasses (English when speech is translated)
    'GET /api/help': async () => helpLines(GRAMMAR_LANGS.includes(voiceLang()) ? voiceLang() : 'en', uiLang()),
    'GET /api/swap/estimate': async (_, q) => swap.estimate({ from: q.get('from'), to: q.get('to'), qty: +q.get('qty') || undefined, fraction: +q.get('fraction') || undefined }),
    'POST /api/swap/preview': async (b) => { needsOkx(); return swapPreview(b); },
    'POST /api/settings': async (b) => saveSettings(b),
    'GET /api/portfolio': () => account.portfolio(),
    'POST /api/command': (b) => command(String(b.text ?? ''), { coin: b.coin }),
    'POST /api/order/confirm': async (b) => { needsOkx(); return orders.confirm(String(b.id)); },
    'POST /api/order/cancel': (b) => ({ cancelled: orders.cancel(String(b.id)) }),
    'GET /api/alerts': async () => alerts.list(),
    'GET /api/market': () => watchlistRows(), // kept for older app builds
    'GET /api/watchlist': () => watchlistRows(),
    'POST /api/watchlist': async (b) => {
      const coin = String(b.coin ?? '').toUpperCase();
      await mustBeTraded(coin);
      watchlist = b.on ? [...new Set([...watchlist, coin])] : watchlist.filter((c) => c !== coin);
      saveWatchlist();
      send('watchlist', watchlist);
      return watchlistRows();
    },
    'GET /api/coins': async (_, q) => {
      // ?cat= top | <category id> | all (default): sorted by market cap. ?q= searches every coin, by ticker and name.
      const term = String(q.get('q') ?? '').toUpperCase().trim();
      const cat = term ? 'all' : String(q.get('cat') ?? 'all');
      const fav = new Set(watchlist);
      const coins = await allCoins();
      const sorted = await catalog.section(coins, cat).catch((e) => { if (cat !== 'all') throw e; return coins; });
      let rows = sorted.filter((c) => !term || c.coin.includes(term));
      if (term) {
        const names = (await coinsForSpeech()).names, low = term.toLowerCase();
        const byName = new Set([...names].filter(([n]) => low.length >= 3 && n.includes(low)).map(([, sym]) => sym));
        const rank = (c) => (c.coin === term ? 0 : c.coin.startsWith(term) ? 1 : byName.has(c.coin) ? 2 : 3);
        rows = sorted.filter((c) => c.coin.includes(term) || byName.has(c.coin)).sort((a, b) => rank(a) - rank(b));
      }
      const offset = Math.max(0, Number(q.get('offset')) || 0), limit = Math.min(500, Number(q.get('limit')) || 500);
      return { total: rows.length, rows: rows.slice(offset, offset + limit).map((c) => ({ ...c, fav: fav.has(c.coin) })) };
    },
    // what was bought, sold and traded (OKX keeps 3 months), newest first; ?after=<cursor of the last row> for more
    'GET /api/history': async (_, q) => history.list({ after: q.get('after') || undefined, limit: q.get('limit') }),
    'GET /api/fills': async (_, q) => {
      // your executions on this coin, for markers on the chart
      const coin = String(q.get('coin') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (account.mode === 'rehearsal') return account.fills.filter((f) => f.coin === coin);
      const rows = await okx.get('/api/v5/trade/orders-history', { instType: 'SPOT', instId: `${coin}-USDT`, state: 'filled', limit: 50 }).catch(() => []);
      return rows.map((o) => ({ time: Math.floor(+o.fillTime / 1000), side: o.side, px: +o.avgPx, qty: +o.accFillSz, coin }));
    },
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
    'POST /api/alerts/remove': async (b) => {
      const ok = alerts.remove(String(b.id));
      await refreshWatch();
      send('alerts', null);
      return { removed: ok };
    },
    'GET /api/triggers': async () => ({ native: triggers.native, items: await triggers.list() }),
    // auto-buys: a preview first (shown on the lens and the phone), created only on the tap, like an order
    'POST /api/triggers/preview': async (b) => {
      needsOkx();
      const spec = await triggers.validate(b, b.replace ? String(b.replace) : null);
      const last = await lastOf(spec.coin);
      const summary = { side: 'buy', coin: spec.coin, usd: spec.usd, qty: spec.usd / spec.price, price: spec.price, fee: 0, byUsd: true, trigger: spec.price, direction: spec.price < last ? 'below' : 'above' };
      return { kind: 'preview', ...orders.previewAction(summary, async () => {
        const r = b.replace ? await triggers.edit(String(b.replace), { ...spec, coin0: b.coin0 }) : await triggers.create(spec);
        return { autobuy: true, ...r, coin: spec.coin, usd: spec.usd, price: spec.price };
      }) };
    },
    'POST /api/triggers/cancel': (b) => triggers.cancel(String(b.id), String(b.coin ?? '')),
    // ?scope=mine (default: what you hold + your watchlist) | all. OKX news with a key; public announcements without.
    'GET /api/news': async (_, q) => {
      const held = await refreshWatch();
      const mine = [...new Set([...held, ...watchlist])];
      if (!okx.hasKey) {
        const ann = await fetchAnnouncements(shared.publicOkx, 3);
        return (q.get('scope') === 'all' ? ann.slice(0, 20).map((a) => ({ ...a, coins: [] })) : relevant(ann, mine).slice(0, 10))
          .map((a) => ({ id: a.url ?? a.title, time: Number(a.pTime) || 0, title: a.title, summary: '', url: /^https?:\/\//.test(a.url ?? '') ? a.url : '', importance: 'normal',
            coins: (a.coins ?? []).map((c) => ({ ccy: c, sentiment: 'neutral' })), source: 'okx-announcements' }));
      }
      return q.get('scope') === 'all' ? news(okx, { limit: 25 }) : newsFor(okx, mine);
    },
    'GET /api/sentiment': async (_, q) => (okx.hasKey ? sentiment(okx, q.get('coin')) : null),
  };

  /** Raw PCM 16 kHz s16le mono from the glasses (or phone) microphone -> text -> the same command path as typing. */
  async function voice(pcm, coinOnScreen) {
    const t0 = Date.now();
    const spoken = voiceLang();
    const { text, level } = await stt.transcribe(pcm, { lang: spoken, task: GRAMMAR_LANGS.includes(spoken) ? 'transcribe' : 'translate' });
    log('voice', `${(pcm.length / 32000).toFixed(1)}s audio, ${Date.now() - t0} ms, level ${JSON.stringify(level)} ->`, JSON.stringify(text));
    const result = text ? await command(text, { coin: coinOnScreen }).catch((e) => ({ kind: 'error', error: e.okxMsg ?? e.message })) : { kind: 'ask', lines: ["Didn't hear anything"] };
    return { text, result };
  }

  /** An app opens the live link (SSE). False when this account already has too many open. */
  function attach(req, res) {
    if (clients.size >= MAX_APPS) return false;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`event: hello\ndata: ${JSON.stringify({ mode: account.mode, settings, fx: fxNow })}\n\n`);
    clients.add(res);
    // a real event (not an SSE comment) so the app can tell a live link from a dead one
    const keep = setInterval(() => res.write('event: ping\ndata: {}\n\n'), 5_000);
    req.on('close', () => { clearInterval(keep); clients.delete(res); });
    return true;
  }

  /** A price from the shared socket: this account's alerts, and its apps (at most once a second per coin). */
  function onTick(t) {
    alerts.tick(t.instId, t.last);
    if (!clients.size || !wants.has(t.instId) && !watchlist.includes(t.instId.split('-')[0])) return;
    const now = Date.now();
    if (now - (lastSent.get(t.instId) ?? 0) >= 1000) { lastSent.set(t.instId, now); send('tick', { instId: t.instId, last: t.last, open24h: t.open24h }); }
  }

  const held = await refreshWatch();
  // first run only: a 2% move alert on each coin held (edit or delete them on the phone, Alerts tab)
  if (firstRun) { for (const c of held) alerts.add({ kind: 'move', coin: c, direction: 'any', pct: 0.02, window: '15m' }); await refreshWatch(); }
  triggers.start();
  void pushFx();

  return {
    uid, mode: account.mode, routes, voice, attach, onTick, send,
    wants: () => wants,
    /** The OKX key changed (or was removed): tell the open apps to load again, then stop this one's timers. */
    dispose(reason = 'account') {
      send('reload', { reason });
      for (const c of clients) c.end();
      clients.clear();
      for (const t of timers) clearInterval(t);
      triggers.stop();
      orders.dispose();
    },
  };
}
