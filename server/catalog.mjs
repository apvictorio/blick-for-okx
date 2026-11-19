// Coin catalog: which OKX coins are in the top 100 by market cap, and which belong to each category
// (Layer 1, Meme, AI...). OKX's public API has prices and volume but no market cap or sectors, so those two
// come from CoinGecko's public API (no key needed; COINGECKO_API_KEY raises the rate limit). Prices stay OKX's.
//
// Symbols are ambiguous (many tokens are called "TRUMP"): a symbol maps to the CoinGecko coin with the largest
// market cap, and a category only counts a coin when it is that same CoinGecko coin.

import fs from 'node:fs';
import path from 'node:path';

const CG = 'https://api.coingecko.com/api/v3';
const MARKETS_TTL = 30 * 60_000, CATEGORY_TTL = 12 * 60 * 60_000; // ranks move; category lists barely do
// keyless, CoinGecko allows only a few calls a minute (and punishes bursts); a free demo key allows 30
const GAP_MS = process.env.COINGECKO_API_KEY ? 2_500 : 12_000;
const RETRY_MS = 60_000;
const TOP_PAGES = 4; // 4 x 250 = top 1000 by market cap

/** Shown in this order. ids are CoinGecko category ids. */
export const CATEGORIES = [
  { id: 'layer-1', name: 'Layer 1' },
  { id: 'layer-2', name: 'Layer 2' },
  { id: 'meme-token', name: 'Meme' },
  { id: 'artificial-intelligence', name: 'AI' },
  { id: 'decentralized-finance-defi', name: 'DeFi' },
  { id: 'real-world-assets-rwa', name: 'RWA' },
  { id: 'gaming', name: 'Gaming' },
  { id: 'depin', name: 'DePIN' },
  { id: 'privacy-coins', name: 'Privacy' },
  { id: 'exchange-based-tokens', name: 'Exchange tokens' },
];

export class Catalog {
  constructor({ fetch: f = globalThis.fetch, now = () => Date.now(), key = process.env.COINGECKO_API_KEY, log = () => {}, file = null, gapMs = GAP_MS, retryMs = RETRY_MS } = {}) {
    Object.assign(this, { fetch: f, now, key, log, file, gapMs, retryMs });
    this.top = { at: 0, bySymbol: new Map() }; // SYMBOL -> { id, rank, mcap }
    this.cats = new Map();                      // category id -> { at, ids: Set<cg id> }
    this.loading = null;
    this.queue = Promise.resolve();
    this.lastCall = 0;
    this.restore();
  }

  /** Cache on disk: a restart doesn't spend the rate limit again. */
  restore() {
    if (!this.file) return;
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.top = { at: d.top.at, bySymbol: new Map(d.top.entries) };
      for (const [id, c] of Object.entries(d.cats ?? {})) this.cats.set(id, { at: c.at, ids: new Set(c.ids) });
    } catch { /* first run */ }
  }
  persist() {
    if (!this.file) return;
    const cats = Object.fromEntries([...this.cats].map(([id, c]) => [id, { at: c.at, ids: [...c.ids] }]));
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify({ top: { at: this.top.at, entries: [...this.top.bySymbol] }, cats }));
  }

  /** One call at a time, spaced; a 429 waits and retries once. */
  get(p) {
    const run = async () => {
      for (let attempt = 0; ; attempt++) {
        const wait = this.lastCall + this.gapMs - this.now();
        if (wait > 0) await sleep(wait);
        this.lastCall = this.now();
        const r = await this.fetch(`${CG}${p}`, { headers: { accept: 'application/json', ...(this.key && { 'x-cg-demo-api-key': this.key }) } });
        if (r.status === 429 && attempt === 0) { this.log(`catalog: rate limited, retrying in ${this.retryMs / 1000} s`); await sleep(this.retryMs); continue; }
        if (!r.ok) throw new Error(`CoinGecko ${r.status}`);
        return r.json();
      }
    };
    const job = this.queue.then(run, run);
    this.queue = job.catch(() => {});
    return job;
  }

  /** Loads market caps, then every category, slowly, so the lists are ready before anyone opens them. */
  async warm() {
    await this.ranks();
    for (const c of CATEGORIES) await this.members(c.id).catch(() => {});
  }

  /**
   * SYMBOL -> { id, rank, mcap } for the top 1000. Stale data is kept if a refresh fails.
   * Old ranks are answered at once and refreshed behind (4 spaced CoinGecko calls take ~36 s keyless, and the
   * first person to open Markets after 30 min used to wait all of it). Only an empty catalog waits.
   */
  async ranks() {
    if (this.now() - this.top.at < MARKETS_TTL && this.top.bySymbol.size) return this.top.bySymbol;
    this.loading ??= (async () => {
      try {
        const pages = [];
        for (let p = 1; p <= TOP_PAGES; p++) pages.push(...(await this.get(`/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=${p}`)));
        const m = new Map();
        for (const c of pages) {
          const s = c.symbol.toUpperCase();
          if (!m.has(s) && c.market_cap_rank) m.set(s, { id: c.id, rank: c.market_cap_rank, mcap: c.market_cap }); // sorted by cap: first = largest
        }
        this.top = { at: this.now(), bySymbol: m };
        this.persist();
      } catch (e) { this.log('catalog: market caps unavailable:', e.message); }
      finally { this.loading = null; }
    })();
    if (!this.top.bySymbol.size) await this.loading;
    return this.top.bySymbol;
  }

  /** CoinGecko ids in a category (its top 250 by market cap). */
  async members(cat) {
    if (!CATEGORIES.some((c) => c.id === cat)) throw new Error('Unknown category');
    const c = this.cats.get(cat);
    if (c && this.now() - c.at < CATEGORY_TTL) return c.ids;
    if (c) { // old list now, a new one behind (same reason as ranks)
      this.catLoading ??= new Map();
      if (!this.catLoading.has(cat)) this.catLoading.set(cat, this.#fetchMembers(cat, c).finally(() => this.catLoading.delete(cat)));
      return c.ids;
    }
    return this.#fetchMembers(cat, c);
  }

  async #fetchMembers(cat, c) {
    try {
      const rows = await this.get(`/coins/markets?vs_currency=usd&category=${cat}&order=market_cap_desc&per_page=250&page=1`);
      const ids = new Set(rows.map((r) => r.id));
      this.cats.set(cat, { at: this.now(), ids });
      this.persist();
      return ids;
    } catch (e) {
      this.log(`catalog: ${cat} unavailable:`, e.message);
      if (c) return c.ids;
      throw new Error('This category is still loading, try again in a minute');
    }
  }

  /**
   * OKX coins (rows with .coin) sorted and filtered for a section:
   * 'all' = by market cap, then coins without one by volume; 'top' = the top 100; a category id = its coins.
   * Each row gets rank and mcap when known.
   */
  async section(coins, section = 'all') {
    const ranks = await this.ranks();
    if (!ranks.size && section !== 'all') throw new Error('Market caps are still loading, try again in a minute');
    let rows = coins.map((c) => ({ ...c, rank: ranks.get(c.coin)?.rank ?? null, mcap: ranks.get(c.coin)?.mcap ?? null }));
    if (section === 'top') rows = rows.filter((r) => r.rank && r.rank <= 100);
    else if (section !== 'all') {
      const ids = await this.members(section);
      rows = rows.filter((r) => ids.has(ranks.get(r.coin)?.id));
    }
    return rows.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || (b.vol ?? 0) - (a.vol ?? 0));
  }
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
