// Speech -> intent, with a small local grammar (Portuguese and English). No AI on the money path:
// anything vague or unknown comes back as a question, never as a guessed amount.
//
// Intents:
//   { action: 'buy',  coin, usd }                       buy USD amount (market, quote currency)
//   { action: 'sell', coin, usd | qty | fraction }      sell USD amount, coin amount, or a fraction of holdings
//   { action: 'alert', coin, direction: 'above'|'below', price }
//   { action: 'price', coin }
//   { action: 'portfolio' }
//   { action: 'show', coin, tf? }                       open a coin (optionally at a timeframe)
//   { action: 'analysis', coin?, tf? }                  support/resistance, trend, pattern (current coin if none)
//   { action: 'timeframe', tf }                         change the chart timeframe of the coin on screen
//   { action: 'back' }
//   { action: 'unknown', reason, ask? }                 ask = what to ask the user back
//
// Speech comes from Whisper, so the text is repaired first (common mis-hearings) and coin names match loosely.

const COINS = {
  bitcoin: 'BTC', btc: 'BTC', 'bitcoins': 'BTC',
  ether: 'ETH', ethereum: 'ETH', eth: 'ETH', 'etherium': 'ETH',
  solana: 'SOL', sol: 'SOL',
  xrp: 'XRP', ripple: 'XRP',
  doge: 'DOGE', dogecoin: 'DOGE',
  okb: 'OKB',
  ton: 'TON', toncoin: 'TON',
  ada: 'ADA', cardano: 'ADA',
};
/** Spellings Whisper produces for coin names (seen in tests with Portuguese speech). */
const COIN_ALIASES = { eterium: 'ETH', etereum: 'ETH', 'éter': 'ETH', eter: 'ETH', etre: 'ETH', 'etéreo': 'ETH', bitcóin: 'BTC', bitcoins: 'BTC', solano: 'SOL', dogi: 'DOGE', dogecoins: 'DOGE' };

/** Repairs for frequent mis-hearings of short commands (Whisper small/base, pt-BR). Harmless on typed text. */
const REPAIRS = [
  [/^vem de\b/, 'vende'], [/^vendi\b/, 'vende'], [/^compro\b/, 'compra'],
  [/\bminha visa\b/, 'me avisa'], [/\bme visa\b/, 'me avisa'], [/\bme avise\b/, 'me avisa'],
  [/\bum dia est[ãa]o\b/, 'onde estão'], [/\bonde (é )?que est[ãa]o\b/, 'onde estão'],
  [/\bca[íi]ra\b/, 'cair'], [/\bbit coin\b/, 'bitcoin'], [/\bdoge coin\b/, 'dogecoin'],
];

/** Command words that are close to coin names ("semana" is 2 edits from "solana"): never fuzzy-matched. */
const NOT_COINS = new Set(['semana', 'semanal', 'metade', 'dolares', 'dólares', 'minutos', 'horas', 'diario', 'diário', 'compra',
  'comprar', 'vende', 'vender', 'venda', 'alerta', 'avisa', 'mostra', 'mostrar', 'abaixo', 'acima', 'quanto', 'preço', 'preco',
  'análise', 'analise', 'padrão', 'formato', 'suporte', 'suportes', 'resistência', 'resistências', 'tendência', 'carteira',
  'dollars', 'weekly', 'daily', 'hours', 'minutes', 'support', 'resistance', 'trend', 'pattern', 'below', 'above', 'show']);

function levenshtein(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

const TF_WORDS = [
  [/\b(semanal|semana|weekly|week|1w)\b/, '1W'],
  [/\b(di[áa]rio|1 dia|um dia|daily|1d)\b/, '1D'],
  [/\b(4 horas|quatro horas|4h|four hours?)\b/, '4H'],
  [/\b(15 minutos|quinze minutos|15 ?m|15 min|fifteen minutes?)\b/, '15m'],
  [/\b(1 hora|uma hora|hor[áa]rio|1h|hourly|one hour)\b/, '1H'],
];
export function findTimeframe(t) { for (const [re, tf] of TF_WORDS) if (re.test(t)) return tf; return null; }

const WORDS = {
  // pt
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, 'três': 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
  vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
  cem: 100, cento: 100, duzentos: 200, trezentos: 300, quatrocentos: 400, quinhentos: 500, mil: 1000,
  // en
  one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  hundred: 100, thousand: 1000,
};

const VAGUE = /\b(um pouco|pouco|algum|alguns|some|a little|a bit|bit of)\b/;
const BUY = /\b(compra|comprar|compre|buy)\b/;
const SELL = /\b(vende|vender|venda|sell)\b/;
const ALERT = /\b(avisa|avise|alerta|alertar|alert|notify|tell me)\b/;
const PRICE = /\b(quanto|pre[çc]o|cota[çc][ãa]o|price|how much)\b/;
const PORTFOLIO = /\b(carteira|portf[óo]lio|portfolio|wallet|saldo|balance)\b/;
const HALF = /\b(metade|half)\b/;
const ALL = /\b(tudo|todo|toda|everything|all)\b/;
const USD = /\b(d[óo]lar(es)?|dollars?|usd|usdt|bucks)\b/;
const DOWN = /\b(cair|caia|cai|abaixo|baixo|menos|below|under|drops?|falls?)\b/;
const ANALYSIS = /\b(resist[êe]ncias?|suportes?|tend[êe]ncias?|an[áa]lise|analisa|analisar|padr[ãa]o|formato|zonas?|support|resistance|trend ?lines?|trend|analysis|analy[sz]e|pattern)\b/;
const SHOW = /\b(mostra|mostrar|mostre|abre|abrir|abra|ver|veja|show|open)\b/;
const BACK = /^(volta|voltar|back|go back|sai|sair)$/;

/** "1.000" / "1,5" / "60 mil" / "cinquenta" -> number, or null. */
export function parseNumber(text) {
  const t = text.trim();
  const digits = t.match(/(\d{1,3}(?:\.\d{3})+|\d+(?:[.,]\d+)?)\s*(mil|k|thousand)?\b/);
  if (digits) {
    let raw = digits[1];
    // "1.000" (pt thousands) vs "0.1" / "1,5" (decimal)
    raw = /^\d{1,3}(\.\d{3})+$/.test(raw) ? raw.replace(/\./g, '') : raw.replace(',', '.');
    return parseFloat(raw) * (digits[2] ? 1000 : 1);
  }
  let n = 0, found = false;
  for (const w of t.split(/[\s-]+/)) {
    if (!(w in WORDS)) continue;
    found = true;
    const v = WORDS[w];
    n = v === 1000 ? (n || 1) * 1000 : v === 100 && w === 'hundred' ? (n || 1) * 100 : n + v;
  }
  return found ? n : null;
}

export function findCoin(text) {
  for (const [word, coin] of Object.entries(COINS)) if (new RegExp(`\\b${word}\\b`).test(text)) return coin;
  // loose match for what speech-to-text makes of coin names: aliases, then "etr..."-like prefixes, then edit distance
  for (const tok of text.split(/[^a-zà-ú0-9]+/).filter(Boolean)) {
    if (COIN_ALIASES[tok]) return COIN_ALIASES[tok];
    if (/^et(r|h|e)[a-z0-9]*$/.test(tok) && tok.length >= 4) return 'ETH';
    if (tok.length >= 5 && !NOT_COINS.has(tok)) for (const [word, coin] of Object.entries(COINS)) if (word.length >= 5 && levenshtein(tok, word) <= 2) return coin;
  }
  return null;
}

/** Text after the coin/"de"/"of"/"at" etc., where the target price usually is. */
function priceAfterKeyword(t) {
  const m = t.match(/\b(de|a|em|at|to|of|for|above|below|acima de|abaixo de)\s+([\d.,]+\s*(mil|k|thousand)?|[a-zà-ú\s-]+)$/);
  return m ? parseNumber(m[2]) : null;
}

export function parseIntent(phrase) {
  let t = phrase.toLowerCase().normalize('NFC').replace(/[?!.,;:](?=\s|$)/g, '').replace(/\s+/g, ' ').trim();
  for (const [re, to] of REPAIRS) t = t.replace(re, to);
  if (!t) return { action: 'unknown', reason: 'empty' };
  if (BACK.test(t)) return { action: 'back' };
  const coin = findCoin(t);

  if (ALERT.test(t)) {
    const price = priceAfterKeyword(t) ?? parseNumber(t);
    if (!coin) return { action: 'unknown', reason: 'coin', ask: 'Which coin?' };
    if (!price) return { action: 'unknown', reason: 'price', ask: `Alert ${coin} at what price?` };
    return { action: 'alert', coin, direction: DOWN.test(t) ? 'below' : 'above', price };
  }
  if (BUY.test(t) || SELL.test(t)) {
    const side = BUY.test(t) ? 'buy' : 'sell';
    if (!coin) return { action: 'unknown', reason: 'coin', ask: 'Which coin?' };
    if (VAGUE.test(t)) return { action: 'unknown', reason: 'amount', ask: `How much ${coin}?` };
    if (side === 'sell' && HALF.test(t)) return { action: 'sell', coin, fraction: 0.5 };
    if (side === 'sell' && ALL.test(t)) return { action: 'sell', coin, fraction: 1 };
    const pct = t.match(/(\d{1,3}(?:[.,]\d+)?)\s*(%|por cento|percent)/);
    if (side === 'sell' && pct) {
      const f = parseFloat(pct[1].replace(',', '.')) / 100;
      return f > 0 && f <= 1 ? { action: 'sell', coin, fraction: f } : { action: 'unknown', reason: 'amount', ask: `How much ${coin}?` };
    }
    const n = parseNumber(t.replace(new RegExp(`\\b(${Object.keys(COINS).join('|')})\\b`, 'g'), ''));
    if (!n || n <= 0) return { action: 'unknown', reason: 'amount', ask: `How much ${coin}?` };
    if (side === 'buy') {
      // buying is always in USD; "compra 0,1 btc" is ambiguous on a market buy, so ask
      if (!USD.test(t) && n < 1) return { action: 'unknown', reason: 'amount', ask: `How many dollars of ${coin}?` };
      return { action: 'buy', coin, usd: n };
    }
    return USD.test(t) ? { action: 'sell', coin, usd: n } : { action: 'sell', coin, qty: n };
  }
  const tf = findTimeframe(t);
  if (ANALYSIS.test(t)) return { action: 'analysis', ...(coin ? { coin } : {}), ...(tf ? { tf } : {}) };
  if (SHOW.test(t) && coin) return { action: 'show', coin, ...(tf ? { tf } : {}) };
  if (tf && !coin) return { action: 'timeframe', tf };
  if (PORTFOLIO.test(t)) return { action: 'portfolio' };
  if (PRICE.test(t) || coin) return coin ? { action: 'price', coin } : { action: 'unknown', reason: 'coin', ask: 'Which coin?' };
  return { action: 'unknown', reason: 'not understood' };
}
