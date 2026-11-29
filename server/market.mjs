// Live prices: one public WebSocket for every coin we care about (portfolio + alerts), REST as fallback.
// OKX pushes up to ~6 ticks/s per coin; the server keeps the latest and the app is updated at most 1/s.
//
// Where a price comes from (route), per COIN-USDT pair:
//   demo    the demo market has trades on it (last price set): the socket and demo REST, as always
//   live    the demo market lists it but nothing ever traded (CC, SYRUP...: no last price, no candles): the real
//           market's REST, polled, so the price, the 24h move and the chart are real numbers instead of 0 / NaN
//   invert  a fiat balance (BRL, EUR...): there is no BRL-USDT, only USDT-BRL, so its price is 1 / that, from the real market
//   none    no data anywhere (test pairs): no price
import { WS_PUBLIC } from './okx.mjs';

const ROUTES_TTL = 60_000, POLL_MS = 3_000;
const FIAT = new Set(['BRL', 'EUR', 'TRY', 'AUD', 'AED', 'PLN', 'GBP', 'JPY', 'CNY', 'USD', 'ARS', 'MXN', 'IDR', 'SGD', 'HKD', 'ZAR', 'NGN', 'UAH', 'KZT', 'VND', 'THB', 'PHP', 'INR']);

/** The real market's public REST (no demo header). */
export async function livePublic(path, query, fetchFn = globalThis.fetch) {
  const qs = query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null)) : '';
  const r = await fetchFn('https://www.okx.com' + path + qs, { signal: AbortSignal.timeout(10_000) });
  const j = await r.json();
  if (j.code !== '0') throw new Error(`OKX ${j.code}: ${j.msg}`);
  return j.data;
}

/** OKX candle rows (newest first) -> { time (s), open, high, low, close, volume }, oldest first. Inverted: 1/price. */
export function candleRows(rows, invert = false) {
  return rows.map((r) => invert
    ? { time: Math.floor(+r[0] / 1000), open: 1 / +r[1], high: 1 / +r[3], low: 1 / +r[2], close: 1 / +r[4], volume: +r[6] || 0 }
    : { time: Math.floor(+r[0] / 1000), open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] }).reverse();
}

/**
 * Frozen pairs: the demo market has a price for them but nothing traded in 24 h, so the price is stale (often far from
 * the real market: TIA 5.50 on demo, 0.33 for real) and the chart is a flat line. Kept on demo (orders fill there), flagged.
 */
export function quietOf(demoTickers) {
  return new Set(demoTickers.filter((t) => t.instId.endsWith('-USDT') && +t.last > 0 && !(+t.vol24h > 0)).map((t) => t.instId.split('-')[0]));
}

/** Which source each pair uses, from the two ticker lists (demo, live). Pure, for the tests. */
export function routesOf(demoTickers, liveTickers) {
  const demo = new Map(demoTickers.map((t) => [t.instId, t]));
  const live = new Map(liveTickers.filter((t) => +t.last > 0).map((t) => [t.instId, t]));
  const routes = new Map(); // instId -> { src: 'live' | 'none' } | { src: 'live', instId, invert: true }
  for (const [id, t] of demo) {
    if (!id.endsWith('-USDT') || +t.last > 0) continue;
    routes.set(id, live.has(id) ? { src: 'live', instId: id } : { src: 'none' });
  }
  for (const f of FIAT) if (live.has(`USDT-${f}`)) routes.set(`${f}-USDT`, { src: 'live', instId: `USDT-${f}`, invert: true });
  return routes;
}

function tickerOf(d, instId = d.instId, invert = false) {
  const n = (x) => +x || 0, inv = (x) => (+x > 0 ? 1 / +x : 0);
  return invert
    ? { instId, last: inv(d.last), ask: inv(d.bidPx), bid: inv(d.askPx), open24h: inv(d.open24h), sodUtc0: inv(d.sodUtc0) }
    : { instId, last: n(d.last), ask: n(d.askPx), bid: n(d.bidPx), open24h: n(d.open24h), sodUtc0: n(d.sodUtc0) };
}

export class Market {
  constructor(okx, { onTick = () => {}, WebSocketImpl = globalThis.WebSocket, log = () => {}, live = livePublic, now = () => Date.now() } = {}) {
    this.okx = okx; this.onTick = onTick; this.WS = WebSocketImpl; this.log = log; this.live = live; this.now = now;
    this.routes = new Map(); this.quiet = new Set(); this.routesAt = 0; this.routing = null;
    this.polled = new Set(); this.pollTimer = null;
    this.tickers = new Map();   // instId -> { last, ask, bid, open24h, sodUtc0, ts }
    this.rulesCache = new Map();
    this.subscribed = new Set();
    this.ws = null; this.retry = 0; this.closed = false;
  }

  async rules(instId) {
    if (!this.rulesCache.has(instId)) {
      const [i] = await this.okx.public('/api/v5/public/instruments', { instType: 'SPOT', instId }).catch(() => []);
      this.rulesCache.set(instId, i && i.state === 'live' ? { minSz: +i.minSz, lotSz: +i.lotSz, tickSz: +i.tickSz } : null);
    }
    return this.rulesCache.get(instId);
  }

  /** Routes, rebuilt every minute (two calls: both ticker lists). A failed refresh keeps the old ones. */
  async route(instId) {
    if (this.now() - this.routesAt > ROUTES_TTL) {
      this.routing ??= Promise.all([this.okx.public('/api/v5/market/tickers', { instType: 'SPOT' }), this.live('/api/v5/market/tickers', { instType: 'SPOT' })])
        .then(([d, l]) => { this.routes = routesOf(d, l); this.quiet = quietOf(d); this.routesAt = this.now(); })
        .catch((e) => { this.log('price routes unavailable:', e.message); this.routesAt = this.now() - ROUTES_TTL + 10_000; })
        .finally(() => { this.routing = null; });
      if (!this.routesAt || !this.routes.size) await this.routing;
    }
    return this.routes.get(instId) ?? { src: 'demo' };
  }

  /**
   * Orders fill on the demo market: a pair priced from somewhere else, or with nobody on the side we'd take, is refused
   * here, before a preview shows a price the order would never get.
   */
  async assertTradable(instId, side) {
    const coin = instId.split('-')[0];
    if ((await this.route(instId)).src !== 'demo') throw new Error(`${coin} has no trades on the OKX demo market, so it can't be traded here`);
    const t = await this.ticker(instId);
    if (side === 'buy' && !(t.ask > 0)) throw new Error(`Nobody is selling ${coin} on the OKX demo market right now`);
    if (side === 'sell' && !(t.bid > 0)) throw new Error(`Nobody is buying ${coin} on the OKX demo market right now`);
    return t;
  }

  /** Coins whose demo price is frozen (no trade in 24 h). */
  async quietCoins() { await this.route('BTC-USDT'); return [...this.quiet]; }

  /** Latest ticker; REST if the socket has nothing fresh (<10 s). Throws when no market has a price for it. */
  async ticker(instId) {
    const t = this.tickers.get(instId);
    if (t && Date.now() - t.ts < 10_000) return t;
    const r = await this.route(instId);
    if (r.src === 'none') throw new Error(`No price for ${instId.split('-')[0]} on OKX`);
    const [d] = r.src === 'live' ? await this.live('/api/v5/market/ticker', { instId: r.instId }) : await this.okx.public('/api/v5/market/ticker', { instId });
    if (!d) throw new Error(`No price for ${instId.split('-')[0]} on OKX`);
    return this.#store(tickerOf(d, instId, r.invert));
  }

  /** Candles of COIN-USDT from wherever its price comes from. until (ms) = older ones (history endpoint). */
  async candles(coin, bar, limit, until) {
    const instId = `${coin}-USDT`, r = await this.route(instId);
    if (r.src === 'none') return [];
    const p = until ? '/api/v5/market/history-candles' : '/api/v5/market/candles';
    const q = { instId: r.instId ?? instId, bar, limit, after: until || undefined };
    return candleRows(r.src === 'live' ? await this.live(p, q) : await this.okx.public(p, q), r.invert);
  }

  #store(t) {
    if (!(t.last > 0)) return t; // an empty tick (no trade yet) never replaces a price
    t = { ...t, ts: Date.now() };
    this.tickers.set(t.instId, t);
    return t;
  }

  /** Keep the socket subscribed to exactly these instruments. */
  async watch(instIds) {
    const all = new Set(instIds);
    // pairs priced from the real market are polled; the demo socket only follows the rest
    const routes = await Promise.all([...all].map(async (i) => [i, await this.route(i).catch(() => ({ src: 'demo' }))]));
    this.polled = new Set(routes.filter(([, r]) => r.src === 'live').map(([i]) => i));
    this.#poll();
    const want = new Set(routes.filter(([, r]) => r.src === 'demo').map(([i]) => i));
    const add = [...want].filter((i) => !this.subscribed.has(i));
    const drop = [...this.subscribed].filter((i) => !want.has(i));
    this.subscribed = want;
    if (!this.ws) { if (!this.reconnectTimer) this.#connect(); return; } // a reconnect is already on its way
    if (this.ws.readyState !== 1) return; // onopen subscribes to whatever is wanted then
    if (add.length) this.#send('subscribe', add);
    if (drop.length) this.#send('unsubscribe', drop);
  }

  #poll() {
    if (!this.polled.size || this.closed) { clearTimeout(this.pollTimer); this.pollTimer = null; return; }
    if (this.pollTimer) return;
    this.pollTimer = setTimeout(async () => {
      this.pollTimer = null;
      try {
        const live = new Map((await this.live('/api/v5/market/tickers', { instType: 'SPOT' })).map((d) => [d.instId, d]));
        for (const i of this.polled) {
          const r = this.routes.get(i), d = r && live.get(r.instId);
          if (d) { const t = this.#store(tickerOf(d, i, r.invert)); if (t.ts) this.onTick(t); }
        }
      } catch (e) { this.log('price poll:', e.message); }
      this.#poll();
    }, POLL_MS);
  }

  #send(op, ids) { this.ws.send(JSON.stringify({ op, args: ids.map((instId) => ({ channel: 'tickers', instId })) })); }

  #connect() {
    if (this.closed || !this.subscribed.size) return;
    const ws = new this.WS(WS_PUBLIC);
    this.ws = ws;
    let ping;
    ws.onopen = () => {
      this.retry = 0;
      this.#send('subscribe', [...this.subscribed]);
      ping = setInterval(() => ws.readyState === 1 && ws.send('ping'), 20_000); // OKX drops idle sockets after 30 s
    };
    ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      const m = JSON.parse(e.data);
      if (m.event === 'error') this.log('ws error', m.msg);
      for (const d of m.data ?? []) { const t = this.#store(tickerOf(d)); if (t.ts) this.onTick(t); }
    };
    ws.onclose = () => {
      clearInterval(ping);
      if (this.ws !== ws) return; // an old socket: the current one has its own close
      this.ws = null;
      if (this.closed) return;
      const wait = Math.min(30_000, 1000 * 2 ** this.retry++);
      this.log(`price socket closed, reconnecting in ${wait} ms`);
      this.reconnectTimer = setTimeout(() => { this.reconnectTimer = null; this.#connect(); }, wait);
    };
    ws.onerror = () => {}; // onclose follows
  }

  close() { this.closed = true; clearTimeout(this.pollTimer); clearTimeout(this.reconnectTimer); this.ws?.close(); }
}
