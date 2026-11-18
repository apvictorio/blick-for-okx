// Live prices: one public WebSocket for every coin we care about (portfolio + alerts), REST as fallback.
// OKX pushes up to ~6 ticks/s per coin; the server keeps the latest and the app is updated at most 1/s.
import { WS_PUBLIC } from './okx.mjs';

export class Market {
  constructor(okx, { onTick = () => {}, WebSocketImpl = globalThis.WebSocket, log = () => {} } = {}) {
    this.okx = okx; this.onTick = onTick; this.WS = WebSocketImpl; this.log = log;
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

  /** Latest ticker; REST if the socket has nothing fresh (<10 s). */
  async ticker(instId) {
    const t = this.tickers.get(instId);
    if (t && Date.now() - t.ts < 10_000) return t;
    const [d] = await this.okx.public('/api/v5/market/ticker', { instId });
    return this.#store(d);
  }

  #store(d) {
    const t = { instId: d.instId, last: +d.last, ask: +d.askPx, bid: +d.bidPx, open24h: +d.open24h, sodUtc0: +d.sodUtc0, ts: Date.now() };
    this.tickers.set(d.instId, t);
    return t;
  }

  /** Keep the socket subscribed to exactly these instruments. */
  watch(instIds) {
    const want = new Set(instIds);
    const add = [...want].filter((i) => !this.subscribed.has(i));
    const drop = [...this.subscribed].filter((i) => !want.has(i));
    this.subscribed = want;
    if (!this.ws) return this.#connect();
    if (this.ws.readyState !== 1) return;
    if (add.length) this.#send('subscribe', add);
    if (drop.length) this.#send('unsubscribe', drop);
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
      for (const d of m.data ?? []) this.onTick(this.#store(d));
    };
    ws.onclose = () => {
      clearInterval(ping);
      this.ws = null;
      if (this.closed) return;
      const wait = Math.min(30_000, 1000 * 2 ** this.retry++);
      this.log(`price socket closed, reconnecting in ${wait} ms`);
      setTimeout(() => this.#connect(), wait);
    };
    ws.onerror = () => {}; // onclose follows
  }

  close() { this.closed = true; this.ws?.close(); }
}
