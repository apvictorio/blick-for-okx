// Display currency: how many units of a currency one US dollar (USDT) is worth, from OKX itself.
// OKX quotes USDT in a few fiat currencies (USDT-BRL, USDT-EUR...), USDC in some others (USDC-PLN), and publishes a
// USD/CNY rate. Trading stays in USDT; this only changes how values are shown.
const PAIRS = {
  USD: null,                 // 1
  BRL: 'USDT-BRL', EUR: 'USDT-EUR', TRY: 'USDT-TRY', AUD: 'USDT-AUD', AED: 'USDT-AED',
  PLN: 'USDC-PLN',           // OKX has no USDT-PLN
  CNY: 'exchange-rate',      // /api/v5/market/exchange-rate -> usdCny
};
export const CURRENCIES = Object.keys(PAIRS);
const TTL_MS = 60_000;

export class Fx {
  constructor({ okx, fetchFn = globalThis.fetch, now = () => Date.now() }) {
    Object.assign(this, { okx, fetchFn, now });
    this.cache = new Map(); // code -> { rate, at }
  }

  /** Units of `code` per US dollar. Throws when OKX has no rate now (the caller keeps the last one). */
  async rate(code) {
    if (!(code in PAIRS)) throw new Error('Unknown currency');
    if (code === 'USD') return 1;
    const c = this.cache.get(code);
    if (c && this.now() - c.at < TTL_MS) return c.rate;
    const rate = PAIRS[code] === 'exchange-rate' ? +(await this.public('/api/v5/market/exchange-rate'))[0]?.usdCny
      : +(await this.public('/api/v5/market/ticker', { instId: PAIRS[code] }))[0]?.last;
    if (!(rate > 0)) throw new Error(`No ${code} rate on OKX now`);
    this.cache.set(code, { rate, at: this.now() });
    return rate;
  }

  /** Fiat pairs are live-market data: asked without the demo-trading header (the demo market has none). */
  async public(path, query) {
    const qs = query ? '?' + new URLSearchParams(query) : '';
    const r = await this.fetchFn('https://www.okx.com' + path + qs, { signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    if (j.code !== '0') throw new Error(j.msg || `OKX ${j.code}`);
    return j.data;
  }
}
