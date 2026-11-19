// Alert engine. Runs on the server so it keeps working while the glasses app is closed.
// Three kinds of rule, all on the OKX price feed:
//   price  {coin, direction: above|below, price, repeat}   fires when the price CROSSES the level that way
//   move   {coin, direction: up|down|any, pct, window}     fires when the price moved pct within the window
//   buy    {coin, direction: above|below, price, usd}      auto-buy: when the price crosses, the server buys usd of coin, once
// Crossing, not "is beyond": a level the price is already past waits for the price to come back and cross it.
// A repeating price alert re-arms only after the price moved back 0.3% (it wobbles around the level).
// Rules are plain data (persisted by the caller through `save`); the crossing state lives only in memory.

export const WINDOWS = { '15m': 15 * 60_000, '1h': 60 * 60_000, '24h': 24 * 60 * 60_000 };
export const HYSTERESIS = 0.003;
const SAMPLE_EVERY_MS = 10_000; // price samples kept for move rules (24 h of them = 8,640 per coin)

export class Alerts {
  constructor({ now = () => Date.now(), emit = () => {}, save = () => {}, maxUsd = 1_000 } = {}) {
    this.now = now; this.emit = emit; this.save = save; this.maxUsd = maxUsd;
    this.rules = new Map();
    this.side = new Map();    // rule id -> 'over' | 'under' (which side of the level the price is on)
    this.samples = new Map(); // instId -> [[t, px]]
    this.seq = 0;
  }

  /** Rules from disk. A buy that was running when the server stopped is marked failed: check OKX. */
  load(rules = []) {
    for (const r of rules) {
      if (r.kind === 'buy' && r.status === 'running') Object.assign(r, { status: 'failed', active: false, error: 'Server stopped during the order. Check your OKX order history.' });
      this.rules.set(r.id, r);
      this.seq = Math.max(this.seq, Number(String(r.id).slice(1)) || 0);
    }
  }

  /** Validates and adds a rule. Returns the rule. Throws Error with a user-facing message. */
  add(spec) {
    const r = clean(spec, this.maxUsd);
    r.id = `${r.kind[0]}${++this.seq}`;
    r.created = this.now();
    this.rules.set(r.id, r);
    this.save(this.list());
    return r;
  }

  /** Edits a rule (same validation as add). Editing or switching a rule on re-arms it. */
  update(id, fields) {
    const old = this.rules.get(id);
    if (!old) throw new Error('No such alert');
    if (old.kind === 'buy' && old.status === 'running') throw new Error('This auto-buy is running right now');
    const r = clean({ ...old, ...fields, kind: old.kind }, this.maxUsd);
    Object.assign(r, { id, created: old.created });
    if (r.active) { delete r.firedAt; if (r.kind === 'buy') { r.status = 'waiting'; delete r.error; delete r.result; } }
    else if (r.kind === 'buy' && old.status !== 'waiting') Object.assign(r, { status: old.status, result: old.result, error: old.error, firedAt: old.firedAt });
    this.side.delete(id);
    this.rules.set(id, r);
    this.save(this.list());
    return r;
  }

  remove(id) { this.side.delete(id); const ok = this.rules.delete(id); if (ok) this.save(this.list()); return ok; }
  get(id) { return this.rules.get(id); }
  list() { return [...this.rules.values()]; }
  /** Coins the price feed must follow: those with an active rule. */
  instIds() { return [...new Set(this.list().filter((r) => r.active).map((r) => `${r.coin}-USDT`))]; }

  /** The server reports how an auto-buy went. */
  finish(id, { ok, result, error }) {
    const r = this.rules.get(id);
    if (!r) return;
    Object.assign(r, ok ? { status: 'done', result } : { status: 'failed', error }, { active: false });
    this.save(this.list());
  }

  /** Feed one ticker update. Returns what fired. */
  tick(instId, px) {
    const t = this.now();
    const coin = instId.split('-')[0];
    const mine = this.list().filter((r) => r.coin === coin && r.active);
    this.sample(instId, t, px, mine);

    const fired = [];
    for (const r of mine) {
      if (r.kind === 'move') {
        const f = this.checkMove(r, instId, t, px);
        if (f) fired.push(f);
        continue;
      }
      if (!this.crossed(r, px)) continue;
      r.firedAt = t;
      if (r.kind === 'price') {
        if (!r.repeat) r.active = false;
        fired.push({ rule: r.id, kind: 'price', coin, direction: r.direction, level: r.price, px, repeat: r.repeat, text: `${coin} ${r.direction === 'above' ? 'rose above' : 'fell below'} ${r.price}: now ${px}` });
      } else if (r.kind === 'buy') {
        r.active = false; r.status = 'running'; // once; the server places the order and calls finish()
        fired.push({ rule: r.id, kind: 'buy', coin, direction: r.direction, level: r.price, px, usd: r.usd, text: `Auto-buy ${coin}: price ${r.direction === 'above' ? 'rose above' : 'fell below'} ${r.price}` });
      }
    }
    if (fired.length) this.save(this.list());
    for (const f of fired) this.emit(f);
    return fired;
  }

  /** True when this tick crosses the rule's level in the rule's direction. */
  crossed(r, px) {
    const up = r.direction === 'above';
    const prev = this.side.get(r.id);
    // over/under with a small dead band on the way back, so a repeating alert doesn't fire on every wobble
    let now = prev;
    if (px >= r.price && up) now = 'over';
    else if (px <= r.price && !up) now = 'under';
    else if (up ? px < r.price * (1 - HYSTERESIS) : px > r.price * (1 + HYSTERESIS)) now = up ? 'under' : 'over';
    else if (prev === undefined) now = px >= r.price ? 'over' : 'under';
    this.side.set(r.id, now);
    return prev !== undefined && prev !== now && now === (up ? 'over' : 'under');
  }

  sample(instId, t, px, mine) {
    const longest = Math.max(0, ...mine.filter((r) => r.kind === 'move').map((r) => WINDOWS[r.window]));
    const s = this.samples.get(instId) ?? [];
    if (!s.length || t - s.at(-1)[0] >= SAMPLE_EVERY_MS) s.push([t, px]);
    else s[s.length - 1][1] = px; // keep the newest price in the last sample
    while (s.length > 1 && s[0][0] < t - longest - SAMPLE_EVERY_MS) s.shift();
    this.samples.set(instId, s);
  }

  /** Move since the start of the window (or since the server has data, if it started later). Repeats at most once per window. */
  checkMove(r, instId, t, px) {
    const w = WINDOWS[r.window];
    if (r.firedAt && t - r.firedAt < w) return null;
    const start = (this.samples.get(instId) ?? []).find(([st]) => st >= t - w);
    if (!start || start[0] === t) return null;
    const change = px / start[1] - 1;
    const hit = r.direction === 'up' ? change >= r.pct : r.direction === 'down' ? change <= -r.pct : Math.abs(change) >= r.pct;
    if (!hit) return null;
    r.firedAt = t;
    return { rule: r.id, kind: 'move', coin: r.coin, change, window: r.window, minutes: Math.round(w / 60_000), px, text: `${r.coin} ${change > 0 ? '+' : ''}${(change * 100).toFixed(1)}% in ${r.window}: ${px}` };
  }
}

/** Only the fields each kind needs, checked. */
function clean(s, maxUsd) {
  const coin = String(s.coin ?? '').toUpperCase();
  if (!/^[A-Z0-9]{2,12}$/.test(coin)) throw new Error('Pick a coin');
  const active = s.active !== false;
  if (s.kind === 'price' || s.kind === 'buy') {
    const price = Number(s.price);
    if (!Number.isFinite(price) || !(price > 0)) throw new Error('Type a price');
    if (!['above', 'below'].includes(s.direction)) throw new Error('Pick rises above or falls below');
    if (s.kind === 'price') return { kind: 'price', coin, direction: s.direction, price, repeat: Boolean(s.repeat), active };
    const usd = Number(s.usd);
    if (!(usd >= 1)) throw new Error('Type how many dollars to buy');
    if (usd > maxUsd) throw new Error(`Auto-buys are capped at $${maxUsd.toLocaleString('en-US')}`);
    return { kind: 'buy', coin, direction: s.direction, price, usd, active, status: s.status ?? 'waiting', ...(s.result && { result: s.result }), ...(s.error && { error: s.error }) };
  }
  if (s.kind === 'move') {
    const pct = Number(s.pct);
    if (!(pct >= 0.001 && pct <= 0.5)) throw new Error('Move between 0.1% and 50%');
    if (!WINDOWS[s.window]) throw new Error('Pick 15 min, 1 hour or 24 hours');
    if (!['up', 'down', 'any'].includes(s.direction)) throw new Error('Pick up, down or either way');
    return { kind: 'move', coin, direction: s.direction, pct, window: s.window, active };
  }
  throw new Error('Unknown alert type');
}
