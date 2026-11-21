import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rowOf, groupSwaps, History } from '../server/history.mjs';

const T = 1_795_000_000_000;
const o = (x) => ({ instId: 'BTC-USDT', side: 'buy', accFillSz: '1', avgPx: '100', fee: '0', feeCcy: 'USDT', clOrdId: '', algoClOrdId: '', algoId: '', fillTime: String(T), ...x });

test('origin from the order ids', () => {
  assert.equal(rowOf(o({ clOrdId: 'g2abc' })).origin, 'app');
  assert.equal(rowOf(o({ clOrdId: 'g2s1234' })).origin, 'swap');
  assert.equal(rowOf(o({ clOrdId: 'O411', algoId: '9', algoClOrdId: 'g2x' })).origin, 'autobuy');
  assert.equal(rowOf(o({ clOrdId: 'O411', algoId: '9' })).origin, 'okx-trigger');
  assert.equal(rowOf(o({ clOrdId: 'pv1' })).origin, 'okx');
});

test('fee in dollars: paid in the coin received or in USDT; another coin is unknown', () => {
  assert.equal(rowOf(o({ fee: '-0.01', feeCcy: 'BTC', avgPx: '50000' })).feeUsd, 500);
  assert.equal(rowOf(o({ side: 'sell', fee: '-2.5', feeCcy: 'USDT' })).feeUsd, 2.5);
  assert.equal(rowOf(o({ fee: '-1', feeCcy: 'OKB' })).feeUsd, null);
  assert.equal(rowOf(o({ instId: 'BTC-BRL' })).usd, null); // not in dollars: the value stays in BRL
});

test('the two legs of a swap become one row (same id), newest first', () => {
  const rows = [
    rowOf(o({ ordId: '3', instId: 'SOL-USDT', side: 'buy', accFillSz: '10', avgPx: '50', clOrdId: 'g2bAA', fillTime: String(T + 2000) })),
    rowOf(o({ ordId: '2', instId: 'ETH-USDT', side: 'sell', accFillSz: '0.25', avgPx: '2000', clOrdId: 'g2sAA', fillTime: String(T + 1000) })),
    rowOf(o({ ordId: '1', clOrdId: 'g2plain', fillTime: String(T) })),
  ];
  const g = groupSwaps(rows);
  assert.equal(g.length, 2);
  assert.deepEqual([g[0].kind, g[0].from, g[0].to, g[0].qty, g[0].getQty, g[0].usd, g[0].cursor], ['swap', 'ETH', 'SOL', 0.25, 10, 500, '2']);
  assert.equal(g[1].kind, 'buy');
});

test('older swaps (different random ids) pair by time; far apart they do not', () => {
  const buy = (t, id = 'g2bXX') => rowOf(o({ ordId: 'b', instId: 'SOL-USDT', clOrdId: id, fillTime: String(t) }));
  const sell = (t, id = 'g2sYY') => rowOf(o({ ordId: 's', instId: 'ETH-USDT', side: 'sell', clOrdId: id, fillTime: String(t) }));
  assert.equal(groupSwaps([buy(T + 3000), sell(T)]).length, 1);
  const apart = groupSwaps([buy(T + 5 * 60_000), sell(T)]);
  assert.equal(apart.length, 2);
  // alone, each is a swap with USDT
  assert.deepEqual(apart.map((r) => `${r.kind} ${r.from}>${r.to}`), ['swap USDT>SOL', 'swap ETH>USDT']);
});

test('a sell whose own buy is elsewhere is not taken by a nearby buy', () => {
  const rows = [
    rowOf(o({ ordId: 'b2', instId: 'SOL-USDT', clOrdId: 'g2bNEW', fillTime: String(T + 2000) })),
    rowOf(o({ ordId: 'b1', instId: 'ADA-USDT', clOrdId: 'g2bOLD', fillTime: String(T + 1500) })),
    rowOf(o({ ordId: 's1', instId: 'ETH-USDT', side: 'sell', clOrdId: 'g2sOLD', fillTime: String(T + 1000) })),
  ];
  const g = groupSwaps(rows);
  assert.deepEqual(g.map((r) => `${r.from}>${r.to}`), ['USDT>SOL', 'ETH>ADA']);
});

test('reads OKX, skips orders with nothing filled, caches, and a trade clears the cache', async () => {
  let calls = 0;
  const okx = { get: async (path, q) => { calls++; assert.equal(path, '/api/v5/trade/orders-history-archive'); assert.equal(q.instType, 'SPOT');
    return [o({ ordId: '2', clOrdId: 'g2a' }), o({ ordId: '1', accFillSz: '0', state: 'canceled' })]; } };
  const h = new History({ okx, account: { mode: 'demo' } });
  const p = await h.list();
  assert.equal(p.rows.length, 1);
  await h.list();
  assert.equal(calls, 1);
  h.invalidate();
  await h.list();
  assert.equal(calls, 2);
});

test('rehearsal: the sample portfolio\'s own trades, swap legs joined', async () => {
  const fills = [
    { time: T / 1000, side: 'sell', px: 2000, qty: 0.1, coin: 'ETH', clOrdId: 'g2sZZ' },
    { time: T / 1000 + 1, side: 'buy', px: 100, qty: 2, coin: 'SOL', clOrdId: 'g2bZZ' },
    { time: T / 1000 + 9, side: 'buy', px: 60000, qty: 0.001, coin: 'BTC', clOrdId: 'g2q' },
  ];
  const h = new History({ okx: null, account: { mode: 'rehearsal', fills } });
  const { rows } = await h.list();
  assert.deepEqual(rows.map((r) => r.kind), ['buy', 'swap']);
  assert.equal(rows[1].getQty, 2);
});
