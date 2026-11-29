// Speech -> intent. One engine, one vocabulary file per language (./lang/*.mjs). No AI on the money path:
// anything vague comes back as a question, never as a guessed amount; every order still needs a tap on the lens.
//
// Pipeline: normalize (no accents, numbers spaced) -> repair Whisper mis-hearings -> find timeframes -> find coins
// -> find what kind of words are there (buy, alert, condition, direction...) -> find numbers and their units -> decide.
//
// Intents (what parseIntent returns; `lang` = the language the words came from):
//   swap      { from, to, qty | usd | fraction }          trade one coin for another (OKX Convert, or two orders via USDT)
//   buy       { coin, usd | qty }                         market buy (qty is converted to USD by the server)
//   sell      { coin, usd | qty | fraction }
//   autobuy   { coin, usd | qty, price }                  OKX trigger order: buy when the price gets there
//   alert     { coin, price, direction: above|below|null } null = the server picks from the current price
//   move      { coin, pct, direction: up|down|any, window: 15m|1h|24h }
//   alerts    { coin? }                                   list alerts
//   unalert   { coin?, all }                              delete alerts
//   watch     { coin, on }                                watchlist add / remove
//   view      { view: home|watchlist|market|alerts }
//   show      { coin, tf? }   analysis { coin?, tf? }   timeframe { tf }   price { coin, bare? }   portfolio   back   help
//   questions (answered with OKX numbers, never advice):
//   perf      { order: best|worst|both, days }           your coins ranked by price change over the days
//   movers    { order: best|worst|both }                 the market's biggest moves, last 24h
//   pnl       { days }                                   what your portfolio gained or lost over the days
//   news      { coin? }   sentiment { coin }   holding { coin }
//   unknown   { reason, ask? }                            reason: empty|coin|amount|price|greet|autosell|not understood
//
// ctx: { langs: ['pt','en','es'], coins: index from buildCoinIndex, coin: the coin on screen (used when none is said) }
import pt from './lang/pt.mjs';
import en from './lang/en.mjs';
import es from './lang/es.mjs';
import fr from './lang/fr.mjs';
import it from './lang/it.mjs';
import de from './lang/de.mjs';
import { normalize, capsOf, phraseMatcher, deaccent } from './text.mjs';
import { findNumbers } from './numbers.mjs';
import { findCoins, DEFAULT_INDEX } from './coins.mjs';

export const LANGS = { pt, en, es, fr, it, de };
export const DEFAULT_LANGS = ['pt', 'en', 'es'];
export { buildCoinIndex } from './coins.mjs';

const CATEGORIES = ['otherMoney', 'negation', 'swap', 'into', 'buy', 'sell', 'alert', 'alertsNoun', 'create', 'remove', 'list', 'watch', 'add', 'condition', 'down', 'up',
  'reach', 'move', 'half', 'all', 'vague', 'usd', 'pct', 'more', 'show', 'analysis', 'price', 'portfolio', 'home', 'market',
  'help', 'back', 'greet', 'token', 'it', 'best', 'worst', 'perf', 'gain', 'loss', 'news', 'sentiment', 'days', 'weeks', 'months', 'have', 'mine'];
/** Small words between an amount and its coin ("50 DE bitcoin", "50 dollars OF bitcoin"). */
const OF = new Set(['de', 'do', 'da', 'dos', 'das', 'of', 'del', 'em', 'in', 'worth', 'en', 'no', 'na',
  'du', 'des', 'd', 'di', 'della', 'dello', 'dei', 'degli', 'delle', 'in', 'von', 'vom', 'an']);

/** Portfolio words that mean the coins one by one, not the whole ("how did my coins do" ranks them). */
const COIN_WORDS = new Set(['minhas moedas', 'meus ativos', 'ativos', 'posicoes', 'my coins', 'my assets', 'assets', 'positions', 'holdings',
  'mis monedas', 'mis activos', 'activos', 'posiciones']);

const cache = new Map();
function grammar(codes) {
  const key = codes.join(',');
  if (cache.has(key)) return cache.get(key);
  const lexes = codes.map((c) => LANGS[c]).filter(Boolean);
  const words = (cat) => lexes.flatMap((l) => l.words[cat] ?? []);
  const G = {
    repairs: lexes.flatMap((l) => l.repairs),
    match: Object.fromEntries(CATEGORIES.map((c) => [c, phraseMatcher(words(c))])),
    tf: ['15m', '1H', '4H', '1D', '1W'].map((tf) => [tf, phraseMatcher(lexes.flatMap((l) => l.timeframes[tf] ?? []))]),
    num: {
      numbers: Object.assign({}, ...lexes.map((l) => l.numbers)),
      multipliers: Object.assign({}, ...lexes.map((l) => l.multipliers ?? {})),
      scales: Object.assign({}, ...lexes.map((l) => l.scales)),
      connectors: new Set(lexes.flatMap((l) => l.connectors)),
      halves: new Set(lexes.flatMap((l) => l.halves)),
      articles: new Set(lexes.flatMap((l) => l.articles)),
      decimals: new Set(lexes.flatMap((l) => l.decimals ?? [])),
    },
    // number words per language: merged, Spanish "once" (11) read "buy once bitcoin hits 60k" as a trigger at $11 and
    // "dos" (2) read "vende o resto dos bitcoins" as 2. Digits, "k", "mil", "million" work in every language.
    numIn: Object.fromEntries(lexes.map((l) => [l.code, null])),
    usd: new Set(words('usd').map((w) => deaccent(w))),
    vocab: Object.fromEntries(lexes.map((l) => [l.code, vocabOf(l)])),
    // which language a sentence is in: its command words, number words and the small words only it has. Without those
    // ("o", "dos" are Portuguese; "el", "los" Spanish), Spanish "dos" (2) made "vende o resto dos bitcoins" Spanish: sell 2
    voters: Object.fromEntries(lexes.map((l) => [l.code, new Set([...[...vocabOf(l)].filter((w) => !BASE.has(w)), ...(FUNCTION[l.code] ?? [])])])),
  };
  for (const l of lexes) G.numIn[l.code] = {
    ...G.num,
    numbers: { ...l.numbers }, connectors: new Set(l.connectors), halves: new Set(l.halves), articles: new Set(l.articles),
    decimals: new Set(l.decimals ?? []),
  };
  // grammar words are never coins ("semana" is two letters from "solana"). Another language's NUMBER words are not
  // reserved, though: Italian "sei" (6) made the SEI coin unsayable, and the order fell back to the coin on screen.
  G.reserved = new Set(Object.values(G.vocab).flatMap((v) => [...v]));
  const numberOnly = (w, code) => lexes.some((l) => l.code !== code && w in l.numbers) && !OF.has(w) && !BASE.has(w)
    && !lexes.some((l) => vocabOf(l, false).has(w));
  G.reservedIn = Object.fromEntries(lexes.map((l) => [l.code, new Set([...G.reserved].filter((w) => G.vocab[l.code].has(w) || !numberOnly(w, l.code)))]));
  cache.set(key, G);
  return G;
}

/** Words every language's vocabulary gets (vocabOf): they say nothing about which language it is. */
const BASE = new Set(['o', 'a', 'os', 'as', 'the', 'el', 'la', 'los', 'las', 'me', 'my', 'meu', 'minha', 'mi', 'mis', 'eu', 'i', 'yo', 'pra', 'para',
  'pro', 'por', 'for', 'to', 'quero', 'want', 'quiero', 'que', 'what', 'com', 'with', 'con', 'no', 'na', 'nos', 'nas', 'is', 'it',
  'how', 'como', 'and', 'or', 'ou', 'all', 'some', 'can', 'please', 'favor', 'agora', 'now', 'ahora', 'ja', 'just']);
/** The small words that tell one language from another. */
const FUNCTION = {
  pt: ['o', 'os', 'do', 'dos', 'da', 'das', 'no', 'na', 'nos', 'nas', 'meu', 'minha', 'meus', 'minhas', 'eu', 'pra', 'pro', 'quero', 'agora', 'com', 'ja'],
  es: ['el', 'los', 'las', 'del', 'al', 'mi', 'mis', 'yo', 'quiero', 'ahora', 'con'],
  en: ['the', 'my', 'i', 'want', 'now', 'with', 'of', 'please', 'it', 'is', 'and', 'what', 'how'],
};

function vocabOf(l, numbers = true) {
  const all = [...Object.values(l.words).flat(), ...Object.values(l.timeframes).flat(),
    ...(numbers ? [...Object.keys(l.numbers), ...Object.keys(l.scales), ...Object.keys(l.multipliers ?? {}), ...l.connectors, ...l.halves, ...l.articles] : []),
    'o', 'a', 'os', 'as', 'the', 'el', 'la', 'los', 'las', 'me', 'my', 'meu', 'minha', 'mi', 'mis', 'eu', 'i', 'yo', 'pra', 'para',
    'pro', 'por', 'for', 'to', 'quero', 'want', 'quiero', 'que', 'what', 'com', 'with', 'con', 'no', 'na', 'nos', 'nas', 'is', 'it',
    'how', 'como', 'and', 'or', 'ou', 'all', 'some', 'can', 'please', 'por favor', 'favor', 'agora', 'now', 'ahora', 'ja', 'just',
    // close to coin names, never coins ("sell EITHER 50 dollars" was ETH)
    'either', 'neither', 'other', 'another', 'whether', 'rather', 'after', 'ever', 'never', 'better', 'letter', 'outro', 'outra'];
  return new Set(all.flatMap((p) => deaccent(p.toLowerCase()).split(' ')));
}

const windowOf = { '15m': '15m', '1H': '1h', '1D': '24h' }; // 4H and 1W have no move-alert window: asked, not changed

const CENTS = new Set(['cent', 'cents', 'centavo', 'centavos', 'centimo', 'centimos', 'centime', 'centimes', 'centesimo', 'centesimi', 'cent']);
/** Questions and what-ifs around a trade, in the three voice languages with a grammar of their own. */
const HYPO = phraseMatcher(['what would', 'what if', 'how much', 'how many', 'can i', 'could i', 'should i', 'would it', 'if i',
  'quanto custa', 'quanto', 'quantos', 'e se', 'se eu', 'posso', 'devo', 'deveria', 'vale a pena',
  'cuanto cuesta', 'cuanto', 'cuantos', 'y si', 'si yo', 'puedo', 'debo', 'deberia', 'vale la pena']);
/** "in 15 minutes", "em 2 horas", "daqui a 10 min": a delay, not a chart timeframe ("no diário" stays a timeframe). */
const IN_TIME = /\b(in|em|en|daqui a|dentro de)\s+(\d+|\w+)\s*(min|mins|minute|minutes|minuto|minutos|hour|hours|hora|horas|h|day|days|dia|dias)\b/;
/** Time said with an order: orders go now (an auto-buy waits for a price, not a time). */
const LATER = phraseMatcher(['tomorrow', 'tonight', 'later', 'next week', 'next month', 'every day', 'every week', 'every month', 'daily', 'each week', 'each day',
  'amanha', 'mais tarde', 'semana que vem', 'proxima semana', 'todo dia', 'todos os dias', 'toda semana', 'todo mes', 'daqui a',
  'manana', 'mas tarde', 'la semana que viene', 'proxima semana', 'cada dia', 'todos los dias', 'cada semana', 'cada mes', 'dentro de']);

export function parseIntent(phrase, ctx = {}) {
  const codes = ctx.langs?.length ? ctx.langs : DEFAULT_LANGS;
  const G = grammar(codes);
  const index = ctx.coins ?? DEFAULT_INDEX;
  let t = normalize(phrase);
  for (const [re, to] of G.repairs) t = t.replace(re, to);
  const lang = detect(t, G, codes);
  const out = (o) => ({ ...o, lang });
  if (!t) return out({ action: 'unknown', reason: 'empty' });
  let tokens = t.split(' ');

  // greetings in front of a command ("oi, compra 50 de bitcoin") go away; a greeting alone is answered as one
  const greet = G.match.greet(tokens);
  if (greet[0]?.start === 0 && greet[0].end < tokens.length) tokens = tokens.slice(greet[0].end);

  // timeframes ("no diario", "15 minutos", "weekly"): found first so their numbers are not amounts
  let tf = null;
  const tfs = G.tf.flatMap(([name, m]) => m(tokens).map((r) => ({ ...r, name }))).sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const taken = new Set();
  for (const r of tfs) {
    if ([...Array(r.end - r.start).keys()].some((k) => taken.has(r.start + k))) continue; // inside a longer one already
    for (let k = r.start; k < r.end; k++) taken.add(k);
    tf ??= r.name;
    tokens = mark(tokens, r.start, r.end, `#tf:${r.name}`);
  }
  // coins
  const coins = findCoins(tokens, index, G.reservedIn[lang] ?? G.reserved, capsOf(phrase));
  for (const c of coins) tokens = mark(tokens, c.start, c.end, `#coin:${c.coin}`);
  const said = coins[0]?.coin ?? null;
  const coin = said ?? ctx.coin ?? null;

  for (const m of G.match.pct(tokens)) tokens = mark(tokens, m.start, m.end, '%');
  const f = Object.fromEntries(CATEGORIES.map((c) => [c, G.match[c](tokens)]));
  const has = (c) => f[c].length > 0;

  // numbers, and what each one is: dollars, percent, an amount of coin
  const unitAt = (j) => (tokens[j] ?? '').startsWith('#coin') || G.usd.has(tokens[j]) || tokens[j] === '%';
  const num = G.numIn[lang] ?? G.num;
  const spans = findNumbers(tokens, num, unitAt, lang).map((s) => ({ ...s, unit: unitOf(s, tokens, f, G) }))
    // a lone "half" before "of"/"my" is half of what you hold ("sell half of my solana"), not 0.5 coins ("half a bitcoin")
    .filter((s) => !(s.end - s.start === 1 && G.num.halves.has(tokens[s.start]) && (OF.has(tokens[s.end]) || ['my', 'meu', 'minha', 'mi'].includes(tokens[s.end]) || s.end >= tokens.length)));
  // "um bitcoin e meio", "one bitcoin and a half": the half belongs to the number before the coin
  const halfUsed = new Set();
  for (const s of spans) {
    if (!(tokens[s.end] ?? '').startsWith('#coin') || !G.num.connectors.has(tokens[s.end + 1])) continue;
    const h = G.num.halves.has(tokens[s.end + 2]) ? s.end + 2 : G.num.articles.has(tokens[s.end + 2]) && G.num.halves.has(tokens[s.end + 3]) ? s.end + 3 : -1;
    if (h > 0) { s.value += 0.5; halfUsed.add(h); }
  }
  // a "half" that is part of a number ("one and a half") is not "half of my coins"
  const inNumber = (i) => halfUsed.has(i) || spans.some((s) => i >= s.start && i < s.end);
  const half = f.half.some((m) => !inNumber(m.start));
  const pct = spans.find((s) => s.unit === 'pct');
  const plain = spans.filter((s) => s.unit !== 'pct');

  const ask = (reason, extra = {}) => out({ action: 'unknown', reason, ...extra });
  const buy = has('buy'), sell = has('sell');
  const order = buy || sell || has('swap');
  // "50 cents of doge": no lexicon knows cents, and the 50 would be dollars
  if (spans.some((s) => CENTS.has(tokens[s.end]))) return ask('currency');
  if (order) {
    // a question or a what-if about a trade is never the trade ("what would happen if I sell 1 eth", "quanto custa comprar...")
    if (HYPO(tokens).length) return ask('question');
    // orders go now: "tomorrow", "every week", "in 15 minutes" would be dropped and the order sent at once
    if (LATER(t.split(' ')).length || IN_TIME.test(t)) return ask('later'); // the words as said ("semana" is also a timeframe)
    // two coins in one order is a correction or two orders ("solana, no, ethereum", "bitcoin and ethereum"): never pick one
    const named = new Set(coins.map((c) => c.coin).filter((c) => c !== 'USDT' && c !== 'USDC'));
    if (!has('swap') && named.size > 1) return ask('two_coins');
    // an order and an alert in one sentence would become an auto-buy ("buy $50 of BTC and set an alert at 70k")
    if (!has('swap') && has('alert') && !has('condition')) return ask('one_thing');
  }

  if (has('help')) return out({ action: 'help' });

  // money in another currency is never taken for dollars ("compra 50 reais de bitcoin")
  if (f.otherMoney.some((m) => spans.some((s) => s.end === m.start || s.start === m.end))) return ask('currency');
  // "não compra, vende", "don't buy", "sell, no wait, buy": a correction or a "don't" is never an order; ask again
  const verbs = [...f.buy, ...f.sell, ...f.swap];
  const negated = f.negation.some((n) => verbs.some((v) => (v.start >= n.end && v.start - n.end <= 1)
    // right after the verb too ("kaufe nicht", "compra pas"), but not pt "no" ("compra no diário" = in the)
    || (n.phrase !== 'no' && n.start >= v.end && n.start - v.end <= 1)));
  if ((buy && sell) || negated) return ask('side');

  // ---- questions: only when nothing in the sentence buys, sells, trades or sets an alert (a question never becomes an order)
  // ("se" inside "se saíram" is not an "if")
  const realCondition = f.condition.some((c) => !f.perf.some((pf) => c.start >= pf.start && c.start < pf.end));
  const question = !buy && !sell && !has('swap') && !has('alert') && !has('alertsNoun') && !realCondition && !has('create') && !has('remove');
  if (question) {
    // "últimos 6 dias", "last 2 weeks", "no mês"; a timeframe word ("hoje", "semana") counts too
    const unitAfter = (sp) => (f.days.some((m) => m.start === sp.end) ? 1 : f.weeks.some((m) => m.start === sp.end) ? 7 : f.months.some((m) => m.start === sp.end) ? 30 : 0);
    const counted = spans.find((sp) => unitAfter(sp));
    let days = counted ? counted.value * unitAfter(counted) : has('months') ? 30 : has('weeks') ? 7 : tf === '1D' ? 1 : tf === '1W' ? 7 : null;
    if (days != null) days = Math.max(1, Math.min(300, Math.round(days))); // OKX gives at most 300 daily candles in one call
    const otherNumbers = spans.filter((sp) => sp !== counted).length;
    const mine = has('mine') || has('portfolio') || has('have');
    if (has('news')) return out({ action: 'news', ...(said ? { coin: said } : {}) });
    if (has('sentiment')) return coin ? out({ action: 'sentiment', coin }) : ask('coin');
    const order = has('best') && !has('worst') ? 'best' : has('worst') && !has('best') ? 'worst' : 'both';
    // best / worst: a ranking. "my" (or "portfolio", "assets") = your coins; without it = the market's movers
    if ((has('best') || has('worst')) && !otherNumbers) return mine ? out({ action: 'perf', order, days: days ?? 7 }) : out({ action: 'movers', order });
    // grew / lost / performed + portfolio: the portfolio as a whole ("carteira", "portfolio"; "my coins" are the coins)
    const whole = f.portfolio.some((m) => !COIN_WORDS.has(m.phrase));
    if ((has('gain') || has('loss') || has('perf')) && whole && !said && !otherNumbers) return out({ action: 'pnl', days: days ?? 7 });
    // "how did my coins do": all of yours, ranked
    if (has('perf') && mine && !said && !otherNumbers) return out({ action: 'perf', order: 'both', days: days ?? 7 });
    if (has('have') && said && !otherNumbers) return out({ action: 'holding', coin: said });
  }

  // the coin next to the amount wins over a coin said elsewhere ("good night, buy 50 dollars OF BITCOIN")
  const coinNear = (s) => s && coins.find((c) => c.start >= s.end && c.start - s.end <= 3)?.coin;
  // a number right after "at"/"a"/"abaixo de"/"hits" is a price, not an amount ("buy sol at 120")
  const AT = new Set(['at', 'a', '@']);
  const priceLike = (s) => AT.has(tokens[s.start - 1]) || [...f.reach, ...f.down, ...f.up].some((m) => m.end <= s.start && s.start - m.end <= 1);

  // swap: "troca metade do eth por solana", "converte 100 dólares de bitcoin em ethereum", "swap 0.5 eth for sol"
  if (has('swap') && (said || ctx.coin) && !(tf && !said)) {
    const into = f.into.map((m) => m.start);
    // the coin right after "por/for/into" is the one you get; the other one is what you give
    const isTo = (c) => into.some((i) => c.start > i && c.start - i <= 2) && tokens[c.start - 1] !== 'from';
    let to = coins.find(isTo)?.coin ?? null;
    let from = coins.find((c) => tokens[c.start - 1] === 'from')?.coin ?? coins.find((c) => c.coin !== to)?.coin ?? null;
    if (from === to) to = coins.find((c) => c.coin !== from)?.coin ?? null;
    // "troca 100 usdt por bitcoin": USDT is a money word elsewhere, here it is the coin given
    const usdtGiven = !from && plain[0] && ['usdt', 'usdc'].includes(tokens[plain[0].end]) ? tokens[plain[0].end].toUpperCase() : null;
    if (usdtGiven) from = usdtGiven;
    if (!from && to) from = ctx.coin && ctx.coin !== to ? ctx.coin : null;
    if (from && !to && coins.length >= 2) to = coins.find((c) => c.coin !== from).coin;
    // "por usdt" / "for usdc": stablecoins are money words elsewhere ("compra 50 usdt de bitcoin"), here they are the target
    const stable = !to && f.usd.find((m) => ['usdt', 'usdc'].includes(m.phrase) && into.some((i) => m.start > i && m.start - i <= 2));
    if (stable) to = stable.phrase.toUpperCase();
    if (!from) return ask('coin');
    if (!to) return ask('swap_to', { coin: from });
    if (plain.length > 1 || (plain[0] && priceLike(plain[0]))) return ask('amount', { coin: from }); // "swap eth for sol at 3000"
    const amount = plain[0];
    const amt = half ? { fraction: 0.5 } : pct ? { fraction: pct.value / 100 } : amount
      ? (amount.unit === 'usd' && !usdtGiven ? { usd: amount.value } : { qty: amount.value })
      : has('all') ? { fraction: 1 } : null;
    if (!amt || amt.fraction > 1) return ask('amount', { coin: from });
    return out({ action: 'swap', from, to, ...amt });
  }

  // deleting and listing alerts
  // "delete this alert" is the coin on screen, never every alert: all only when said ("delete all alerts")
  if (has('alertsNoun') && has('remove')) {
    if ((has('all') || has('mine')) && !said) return out({ action: 'unalert', all: true }); // "delete all / my alerts"
    const c = said ?? ctx.coin;
    return c ? out({ action: 'unalert', coin: c, all: false }) : ask('coin');
  }
  if (has('alertsNoun') && !spans.length && !buy && !sell && !has('create') && !has('condition') && !has('down') && !has('up') && !has('move'))
    return out({ action: 'alerts', ...(said ? { coin: said } : {}) });

  // auto-buy: "compra 100 de bitcoin se cair pra 60 mil" (an amount, a condition, a price)
  // (two numbers alone are not enough: "entre 50 e 60 dólares" is a range, not an amount and a price)
  if (buy && !sell && (has('condition') || (plain.length >= 2 && plain.some(priceLike)))) {
    // the condition clause holds the price, in any order: "compra 100 SE CAIR PRA 60 MIL" or "QUANDO BATER 62 MIL, compra 150":
    // it runs from the condition word to a buy word that comes after it (or to the end)
    const cut = f.condition[0]?.start ?? Math.min(...[...f.down, ...f.up, ...f.reach].map((m) => m.start).filter((s) => s > (plain[0]?.start ?? -1)), Infinity);
    const stop = f.buy.find((m) => m.start > cut)?.start ?? Infinity;
    const inClause = (s) => s.start >= cut && s.start < stop;
    let price = plain.find(inClause), amount = plain.find((s) => !inClause(s));
    // when the words say which is which, the words win over the order: "$" or "for 50" is the amount
    const money = plain.filter((s) => s.unit === 'usd' || ['for', 'por'].includes(tokens[s.start - 1]));
    if (plain.length >= 2 && money.length === 1) { amount = money[0]; price = plain.find((s) => s !== amount); }
    const coin = coinNear(amount) ?? coinNear(price) ?? said ?? ctx.coin ?? null;
    if (!coin) return ask('coin');
    if (pct && !price) return ask('autobuy_pct');
    if (!amount) return ask('amount', { coin });
    if (!price) return ask('price', { coin });
    const amt = amount.unit === 'coin' && !G.usd.has(tokens[amount.end]) ? { qty: amount.value } : { usd: amount.value };
    return out({ action: 'autobuy', coin, ...amt, price: price.value });
  }
  if (sell && has('condition') && (plain.length >= 2 || has('down') || has('up'))) return ask('autosell');

  // alerts: "me avisa se o bitcoin passar de 70 mil", "alarme quando bater 70.500", "if bitcoin drops 5% in an hour"
  const conditional = has('condition') && (has('down') || has('up') || has('reach') || has('move'));
  if (has('alert') || (has('create') && has('alertsNoun')) || (conditional && !buy && !sell)) {
    if (!coin) return ask('coin');
    if (pct) {
      const v = pct.value / 100;
      if (!(v > 0 && v <= 1)) return ask('price', { coin });
      const dir = directionBefore(pct.start, f);
      if (tf && !windowOf[tf]) return ask('window', { coin });
      return out({ action: 'move', coin, pct: v, direction: dir === 'down' ? 'down' : dir === 'up' ? 'up' : 'any', window: windowOf[tf] ?? '24h' });
    }
    const price = plain.at(-1);
    if (!price) return ask('price', { coin });
    const dir = directionBefore(price.start, f);
    return out({ action: 'alert', coin, price: price.value, direction: dir === 'down' ? 'below' : dir === 'up' ? 'above' : null });
  }

  // watchlist: "adiciona o OKB aos favoritos", "tira o bitcoin da watchlist", "follow solana", "mostra meus favoritos"
  if (!buy && !sell && !spans.length) {
    if (has('watch') && !said && !has('add') && !has('remove')) return out({ action: 'view', view: 'watchlist' });
    const verb = has('add') || has('remove');
    if ((has('watch') || (has('add') && !tf)) && coin && (said || has('it') || verb)) return out({ action: 'watch', coin, on: !has('remove') });
  }
  if (!buy && !sell && !spans.length && has('remove') && said) return out({ action: 'watch', coin: said, on: false });

  if (buy || sell) {
    const side = buy ? 'buy' : 'sell';
    const coin = coinNear(plain[0]) ?? said ?? ctx.coin ?? null;
    if (!coin) return ask('coin');
    if (has('vague')) return ask('amount', { coin });
    // one number right after "at"/"abaixo de": a price with no amount yet. Ask; the answer joins this sentence
    if (side === 'buy' && plain.length === 1 && priceLike(plain[0])) return ask('amount', { coin, usdOnly: true });
    if (side === 'sell' && half) return out({ action: 'sell', coin, fraction: 0.5 });
    if (side === 'sell' && pct) {
      const v = pct.value / 100;
      return v > 0 && v <= 1 ? out({ action: 'sell', coin, fraction: v }) : ask('amount', { coin });
    }
    if (plain.length >= 2) return ask('amount', { coin }); // two amounts in one order: never pick one
    const amount = plain[0];
    if (side === 'sell' && has('all') && !amount) return out({ action: 'sell', coin, fraction: 1 });
    if (!amount || !(amount.value > 0)) return ask('amount', { coin });
    const n = amount.value;
    if (amount.unit === 'usd') return out({ action: side, coin, usd: n });
    // "compra um milhão de shiba": a big round number with "de/of" is usually tokens, not dollars. Ask, never guess
    if (amount.scaled && amount.unit !== 'coin') return ask('sell_unit', { coin, n, side });
    if (amount.unit === 'coin') return out({ action: side, coin, qty: n });
    // "compra 50 de bitcoin" = 50 dollars; "vende 0,5 de ethereum" = half an ether; a bare number: dollars to buy, coins to sell
    if (side === 'buy') return n >= 1 ? out({ action: 'buy', coin, usd: n }) : amount.unit === 'of' ? out({ action: 'buy', coin, qty: n }) : ask('amount', { coin, usdOnly: true });
    // "vende 15 de solana": 15 dollars or 15 SOL? Below 1 it is clearly coins; otherwise ask, never guess
    if (amount.unit === 'of') return n < 1 ? out({ action: 'sell', coin, qty: n }) : ask('sell_unit', { coin, n, side: 'sell' });
    // "vende 10" with nothing after: 10 dollars or 10 coins? Below 1 it is coins; otherwise ask, never guess
    return n < 1 ? out({ action: 'sell', coin, qty: n }) : ask('sell_unit', { coin, n, side: 'sell' });
  }

  if (has('analysis')) return out({ action: 'analysis', ...(coin ? { coin } : {}), ...(tf ? { tf } : {}) });
  if (has('watch') && !said) return out({ action: 'view', view: 'watchlist' });
  if ((has('show') || has('list')) && has('alertsNoun')) return out({ action: 'alerts' });
  if (said && (has('show') || tf)) return out({ action: 'show', coin: said, ...(tf ? { tf } : {}) });
  if (tf && !said) return out({ action: 'timeframe', tf });
  if (has('portfolio')) return out({ action: 'portfolio' });
  if (has('market')) return out({ action: 'view', view: 'market' });
  if (has('home')) return out({ action: 'view', view: 'home' });
  if (has('back') && !said && !spans.length) return out({ action: 'back' });
  // bare: only a coin was said ("solana"), which can also be the answer to "which coin?"
  if (said || (has('price') && coin)) return out({ action: 'price', coin, ...(has('price') ? {} : { bare: true }) });
  if (has('price')) return ask('coin');
  if (greet.length) return ask('greet');
  return ask('not understood');
}

/** Replaces tokens start..end with one marker (the rest become '#', skipped by everything). */
function mark(tokens, start, end, marker) {
  const t = [...tokens];
  t[start] = marker;
  for (let i = start + 1; i < end; i++) t[i] = '#';
  return t;
}

function unitOf(s, tokens, f, G) {
  const next = tokens[s.end] ?? '', after = tokens[s.end + 1] ?? '';
  if (next === '%' || f.pct.some((m) => m.start === s.end)) return 'pct';
  if (G.usd.has(next) || G.usd.has(tokens[s.start - 1] ?? '')) return 'usd';
  if (next.startsWith('#coin')) return 'coin';
  if (OF.has(next) && after.startsWith('#coin')) return 'of';
  return null;
}

/** The direction word closest before position i (a phrase can carry both: "set UP an alert if it DROPS to 60k"). */
function directionBefore(i, f) {
  const d = f.down.filter((m) => m.start < i).at(-1)?.start ?? -1;
  const u = f.up.filter((m) => m.start < i).at(-1)?.start ?? -1;
  if (d < 0 && u < 0) {
    // after the number: "60 mil pra baixo", "70k or above"
    const d2 = f.down.find((m) => m.start > i), u2 = f.up.find((m) => m.start > i);
    return d2 && !u2 ? 'down' : u2 && !d2 ? 'up' : null;
  }
  return d > u ? 'down' : 'up';
}

function detect(t, G, codes) {
  const toks = t.split(' ');
  let best = codes[0], score = -1;
  for (const c of codes) {
    const v = G.voters[c];
    const s = v ? toks.filter((w) => v.has(w)).length : 0;
    if (s > score) { best = c; score = s; }
  }
  return best;
}

/** Coins written the way they should come out of speech-to-text (the prompt shows Whisper the spelling). */
const PROMPT_COINS = 'Bitcoin, Ethereum, Solana, OKB, XRP, Dogecoin, Chainlink, Arbitrum, Toncoin, Pepe, Hyperliquid, Shiba Inu, Cardano';

/** Vocabulary hint for Whisper in a language: coin names + that language's command words. */
export function sttPrompt(lang = 'pt') {
  return ` ${PROMPT_COINS}. ${(LANGS[lang] ?? LANGS.en).prompt}`;
}

const FILLER = new Set(['no', 'caso', 'entao', 'tipo', 'is', 'it', 'eh', 'e', 'sim', 'yes', 'si', 'uh', 'um', 'like', 'so', 'then',
  'o', 'a', 'os', 'as', 'the', 'el', 'la', 'de', 'do', 'da', 'del', 'em', 'en', 'in', 'por', 'for', 'of', 'pra', 'para', 'to', 'okay', 'ok',
  'beleza', 'vale', 'bueno', 'well', 'uns', 'umas', 'unos', 'unas']);

/** True when a phrase is only an answer: amounts, coins, a price, money words and fillers, nothing else. */
export function answerOnly(phrase, ctx = {}) {
  const G = grammar(ctx.langs?.length ? ctx.langs : DEFAULT_LANGS);
  let tokens = normalize(phrase).split(' ').filter(Boolean);
  if (!tokens.length) return false;
  for (const c of findCoins(tokens, ctx.coins ?? DEFAULT_INDEX, G.reserved, capsOf(phrase))) tokens = mark(tokens, c.start, c.end, '#coin');
  for (const m of G.match.pct(tokens)) tokens = mark(tokens, m.start, m.end, '%');
  for (const s of findNumbers(tokens, G.num)) tokens = mark(tokens, s.start, s.end, '#n');
  if (!tokens.some((t) => t === '#coin' || t === '#n')) return false;
  return tokens.every((t) => t.startsWith('#') || t === '%' || G.usd.has(t) || FILLER.has(t) || G.num.halves.has(t));
}
