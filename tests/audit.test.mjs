// Bugs found in the pre-submission audit (28/11), each kept closed by a test.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { Orders } from '../server/orders.mjs';
import { Swap } from '../server/swap.mjs';
import { Market } from '../server/market.mjs';
import { Accounts, Limiter } from '../server/auth.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'blick-audit-'));
const account = { holdings: async () => ({ USDT: 500, XPL: 10 }), takerFee: async () => 0.001, mode: 'demo' };

function marketWith(t, route = { src: 'demo' }) {
  const m = new Market({ public: async () => [] });
  m.route = async () => route;
  m.ticker = async () => t;
  m.rules = async () => ({ minSz: 0.0001, lotSz: 0.0001, tickSz: 0.01 });
  return m;
}

test('a buy with nobody selling is refused (was: qty Infinity at price 0)', async () => {
  const o = new Orders({ market: marketWith({ last: 5.5, ask: 0, bid: 5.4 }), account, place: async () => ({}) });
  await assert.rejects(o.preview({ action: 'buy', coin: 'XPL', usd: 10 }), /Nobody is selling XPL/);
  o.dispose();
});

test('a sell with nobody buying is refused (was: $0, past the per-trade limit)', async () => {
  const o = new Orders({ market: marketWith({ last: 5.5, ask: 5.6, bid: 0 }), account, place: async () => ({}), limit: 1 });
  await assert.rejects(o.preview({ action: 'sell', coin: 'XPL', fraction: 1 }), /Nobody is buying XPL/);
  o.dispose();
});

test('a pair priced from the real market cannot be ordered on the demo market', async () => {
  const o = new Orders({ market: marketWith({ last: 0.07, ask: 0.07, bid: 0.07 }, { src: 'live', instId: 'CC-USDT' }), account, place: async () => ({}) });
  await assert.rejects(o.preview({ action: 'buy', coin: 'CC', usd: 10 }), /no trades on the OKX demo market/);
  o.dispose();
});

test('a swap from USDT whose buy fails does not say something was sold', async () => {
  const s = new Swap({ okx: null, account, market: marketWith({ last: 100, ask: 100, bid: 100 }), place: async () => { throw new Error('Insufficient balance'); } });
  await assert.rejects(s.legs({ from: 'USDT', to: 'SOL', qty: 10, usd: 10 }), (e) => !/Sold/.test(e.message) && /Nothing was traded/.test(e.message));
});

test('a burst of wrong passwords counts every try (was: 100 at once counted as 1)', async () => {
  const a = new Accounts({ dir: tmp() });
  await a.signup('burst@example.com', 'right-password');
  const r = await Promise.allSettled(Array.from({ length: 12 }, () => a.login('burst@example.com', 'wrong-password')));
  assert.ok(r.filter((x) => x.reason?.status === 429).length >= 6, 'past 5 wrong tries the rest wait');
  await assert.rejects(a.login('burst@example.com', 'right-password'), (e) => e.status === 429);
});

test('sign-ups sent at once cannot pass the hourly cap', async () => {
  const a = new Accounts({ dir: tmp() });
  a.signups = Array(199).fill(Date.now());
  const r = await Promise.allSettled([1, 2, 3].map((i) => a.signup(`s${i}@example.com`, 'a-password')));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
});

test('limiter: per key, sliding window', () => {
  let now = 0;
  const l = new Limiter({ max: 2, windowMs: 1000, now: () => now });
  l.hit('a'); l.hit('a');
  assert.throws(() => l.hit('a'), (e) => e.status === 429);
  l.hit('b');
  now = 1001; l.hit('a');
});

test('price socket: a watch() during the reconnect wait does not open a second socket', async () => {
  const opened = [];
  class WS { constructor() { opened.push(this); this.readyState = 0; } send() {} close() { this.onclose?.(); } }
  const m = new Market({ public: async () => [] }, { WebSocketImpl: WS });
  m.route = async () => ({ src: 'demo' });
  await m.watch(['BTC-USDT']);
  assert.equal(opened.length, 1);
  opened[0].onclose(); // dropped: a reconnect is scheduled
  await m.watch(['BTC-USDT', 'ETH-USDT']);
  assert.equal(opened.length, 1, 'no extra socket while the reconnect waits');
  m.close();
});

// ---- voice: phrases that became the wrong order (audit 28/11)
import { parseIntent } from '../server/grammar/index.mjs';
const ALL = ['pt', 'en', 'es', 'fr', 'it', 'de']; // what the server loads
const said = (p, coin) => { const { lang, ...r } = parseIntent(p, { langs: ALL, coin }); return r; };

test('voice: number words of another language are not numbers', () => {
  assert.deepEqual(said('buy 100 dollars once bitcoin hits 60k'), { action: 'autobuy', coin: 'BTC', usd: 100, price: 60000 }); // es "once" = 11
  assert.equal(said('vende o resto dos bitcoins').action, 'unknown'); // es "dos" = 2
  assert.deepEqual(said('compra dos mil quinientos dolares de bitcoin'), { action: 'buy', coin: 'BTC', usd: 2500 }); // Spanish still Spanish
});

test('voice: decimals and scales as said', () => {
  assert.deepEqual(said('buy point five solana'), { action: 'buy', coin: 'SOL', qty: 0.5 });
  assert.deepEqual(said('compra ponto cinco solana'), { action: 'buy', coin: 'SOL', qty: 0.5 });
  assert.deepEqual(said('buy .5 eth'), { action: 'buy', coin: 'ETH', qty: 0.5 });
  assert.deepEqual(said('buy half a million shiba'), { action: 'buy', coin: 'SHIB', qty: 500000 });
  assert.equal(said('buy 50 cents of doge').action, 'unknown');
});

test('voice: corrections, two coins, two things, questions and times are asked, never sent', () => {
  for (const p of ['buy 50 dollars of solana, no, ethereum', 'compra 50 de solana, não, ethereum', 'buy bitcoin and ethereum 50 dollars',
    'buy $50 of BTC and set an alert at 70k', 'buy 50 dollars of eth at 3k and 50 of sol', 'what would happen if i sell 1 eth',
    'how much bitcoin can i buy with 100 dollars', 'quanto custa comprar 50 dólares de bitcoin', 'buy 50 dollars of bitcoin tomorrow',
    'buy 50 dollars of bitcoin in 15 minutes', 'compra 50 dólares de bitcoin toda semana', 'sell 50']) {
    assert.equal(said(p, 'BTC').action, 'unknown', p);
  }
  // what must keep working
  assert.deepEqual(said('compra 50 dólares de bitcoin no diário'), { action: 'buy', coin: 'BTC', usd: 50 });
  assert.deepEqual(said('troca metade do eth por solana'), { action: 'swap', from: 'ETH', to: 'SOL', fraction: 0.5 });
});

test('voice: "delete this alert" is the coin on screen, not every alert', () => {
  assert.deepEqual(said('delete this alert', 'BTC'), { action: 'unalert', coin: 'BTC', all: false });
  assert.deepEqual(said('delete all alerts', 'BTC'), { action: 'unalert', all: true });
  assert.equal(said('delete this alert').action, 'unknown'); // no coin anywhere: which one?
});

test('voice: a move window that does not exist is asked, not changed', () => {
  assert.equal(said('alert me if bitcoin drops 5% in 4 hours').action, 'unknown');
  assert.equal(said('me avisa se o bitcoin cair 5% em uma hora').window, '1h');
});
