import test from 'node:test';
import assert from 'node:assert/strict';
import { routesOf, candleRows, Market } from '../server/market.mjs';

const T = (instId, last, extra = {}) => ({ instId, last: String(last), askPx: String(last), bidPx: String(last), open24h: String(last), sodUtc0: String(last), ...extra });

test('routes: traded demo pair stays demo; dead pair goes live; nowhere = none; fiat inverts', () => {
  const demo = [T('BTC-USDT', 60000), T('CC-USDT', ''), T('TEST02-USDT', ''), T('EUR-USDT', '')];
  const live = [T('BTC-USDT', 61000), T('CC-USDT', 0.07), T('USDT-BRL', 5), T('USDT-EUR', 0.9)];
  const r = routesOf(demo, live);
  assert.equal(r.get('BTC-USDT'), undefined);
  assert.deepEqual(r.get('CC-USDT'), { src: 'live', instId: 'CC-USDT' });
  assert.deepEqual(r.get('TEST02-USDT'), { src: 'none' });
  assert.deepEqual(r.get('BRL-USDT'), { src: 'live', instId: 'USDT-BRL', invert: true });
  assert.deepEqual(r.get('EUR-USDT'), { src: 'live', instId: 'USDT-EUR', invert: true }); // fiat wins over a dead demo pair
});

test('inverted candles: 1/price, high and low swap so high >= low', () => {
  const [c] = candleRows([['1000', '5', '5.5', '4', '4.5', '10', '50']], true);
  assert.equal(c.time, 1);
  assert.equal(c.open, 1 / 5); assert.equal(c.close, 1 / 4.5);
  assert.equal(c.high, 1 / 4); assert.equal(c.low, 1 / 5.5);
  assert.ok(c.high >= c.low);
});

test('BRL priced as 1 / USDT-BRL; an empty demo tick never becomes a price of 0', async () => {
  const demo = { public: async (p, q) => (p.endsWith('/tickers') ? [T('BTC-USDT', 60000), T('CC-USDT', '')] : [T(q.instId, q.instId === 'CC-USDT' ? '' : 60000)]) };
  const live = async (p, q) => (p.endsWith('/tickers') ? [T('USDT-BRL', 5), T('CC-USDT', 0.07)] : [T(q.instId, q.instId === 'USDT-BRL' ? 5 : 0.07)]);
  const m = new Market(demo, { live });
  assert.equal((await m.ticker('BRL-USDT')).last, 0.2);
  assert.equal((await m.ticker('CC-USDT')).last, 0.07);
  assert.equal((await m.ticker('BTC-USDT')).last, 60000);
  m.close();
});

test('frozen: a demo price with no trade in 24 h; a traded one or one with no price is not', async () => {
  const { quietOf } = await import('../server/market.mjs');
  const q = quietOf([T('TIA-USDT', 5.5, { vol24h: '0' }), T('BTC-USDT', 60000, { vol24h: '120' }), T('CC-USDT', '', { vol24h: '0' }), T('USDT-BRL', 5, { vol24h: '0' })]);
  assert.deepEqual([...q], ['TIA']);
});
