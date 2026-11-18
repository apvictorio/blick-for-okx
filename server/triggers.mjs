// Auto-buy = an OKX trigger order: "when BTC reaches 60,000, buy $100 at market".
// It lives on OKX (POST /api/v5/trade/order-algo, ordType=trigger), so it runs with this app, the phone and the
// glasses off, shows in the OKX app, and trigger orders made in the OKX app show here too. This app only lists
// them, creates, edits (cancel + place) and cancels them, and tells the lens when one filled.
//
// Rehearsal mode (no key): the same thing simulated by the local alert engine (kind 'buy'), nothing sent.
import crypto from 'node:crypto';

const POLL_MS = 20_000;
const STATE = { live: 'waiting', pause: 'waiting', partially_effective: 'waiting', effective: 'done', order_failed: 'failed', canceled: 'canceled' };

export class Triggers {
  /**
   * okx: Okx client; account: { mode, holdings() }; market: { ticker(instId), rules(instId) }
   * alerts: the local engine (rehearsal only); onFired(item): an auto-buy filled or failed (both modes)
   */
  constructor({ okx, account, market, alerts, maxUsd = 1_000, log = () => {}, onFired = () => {}, onChange = () => {} }) {
    Object.assign(this, { okx, account, market, alerts, maxUsd, log, onFired, onChange });
    this.known = new Map();  // algoId -> item, pending ones, to notice when they fire
    this.fills = new Map();  // ordId -> { qty, avgPx, usd }
  }

  get native() { return this.account.mode !== 'rehearsal'; }

  /** Checks a spec the way an order is checked, before anything reaches OKX. */
  async validate(spec) {
    const coin = String(spec.coin ?? '').toUpperCase();
    const usd = Number(spec.usd), price = Number(spec.price);
    if (!/^[A-Z0-9]{2,12}$/.test(coin)) throw new Error('Pick a coin');
    if (!(usd >= 1)) throw new Error('Type how many dollars to buy');
    if (usd > this.maxUsd) throw new Error(`Auto-buys are capped at $${this.maxUsd.toLocaleString('en-US')}`);
    if (!(price > 0)) throw new Error('Type a price');
    const rules = await this.market.rules(`${coin}-USDT`);
    if (!rules) throw new Error(`${coin} is not tradable here`);
    if (usd / price < rules.minSz) throw new Error(`Below the minimum (${rules.minSz} ${coin})`);
    const cash = (await this.account.holdings()).USDT ?? 0;
    if (usd > cash) throw new Error(`Not enough USDT ($${cash.toFixed(2)})`);
    return { coin, usd, price };
  }

  async create(spec) {
    const { coin, usd, price } = await this.validate(spec);
    if (!this.native) {
      const now = (await this.market.ticker(`${coin}-USDT`)).last;
      const r = this.alerts.add({ kind: 'buy', coin, usd, price, direction: price < now ? 'below' : 'above' });
      this.onChange();
      return { id: r.id };
    }
    const body = {
      instId: `${coin}-USDT`, tdMode: 'cash', side: 'buy', ordType: 'trigger',
      sz: String(usd), tgtCcy: 'quote_ccy',          // $ amount, like the voice orders
      triggerPx: String(price), triggerPxType: 'last', orderPx: '-1', // -1 = market when it triggers
      algoClOrdId: 'g2' + crypto.randomBytes(8).toString('hex'),
    };
    const [r] = await this.okx.post('/api/v5/trade/order-algo', body);
    this.log('auto-buy placed on OKX', r.algoId, JSON.stringify(body));
    await this.poll();
    this.onChange();
    return { id: r.algoId };
  }

  /** OKX has no amend for a trigger price on spot we can rely on: cancel, then place the new one. */
  async edit(id, spec) {
    await this.validate(spec);
    await this.cancel(id, spec.coin0 ?? spec.coin);
    return this.create(spec);
  }

  async cancel(id, coin) {
    if (!this.native) { this.alerts.remove(id); this.onChange(); return { ok: true }; }
    await this.okx.post('/api/v5/trade/cancel-algos', [{ algoId: String(id), instId: `${String(coin).toUpperCase()}-USDT` }]);
    this.known.delete(id);
    this.onChange();
    return { ok: true };
  }

  /** Waiting first, then the latest done / failed. Same shape in both modes. */
  async list() {
    if (!this.native) {
      return this.alerts.list().filter((r) => r.kind === 'buy').map((r) => ({
        id: r.id, coin: r.coin, side: 'buy', usd: r.usd, price: r.price, mine: true, native: false,
        status: r.status, created: r.created, firedAt: r.firedAt, fill: r.result, error: r.error,
      }));
    }
    const q = { instType: 'SPOT', ordType: 'trigger', limit: 50 };
    const [pending, done, failed] = await Promise.all([
      this.okx.get('/api/v5/trade/orders-algo-pending', q),
      this.okx.get('/api/v5/trade/orders-algo-history', { ...q, state: 'effective', limit: 10 }),
      this.okx.get('/api/v5/trade/orders-algo-history', { ...q, state: 'order_failed', limit: 5 }),
    ]);
    const items = [...pending, ...done, ...failed].map((o) => this.item(o));
    await Promise.all(items.filter((i) => i.status === 'done' && i.ordId).map(async (i) => { i.fill = await this.fillOf(i); }));
    return items;
  }

  item(o) {
    const quote = o.tgtCcy === 'quote_ccy';
    return {
      id: o.algoId, coin: o.instId.split('-')[0], side: o.side, price: +o.triggerPx,
      usd: quote ? +o.sz : null, qty: quote ? null : +o.sz,
      status: STATE[o.state] ?? o.state, created: +o.cTime || null, firedAt: +o.triggerTime || null,
      ordId: o.ordId || o.ordIdList?.[0] || null, mine: String(o.algoClOrdId ?? '').startsWith('g2'), native: true,
      error: o.state === 'order_failed' ? (o.failCode ? `OKX ${o.failCode}` : 'OKX could not place the order') : undefined,
    };
  }

  async fillOf(i) {
    if (this.fills.has(i.ordId)) return this.fills.get(i.ordId);
    const [o] = await this.okx.get('/api/v5/trade/order', { instId: `${i.coin}-USDT`, ordId: i.ordId }).catch(() => []);
    if (!o) return null;
    const f = { qty: +o.accFillSz, avgPx: +o.avgPx, usd: +o.accFillSz * +o.avgPx };
    if (o.state === 'filled') this.fills.set(i.ordId, f);
    return f;
  }

  /** Demo mode: notices when a trigger order fired (it left the pending list) and tells the lens. */
  async poll() {
    if (!this.native) return;
    let items;
    try { items = await this.list(); } catch (e) { this.log('auto-buy poll failed:', e.message); return; }
    const byId = new Map(items.map((i) => [i.id, i]));
    for (const [id, was] of this.known) {
      const now = byId.get(id);
      if (now?.status === 'waiting') continue;
      this.known.delete(id);
      if (now && (now.status === 'done' || now.status === 'failed')) this.onFired(now);
      else this.onChange(); // canceled (here or in the OKX app)
      void was;
    }
    for (const i of items) if (i.status === 'waiting') this.known.set(i.id, i);
  }

  start() { if (this.native) { void this.poll(); setInterval(() => void this.poll(), POLL_MS).unref(); } }
}
