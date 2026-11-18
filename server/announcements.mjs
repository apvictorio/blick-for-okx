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

export async function fetchAnnouncements(okx, pages = 2) {
  const out = [];
  for (let page = 1; page <= pages; page++) {
    const [d] = await okx.public('/api/v5/support/announcements', { page });
    out.push(...(d?.details ?? []));
  }
  return out;
}
