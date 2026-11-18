// Alert engine. Runs on the server so it keeps working while the glasses app is closed.
// Price alerts fire ONCE and disarm (the price wobbles around the level: the simulation fired twice in 30 s).
// Move alerts (x% in a window) have a cooldown per rule.

export class Alerts {
  constructor({ now = () => Date.now(), emit = () => {} } = {}) {
    this.now = now; this.emit = emit;
    this.rules = new Map();
    this.windows = new Map(); // instId -> [[t, px]]
    this.seq = 0;
  }

  /** { coin, direction: 'above'|'below', price } -> rule id */
  addPrice({ coin, direction, price }) {
    const id = `p${++this.seq}`;
    this.rules.set(id, { id, kind: 'price', instId: `${coin}-USDT`, coin, direction, price, armed: true });
    return id;
  }

  /** { coin, pct (0.02 = 2%), windowMs, cooldownMs } -> rule id */
  addMove({ coin, pct, windowMs = 60_000, cooldownMs = 5 * 60_000 }) {
    const id = `m${++this.seq}`;
    this.rules.set(id, { id, kind: 'move', instId: `${coin}-USDT`, coin, pct, windowMs, cooldownMs, lastFired: -Infinity });
    return id;
  }

  remove(id) { return this.rules.delete(id); }
  list() { return [...this.rules.values()]; }
  instIds() { return [...new Set(this.list().map((r) => r.instId))]; }

  /** Feed one ticker update. Returns the alerts fired by it. */
  tick(instId, px) {
    const t = this.now();
    const longest = Math.max(60_000, ...this.list().filter((r) => r.kind === 'move' && r.instId === instId).map((r) => r.windowMs));
    const w = this.windows.get(instId) ?? [];
    w.push([t, px]);
    while (w.length && w[0][0] < t - longest) w.shift();
    this.windows.set(instId, w);

    const fired = [];
    for (const r of this.rules.values()) {
      if (r.instId !== instId) continue;
      if (r.kind === 'price' && r.armed && (r.direction === 'above' ? px >= r.price : px <= r.price)) {
        r.armed = false;
        fired.push({ rule: r.id, kind: 'price', coin: r.coin, direction: r.direction, level: r.price, px, text: `${r.coin} ${r.direction} ${r.price}: now ${px}` });
        this.rules.delete(r.id); // one-shot
      }
      if (r.kind === 'move' && t - r.lastFired >= r.cooldownMs) {
        const start = w.find(([wt]) => wt >= t - r.windowMs);
        if (!start) continue;
        const change = px / start[1] - 1;
        if (Math.abs(change) >= r.pct) {
          r.lastFired = t;
          fired.push({ rule: r.id, kind: 'move', coin: r.coin, change, minutes: Math.round(r.windowMs / 60000), px, text: `${r.coin} ${change > 0 ? '+' : ''}${(change * 100).toFixed(1)}% in ${Math.round(r.windowMs / 60000)} min: ${px}` });
        }
      }
    }
    for (const f of fired) this.emit(f);
    return fired;
  }
}
