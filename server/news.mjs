// OKX news and sentiment (the "orbit" endpoints the official Agent Trade Kit uses; not in the public docs yet, so they
// are read defensively). They need an API key (demo works); an account without one gets OKX's public announcements.
// Everything is OKX's own text and labels: the app shows them as they come, never as advice.
// One cache for every account: the news are the same for everyone, and OKX should not be asked once per person.

const TTL_MS = 120_000;
const cache = new Map(); // key -> { at, value }
async function cached(key, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return value;
}

const SENTIMENTS = new Set(['bullish', 'bearish', 'neutral']);
/** One news item, in the shape the app uses (unknown fields dropped, missing ones defaulted). */
export function normalize(n) {
  const coins = (n.ccySentiments ?? []).filter((s) => s?.ccy).map((s) => ({ ccy: String(s.ccy).toUpperCase(), sentiment: SENTIMENTS.has(s.sentiment) ? s.sentiment : 'neutral' }));
  for (const c of n.ccyList ?? []) if (c && !coins.some((x) => x.ccy === String(c).toUpperCase())) coins.push({ ccy: String(c).toUpperCase(), sentiment: 'neutral' });
  return {
    id: String(n.id ?? ''),
    time: Number(n.cTime) || 0,
    title: String(n.title ?? '').trim(),
    summary: String(n.summary ?? '').trim(),
    url: /^https?:\/\//.test(n.sourceUrl ?? '') ? n.sourceUrl : '',
    importance: n.importance === 'high' ? 'high' : 'normal',
    coins,
    source: 'okx-news',
  };
}

/** Latest news; with `coin`, the ones about it (OKX matches it as a keyword, so items are kept only if tagged with it). */
export async function news(okx, { coin, limit = 20 } = {}) {
  const c = coin ? String(coin).toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
  return cached(`n:${c}:${limit}`, async () => {
    const [d] = await okx.get('/api/v5/orbit/news-search', { ...(c && { keyword: c }), limit: String(limit) });
    const items = (d?.details ?? []).map(normalize).filter((n) => n.title);
    return c ? items.filter((n) => n.coins.some((x) => x.ccy === c)) : items;
  });
}

/** News on several coins at once (what you hold + your watchlist), newest first, each item once. */
export async function newsFor(okx, coins, perCoin = 6) {
  const lists = await Promise.all(coins.slice(0, 8).map((c) => news(okx, { coin: c, limit: perCoin }).catch(() => [])));
  const seen = new Set();
  return lists.flat().filter((n) => (seen.has(n.id) ? false : seen.add(n.id))).sort((a, b) => b.time - a.time);
}

/** OKX's sentiment on a coin: label, bullish/bearish share, mentions. Null if OKX has none. */
export async function sentiment(okx, coin) {
  const c = String(coin ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!c) return null;
  return cached(`s:${c}`, async () => {
    const [d] = await okx.get('/api/v5/orbit/currency-sentiment-query', { ccy: c });
    const s = d?.details?.[0];
    if (!s?.sentiment) return null;
    return {
      coin: c,
      label: SENTIMENTS.has(s.sentiment.label) ? s.sentiment.label : 'neutral',
      bullish: Number(s.sentiment.bullishRatio) || 0,
      bearish: Number(s.sentiment.bearishRatio) || 0,
      mentions: Number(s.mentionCnt) || 0,
    };
  });
}
