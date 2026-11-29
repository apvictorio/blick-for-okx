// Chart reading, in plain code: support/resistance zones, a trend line, structure and a few robust patterns.
// No AI: the same chart always gives the same reading, every level comes from the candles, and every sentence
// comes from a fixed template that DESCRIBES the chart (where price reacted, how often). It never says buy, sell,
// target or "will". That keeps it useful and keeps it from becoming financial advice.

/** Average true range: the yardstick for "close enough" on this chart. */
export function atr(c, n = 14) {
  const tr = c.slice(1).map((x, i) => Math.max(x.high - x.low, Math.abs(x.high - c[i].close), Math.abs(x.low - c[i].close)));
  const last = tr.slice(-n);
  return last.length ? last.reduce((a, b) => a + b, 0) / last.length : 0;
}

/** Swing highs and lows: a candle whose high (low) is the extreme of the k candles on each side. */
export function pivots(c, k = 3) {
  const highs = [], lows = [];
  for (let i = k; i < c.length - k; i++) {
    const win = c.slice(i - k, i + k + 1);
    if (c[i].high === Math.max(...win.map((x) => x.high)) && !highs.some((p) => i - p.i <= k)) highs.push({ i, time: c[i].time, price: c[i].high });
    if (c[i].low === Math.min(...win.map((x) => x.low)) && !lows.some((p) => i - p.i <= k)) lows.push({ i, time: c[i].time, price: c[i].low });
  }
  return { highs, lows };
}

/** Pivots that sit at about the same price become one zone; touches = how many times price turned there. */
export function zones(c, a, piv = pivots(c)) {
  const pts = [...piv.highs, ...piv.lows].sort((x, y) => x.price - y.price);
  // a zone has a maximum width measured from its first pivot: grouping neighbour-to-neighbour would chain
  // pivots into one huge band (seen on real BTC 1D: a "zone" 6,500 wide, tested 13x)
  const groups = [];
  for (const p of pts) {
    const g = groups.at(-1);
    const span = Math.max(a * 0.8, p.price * 0.006);
    if (g && p.price - g[0].price <= span) g.push(p); else groups.push([p]);
  }
  return groups.map((g) => ({
    lo: Math.max(0, Math.min(...g.map((p) => p.price)) - a * 0.15),
    hi: Math.max(...g.map((p) => p.price)) + a * 0.15,
    level: g.reduce((s, p) => s + p.price, 0) / g.length,
    touches: g.length,
    lastTime: Math.max(...g.map((p) => p.time)),
  }));
}

/** Rising lows (or falling highs) at the end of the chart, joined by a line price has respected. */
export function trendLine(c, a, piv = pivots(c)) {
  const pick = (pts, rising) => {
    let run = pts.slice(-1);
    for (let j = pts.length - 2; j >= 0 && run.length < 4; j--) {
      const ok = rising ? pts[j].price < run[0].price : pts[j].price > run[0].price;
      if (!ok) break;
      run = [pts[j], ...run];
    }
    if (run.length < 2) return null;
    const [p1, p2] = [run[0], run.at(-1)];
    const slope = (p2.price - p1.price) / (p2.i - p1.i);
    const at = (i) => p1.price + slope * (i - p1.i);
    // respected: no close beyond the line by more than one ATR since it started
    for (let i = p1.i; i < c.length; i++) {
      if (rising ? c[i].close < at(i) - a : c[i].close > at(i) + a) return null;
    }
    if (p2.i < c.length * 0.55) return null; // too old to matter now
    return { kind: rising ? 'up' : 'down', from: { i: p1.i, time: p1.time, price: p1.price }, to: { i: p2.i, time: p2.time, price: p2.price }, slope, touches: run.length };
  };
  const up = pick(piv.lows, true), down = pick(piv.highs, false);
  if (up && down) return up.to.i >= down.to.i ? up : down;
  return up ?? down;
}

export function structure(piv) {
  const [h1, h2] = piv.highs.slice(-2), [l1, l2] = piv.lows.slice(-2);
  if (!h2 || !l2) return 'unclear';
  if (h2.price > h1.price && l2.price > l1.price) return 'up';
  if (h2.price < h1.price && l2.price < l1.price) return 'down';
  return 'range';
}

/** Only patterns that are easy to verify: double top / bottom and a range. */
export function pattern(c, a, piv, struct) {
  const near = (x, y) => Math.abs(x - y) <= Math.max(a * 0.6, x * 0.005);
  const [h1, h2] = piv.highs.slice(-2), [l1, l2] = piv.lows.slice(-2);
  const last = c.at(-1).close;
  const recent = (p) => p.i >= c.length - 30; // a pattern that finished long ago is history, not a reading of now
  if (h1 && h2 && recent(h2) && h2.i - h1.i >= 5 && near(h1.price, h2.price)) {
    const trough = Math.min(...c.slice(h1.i, h2.i + 1).map((x) => x.low));
    if (Math.max(h1.price, h2.price) - trough >= 1.5 * a && last < h2.price && last >= trough - 2 * a) return { kind: 'double-top', level: (h1.price + h2.price) / 2 }; // only while price is still around it
  }
  if (l1 && l2 && recent(l2) && l2.i - l1.i >= 5 && near(l1.price, l2.price)) {
    const peak = Math.max(...c.slice(l1.i, l2.i + 1).map((x) => x.high));
    if (peak - Math.min(l1.price, l2.price) >= 1.5 * a && last > l2.price && last <= peak + 2 * a) return { kind: 'double-bottom', level: (l1.price + l2.price) / 2 };
  }
  if (struct === 'range') {
    const recent = c.slice(-20);
    const lo = Math.min(...recent.map((x) => x.low)), hi = Math.max(...recent.map((x) => x.high));
    if (hi - lo <= 4 * a) return { kind: 'range', lo, hi };
  }
  return null;
}

// significant digits below 100: a stablecoin's zone reads 0.9998-1.000, not 1.00-1.00
const fmt = (v) => (v >= 1000 ? Math.round(v).toLocaleString('en-US') : v >= 100 ? v.toFixed(2) : v.toPrecision(4));
const day = (t) => new Date(t * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** The whole reading. candles: oldest first, { time (s), open, high, low, close }. */
export function analyze(candles, price) {
  price ??= candles?.at(-1)?.close;
  if (!candles || candles.length < 20) return { zones: [], trend: null, structure: 'unclear', pattern: null, lines: ['Not enough candles for a reading yet.'] };
  const a = atr(candles);
  const piv = pivots(candles);
  // only zones that matter from here: within 40% of the price (a weekly chart reaches years back)
  const all = zones(candles, a, piv).filter((z) => Math.abs(z.level - price) <= price * 0.4);
  const inside = all.filter((z) => z.lo <= price && price <= z.hi && z.touches >= 2).sort((x, y) => y.touches - x.touches)[0];
  const pickSide = (above) => all
    .filter((z) => z !== inside && (above ? z.lo > price : z.hi < price))
    .sort((x, y) => Math.abs(x.level - price) - Math.abs(y.level - price))
    .filter((z, _, arr) => z.touches >= 2 || arr.every((o) => o.touches < 2))
    .slice(0, 2);
  const res = pickSide(true).map((z, i) => ({ ...z, kind: 'resistance', name: `R${i + 1}` }));
  const sup = pickSide(false).map((z, i) => ({ ...z, kind: 'support', name: `S${i + 1}` }));
  const trend = trendLine(candles, a, piv);
  const struct = structure(piv);
  const pat = pattern(candles, a, piv, struct);

  // descriptive templates only (see the header)
  const lines = [];
  if (pat?.kind === 'double-top') lines.push(`Double top near ${fmt(pat.level)}`);
  if (pat?.kind === 'double-bottom') lines.push(`Double bottom near ${fmt(pat.level)}`);
  if (pat?.kind === 'range') lines.push(`Range between ${fmt(pat.lo)} and ${fmt(pat.hi)}`);
  if (trend) lines.push(`${trend.kind === 'up' ? 'Rising' : 'Falling'} trend line since ${day(trend.from.time)} · ${trend.touches} touches`);
  else if (struct === 'up') lines.push('Higher highs and higher lows');
  else if (struct === 'down') lines.push('Lower highs and lower lows');
  if (inside) lines.push(`Price is inside a zone ${fmt(inside.lo)}-${fmt(inside.hi)} · tested ${inside.touches}×`);
  for (const z of [...res.slice(0, 1), ...sup.slice(0, 1), ...res.slice(1), ...sup.slice(1)]) {
    lines.push(`${z.kind === 'resistance' ? 'Resistance' : 'Support'} ${fmt(z.lo)}-${fmt(z.hi)} · tested ${z.touches}×`);
  }
  const zonesOut = [...res, ...sup, ...(inside ? [{ ...inside, kind: 'inside', name: 'Z' }] : [])];
  return { atr: a, price, zones: zonesOut, trend, structure: struct, pattern: pat, lines };
}

/** Words that would turn a reading into advice. Templates never produce them; this guards future edits. */
export const ADVICE = /\b(buy|sell|target|will|should|entry|stop.?loss|take.?profit|compre|venda|alvo|vai)\b/i;
