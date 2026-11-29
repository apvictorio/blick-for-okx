// Order preview -> confirm. The server only sends an order that the user saw as a preview and confirmed
// with a tap within PREVIEW_TTL_MS. A preview can be confirmed once (clOrdId makes a repeat a no-op at OKX too).
import crypto from 'node:crypto';

export const PREVIEW_TTL_MS = 15_000;
/** The limit per trade the person set in Settings (a number or a function giving one; empty, 0 or null: none). */
export function checkLimit(usd, limit) {
  const cap = typeof limit === 'function' ? limit() : limit;
  if (cap > 0 && usd > cap) throw new Error(`Above your limit of ${fmtUsd(cap)} per trade. Change it in Settings`);
}
export const TAKER_FEE_FALLBACK = 0.001;     // used only until /account/trade-fee answers

export const floorTo = (q, step) => {
  const decimals = Math.max(0, -Math.floor(Math.log10(step)));
  return Number((Math.floor(q / step + 1e-9) * step).toFixed(decimals));
};

export class Orders {
  /**
   * market: { ticker(instId) -> {last, ask, bid}, rules(instId) -> {minSz, lotSz} }
   * account: { holdings() -> { [ccy]: qty }, takerFee(instId) -> number }
   * place(body) -> OKX order result ({ ordId, clOrdId }) or a rehearsal echo
   */
  constructor({ market, account, place, limit = null, now = () => Date.now() }) {
    this.limit = limit;
    this.market = market; this.account = account; this.place = place; this.now = now;
    this.pending = new Map();
    // previews nobody confirmed are dropped a minute after they expire (each trade preview holds a quote)
    this.sweep = setInterval(() => { for (const [id, p] of this.pending) if (this.now() > p.expires + 60_000) this.pending.delete(id); }, 60_000);
    this.sweep.unref?.();
  }

  dispose() { clearInterval(this.sweep); this.pending.clear(); }

  /** Builds the order and the text for the lens. Throws Error with a user-facing message when it can't be done. */
  async preview(intent) {
    if (intent.action !== 'buy' && intent.action !== 'sell') throw new Error('not an order');
    for (const k of ['usd', 'qty', 'fraction']) if (intent[k] != null && !(Number.isFinite(intent[k]) && intent[k] > 0)) throw new Error('How much?');
    if (intent.usd == null && intent.qty == null && intent.fraction == null) throw new Error('How much?');
    if (intent.fraction > 1) throw new Error('How much?');
    const instId = `${intent.coin}-USDT`;
    const rules = await this.market.rules(instId);
    if (!rules) throw new Error(`${intent.coin} is not tradable here`);
    const [t, holdings, fee] = await Promise.all([
      this.market.assertTradable ? this.market.assertTradable(instId, intent.action) : this.market.ticker(instId),
      this.account.holdings(), this.account.takerFee(instId)]);
    const base = { instId, tdMode: 'cash', ordType: 'market', banAmend: true };
    let body, usd, qty;

    if (intent.action === 'buy') {
      usd = intent.usd;
      qty = usd / t.ask;
      if (usd > (holdings.USDT ?? 0)) throw new Error(`Not enough USDT (${fmtUsd(holdings.USDT ?? 0)})`);
      body = { ...base, side: 'buy', sz: String(usd), tgtCcy: 'quote_ccy' };
    } else {
      const have = holdings[intent.coin] ?? 0;
      if (!have) throw new Error(`You have no ${intent.coin}`);
      if (intent.usd) {
        usd = intent.usd; qty = usd / t.bid;
        if (qty > have) throw new Error(`You have only ${have} ${intent.coin}`);
        body = { ...base, side: 'sell', sz: String(usd), tgtCcy: 'quote_ccy' };
      } else {
        qty = intent.fraction ? have * intent.fraction : intent.qty;
        if (qty > have) throw new Error(`You have only ${have} ${intent.coin}`);
        qty = floorTo(qty, rules.lotSz);
        usd = qty * t.bid;
        body = { ...base, side: 'sell', sz: String(qty), tgtCcy: 'base_ccy' };
      }
    }
    if (qty < rules.minSz) throw new Error(`Below the minimum (${rules.minSz} ${intent.coin})`);
    checkLimit(usd, this.limit);

    const id = crypto.randomBytes(6).toString('hex');
    body.clOrdId = 'g2' + id + this.now().toString(36).slice(-6);
    const price = intent.action === 'buy' ? t.ask : t.bid;
    // structured: the app lays it out for the lens (only glyphs the G2 font has; no "≈")
    const summary = { side: intent.action, coin: intent.coin, usd, qty, price, fee: usd * fee, byUsd: Boolean(intent.usd) };
    this.pending.set(id, { body, expires: this.now() + PREVIEW_TTL_MS });
    return { id, summary, body, expiresInMs: PREVIEW_TTL_MS };
  }

  /**
   * Anything else that moves money and must be seen and tapped first (an auto-buy said by voice): same single-use,
   * same 15 s window, same confirm call; `run` happens only on confirm.
   */
  previewAction(summary, run) {
    const id = crypto.randomBytes(6).toString('hex');
    this.pending.set(id, { run, expires: this.now() + PREVIEW_TTL_MS });
    return { id, summary, expiresInMs: PREVIEW_TTL_MS };
  }

  /** Sends the previewed order. Single use; expired or unknown ids are refused. */
  async confirm(id) {
    const p = this.pending.get(id);
    this.pending.delete(id);
    if (!p) throw new Error('Nothing to confirm');
    if (this.now() > p.expires) throw new Error('Preview expired, say it again');
    return p.run ? p.run() : this.place(p.body);
  }

  cancel(id) { return this.pending.delete(id); }
}

export const fmtUsd = (n, d = 2) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtQty = (n) => String(Number(Number(n).toPrecision(6)));
