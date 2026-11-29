// Coin icons: the same ones the OKX app shows, from OKX's own CDN (by lowercase ticker). Fetched once per coin by the
// backend and kept on disk, so the phone never waits on the CDN twice; a coin OKX has no icon for is remembered for a week.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CDN = 'https://static.okx.com/cdn/oksupport/asset/currency/icon/';
const DIR = process.env.ICON_DIR || path.join(os.homedir(), '.cache', 'okx-g2', 'icons');
const MISSING_TTL_MS = 7 * 24 * 60 * 60_000;
const inflight = new Map();
// coins with no icon: in memory, not as files (the route is public: made-up tickers must not fill the disk)
const missing = new Map(); // ticker -> when OKX said it has none
const MISSING_MAX = 20_000;
const MISSES_PER_MIN = 200; // the first Top 100 alone asks for ~60
let window0 = 0, lookups = 0;

/** PNG bytes of a coin's icon, or null when OKX has none. */
export function icon(coin, { fetchFn = globalThis.fetch, dir = DIR } = {}) {
  const c = String(coin).toUpperCase();
  if (!/^[A-Z0-9]{1,15}$/.test(c)) return Promise.resolve(null);
  const file = path.join(dir, `${c}.png`);
  try { return Promise.resolve(fs.readFileSync(file)); } catch { /* not cached yet */ }
  if (Date.now() - (missing.get(c) ?? 0) < MISSING_TTL_MS) return Promise.resolve(null);
  if (inflight.has(c)) return inflight.get(c);
  // a flood of made-up tickers must not turn into a flood of CDN calls and files: past the limit, no icon (not remembered)
  if (Date.now() - window0 > 60_000) { window0 = Date.now(); lookups = 0; }
  if (++lookups > MISSES_PER_MIN) return Promise.resolve(null);
  const p = (async () => {
    try {
      const r = await fetchFn(CDN + c.toLowerCase() + '.png', { signal: AbortSignal.timeout(8000) });
      const ok = r.ok && /^image\//.test(r.headers.get('content-type') ?? '');
      if (!ok) {
        if (missing.size >= MISSING_MAX) missing.delete(missing.keys().next().value); // the oldest goes
        missing.set(c, Date.now());
        return null;
      }
      fs.mkdirSync(dir, { recursive: true });
      const buf = Buffer.from(await r.arrayBuffer());
      fs.writeFileSync(file, buf);
      return buf;
    } catch { return null; } // network trouble: not remembered as missing, tried again next time
    finally { inflight.delete(c); }
  })();
  inflight.set(c, p);
  return p;
}
