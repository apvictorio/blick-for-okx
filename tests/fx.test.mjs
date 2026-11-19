import test from 'node:test';
import assert from 'node:assert/strict';
import { Fx, CURRENCIES } from '../server/fx.mjs';

test('display currency: rates from OKX pairs, the CNY rate endpoint, cached a minute, unknown refused', async () => {
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    const body = url.includes('exchange-rate') ? { code: '0', data: [{ usdCny: '6.66' }] }
      : url.includes('USDT-BRL') ? { code: '0', data: [{ last: '5.9' }] } : { code: '51001', msg: 'Instrument ID does not exist' };
    return { json: async () => body };
  };
  let t = 0;
  const fx = new Fx({ okx: null, fetchFn, now: () => t });
  assert.ok(CURRENCIES.includes('BRL') && CURRENCIES.includes('CNY') && CURRENCIES[0] === 'USD');
  assert.equal(await fx.rate('USD'), 1);
  assert.equal(await fx.rate('BRL'), 5.9);
  assert.equal(await fx.rate('BRL'), 5.9);
  assert.equal(calls.length, 1); // cached
  t += 61_000; await fx.rate('BRL'); assert.equal(calls.length, 2);
  assert.equal(await fx.rate('CNY'), 6.66);
  assert.match(calls.at(-1), /market\/exchange-rate/);
  await assert.rejects(fx.rate('EUR'), /does not exist/);
  await assert.rejects(fx.rate('XXX'), /Unknown currency/);
  for (const u of calls) assert.ok(u.startsWith('https://www.okx.com/api/v5/'), u); // OKX only
});
