import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { sign, Okx } from '../server/okx.mjs';
import { Orders, PREVIEW_TTL_MS } from '../server/orders.mjs';
import { Alerts } from '../server/alerts.mjs';
import { relevant } from '../server/announcements.mjs';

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

function fakeOrders({ holdings = { USDT: 300, BTC: 0.012, SOL: 4 }, now, limit } = {}) {
  const placed = [];
  const o = new Orders({
    limit,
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
  // the limit per trade is the person's (Settings): none by default, refused above it when set
  const rich = fakeOrders({ holdings: { USDT: 10_000 } }).o;
  assert.ok(await rich.preview({ action: 'buy', coin: 'BTC', usd: 5000 }));
  const capped = fakeOrders({ holdings: { USDT: 10_000 }, limit: () => 1000 }).o;
  await assert.rejects(capped.preview({ action: 'buy', coin: 'BTC', usd: 5000 }), /limit of \$1,000\.00 per trade/);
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
  assert.throws(() => a.add({ kind: 'buy', coin: 'BTC', direction: 'below', price: 60, usd: 5000 }), /limit of/);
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

test('catalog: old market caps answer at once and refresh behind (nobody waits ~36 s for CoinGecko)', async () => {
  let t = 0, calls = 0, release;
  const gate = new Promise((ok) => { release = ok; });
  const fetch = async (url) => { calls++; if (calls > 4) await gate; // 4 pages per load
    return { ok: true, status: 200, json: async () => (url.includes('page=1') ? [{ id: 'bitcoin', symbol: 'btc', market_cap_rank: calls > 4 ? 2 : 1, market_cap: 1 }] : []) }; };
  const c = new Catalog({ fetch, gapMs: 0, now: () => t });
  assert.equal((await c.ranks()).get('BTC').rank, 1); // empty: the first load is waited for
  t = 31 * 60_000;                                     // 31 min later: stale
  assert.equal((await c.ranks()).get('BTC').rank, 1); // answered with the old data, the refresh hangs behind
  release();
  await c.loading;
  assert.equal((await c.ranks()).get('BTC').rank, 2); // and then it is the new one
});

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
  await assert.rejects(t.create({ coin: 'BTC', usd: 2000, price: 60000 }), /limit of/);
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

test('trigger list: OKX leaves tgtCcy empty, a market buy is dollars and a market sell is coins', () => {
  const t = new Triggers({ okx: null, account: { mode: 'demo' }, market: null, alerts: null });
  const base = { algoId: '1', instId: 'BTC-USDT', triggerPx: '50000', ordPx: '-1', tgtCcy: '', state: 'live', cTime: '1', triggerTime: '0' };
  const buy = t.item({ ...base, side: 'buy', sz: '20' });
  assert.equal(buy.usd, 20); assert.equal(buy.qty, null);
  const sell = t.item({ ...base, side: 'sell', sz: '0.5' });
  assert.equal(sell.qty, 0.5); assert.equal(sell.usd, null);
  assert.equal(t.item({ ...base, side: 'buy', sz: '0.5', tgtCcy: 'base_ccy' }).qty, 0.5);
});

import { Accounts, bearer } from '../server/auth.mjs';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { Vault } from '../server/vault.mjs';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'okxg2-auth-'));

test('accounts: sign up by email, sign in, sessions per account, wrong tries lock per email, unknown email says so', async () => {
  const dir = tmp();
  let t = 1_000_000;
  const a = new Accounts({ dir, now: () => t });
  await assert.rejects(a.signup('not-an-email', 'correct horse'), /valid email/);
  await assert.rejects(a.signup('me@example.com', 'short'), /At least 8/);
  const me = await a.signup(' Me@Example.com ', 'correct horse');
  const you = await a.signup('you@example.com', 'battery staple');
  assert.notEqual(me.uid, you.uid);
  await assert.rejects(a.signup('me@example.com', 'another one'), /already an account/);
  assert.equal(a.session(me.token), me.uid);
  assert.equal(a.session(you.token), you.uid);
  const disk = fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8');
  assert.ok(!disk.includes('correct horse') && !disk.includes(me.token));   // only hashes on disk
  // a restart keeps sessions
  const b = new Accounts({ dir, now: () => t });
  assert.equal(b.session(me.token), me.uid);
  // wrong password and unknown email answer the same
  await assert.rejects(b.login('me@example.com', 'nope nope'), (e) => e.status === 401 && e.message === 'Wrong email or password' && e.triesLeft === 4);
  await assert.rejects(b.login('ghost@example.com', 'nope nope'), (e) => e.status === 404 && /no account with this email/.test(e.message));
  for (let i = 0; i < 3; i++) await assert.rejects(b.login('me@example.com', 'nope nope'), (e) => e.status === 401);
  await assert.rejects(b.login('me@example.com', 'nope nope'), (e) => e.retryInMs === 30_000);
  await assert.rejects(b.login('me@example.com', 'correct horse'), (e) => e.status === 429);  // locked even with the right one
  assert.equal((await b.login('you@example.com', 'battery staple')).uid, you.uid);            // other emails unaffected
  t += 30_001;
  const s2 = await b.login('ME@example.com', 'correct horse');
  assert.equal(s2.uid, me.uid);
  b.logout(s2.token);
  assert.equal(b.session(s2.token), null);
  t += 31 * 86_400_000;
  assert.equal(b.session(me.token), null);                                                    // 30 days
  assert.equal(bearer({ headers: { authorization: `Bearer ${me.token}` } }), me.token);
  assert.equal(bearer({ headers: { authorization: 'Bearer short' } }), '');
  fs.rmSync(dir, { recursive: true });
});

test('forgot password: code to the account email, unknown emails told, new password ends that account\'s sessions', async () => {
  const dir = tmp();
  let t = 5_000_000;
  const a = new Accounts({ dir, now: () => t });
  const me = await a.signup('lucas.test@example.com', 'first password');
  const you = await a.signup('you@example.com', 'battery staple');
  assert.throws(() => a.startReset('ghost@example.com'), (e) => e.status === 404);          // no account: says so
  const r = a.startReset('Lucas.Test@example.com');
  assert.match(r.code, /^\d{6}$/); assert.equal(r.uid, me.uid);
  assert.ok(!fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8').includes(`"${r.code}"`));
  assert.throws(() => a.startReset('lucas.test@example.com'), (e) => e.status === 429);    // one a minute
  const wrong = r.code === '000000' ? '111111' : '000000';
  await assert.rejects(a.finishReset('lucas.test@example.com', wrong, 'new password 1'), (e) => e.status === 401 && e.triesLeft === 4);
  await assert.rejects(a.finishReset('ghost@example.com', r.code, 'new password 1'), (e) => e.status === 410);
  const s2 = await a.finishReset('lucas.test@example.com', r.code, 'new password 1');
  assert.equal(a.session(me.token), null);                                                    // old session out
  assert.equal(a.session(s2.token), me.uid);
  assert.equal(a.session(you.token), you.uid);                                                // other accounts untouched
  await assert.rejects(a.finishReset('lucas.test@example.com', r.code, 'again password'), (e) => e.status === 410);
  // five wrong codes kill it; expiry
  t += 61_000; let c = a.startReset('lucas.test@example.com').code;
  const bad = c === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i++) await assert.rejects(a.finishReset('lucas.test@example.com', bad, 'whatever 123'), (e) => e.status === 401);
  await assert.rejects(a.finishReset('lucas.test@example.com', bad, 'whatever 123'), (e) => e.status === 410);
  t += 61_000; c = a.startReset('lucas.test@example.com').code; t += 15 * 60_000 + 1;
  await assert.rejects(a.finishReset('lucas.test@example.com', c, 'whatever 123'), /expired/);
  // changing the email: the password, and not one another account has
  await assert.rejects(a.setEmail(me.uid, 'wrong pass 1', 'b@example.com'), /Wrong email or password/);
  await assert.rejects(a.setEmail(me.uid, 'new password 1', 'you@example.com'), /already an account/);
  assert.equal(await a.setEmail(me.uid, 'new password 1', 'Bob@example.com'), 'bob@example.com');
  assert.equal((await a.login('bob@example.com', 'new password 1')).uid, me.uid);
  fs.rmSync(dir, { recursive: true });
});

test('vault: OKX keys sealed per account, unreadable with another secret, never in plain text on disk', () => {
  const dir = tmp();
  const v = new Vault({ secret: 'one secret', dir });
  const creds = { key: 'k-123', secret: 's-456', passphrase: 'p-789' };
  v.write(path.join(dir, 'u1'), creds);
  assert.deepEqual(v.read(path.join(dir, 'u1')), creds);
  assert.ok(!fs.readFileSync(path.join(dir, 'u1', 'okx.json'), 'utf8').includes('s-456'));
  assert.equal(new Vault({ secret: 'another', dir }).read(path.join(dir, 'u1')), null);
  assert.equal(v.read(path.join(dir, 'nobody')), null);
  v.remove(path.join(dir, 'u1'));
  assert.equal(v.read(path.join(dir, 'u1')), null);
  fs.rmSync(dir, { recursive: true });
});

import { Mail } from '../server/mail.mjs';
test('mail: Resend call with the code in the subject; no key = written to the log, not sent', async () => {
  const calls = [];
  const m = new Mail({ key: 're_x', from: 'OKX on G2 <no-reply@example.com>', log: () => {}, fetchFn: async (url, o) => { calls.push({ url, o }); return { ok: true, json: async () => ({}) }; } });
  await m.code('me@example.com', '123456', 'pt');
  assert.equal(calls[0].url, 'https://api.resend.com/emails');
  assert.equal(calls[0].o.headers.Authorization, 'Bearer re_x');
  const body = JSON.parse(calls[0].o.body);
  assert.deepEqual(body.to, ['me@example.com']); assert.match(body.subject, /^123456 é seu código/); assert.match(body.text, /15 minutos/);
  const logged = [];
  const dev = new Mail({ key: '', from: '', log: (s) => logged.push(s), fetchFn: async () => { throw new Error('must not send'); } });
  await dev.code('me@example.com', '654321', 'en');
  assert.match(logged[0], /not configured[\s\S]*654321/);
  const bad = new Mail({ key: 'k', from: 'f', log: () => {}, fetchFn: async () => ({ ok: false, status: 403, json: async () => ({ message: 'domain' }) }) });
  await assert.rejects(bad.code('a@b.co', '1', 'en'), /Couldn't send/);
});

import { normalize as normNews } from '../server/news.mjs';
test('news: OKX items normalized (coins with sentiment, unknown sentiment = neutral, only http links, importance)', () => {
  const n = normNews({ id: 9, cTime: '1795090569000', title: ' BTC news ', summary: 's', sourceUrl: 'javascript:alert(1)', importance: 'high',
    ccySentiments: [{ ccy: 'btc', sentiment: 'bullish' }, { ccy: 'ETH', sentiment: 'weird' }], ccyList: ['BTC', 'SOL'] });
  assert.deepEqual(n.coins, [{ ccy: 'BTC', sentiment: 'bullish' }, { ccy: 'ETH', sentiment: 'neutral' }, { ccy: 'SOL', sentiment: 'neutral' }]);
  assert.equal(n.url, ''); assert.equal(n.title, 'BTC news'); assert.equal(n.importance, 'high'); assert.equal(n.time, 1795090569000);
  assert.equal(normNews({ title: 't', sourceUrl: 'https://x.y/z' }).url, 'https://x.y/z');
});

import { Telegram } from '../server/telegram.mjs';
test('telegram: one-use link code ties a chat to an account, /stop unties, alerts go only to the linked chat', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'okxg2-tg-'));
  const sent = [];
  const fetchFn = async (url, o) => {
    const method = url.split('/').pop(), body = JSON.parse(o.body);
    if (method === 'getMe') return { json: async () => ({ ok: true, result: { username: 'okxg2_bot' } }) };
    if (method === 'sendMessage') { sent.push(body); return { json: async () => ({ ok: true, result: {} }) }; }
    return { json: async () => ({ ok: true, result: [] }) };
  };
  const tg = new Telegram({ token: 't', dir, fetchFn });
  assert.throws(() => tg.link('u1'), /not set up/);
  tg.username = 'okxg2_bot'; // as start() would (without its polling loop)
  const url = tg.link('u1');
  assert.match(url, /^https:\/\/t\.me\/okxg2_bot\?start=[A-Za-z0-9_-]+$/);
  const code = url.split('=')[1];
  await tg.handle({ chat: { id: 42, type: 'group' }, text: `/start ${code}` });         // groups: ignored
  assert.equal(tg.linked('u1'), false);
  await tg.handle({ chat: { id: 42, type: 'private' }, text: `/start ${code}` });
  assert.equal(tg.linked('u1'), true);
  await tg.handle({ chat: { id: 7, type: 'private' }, text: `/start ${code}` });         // one use
  assert.match(sent.at(-1).text, /expired/);
  await tg.notify('u1', 'BTC rose above $70,000');
  await tg.notify('u2', 'not linked: nothing sent');
  assert.deepEqual(sent.filter((m) => /BTC|not linked/.test(m.text)).map((m) => m.chat_id), [42]);
  assert.ok(JSON.parse(fs.readFileSync(path.join(dir, 'telegram.json'), 'utf8')).links.u1 === 42);
  // the same chat linking another account moves it (one account per chat)
  const code2 = tg.link('u2').split('=')[1];
  await tg.handle({ chat: { id: 42, type: 'private' }, text: `/start ${code2}` });
  assert.equal(tg.linked('u1'), false); assert.equal(tg.linked('u2'), true);
  await tg.handle({ chat: { id: 42, type: 'private' }, text: '/stop' });
  assert.equal(tg.linked('u2'), false);
  fs.rmSync(dir, { recursive: true });
});
