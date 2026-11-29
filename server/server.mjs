// Backend of the G2 app: accounts (email + password), each with its own OKX key, alerts and settings (space.mjs),
// speech-to-text, and the prices socket every account shares. The app talks to it over HTTP + SSE.
//
// Published, the app runs inside the Even app's WebView and calls this server cross-origin (whitelisted in app.json),
// so: sessions are bearer tokens (no cookies), CORS is open (no ambient credentials to steal: a page without the
// token gets nothing), and the live link (SSE) takes a one-minute ticket instead of the token in its URL.
// Behind a TLS proxy in production (HOST=127.0.0.1, the proxy terminates HTTPS); see README.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Okx } from './okx.mjs';
import { Market, livePublic } from './market.mjs';
import { Catalog, CATEGORIES } from './catalog.mjs';
import { buildCoinIndex } from './intent.mjs';
import { analyze, ADVICE } from './analysis.mjs';
import * as stt from './stt.mjs';
import { icon } from './icons.mjs';
import { Fx, CURRENCIES } from './fx.mjs';
import { Accounts, AuthError, Limiter, bearer, normEmail } from './auth.mjs';
import { Mail } from './mail.mjs';
import { Vault } from './vault.mjs';
import { createSpace } from './space.mjs';
import { checkKey, keyField } from './okxkey.mjs';
import { Telegram } from './telegram.mjs';

try { process.loadEnvFile(new URL('../.env', import.meta.url)); } catch { /* no .env: development defaults */ }

const PORT = Number(process.env.PORT || 8796);
const HOST = process.env.HOST || '127.0.0.1';
// "Try the demo": the account anyone can open without signing up (OKX demo key connected, locked against changes)
const DEMO_EMAIL = normEmail(process.env.DEMO_EMAIL ?? '');
const DATA_DIR = process.env.DATA_DIR || path.join(os.homedir(), '.local', 'share', 'okx-g2');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const accounts = new Accounts({ dir: DATA_DIR });
const mail = new Mail({ log: (...a) => log(...a) });
const vault = new Vault({ dir: DATA_DIR, log });
const userDir = (uid) => path.join(DATA_DIR, 'users', uid);
const telegram = new Telegram({ dir: DATA_DIR, log });

// ---------- shared by every account: public market data
const publicOkx = new Okx(null);
const spaces = new Map(); // uid -> space (or the promise of one, while it starts)
const market = new Market(publicOkx, { log, onTick: (t) => { for (const s of spaces.values()) if (!(s instanceof Promise)) s.onTick(t); } });
const catalog = new Catalog({ log, file: path.join(DATA_DIR, 'catalog.json') });
const fx = new Fx({ okx: publicOkx });
const STABLES = new Set(['USDC', 'USDG', 'DAI', 'FDUSD', 'PYUSD', 'TUSD', 'USDE', 'RLUSD', 'EURC', 'USD1']);
let tickersCache = { at: 0, rows: [] };
/** Every spot coin quoted in USDT (no stablecoins), most traded first. Cached 15 s: it is one call for ~500 pairs. */
async function allCoins() {
  if (Date.now() - tickersCache.at > 15_000) {
    const all = await publicOkx.public('/api/v5/market/tickers', { instType: 'SPOT' });
    // a pair the demo market lists but never traded has no price there: the real market's, or out of the list
    const dead = all.some((t) => t.instId.endsWith('-USDT') && !(+t.last > 0));
    const real = dead ? new Map((await liveTickers().catch(() => [])).map((t) => [t.instId, t])) : new Map();
    tickersCache = { at: Date.now(), rows: all
      .filter((t) => t.instId.endsWith('-USDT') && !STABLES.has(t.instId.split('-')[0]))
      .map((t) => (+t.last > 0 ? { ...t, quiet: !(+t.vol24h > 0) } : real.get(t.instId)))
      .filter((t) => +t?.last > 0)
      .map((t) => ({ coin: t.instId.split('-')[0], last: +t.last, chg24h: +t.open24h ? +t.last / +t.open24h - 1 : 0, vol: +t.volCcy24h || 0, ...(t.quiet && { quiet: true }) }))
      .sort((a, b) => b.vol - a.vol) };
  }
  return tickersCache.rows;
}
let liveCache = { at: 0, rows: [] };
let liveRaw = { at: 0, rows: null };
/** The real market's spot tickers as OKX sends them, cached 15 s (shared by the two lists). */
async function liveTickers() {
  if (!liveRaw.rows || Date.now() - liveRaw.at > 15_000) liveRaw = { at: Date.now(), rows: await livePublic('/api/v5/market/tickers', { instType: 'SPOT' }) };
  return liveRaw.rows;
}
/**
 * The REAL market's spot tickers (public, no key, no demo header), most traded first. Everything else follows OKX's
 * demo market, where the account trades; "what moved the most" is a question about the real market, and the demo
 * market's thin coins swing thousands of percent on nothing.
 */
async function liveCoins() {
  if (Date.now() - liveCache.at > 60_000) {
    liveCache = { at: Date.now(), rows: (await liveTickers())
      .filter((t) => t.instId.endsWith('-USDT') && !STABLES.has(t.instId.split('-')[0]) && +t.open24h > 0)
      .map((t) => ({ coin: t.instId.split('-')[0], last: +t.last, chg24h: +t.last / +t.open24h - 1, vol: +t.volCcy24h || 0 }))
      .sort((a, b) => b.vol - a.vol) };
  }
  return liveCache.rows;
}
async function mustBeTraded(coin) {
  const c = String(coin ?? '').toUpperCase();
  if (!(await allCoins()).some((x) => x.coin === c)) throw new Error(`${c || 'That coin'} is not traded against USDT on OKX`);
}
let coinIndex = { at: 0, index: null };
/** Every coin OKX trades + names from the catalog (Top 100), rebuilt every 5 min. */
async function coinsForSpeech() {
  if (coinIndex.index && Date.now() - coinIndex.at < 300_000) return coinIndex.index;
  const tickers = (await allCoins().catch(() => [])).map((c) => c.coin);
  // names only for the Top 100 that OKX trades: the whole catalog (1,000 coins, many not on OKX) took common words
  // ("bora" -> BORA, "movement" -> MOVE, "stable", "safe") and could sell a coin nobody named
  const traded = new Set(tickers);
  const named = [...catalog.top.bySymbol].filter(([sym, c]) => c.rank <= 100 && traded.has(sym));
  coinIndex = { at: Date.now(), index: buildCoinIndex({ tickers, catalog: named }) };
  return coinIndex.index;
}
const candlesOf = (coin, bar, limit, until) => market.candles(coin, bar, limit, until);
/** The socket follows what any account needs. */
function rewatch() {
  const all = new Set();
  for (const s of spaces.values()) if (!(s instanceof Promise)) for (const i of s.wants()) all.add(i);
  market.watch([...all]);
}
const shared = { market, catalog, allCoins, liveCoins, coinsForSpeech, mustBeTraded, candlesOf, fx, publicOkx, rewatch,
  notify: (uid, text) => telegram.notify(uid, text) };

/** The account's space, started on first use (its OKX key from the vault, or rehearsal). */
async function spaceOf(uid) {
  const s = spaces.get(uid);
  if (s) return s;
  const p = createSpace({ uid, dir: userDir(uid), creds: vault.read(userDir(uid)), shared, log })
    .then((made) => { spaces.set(uid, made); return made; }, (e) => { spaces.delete(uid); throw e; });
  spaces.set(uid, p);
  return p;
}
async function restartSpace(uid, reason) {
  const old = spaces.get(uid);
  spaces.delete(uid);
  (old instanceof Promise ? await old.catch(() => null) : old)?.dispose(reason);
  await spaceOf(uid);
  rewatch();
}

// ---------- the live link: a ticket (one use, one minute) so the token never sits in a URL
const tickets = new Map(); // ticket -> { uid, exp }
function newTicket(uid) {
  const t = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();
  for (const [k, v] of tickets) if (v.exp < now) tickets.delete(k);
  tickets.set(t, { uid, exp: now + 60_000 });
  return t;
}

// ---------- routes every signed-in account can call that don't depend on the account
const sharedRoutes = {
  'GET /api/analysis': async (_, q) => {
    const coin = String(q.get('coin') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const bar = ['15m', '1H', '4H', '1D', '1W'].includes(q.get('bar')) ? q.get('bar') : '1D';
    const c = await candlesOf(coin, bar, 200);
    const last = (await market.ticker(`${coin}-USDT`).catch(() => null))?.last ?? c.at(-1)?.close;
    const r = analyze(c, last);
    r.lines = r.lines.filter((l) => !ADVICE.test(l)); // belt and braces: a reading never reads as advice
    return { coin, bar, ...r };
  },
  'GET /api/candles': async (_, q) => {
    // OHLCV, oldest first. Recent: /market/candles (up to 300). Older than `until` (ms): /market/history-candles.
    const coin = String(q.get('coin') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const bar = ['15m', '1H', '4H', '1D', '1W'].includes(q.get('bar')) ? q.get('bar') : '1H';
    const until = Number(q.get('until')) || 0;
    const limit = Math.min(until ? 100 : 300, Math.max(10, Number(q.get('limit')) || 24));
    return candlesOf(coin, bar, limit, until);
  },
  'GET /api/currencies': async () => CURRENCIES,
  'GET /api/quiet': () => market.quietCoins(), // demo prices frozen (no trade in 24 h): the app flags them

  'GET /api/catalog': async () => ({ sections: [{ id: 'top', name: 'Top 100' }, ...CATEGORIES, { id: 'all', name: 'All' }], source: 'CoinGecko' }),
};

// ---------- the app itself (dist/, from `npm run build`), on the same address as the API: one public origin, one
// tunnel or proxy in front, nothing else of the machine reachable. Only files inside dist/; anything else gets the app.
const DIST = path.resolve(process.env.DIST_DIR || new URL('../dist', import.meta.url).pathname);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon', '.webp': 'image/webp', '.txt': 'text/plain',
  '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.jpg': 'image/jpeg' }; // the QR reader (zxing); the right type lets the phone compile it while it downloads
function serveApp(urlPath, res, range = '') {
  let rel = '';
  try { rel = decodeURIComponent(urlPath); } catch { rel = '/'; }
  // the address alone is the page about Blick (dist/landing/); the app lives at /app (and any other path, as before)
  if (rel === '/' || rel === '/index.html') rel = '/landing/index.html';
  let file = path.resolve(DIST, '.' + path.posix.normalize('/' + rel));
  if (file !== DIST && !file.startsWith(DIST + path.sep)) file = DIST;
  let st = null;
  try { st = fs.statSync(file); } catch { /* not a file: the app */ }
  if (!st || st.isDirectory()) { file = path.join(DIST, 'index.html'); try { st = fs.statSync(file); } catch { st = null; } }
  if (!st) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('App not built: npm run build'); return; }
  const hashed = file.startsWith(path.join(DIST, 'assets') + path.sep); // vite names them by content
  const media = file.startsWith(path.join(DIST, 'media') + path.sep); // the page's footage: changes only with a deploy
  const head = {
    'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : media ? 'public, max-age=3600' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
  };
  // video needs byte ranges (Safari won't play without them; every browser seeks with them)
  const m = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (m && (m[1] || m[2])) {
    let start = m[1] ? Number(m[1]) : Math.max(0, st.size - Number(m[2]));
    let end = m[1] && m[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
    if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }).end(); return; }
    res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
    fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
    return;
  }
  res.writeHead(200, { ...head, 'Content-Length': st.size });
  // a file replaced by a rebuild while it is read: end the response instead of leaving it open
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-OKX-G2',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Max-Age': '600',
};

async function readBody(req, max) {
  const parts = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > max) throw new AuthError('Too long', 413); parts.push(c); }
  // decoded once: a character split between two chunks stays whole
  const raw = Buffer.concat(parts).toString('utf8');
  try { return raw ? JSON.parse(raw) : {}; } catch { throw new AuthError('Bad request'); }
}

// Who is asking, for the limits below: Cloudflare's header when the request came through the tunnel (it connects from
// this machine), the socket's address otherwise. Not trusted from anywhere else: a client can't pick its own address.
const clientIp = (req) => {
  const peer = req.socket.remoteAddress ?? '';
  const local = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
  return (local && String(req.headers['cf-connecting-ip'] ?? '')) || peer || 'local';
};
const authTries = new Limiter({ max: 30, windowMs: 10 * 60_000 });  // sign-in, codes, email change: per address
const signupsFrom = new Limiter({ max: 5, windowMs: 60 * 60_000 }); // new accounts per address
const voiceBusy = new Set(); // accounts with a recording being read (one at a time each)
/** Errors from our own checks and from OKX carry a message for people; a bug's (TypeError...) never reaches the app. */
const BUG = [TypeError, RangeError, ReferenceError, SyntaxError];
const publicMessage = (e) => (e.okxMsg ?? (BUG.some((B) => e instanceof B) ? 'Something went wrong. Try again' : e.message));

const server = http.createServer(async (req, res) => {
  let query;
  try { query = new URL(req.url, 'http://x').searchParams; } catch { res.writeHead(400).end(); return; } // e.g. "GET http://a:99999/"
  const urlPath = req.url.split('?')[0];
  const json = (status, out) => res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS }).end(JSON.stringify(out));
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS).end(); return; }
  // a call that takes over a second goes to the log (urlPath only: no query, no body, no account data)
  const t0 = Date.now();
  if (urlPath !== '/api/events') res.on('finish', () => { const ms = Date.now() - t0; if (ms > 1000) log(`slow ${req.method} ${urlPath} ${ms} ms (${res.statusCode})`); });

  // ---- icons: public (a coin's logo is nobody's secret, and an <img> can't send the token)
  if (req.method === 'GET' && urlPath.startsWith('/api/icon/')) {
    let name = '';
    try { name = decodeURIComponent(urlPath.slice('/api/icon/'.length)); } catch { /* malformed: no icon */ }
    const png = name ? await icon(name).catch(() => null) : null;
    if (!png) { res.writeHead(404, { 'Cache-Control': 'max-age=86400', ...CORS }).end(); return; }
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=604800', ...CORS }).end(png);
    return;
  }

  // ---- the live link
  if (req.method === 'GET' && urlPath === '/api/events') {
    const t = tickets.get(String(query.get('ticket') ?? ''));
    tickets.delete(String(query.get('ticket') ?? ''));
    if (!t || t.exp < Date.now() || !accounts.emailOf(t.uid)) { res.writeHead(401, CORS).end(); return; }
    const space = await spaceOf(t.uid).catch(() => null);
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (!space?.attach(req, res)) res.writeHead(503, CORS).end();
    return;
  }

  // ---- sign-in (open)
  const token = bearer(req);
  if (urlPath.startsWith('/api/auth/')) {
    try {
      if (req.method === 'GET' && urlPath === '/api/auth/state') {
        const uid = accounts.session(token);
        return json(200, { signedIn: Boolean(uid), email: uid ? accounts.emailOf(uid) : null });
      }
      if (req.method !== 'POST') return json(404, { error: 'Not found' });
      if (urlPath !== '/api/auth/logout') authTries.hit(clientIp(req));
      const b = await readBody(req, 2_000);
      if (urlPath === '/api/auth/signup') {
        signupsFrom.hit(clientIp(req));
        const r = await accounts.signup(b.email, b.password);
        log(`[${r.uid.slice(0, 6)}] account created`);
        return json(200, { ok: true, token: r.token });
      }
      if (urlPath === '/api/auth/login') {
        const r = await accounts.login(b.email, b.password);
        log(`[${r.uid.slice(0, 6)}] signed in`);
        return json(200, { ok: true, token: r.token });
      }
      if (urlPath === '/api/auth/demo') {
        if (!DEMO_EMAIL) return json(404, { error: 'The demo is not available right now' });
        const r = accounts.demoSession(DEMO_EMAIL);
        log(`[${r.uid.slice(0, 6)}] demo session opened`);
        return json(200, { ok: true, token: r.token });
      }
      if (urlPath === '/api/auth/logout') { accounts.logout(token); return json(200, { ok: true }); }
      // the shared demo account: nobody can take it (email, password) away from the others
      if (DEMO_EMAIL && ['/api/auth/forgot', '/api/auth/reset', '/api/auth/email'].includes(urlPath)
        && (normEmail(b.email) === DEMO_EMAIL || accounts.session(token) === accounts.uidOf(DEMO_EMAIL))) {
        return json(403, { error: 'The demo account can\'t be changed' });
      }
      if (urlPath === '/api/auth/forgot') {
        const r = accounts.startReset(b.email);
        await mail.code(r.email, r.code, b.lang);
        log(`[${r.uid.slice(0, 6)}] reset code sent`, mail.live ? '' : '(to this log: no mail key)');
        return json(200, { ok: true });
      }
      if (urlPath === '/api/auth/reset') {
        const r = await accounts.finishReset(b.email, b.code, b.password);
        log(`[${r.uid.slice(0, 6)}] password reset by email code; every other session ended`);
        void mail.changed(accounts.emailOf(r.uid), b.lang).catch(() => {});
        return json(200, { ok: true, token: r.token });
      }
      if (urlPath === '/api/auth/email') {
        const uid = accounts.session(token);
        if (!uid) return json(401, { error: 'Sign in', signIn: true });
        return json(200, { ok: true, email: await accounts.setEmail(uid, b.password, b.email) });
      }
      return json(404, { error: 'Not found' });
    } catch (e) {
      if (!(e instanceof AuthError)) log('auth error', e.message);
      else log('auth refused', urlPath.slice(10), e.status ?? 400, e.message);
      const known = e instanceof AuthError || /^Couldn't send the email/.test(e.message);
      return json(e.status ?? 400, { error: known ? e.message : 'Bad request', retryInMs: e.retryInMs, triesLeft: e.triesLeft });
    }
  }

  // ---- everything else: an account
  if (!urlPath.startsWith('/api/')) { if (req.method === 'GET' || req.method === 'HEAD') serveApp(urlPath, res, String(req.headers.range ?? '')); else res.writeHead(404, CORS).end(); return; }
  const uid = accounts.session(token);
  if (!uid) return json(401, { error: 'Sign in', signIn: true });
  try {
    if (req.method === 'POST' && urlPath === '/api/events/ticket') return json(200, { ticket: newTicket(uid) });
    if (req.method === 'GET' && urlPath === '/api/okx') {
      const s = await spaceOf(uid);
      return json(200, { connected: s.mode !== 'rehearsal', mode: s.mode });
    }
    // alerts on Telegram (server/telegram.mjs)
    if (req.method === 'GET' && urlPath === '/api/telegram') return json(200, { available: telegram.on, linked: telegram.linked(uid), bot: telegram.username });
    // the shared demo account keeps its OKX key and stays off Telegram
    if (DEMO_EMAIL && accounts.emailOf(uid) === DEMO_EMAIL && req.method === 'POST'
      && ['/api/okx/connect', '/api/okx/disconnect', '/api/telegram/link'].includes(urlPath)) {
      return json(403, { error: 'The demo account can\'t be changed' });
    }
    // the shared demo account: a language change is for this visitor only (answered, not saved, not pushed to the
    // other visitors); currency and the limit per trade stay fixed, so one visitor can't change them for everyone
    if (DEMO_EMAIL && accounts.emailOf(uid) === DEMO_EMAIL && req.method === 'POST' && urlPath === '/api/settings') {
      const b = await readBody(req, 2_000);
      if (b.currency !== undefined || b.maxOrderUsd !== undefined) return json(403, { error: 'Currency and the limit per trade are fixed in the demo account' });
      const ok = (v) => v === undefined || (typeof v === 'string' && /^(app|[a-z]{2})$/.test(v));
      if (!ok(b.lang) || !ok(b.voice)) return json(400, { error: 'Unknown language' });
      const now = await (await spaceOf(uid)).routes['GET /api/settings']();
      return json(200, { ...now, ...(b.lang ? { lang: b.lang } : {}), ...(b.voice ? { voice: b.voice } : {}) });
    }
    if (req.method === 'POST' && urlPath === '/api/telegram/link') return json(200, { url: telegram.link(uid) });
    if (req.method === 'POST' && urlPath === '/api/telegram/unlink') return json(200, { unlinked: telegram.unlink(uid) });
    if (req.method === 'POST' && urlPath === '/api/okx/connect') {
      const b = await readBody(req, 2_000);
      const creds = { key: keyField(b.key, 'API key'), secret: keyField(b.secret, 'secret key'), passphrase: keyField(b.passphrase, 'passphrase') };
      const info = await checkKey(creds);
      vault.write(userDir(uid), creds);
      log(`[${uid.slice(0, 6)}] OKX demo key connected (${info.perm})`);
      await restartSpace(uid, 'okx');
      return json(200, { ok: true, mode: 'demo' });
    }
    if (req.method === 'POST' && urlPath === '/api/okx/disconnect') {
      vault.remove(userDir(uid));
      log(`[${uid.slice(0, 6)}] OKX key removed`);
      await restartSpace(uid, 'okx');
      return json(200, { ok: true, mode: 'rehearsal' });
    }
    const space = await spaceOf(uid);
    if (req.method === 'POST' && urlPath === '/api/voice') {
      if (voiceBusy.has(uid)) throw Object.assign(new Error('Still reading your last recording'), { status: 429 });
      voiceBusy.add(uid);
      try {
        const parts = []; let size = 0;
        for await (const ch of req) { size += ch.length; if (size > 1_200_000) throw new Error('recording too long'); parts.push(ch); }
        const pcm = Buffer.concat(parts);
        if (pcm.length < 16000) throw new Error('too short');
        return json(200, await space.voice(pcm, query.get('coin') ?? undefined));
      } finally { voiceBusy.delete(uid); }
    }
    const key = `${req.method} ${urlPath}`;
    const handler = space.routes[key] ?? sharedRoutes[key];
    if (!handler) return json(404, { error: 'Not found' });
    const body = req.method === 'POST' ? await readBody(req, 10_000) : {};
    return json(200, await handler(body, query));
  } catch (e) {
    log('error', urlPath, e.message);
    return json(e.status ?? 400, { error: publicMessage(e) });
  }
});

// accounts that exist start now: their alerts and auto-buys watch the market with no app open
for (const uid of accounts.ids()) await spaceOf(uid).catch((e) => log(`[${uid.slice(0, 6)}] could not start:`, e.message));
rewatch();
if (fs.existsSync(path.join(DATA_DIR, 'auth.json'))) log('Old single-user data found in', DATA_DIR, '- after signing up, run: node tools/import-legacy.mjs <your email>');
void telegram.start();
stt.warmUp().then(() => log(`speech model ready: ${stt.MODEL}`), (e) => log('speech model failed to load:', e.message));
void catalog.warm();
server.listen(PORT, HOST, () => log(`server on http://${HOST}:${PORT} · ${accounts.ids().length} account(s) · mail ${mail.live ? 'on' : 'to the log'}`));
process.on('SIGINT', () => { market.close(); telegram.stop(); server.close(); process.exit(0); });
process.on('unhandledRejection', (e) => log('unhandled', e?.message ?? e));
process.on('uncaughtException', (e) => log('uncaught', e?.message ?? e));
