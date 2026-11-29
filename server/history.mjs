// Trade history: what was bought, sold and traded, read from OKX itself (nothing is kept here). OKX keeps spot orders
// for 3 months (/trade/orders-history-archive), so trades made in the OKX app show too. Each order carries who made it:
//   clOrdId g2s<id> / g2b<id>  the two legs of a swap made here (sell, then buy with what came in) -> one "swap" row
//   clOrdId g2...              an order made here (voice, lens or phone)
//   algoClOrdId g2...          an auto-buy made here that fired (an OKX trigger order)
//   algoId, no g2              a trigger order made in the OKX app
//   anything else              an order made in the OKX app or website
// Swaps made before the legs shared one id (19/11) are paired by time: a g2s sell then a g2b buy within a minute.

const STABLE = new Set(['USDT', 'USDC']);
const PAIR_MS = 60_000;
const CACHE_MS = 15_000;

/** One OKX order (filled, even partly) -> one row. Fees come negative from OKX, in the coin received. */
export function rowOf(o) {
  const [coin, quote] = o.instId.split('-');
  const qty = +o.accFillSz, avgPx = +o.avgPx;
  const value = qty * avgPx; // in the quote currency (USDT almost always)
  const fee = Math.abs(+o.fee || 0);
  const feeUsd = !fee ? 0 : o.feeCcy === coin ? fee * avgPx : STABLE.has(o.feeCcy) ? fee : null;
  const cl = String(o.clOrdId ?? ''), algoCl = String(o.algoClOrdId ?? '');
  const origin = /^g2[sb]/.test(cl) ? 'swap' : cl.startsWith('g2') ? 'app' : algoCl.startsWith('g2') ? 'autobuy' : o.algoId ? 'okx-trigger' : 'okx';
  return {
    id: o.ordId, cursor: o.ordId, kind: o.side, time: +o.fillTime || +o.uTime || +o.cTime, coin, quote, qty, avgPx,
    usd: STABLE.has(quote) ? value : null, value, fee, feeCcy: o.feeCcy || '', feeUsd, origin,
    swapId: /^g2[sb]/.test(cl) ? cl.slice(3) : null, leg: cl.startsWith('g2s') ? 'sell' : cl.startsWith('g2b') ? 'buy' : null,
  };
}

/** The two legs of a swap -> one row: gave `qty` of `from`, got `getQty` of `to`. */
function swapRow(sell, buy) {
  const fees = [sell.feeUsd, buy.feeUsd];
  return {
    id: `${sell.id}+${buy.id}`, cursor: sell.id, kind: 'swap', time: buy.time, origin: 'app',
    from: sell.coin, to: buy.coin, qty: sell.qty, getQty: buy.qty, usd: sell.usd,
    rate: sell.qty ? buy.qty / sell.qty : 0,
    feeUsd: fees.every((f) => f !== null) ? fees[0] + fees[1] : null,
    legs: [sell, buy],
  };
}

/** Newest first. Pairs swap legs (same id, or the older unpaired kind by time); a lone leg stays a sell or a buy. */
export function groupSwaps(rows) {
  const out = [], used = new Set();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (used.has(i)) continue;
    if (r.leg === 'buy') {
      // the sell came first, so it is further down the newest-first list
      let j = rows.findIndex((s, k) => k > i && !used.has(k) && s.leg === 'sell' && s.swapId === r.swapId);
      if (j < 0) j = rows.findIndex((s, k) => k > i && !used.has(k) && s.leg === 'sell' && r.time - s.time >= 0 && r.time - s.time <= PAIR_MS && !rows.some((b) => b !== r && b.leg === 'buy' && b.swapId === s.swapId));
      if (j >= 0) { used.add(j); out.push(swapRow(rows[j], r)); continue; }
    }
    // one order: a swap to or from USDT (or a swap whose second leg failed: the money stayed in USDT)
    if (r.leg === 'sell') { out.push({ ...swapRow(r, { ...r, coin: r.quote, qty: r.value, feeUsd: 0 }), id: r.id, legs: [r] }); continue; }
    if (r.leg === 'buy') { out.push({ ...swapRow({ ...r, coin: r.quote, qty: r.value, usd: r.usd, feeUsd: 0 }, r), id: r.id, cursor: r.id, legs: [r] }); continue; }
    out.push(r);
  }
  return out;
}

export class History {
  /** okx: client; account: mode + fills (rehearsal keeps its own list in memory). */
  constructor({ okx, account }) {
    Object.assign(this, { okx, account });
    this.cache = null; // { at, rows }
  }

  /** A trade happened here: the next read goes to OKX again. */
  invalidate() { this.cache = null; }

  /** ?after = the last row's cursor (its oldest OKX order id), for the next page. */
  async list({ after, limit = 50 } = {}) {
    limit = Math.max(1, Math.min(100, Number(limit) || 50));
    if (this.account.mode === 'rehearsal') {
      const rows = groupSwaps(this.account.fills.slice().reverse().map((f, i) => rowOf({
        ordId: `r${this.account.fills.length - i}`, instId: `${f.coin}-USDT`, side: f.side, accFillSz: f.qty, avgPx: f.px,
        fillTime: f.time * 1000, clOrdId: f.clOrdId, fee: 0,
      })));
      return { rows: rows.slice(0, limit), more: rows.length > limit, source: 'rehearsal' };
    }
    // the first page is cached as rows, not as a page: the lens asks for 20, the phone for 30
    const pageOf = (rows, full) => ({ rows: rows.slice(0, limit), more: full || rows.length > limit, source: 'okx' });
    if (!after && this.cache && Date.now() - this.cache.at < CACHE_MS) return pageOf(this.cache.rows, this.cache.full);
    // 100 from OKX for a page of `limit`: a swap's sell may sit past the page edge
    const raw = await this.okx.get('/api/v5/trade/orders-history-archive', { instType: 'SPOT', limit: 100, after: after ? String(after) : undefined });
    const rows = groupSwaps(raw.filter((o) => +o.accFillSz > 0).map(rowOf));
    if (!after) this.cache = { at: Date.now(), rows, full: raw.length === 100 };
    return pageOf(rows, raw.length === 100);
  }
}
