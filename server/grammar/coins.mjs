// Which coin was said. Speech-to-text writes coin names in many ways ("eterium", "árbitro um", "AKB"), so the
// index holds several names per coin and the matcher tries, in order: exact names (longest first), tickers,
// spelled-out letters ("o k b"), then near spellings of the longer names. Command words are never taken for coins.
import { deaccent, levenshtein } from './text.mjs';

/** Spoken names of the coins people talk about most (works without the catalog; the catalog adds the rest). */
export const SPOKEN = {
  BTC: ['bitcoin', 'bitcoins', 'bit coin', 'bitcoim', 'bitcon', 'btc'],
  ETH: ['ethereum', 'ether', 'eth', 'etherium', 'eterium', 'etereum', 'eter', 'etheriun', 'eteriun', 'etereo', 'ethereo', 'ethe'],
  SOL: ['solana', 'sol', 'solano', 'solanas'],
  XRP: ['xrp', 'ripple', 'x r p', 'xis erre pe'],
  DOGE: ['dogecoin', 'doge', 'doge coin', 'dogi', 'dog coin', 'dogecoins'],
  OKB: ['okb', 'o k b', 'okb token', 'okx token'],
  TON: ['toncoin', 'ton coin', 'the open network'],
  ADA: ['cardano', 'ada'],
  BNB: ['bnb', 'binance coin', 'b n b'],
  TRX: ['tron', 'trx', 'tronix'],
  AVAX: ['avalanche', 'avax'],
  DOT: ['polkadot', 'polka dot', 'dot'],
  LINK: ['chainlink', 'chain link', 'link'],
  LTC: ['litecoin', 'lite coin', 'ltc', 'laitecoin'],
  BCH: ['bitcoin cash', 'bch'],
  SHIB: ['shiba inu', 'shiba', 'shib', 'shibainu'],
  PEPE: ['pepe', 'pepe coin'],
  SUI: ['sui'],
  ARB: ['arbitrum', 'arb'],
  OP: ['optimism'],
  APT: ['aptos', 'apt'],
  NEAR: ['near protocol'],
  UNI: ['uniswap', 'uni swap', 'uni'],
  ATOM: ['cosmos', 'atom'],
  XLM: ['stellar', 'xlm', 'stellar lumens'],
  XMR: ['monero', 'xmr'],
  ZEC: ['zcash', 'z cash', 'zec', 'zi cash'],
  HYPE: ['hyperliquid', 'hyper liquid', 'hype'],
  POL: ['polygon', 'matic', 'pol'],
  FIL: ['filecoin', 'file coin', 'fil'],
  ICP: ['internet computer', 'icp'],
  WLD: ['worldcoin', 'world coin', 'wld'],
  RENDER: ['render', 'render token'],
  INJ: ['injective', 'inj'],
  TIA: ['celestia', 'tia'],
  SEI: ['sei'],
  BONK: ['bonk'],
  WIF: ['dogwifhat', 'dog wif hat', 'dog with hat', 'wif'],
  FLOKI: ['floki'],
  TRUMP: ['trump', 'official trump', 'trump coin'],
  ONDO: ['ondo'],
  ENA: ['ethena', 'ena'],
  AAVE: ['aave', 'ave'],
  JUP: ['jupiter', 'jup'],
  PYTH: ['pyth', 'pyth network'],
  ETC: ['ethereum classic', 'etc'],
  HBAR: ['hedera', 'hbar'],
  ALGO: ['algorand', 'algo'],
  VET: ['vechain', 've chain', 'vet'],
  KAS: ['kaspa', 'kas'],
  STX: ['stacks', 'stx'],
  MKR: ['maker', 'mkr'],
  CRV: ['curve', 'crv'],
  LDO: ['lido', 'ldo'],
  USDT: ['tether', 'usdt'],
  USDC: ['usdc', 'usd coin'],
};

/** Tickers that are also everyday words in pt/en/es: only taken when Whisper wrote them in CAPITALS. */
const WORDY = new Set(['ONE', 'SUN', 'NOT', 'ME', 'ID', 'GAS', 'HOME', 'ACE', 'MEME', 'PEOPLE', 'BOME', 'MOVE', 'TRUE', 'GOAT', 'ZERO',
  'MASK', 'BAND', 'DATA', 'ORDI', 'CAT', 'DOG', 'MAGIC', 'BLUR', 'ARK', 'JOE', 'MINA', 'ROSE', 'SAND', 'MANA', 'FLOW', 'RAY', 'CORE',
  'BIO', 'PUMP', 'TOP', 'LA', 'DE', 'O', 'A', 'E', 'S', 'X', 'T', 'G', 'AI', 'IO', 'UP', 'OM', 'ZK', 'MAX', 'SOON', 'TOWN', 'LOOKS',
  'MOVR', 'PRIME', 'HIGH', 'LOW', 'DOT', 'LINK', 'NEAR', 'UNI', 'OP', 'SOL', 'TON', 'ETC', 'AVE', 'LIDO', 'ALL', 'ANY', 'FOR', 'SET',
  'MEU', 'MY', 'PARA', 'TRADE', 'FUN', 'HOOK', 'EDGE', 'SPEC', 'LIT', 'FORM', 'RED', 'ATH', 'AUCTION', 'LQTY', 'SIGN', 'KITE',
  // seen taken for coins in review: "good NIGHT, buy...", "a SAFE bet", "a TON of"
  'NIGHT', 'SAFE', 'SPACE', 'CITY', 'WIN', 'SKY', 'CHIP', 'MEGA', 'BABY', 'GOOD', 'FREE', 'LOVE', 'BEST', 'LUCK', 'HOPE', 'FIRE',
  'OPEN', 'KEY', 'BIG', 'NEW', 'NOW', 'YES', 'BET', 'REAL', 'BANK', 'CASH', 'COIN', 'TOKEN', 'MOON', 'TIME', 'LINE', 'WAVE', 'ZONE']);
/** Short names that are real words too but people do say for the coin ("compra 50 de sol"): kept as names. */
const SAFE_SHORT = new Set(['sol', 'dot', 'link', 'uni', 'ave']); // not "near" ("if it gets near 60k") nor "ton" ("a ton of")

/**
 * Builds the index. tickers: every coin tradable on OKX (symbols); catalog: [[SYMBOL, {id, rank}]] from CoinGecko
 * (the id is the coin's name in kebab case: "the-open-network", "avalanche-2").
 */
export function buildCoinIndex({ tickers = [], catalog = [] } = {}) {
  const names = new Map(); // spoken name -> SYMBOL (first writer wins: SPOKEN, then catalog by rank)
  const rank = new Map();
  const put = (name, sym) => { const n = deaccent(name.toLowerCase()).trim(); if (n && !names.has(n)) names.set(n, sym); };
  for (const [sym, list] of Object.entries(SPOKEN)) for (const n of list) put(n, sym);
  for (const [sym, c] of catalog) {
    rank.set(sym, c.rank ?? 999);
    const name = String(c.id ?? '').replace(/-\d+$/, '').replace(/-/g, ' ');
    if (name.length >= 4) put(name, sym);
  }
  const symbols = new Set([...Object.keys(SPOKEN), ...tickers.map((t) => t.toUpperCase()), ...catalog.map(([s]) => s)]);
  return { names, symbols, rank, longest: [...names.keys()].sort((a, b) => b.length - a.length) };
}

export const DEFAULT_INDEX = buildCoinIndex();

/**
 * Finds coins in tokens. Returns [{ coin, start, end }] (token positions, end exclusive), left to right.
 * reserved: words that belong to the grammar (never a coin). caps: tokens Whisper wrote in capitals (likely tickers).
 */
export function findCoins(tokens, index, reserved, caps = new Set()) {
  const out = [];
  const used = new Array(tokens.length).fill(false);
  const take = (coin, start, end) => { for (let i = start; i < end; i++) used[i] = true; out.push({ coin, start, end }); };
  const free = (s, e) => { for (let i = s; i < e; i++) if (used[i] || tokens[i].startsWith('#')) return false; return true; };

  // 1. names, longest first (so "bitcoin cash" wins over "bitcoin"); n-grams up to 4 words
  for (let n = 4; n >= 1; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      if (!free(i, i + n)) continue;
      const phrase = tokens.slice(i, i + n).join(' ');
      const sym = index.names.get(phrase);
      if (!sym) continue;
      if (n === 1 && reserved.has(phrase) && !SAFE_SHORT.has(phrase)) continue;
      if (n === 1 && phrase.length <= 3 && WORDY.has(sym) && !SAFE_SHORT.has(phrase) && !caps.has(phrase)) continue;
      take(sym, i, i + n);
    }
  }
  // 2. tickers: "ARB", "pepe"... a capitalized token is a strong hint; a lowercase one must not be a word
  for (let i = 0; i < tokens.length; i++) {
    if (!free(i, i + 1)) continue;
    const t = tokens[i], sym = t.toUpperCase();
    if (!/^[a-z0-9]{2,10}$/.test(t) || /^\d+$/.test(t) || !index.symbols.has(sym)) continue;
    if (caps.has(t) || (!reserved.has(t) && !WORDY.has(sym) && t.length >= 3)) take(sym, i, i + 1);
  }
  // 3. spelled letters: "o k b" -> OKB, "a r b" -> ARB
  for (let i = 0; i < tokens.length; i++) {
    let j = i; while (j < tokens.length && /^[a-z]$/.test(tokens[j]) && !used[j]) j++;
    if (j - i >= 2) { const sym = tokens.slice(i, j).join('').toUpperCase(); if (index.symbols.has(sym)) take(sym, i, j); }
    i = Math.max(i, j - 1);
  }
  // 4. near spellings of names of 5+ letters (one word, or two words glued: "arbitro um" -> "arbitroum")
  for (let n = 2; n >= 1; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      if (!free(i, i + n)) continue;
      const parts = tokens.slice(i, i + n);
      if (parts.some((p) => reserved.has(p) || /^\d/.test(p))) continue;
      const w = parts.join('');
      if (w.length < 5) continue;
      const best = nearest(w, index);
      if (best) take(best, i, i + n);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

function nearest(w, index) {
  const max = w.length >= 8 ? 2 : 1;
  let best = null, bestD = max + 1, tie = false;
  for (const [name, sym] of index.names) {
    const n = name.replace(/ /g, '');
    if (n.length < 5 || Math.abs(n.length - w.length) > max) continue;
    const d = levenshtein(w, n);
    if (d < bestD) { best = sym; bestD = d; tie = false; }
    else if (d === bestD && sym !== best) {
      // two coins equally close: the better ranked one only if clearly bigger, otherwise give up (ask instead)
      const a = index.rank.get(best) ?? 999, b = index.rank.get(sym) ?? 999;
      if (b < a) { best = sym; tie = a - b < 20; } else tie = b - a < 20;
    }
  }
  return bestD <= max && !tie ? best : null;
}
