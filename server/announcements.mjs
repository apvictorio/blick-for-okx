// OKX announcements that matter to what the user holds. Most announcements are promotions, and titles
// mention stablecoins as prize currency, so: only useful types, no stablecoins, symbol as a whole word.

export const USEFUL_TYPES = new Set([
  'announcements-new-listings',
  'announcements-delistings',
  'announcements-trading-updates',
  'announcements-deposit-withdrawal-suspension-resumption',
]);
const STABLES = new Set(['USDT', 'USDC', 'DAI', 'FDUSD', 'TUSD', 'USDG', 'PYUSD']);

export function relevant(announcements, coins) {
  const wanted = coins.filter((c) => !STABLES.has(c));
  return announcements
    .filter((a) => USEFUL_TYPES.has(a.annType))
    .map((a) => ({ ...a, coins: wanted.filter((c) => new RegExp(`(^|[^A-Za-z0-9])${c}([^A-Za-z0-9]|$)`).test(a.title)) }))
    .filter((a) => a.coins.length)
    // "GMT on the Solana network" is about GMT, not SOL: a coin that only appears after "on the" is a network
    .filter((a) => a.coins.some((c) => !new RegExp(`on the ${c}|${c} network`, 'i').test(a.title) || a.coins.length > 1));
}

// public endpoint with a tight rate limit: one fetch every 5 minutes serves every account
let annCache = { at: 0, pages: 0, rows: null };
export async function fetchAnnouncements(okx, pages = 2) {
  if (annCache.rows && annCache.pages >= pages && Date.now() - annCache.at < 300_000) return annCache.rows;
  const rows = await fetchPages(okx, pages);
  annCache = { at: Date.now(), pages, rows };
  return rows;
}
async function fetchPages(okx, pages) {
  const out = [];
  for (let page = 1; page <= pages; page++) {
    const [d] = await okx.public('/api/v5/support/announcements', { page });
    out.push(...(d?.details ?? []));
  }
  return out;
}
