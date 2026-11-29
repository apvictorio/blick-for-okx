// Two modes, chosen by whether a demo key exists in .env:
//   demo      = OKX demo trading account (real API, simulated money)
//   rehearsal = no key: a fixed sample portfolio priced with live market data; orders are echoed, never sent
import { fmtUsd } from './orders.mjs';

export const SAMPLE = {
  USDT: { qty: 300 },
  BTC: { qty: 0.012, avgPx: 58_000 },
  ETH: { qty: 0.35, avgPx: 2_900 },
  SOL: { qty: 4, avgPx: 150 },
};

export class Account {
  constructor(okx, market) {
    this.okx = okx; this.market = market;
    this.mode = okx.hasKey ? 'demo' : 'rehearsal';
    this.sample = structuredClone(SAMPLE);
    this.fees = new Map();
    this.fills = []; // rehearsal: executions, for chart markers
  }

  /** { [ccy]: qty } available for trading */
  async holdings() {
    if (this.mode === 'rehearsal') return Object.fromEntries(Object.entries(this.sample).map(([c, v]) => [c, v.qty]));
    const [b] = await this.okx.get('/api/v5/account/balance');
    return Object.fromEntries((b?.details ?? []).map((d) => [d.ccy, +d.availBal]));
  }

  async takerFee(instId) {
    if (this.mode === 'rehearsal') return 0.001;
    if (!this.fees.has(instId)) {
      const [f] = await this.okx.get('/api/v5/account/trade-fee', { instType: 'SPOT', instId }).catch(() => []);
      this.fees.set(instId, f ? Math.abs(+f.taker) : 0.001); // OKX returns fees as negative numbers
    }
    return this.fees.get(instId);
  }

  /**
   * Portfolio for the lens: total, 24h change, and each coin with value and unrealized PnL.
   * Demo: PnL comes from OKX (spotUpl / openAvgPx). Rehearsal: computed from the sample cost.
   */
  async portfolio() {
    const rows = [];
    if (this.mode === 'rehearsal') {
      for (const [ccy, v] of Object.entries(this.sample)) {
        if (!(v.qty > 1e-12)) continue; // sold to zero: gone from the portfolio, like on OKX
        if (ccy === 'USDT') { rows.push({ ccy, qty: v.qty, usd: v.qty, upl: 0, uplRatio: 0, open: v.qty, chg24h: 0 }); continue; }
        const t = await this.market.ticker(`${ccy}-USDT`);
        rows.push({ ccy, qty: v.qty, usd: v.qty * t.last, open: v.qty * t.open24h, chg24h: t.last / t.open24h - 1, uplRatio: t.last / v.avgPx - 1, upl: v.qty * (t.last - v.avgPx) });
      }
    } else {
      const [b] = await this.okx.get('/api/v5/account/balance');
      for (const d of b?.details ?? []) {
        if (+d.eqUsd < 0.01) continue;
        const t = d.ccy === 'USDT' ? null : await this.market.ticker(`${d.ccy}-USDT`).catch(() => null);
        const ok = t && t.last > 0 && t.open24h > 0; // no price on any market: OKX's own value, no move
        rows.push({ ccy: d.ccy, qty: +d.eq, usd: +d.eqUsd, px: d.ccy === 'USDT' ? 1 : ok ? t.last : +d.eq ? +d.eqUsd / +d.eq : 0, open: ok ? +d.eq * t.open24h : +d.eqUsd, chg24h: ok ? t.last / t.open24h - 1 : 0, upl: +(d.spotUpl || 0), uplRatio: +(d.spotUplRatio || 0) });
      }
    }
    rows.sort((a, b) => b.usd - a.usd);
    const total = rows.reduce((s, r) => s + r.usd, 0);
    const open = rows.reduce((s, r) => s + r.open, 0);
    return { mode: this.mode, total, chg24h: open ? total / open - 1 : 0, rows };
  }

  /** Rehearsal only: apply a "filled" order to the sample so the flow can be tested end to end. */
  rehearse(body) {
    const coin = body.instId.split('-')[0];
    const t = this.market.tickers.get(body.instId);
    const px = body.side === 'buy' ? t?.ask : t?.bid;
    if (!px) throw new Error('No price yet, try again');
    const usd = body.tgtCcy === 'quote_ccy' ? +body.sz : +body.sz * px;
    const qty = usd / px;
    const s = this.sample;
    // what OKX would refuse, refused here too (a preview made before the balance changed must not go negative)
    if (!Number.isFinite(usd) || !(usd > 0)) throw new Error('How much?');
    if (body.side === 'buy' && usd > (s.USDT?.qty ?? 0) + 1e-9) throw new Error(`Not enough USDT ($${(s.USDT?.qty ?? 0).toFixed(2)})`);
    if (body.side === 'sell' && qty > (s[coin]?.qty ?? 0) * (1 + 1e-9)) throw new Error(`You have only ${+(s[coin]?.qty ?? 0).toPrecision(8)} ${coin}`);
    s[coin] ??= { qty: 0, avgPx: px };
    if (body.side === 'buy') {
      s[coin].avgPx = (s[coin].qty * s[coin].avgPx + usd) / (s[coin].qty + qty);
      s[coin].qty += qty; s.USDT.qty -= usd;
    } else { s[coin].qty -= qty; s.USDT.qty += usd; }
    this.fills.push({ time: Math.floor(Date.now() / 1000), side: body.side, px, qty, coin, clOrdId: body.clOrdId });
    return { ordId: 'rehearsal', clOrdId: body.clOrdId, side: body.side, coin, qty, usd, avgPx: px, filled: `${body.side} ${qty.toPrecision(6)} ${coin} for ${fmtUsd(usd)}` };
  }
}
