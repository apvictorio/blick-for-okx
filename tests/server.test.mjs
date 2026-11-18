import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { parseIntent, parseNumber } from '../server/intent.mjs';
import { sign, Okx } from '../server/okx.mjs';
import { Orders, PREVIEW_TTL_MS } from '../server/orders.mjs';
import { Alerts } from '../server/alerts.mjs';
import { relevant } from '../server/announcements.mjs';

test('numbers: digits, pt thousands, decimals, words', () => {
  assert.equal(parseNumber('1.000'), 1000);
  assert.equal(parseNumber('0,1'), 0.1);
  assert.equal(parseNumber('0.1'), 0.1);
  assert.equal(parseNumber('60 mil'), 60000);
  assert.equal(parseNumber('cinquenta'), 50);
  assert.equal(parseNumber('fifty'), 50);
  assert.equal(parseNumber('nada'), null);
});

test('intents from speech (pt and en)', () => {
  const cases = {
    'compra 50 dólares de bitcoin': { action: 'buy', coin: 'BTC', usd: 50 },
    'Compra cinquenta dólares de bitcoin.': { action: 'buy', coin: 'BTC', usd: 50 },
    'buy fifty dollars of bitcoin': { action: 'buy', coin: 'BTC', usd: 50 },
    'comprar 1.000 dólares de eth': { action: 'buy', coin: 'ETH', usd: 1000 },
    'vende metade do solana': { action: 'sell', coin: 'SOL', fraction: 0.5 },
    'sell half of my solana': { action: 'sell', coin: 'SOL', fraction: 0.5 },
    'vende tudo de ether': { action: 'sell', coin: 'ETH', fraction: 1 },
    'vende 0,1 eth': { action: 'sell', coin: 'ETH', qty: 0.1 },
    'vende 10 dólares de bitcoin': { action: 'sell', coin: 'BTC', usd: 10 },
    'me avisa se o sol passar de 200': { action: 'alert', coin: 'SOL', direction: 'above', price: 200 },
    'me avisa se o bitcoin cair abaixo de 60 mil': { action: 'alert', coin: 'BTC', direction: 'below', price: 60000 },
    'alert me if bitcoin drops below 60000': { action: 'alert', coin: 'BTC', direction: 'below', price: 60000 },
    'quanto tá o btc': { action: 'price', coin: 'BTC' },
    'portfolio': { action: 'portfolio' },
  };
  for (const [phrase, want] of Object.entries(cases)) assert.deepEqual(parseIntent(phrase), want, phrase);
});

test('speech: mis-hearings repaired, coins matched loosely, navigation and analysis intents', () => {
  const cases = {
    'Vem de metade do Solana.': { action: 'sell', coin: 'SOL', fraction: 0.5 },
    'Mostra o ETRE1 no Semanal.': { action: 'show', coin: 'ETH', tf: '1W' },
    'Minha visa se o bitcoin cair abaixo de 60 mil.': { action: 'alert', coin: 'BTC', direction: 'below', price: 60000 },
    'Um dia estão as resistências.': { action: 'analysis' },
    'análise do bitcoin no diário': { action: 'analysis', coin: 'BTC', tf: '1D' },
    'mostra o solana no 4 horas': { action: 'show', coin: 'SOL', tf: '4H' },
    'semana': { action: 'timeframe', tf: '1W' },
    'no semanal': { action: 'timeframe', tf: '1W' },
    'volta': { action: 'back' },
    'where is the resistance': { action: 'analysis' },
  };
  for (const [phrase, want] of Object.entries(cases)) assert.deepEqual(parseIntent(phrase), want, phrase);
});

test('vague or unknown amounts and coins are asked back, never guessed', () => {
  for (const p of ['compra um pouco de bitcoin', 'buy some bitcoin', 'compra bitcoin', 'compra 0,1 btc'])
    assert.equal(parseIntent(p).action, 'unknown', p);
  assert.equal(parseIntent('compra 50 de shibainu').reason, 'coin');
});

test('signature matches HMAC-SHA256/Base64 of timestamp+METHOD+path+body', () => {
  const args = { timestamp: '2020-12-08T09:08:57.715Z', method: 'get', path: '/api/v5/account/balance?ccy=BTC', secret: 's' };
  const want = crypto.createHmac('sha256', 's').update('2020-12-08T09:08:57.715ZGET/api/v5/account/balance?ccy=BTC').digest('base64');
  assert.equal(sign(args), want);
});

test('every request carries the demo header; private calls need a key', async () => {
  const seen = [];
  const fetchFn = async (url, opt) => { seen.push({ url, opt }); return { json: async () => ({ code: '0', data: [{ ok: 1 }] }) }; };
  const pub = new Okx(null, { fetchFn });
  await pub.public('/api/v5/market/ticker', { instId: 'BTC-USDT' });
  assert.equal(seen[0].opt.headers['x-simulated-trading'], '1');
  await assert.rejects(pub.get('/api/v5/account/balance'), /NO_KEY|not configured/);
  const priv = new Okx({ key: 'k', secret: 's', passphrase: 'p' }, { fetchFn });
  await priv.post('/api/v5/trade/order', { a: 1 });
  const h = seen.at(-1).opt.headers;
  assert.equal(h['x-simulated-trading'], '1');
  assert.ok(h['OK-ACCESS-SIGN'] && h['OK-ACCESS-TIMESTAMP'] && h['OK-ACCESS-KEY'] === 'k');
});

function fakeOrders({ holdings = { USDT: 300, BTC: 0.012, SOL: 4 }, now } = {}) {
  const placed = [];
  const o = new Orders({
    market: {
      rules: async (i) => ({ 'BTC-USDT': { minSz: 0.00001, lotSz: 1e-8 }, 'SOL-USDT': { minSz: 0.01, lotSz: 1e-6 } })[i] ?? null,
      ticker: async (i) => ({ 'BTC-USDT': { last: 63000, ask: 63001, bid: 62999 }, 'SOL-USDT': { last: 73, ask: 73.01, bid: 72.99 } })[i],
    },
    account: { holdings: async () => holdings, takerFee: async () => 0.001 },
    place: async (b) => { placed.push(b); return { ordId: '1' }; },
    now,
  });
  return { o, placed };
}

test('buy preview: quote currency, banAmend, clOrdId, nothing sent before confirm', async () => {
  const { o, placed } = fakeOrders();
  const p = await o.preview({ action: 'buy', coin: 'BTC', usd: 50 });
  assert.equal(p.body.tgtCcy, 'quote_ccy');
  assert.equal(p.body.sz, '50');
  assert.equal(p.body.banAmend, true);
  assert.match(p.body.clOrdId, /^[a-zA-Z0-9]{1,32}$/);
  assert.equal(placed.length, 0);
  await o.confirm(p.id);
  assert.equal(placed.length, 1);
  await assert.rejects(o.confirm(p.id), /Nothing to confirm/); // single use
});

test('refusals: no balance, over cap, below minimum, expired preview', async () => {
  const { o } = fakeOrders();
  await assert.rejects(o.preview({ action: 'buy', coin: 'BTC', usd: 500 }), /Not enough USDT/);
  await assert.rejects(o.preview({ action: 'buy', coin: 'XYZ', usd: 5 }), /not tradable/);
  await assert.rejects(o.preview({ action: 'sell', coin: 'SOL', qty: 0.001 }), /minimum/);
  const rich = fakeOrders({ holdings: { USDT: 10_000 } }).o;
  await assert.rejects(rich.preview({ action: 'buy', coin: 'BTC', usd: 5000 }), /capped/);
  let t = 0;
  const late = fakeOrders({ now: () => t }).o;
  const p = await late.preview({ action: 'buy', coin: 'BTC', usd: 10 });
  t = PREVIEW_TTL_MS + 1;
  await assert.rejects(late.confirm(p.id), /expired/);
});

test('sell half rounds down to the lot size', async () => {
  const { o } = fakeOrders();
  const p = await o.preview({ action: 'sell', coin: 'SOL', fraction: 0.5 });
  assert.equal(p.body.sz, '2');
  assert.equal(p.body.tgtCcy, 'base_ccy');
});

test('price alert fires on a crossing, once, then turns off (and can be turned on again)', () => {
  const a = new Alerts({ now: () => 0 });
  const r = a.add({ kind: 'price', coin: 'BTC', direction: 'above', price: 100 });
  assert.equal(a.tick('BTC-USDT', 99).length, 0);   // first price: just learns the side
  assert.equal(a.tick('BTC-USDT', 101).length, 1);  // crossed up
  assert.equal(a.get(r.id).active, false);
  assert.equal(a.tick('BTC-USDT', 95).length, 0);
  assert.equal(a.tick('BTC-USDT', 101).length, 0);  // off
  a.update(r.id, { active: true });
  a.tick('BTC-USDT', 95);
  assert.equal(a.tick('BTC-USDT', 101).length, 1);
});

test('price alert does not fire for a level the price is already past', () => {
  const a = new Alerts({ now: () => 0 });
  a.add({ kind: 'price', coin: 'BTC', direction: 'below', price: 100 });
  assert.equal(a.tick('BTC-USDT', 90).length, 0);
  assert.equal(a.tick('BTC-USDT', 89).length, 0);
  a.tick('BTC-USDT', 105);                            // back above...
  assert.equal(a.tick('BTC-USDT', 99).length, 1);   // ...and down through it
});

test('repeating price alert re-arms only after moving back past the dead band', () => {
  const a = new Alerts({ now: () => 0 });
  a.add({ kind: 'price', coin: 'BTC', direction: 'above', price: 100, repeat: true });
  a.tick('BTC-USDT', 99);
  assert.equal(a.tick('BTC-USDT', 100.1).length, 1);
  assert.equal(a.tick('BTC-USDT', 99.9).length, 0);  // wobble inside 0.3%: still "over"
  assert.equal(a.tick('BTC-USDT', 100.2).length, 0);
  a.tick('BTC-USDT', 99);                             // really back below
  assert.equal(a.tick('BTC-USDT', 100.5).length, 1);
});

test('move alert: direction, window, at most once per window', () => {
  let t = 0;
  const a = new Alerts({ now: () => t });
  a.add({ kind: 'move', coin: 'SOL', direction: 'down', pct: 0.02, window: '15m' });
  a.tick('SOL-USDT', 100);
  t = 20_000; assert.equal(a.tick('SOL-USDT', 103).length, 0); // up: not this rule
  t = 40_000; assert.equal(a.tick('SOL-USDT', 97).length, 1);
  t = 60_000; assert.equal(a.tick('SOL-USDT', 95).length, 0);  // same window
});

test('auto-buy: fires once on the crossing, capped, and reports its result', () => {
  const fired = [];
  const a = new Alerts({ now: () => 0, emit: (f) => fired.push(f), maxUsd: 1000 });
  assert.throws(() => a.add({ kind: 'buy', coin: 'BTC', direction: 'below', price: 60, usd: 5000 }), /capped/);
  const r = a.add({ kind: 'buy', coin: 'BTC', direction: 'below', price: 60, usd: 100 });
  a.tick('BTC-USDT', 61);
  a.tick('BTC-USDT', 59);
  a.tick('BTC-USDT', 61); a.tick('BTC-USDT', 58);
  assert.equal(fired.length, 1);
  assert.equal(fired[0].usd, 100);
  assert.equal(a.get(r.id).status, 'running');
  assert.throws(() => a.update(r.id, { price: 50 }), /running/);
  a.finish(r.id, { ok: true, result: { qty: 1.7, avgPx: 59 } });
  assert.equal(a.get(r.id).status, 'done');
  assert.deepEqual(a.instIds(), []);
});

test('rules survive a restart; a buy cut mid-order is marked failed', () => {
  let saved = [];
  const a = new Alerts({ save: (r) => (saved = r) });
  const r = a.add({ kind: 'buy', coin: 'ETH', direction: 'above', price: 3000, usd: 50 });
  a.get(r.id).status = 'running';
  const b = new Alerts();
  b.load(JSON.parse(JSON.stringify(saved)));
  assert.equal(b.get(r.id).status, 'failed');
  assert.equal(b.add({ kind: 'price', coin: 'ETH', direction: 'above', price: 1 }).id, 'p2'); // ids keep counting
});

test('announcements: useful types only, no stablecoin noise, whole symbols', () => {
  const ann = [
    { annType: 'latest-events', title: 'Trade BTC to share 200,000 USDT' },
    { annType: 'announcements-delistings', title: 'OKX to delist SOLV spot pairs' },
    { annType: 'announcements-new-listings', title: 'OKX to list SOL perpetual on new market' },
    { annType: 'announcements-trading-updates', title: 'USDT pairs maintenance' },
  ];
  const r = relevant(ann, ['BTC', 'SOL', 'USDT']);
  assert.deepEqual(r.map((x) => x.title), ['OKX to list SOL perpetual on new market']);
});

// ---------- chart reading
import { analyze, ADVICE, pivots, zones, atr } from '../server/analysis.mjs';

/** Candles from a list of closes: small bodies, wicks of 0.4%. */
function fromCloses(closes) {
  return closes.map((c, i) => {
    const o = i ? closes[i - 1] : c;
    return { time: 1_700_000_000 + i * 86400, open: o, close: c, high: Math.max(o, c) * 1.004, low: Math.min(o, c) * 0.996 };
  });
}
const wave = (n, base, amp, period, drift = 0) => Array.from({ length: n }, (_, i) => base + drift * i + amp * Math.sin((2 * Math.PI * i) / period));

test('reading: a range shows resistance on top and support at the bottom, tested several times', () => {
  const c = fromCloses(wave(120, 100, 10, 20));
  const r = analyze(c, 100);
  const res = r.zones.find((z) => z.kind === 'resistance'), sup = r.zones.find((z) => z.kind === 'support');
  assert.ok(res && res.level > 105 && res.touches >= 3, JSON.stringify(res));
  assert.ok(sup && sup.level < 95 && sup.touches >= 3, JSON.stringify(sup));
});

test('reading: a rising market has a rising trend line', () => {
  const c = fromCloses(wave(120, 100, 4, 16, 0.5));
  const r = analyze(c);
  assert.equal(r.trend?.kind, 'up');
  assert.equal(r.structure, 'up');
  assert.match(r.lines.join('\n'), /Rising trend line/);
});

test('reading: a falling market has a falling trend line', () => {
  const c = fromCloses(wave(120, 200, 4, 16, -0.5));
  assert.equal(analyze(c).trend?.kind, 'down');
});

test('reading: every sentence is descriptive, never advice', () => {
  for (const c of [fromCloses(wave(120, 100, 10, 20)), fromCloses(wave(120, 100, 4, 16, 0.5)), fromCloses(wave(120, 200, 4, 16, -0.5))]) {
    for (const line of analyze(c).lines) assert.doesNotMatch(line, ADVICE, line);
  }
  assert.match(analyze(fromCloses([1, 2, 3])).lines[0], /Not enough candles/);
});

test('reading: zones group pivots at the same price', () => {
  const c = fromCloses(wave(100, 50, 5, 25));
  const z = zones(c, atr(c), pivots(c));
  assert.ok(z.some((x) => x.touches >= 3));
});

// ---------- catalog (market cap + categories) and auto-buy as OKX trigger orders
import { Catalog } from '../server/catalog.mjs';
import { Triggers } from '../server/triggers.mjs';

test('catalog: top 100 by market cap, categories match the same coin, not just the symbol', async () => {
  const markets = [
    { id: 'bitcoin', symbol: 'btc', market_cap_rank: 1, market_cap: 1e12 },
    { id: 'pepe', symbol: 'pepe', market_cap_rank: 40, market_cap: 3e9 },
    { id: 'official-trump', symbol: 'trump', market_cap_rank: 135, market_cap: 2e8 },
    { id: 'fake-trump', symbol: 'trump', market_cap_rank: 900, market_cap: 1e6 },
  ];
  const fetch = async (url) => ({ ok: true, status: 200, json: async () =>
    url.includes('category=meme-token') ? [{ id: 'pepe' }, { id: 'fake-trump' }] : url.includes('page=1') ? markets : [] });
  const c = new Catalog({ fetch, gapMs: 0 });
  const okxCoins = [{ coin: 'TRUMP', vol: 5 }, { coin: 'PEPE', vol: 9 }, { coin: 'BTC', vol: 1 }, { coin: 'NEWCOIN', vol: 99 }];
  assert.deepEqual((await c.section(okxCoins, 'all')).map((r) => r.coin), ['BTC', 'PEPE', 'TRUMP', 'NEWCOIN']); // no cap: last, by volume
  assert.deepEqual((await c.section(okxCoins, 'top')).map((r) => r.coin), ['BTC', 'PEPE']);
  assert.deepEqual((await c.section(okxCoins, 'meme-token')).map((r) => r.coin), ['PEPE']); // fake-trump is not OKX's TRUMP
});

test('auto-buy on OKX: a trigger order, market, in dollars, checked before it is sent', async () => {
  const sent = [];
  const okx = { post: async (path, body) => { sent.push([path, body]); return [{ algoId: 'A1' }]; }, get: async () => [] };
  const t = new Triggers({
    okx, alerts: null, maxUsd: 1000,
    account: { mode: 'demo', holdings: async () => ({ USDT: 500 }) },
    market: { rules: async () => ({ minSz: 0.00001 }), ticker: async () => ({ last: 62000 }) },
  });
  await assert.rejects(t.create({ coin: 'BTC', usd: 600, price: 60000 }), /Not enough USDT/);
  await assert.rejects(t.create({ coin: 'BTC', usd: 2000, price: 60000 }), /capped/);
  await t.create({ coin: 'btc', usd: 100, price: 60000 });
  const [path, body] = sent[0];
  assert.equal(path, '/api/v5/trade/order-algo');
  assert.deepEqual({ ...body, algoClOrdId: undefined }, { instId: 'BTC-USDT', tdMode: 'cash', side: 'buy', ordType: 'trigger', sz: '100', tgtCcy: 'quote_ccy', triggerPx: '60000', triggerPxType: 'last', orderPx: '-1', algoClOrdId: undefined });
  await t.cancel('A1', 'BTC');
  assert.deepEqual(sent[1], ['/api/v5/trade/cancel-algos', [{ algoId: 'A1', instId: 'BTC-USDT' }]]);
});

test('auto-buy in rehearsal: the local engine, direction from the current price', async () => {
  const alerts = new Alerts();
  const t = new Triggers({
    okx: null, alerts, maxUsd: 1000,
    account: { mode: 'rehearsal', holdings: async () => ({ USDT: 300 }) },
    market: { rules: async () => ({ minSz: 0.00001 }), ticker: async () => ({ last: 62000 }) },
  });
  await t.create({ coin: 'BTC', usd: 50, price: 60000 });
  const [item] = await t.list();
  assert.equal(item.status, 'waiting');
  assert.equal(alerts.list()[0].direction, 'below');
});
