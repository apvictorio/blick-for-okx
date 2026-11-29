// Trade one coin for another (ETH -> SOL). OKX spot has almost no coin-to-coin pairs (spot is quoted in USDT/USDC/fiat),
// so a swap is either:
//   convert  OKX Convert (the "Convert" of the OKX app): one step, a locked quote, no separate fee. Quotes live 10 s and
//            the API allows one quote per pair every 5 s, so the preview's quote is the one traded on confirm; an expired
//            one is re-quoted once and refused if the price got worse than 1%.
//   legs     two market orders through USDT: sell A, buy B with what came in. Two taker fees; if the second leg fails the
//            money stays in USDT and the error says so.
// Convert is OFF by default (OKX_CONVERT=1 turns it on): on OKX demo trading (checked 19/11) it quotes but every
// /convert/trade answers 1107 "Invalid OK-CLIENT-ID", some pairs say 58009 or 50001 on the quote, and its demo quote was
// ~1.5% under the market. This app only talks to demo, so a Convert preview would end in an error on the tap. When on,
// it is tried first and a pair without it falls back to legs. Rehearsal mode simulates legs locally.
import crypto from 'node:crypto';
import { checkLimit, floorTo } from './orders.mjs';

export const SLIPPAGE_MAX = 0.01;
const STABLE = new Set(['USDT', 'USDC']);
/** The two-order route trades against USDT only: a USDC side would quietly spend or receive USDT instead. */
const LEG_CASH = 'USDT';

export class Swap {
  /** okx: client; account: holdings()/rehearse()/mode; market: ticker()/rules(); place(body): sends one spot order. */
  constructor({ okx, account, market, place, maxUsd = null, convert = false, log = () => {}, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
    Object.assign(this, { okx, account, market, place, maxUsd, convert, log, now, sleep });
    this.lastQuote = new Map(); // pair -> time of the last Convert quote (rate limit)
    this.quoting = new Map();   // pair -> the quote in progress (quotes for a pair go one at a time)
  }

  get native() { return this.account.mode !== 'rehearsal'; }

  /** USD price of a coin (stablecoins = 1). */
  async usdPx(coin, side = 'mid') {
    if (STABLE.has(coin)) return 1;
    const t = await this.market.ticker(`${coin}-USDT`);
    return side === 'bid' ? t.bid : side === 'ask' ? t.ask : t.last;
  }

  /** What is being swapped, checked against the balance: { from, to, qty (of from), usd }. Throws with a message for people. */
  async plan(spec) {
    const from = String(spec.from ?? '').toUpperCase(), to = String(spec.to ?? '').toUpperCase();
    if (!/^[A-Z0-9]{1,15}$/.test(from) || !/^[A-Z0-9]{1,15}$/.test(to)) throw new Error('Pick two coins');
    if (from === to) throw new Error('Pick two different coins');
    const have = (await this.account.holdings())[from] ?? 0;
    if (!(have > 0)) throw new Error(`You have no ${from}`);
    // both legs fill on the demo market: a coin it can't trade is refused before the preview, not after the tap
    if (!STABLE.has(from)) await this.market.assertTradable?.(`${from}-USDT`, 'sell');
    if (!STABLE.has(to)) await this.market.assertTradable?.(`${to}-USDT`, 'buy');
    const px = await this.usdPx(from, 'bid');
    let qty = spec.fraction ? have * spec.fraction : spec.usd ? spec.usd / px : Number(spec.qty);
    if (!(qty > 0)) throw new Error('How much?');
    if (qty > have * 1.000001) throw new Error(`You have only ${+have.toPrecision(8)} ${from}`);
    qty = Math.min(qty, have);
    const usd = qty * px;
    checkLimit(usd, this.maxUsd);
    if (!STABLE.has(to)) await this.usdPx(to); // throws if OKX doesn't trade it
    if (from !== LEG_CASH) { // the sell leg's minimum, said now rather than after the tap
      const rules = await this.market.rules(`${from}-USDT`);
      if (rules && floorTo(qty, rules.lotSz) < rules.minSz) throw new Error(`Below the minimum (${rules.minSz} ${from})`);
    }
    return { from, to, qty, usd };
  }

  /** Quick estimate from prices (no quote, no rate limit): for the phone while you type. */
  async estimate(spec) {
    const p = await this.plan(spec);
    const pxTo = await this.usdPx(p.to, 'ask');
    const fee = 0.002; // ~2 taker fees on legs; Convert's spread is about the same
    return { ...p, get: (p.usd * (1 - fee)) / pxTo, rate: (await this.usdPx(p.from, 'bid')) / pxTo };
  }

  /**
   * Preview for the confirm screen: { summary, run }. summary = { kind:'swap', from, to, qty, get, rate, usd, route }.
   * run() makes the trade (only after the tap).
   */
  async preview(spec) {
    const p = await this.plan(spec);
    if (this.native && this.convert) {
      const c = await this.convertQuote(p).catch((e) => { this.log('convert unavailable, using two orders:', e.message); return null; });
      if (c) return { summary: { kind: 'swap', ...p, get: c.get, rate: c.get / p.qty, route: 'convert' }, run: () => this.convertTrade(p, c) };
    }
    if ((p.from === 'USDC' || p.to === 'USDC') && !(p.from === LEG_CASH || p.to === LEG_CASH))
      throw new Error('Trades with USDC need OKX Convert, which is not available here. Use USDT');
    const e = await this.estimate(p);
    // to or from USDT it is a single market order, not two
    const route = p.from === LEG_CASH || p.to === LEG_CASH ? 'order' : 'legs';
    return { summary: { kind: 'swap', ...p, get: e.get, rate: e.rate, route }, run: () => this.legs(p) };
  }

  // ---------- OKX Convert

  async convertQuote(p) {
    const [pair] = await this.okx.get('/api/v5/asset/convert/currency-pair', { fromCcy: p.from, toCcy: p.to });
    if (!pair?.baseCcy) throw new Error('no convert pair');
    const side = pair.baseCcy === p.from ? 'sell' : 'buy'; // side is about the base currency
    const key = `${pair.baseCcy}-${pair.quoteCcy}`;
    // one quote per pair every 5 s (OKX's limit): quotes for the same pair wait for each other
    const before = this.quoting.get(key) ?? Promise.resolve();
    const run = before.catch(() => {}).then(async () => {
      const wait = 5000 - (this.now() - (this.lastQuote.get(key) ?? 0));
      if (wait > 0) await this.sleep(wait);
      this.lastQuote.set(key, this.now());
      return this.okx.post('/api/v5/asset/convert/estimate-quote', {
        baseCcy: pair.baseCcy, quoteCcy: pair.quoteCcy, side, rfqSz: String(p.qty), rfqSzCcy: p.from,
        clQReqId: 'g2q' + crypto.randomBytes(6).toString('hex'),
      });
    });
    this.quoting.set(key, run);
    const [q] = await run;
    const get = side === 'sell' ? +q.quoteSz : +q.baseSz;
    // quoteTime is OKX's clock: the quote's end, in this machine's clock
    return { q, side, pair, get, expires: +q.quoteTime + +q.ttlMs - (this.okx.clockOffset ?? 0) - 500 };
  }

  async convertTrade(p, c) {
    let quote = c;
    if (this.now() > c.expires) {
      quote = await this.convertQuote(p);
      if (quote.get < c.get * (1 - SLIPPAGE_MAX)) throw new Error(`The price moved more than ${SLIPPAGE_MAX * 100}%. Nothing was traded, try again`);
    }
    const { q, side, pair } = quote;
    const [r] = await this.okx.post('/api/v5/asset/convert/trade', {
      quoteId: q.quoteId, baseCcy: pair.baseCcy, quoteCcy: pair.quoteCcy, side, sz: q.rfqSz, szCcy: q.rfqSzCcy,
      clTReqId: 'g2t' + crypto.randomBytes(6).toString('hex'),
    });
    if (r.state !== 'fullyFilled') throw new Error(`OKX did not fill the trade (${r.state})`);
    const got = side === 'sell' ? +r.fillQuoteSz : +r.fillBaseSz;
    const gave = side === 'sell' ? +r.fillBaseSz : +r.fillQuoteSz;
    return { swapped: true, route: 'convert', from: p.from, to: p.to, gave, got, id: r.tradeId };
  }

  // ---------- two orders through USDT

  async legs(p) {
    let usdt = p.usd, gave = p.qty;
    const legsId = crypto.randomBytes(8).toString('hex'); // the same on both legs: the history shows them as one trade
    if (p.from !== LEG_CASH) {
      const rules = await this.market.rules(`${p.from}-USDT`);
      if (!rules) throw new Error(`${p.from} is not tradable here`);
      const qty = floorTo(p.qty, rules.lotSz);
      if (qty < rules.minSz) throw new Error(`Below the minimum (${rules.minSz} ${p.from})`);
      await this.market.ticker(`${p.from}-USDT`);
      const sold = await this.place({ instId: `${p.from}-USDT`, tdMode: 'cash', ordType: 'market', side: 'sell', sz: String(qty), tgtCcy: 'base_ccy', banAmend: true, clOrdId: 'g2s' + legsId });
      // a fill not read back yet ("sent"): count on the price seen now, a little under, rather than $0
      gave = sold.qty > 0 ? sold.qty : qty;
      usdt = sold.usd > 0 ? sold.usd : qty * (await this.usdPx(p.from, 'bid')) * 0.995;
    }
    if (p.to === LEG_CASH) return { swapped: true, route: 'order', from: p.from, to: p.to, gave, got: usdt };
    const spend = Math.floor(usdt * 0.999 * 100) / 100; // a little under: the fee came out of the sale
    try {
      await this.market.ticker(`${p.to}-USDT`);
      const bought = await this.place({ instId: `${p.to}-USDT`, tdMode: 'cash', ordType: 'market', side: 'buy', sz: String(spend), tgtCcy: 'quote_ccy', banAmend: true, clOrdId: 'g2b' + legsId });
      return { swapped: true, route: 'legs', from: p.from, to: p.to, gave, got: bought.qty ?? spend / (await this.usdPx(p.to, 'ask')) };
    } catch (e) {
      if (p.from === LEG_CASH) throw new Error(`Buying ${p.to} failed: ${e.okxMsg ?? e.message}. Nothing was traded`);
      throw new Error(`Sold ${+gave.toPrecision(6)} ${p.from} for $${usdt.toFixed(2)}, but buying ${p.to} failed: ${e.okxMsg ?? e.message}. The $${usdt.toFixed(2)} is in USDT`);
    }
  }
}
