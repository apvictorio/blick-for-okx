// Proof of life against OKX DEMO trading with the key in .env.
//   node --env-file=.env tools/prova-de-vida.mjs           read-only: clock, environment, balance, ticker, config
//   node --env-file=.env tools/prova-de-vida.mjs --order   + market buy of US$ 10 of BTC (demo money) and read it back
// Never prints the key. Every private call carries `x-simulated-trading: 1` (hard-coded in server/okx.mjs).
import { Okx, credsFromEnv } from '../server/okx.mjs';

const creds = credsFromEnv();
if (!creds) { console.error('No OKX_DEMO_* in the environment (.env).'); process.exit(1); }
const okx = new Okx(creds);
const step = async (name, fn) => {
  try { const r = await fn(); console.log(`OK   ${name}${r ? ': ' + r : ''}`); return true; }
  catch (e) { console.log(`FAIL ${name}: ${e.code ?? ''} ${e.okxMsg ?? e.message}`); return false; }
};

await step('clock', async () => { await okx.syncClock(); return `offset ${okx.clockOffset} ms`; });

const envOk = await step('demo environment (account config)', async () => {
  const [c] = await okx.get('/api/v5/account/config');
  return `acctLv ${c.acctLv}, perm ${c.perm}, posMode ${c.posMode}`;
});
if (!envOk) {
  console.log('\nIf the code above is 50101, this key belongs to the LIVE account: delete it on OKX and create one from the demo menu.');
  process.exit(2);
}

await step('balance', async () => {
  const [b] = await okx.get('/api/v5/account/balance');
  const rows = b.details.filter((d) => Number(d.eq) > 0).map((d) => `${d.ccy} ${Number(d.eq).toFixed(4)}`);
  return `total US$ ${Number(b.totalEq).toFixed(2)} | ${rows.join(', ')}`;
});
await step('ticker BTC-USDT', async () => { const [t] = await okx.public('/api/v5/market/ticker', { instId: 'BTC-USDT' }); return t.last; });

if (process.argv.includes('--order')) {
  const clOrdId = 'pv' + Date.now();
  const placed = await step('market buy US$ 10 BTC', async () => {
    const [o] = await okx.post('/api/v5/trade/order', { instId: 'BTC-USDT', tdMode: 'cash', side: 'buy', ordType: 'market', sz: '10', tgtCcy: 'quote_ccy', clOrdId });
    return `ordId ${o.ordId}`;
  });
  if (placed) {
    await new Promise((r) => setTimeout(r, 1500));
    await step('order read back', async () => {
      const [o] = await okx.get('/api/v5/trade/order', { instId: 'BTC-USDT', clOrdId });
      return `${o.state}, filled ${o.accFillSz} BTC at ${o.avgPx}, fee ${o.fee} ${o.feeCcy}`;
    });
  }
}
