// The voice grammar: one engine, vocabulary per language. Phrases here are what people say (and what Whisper writes).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIntent, parseNumber, buildCoinIndex, askLine, sttPrompt, answerOnly } from '../server/intent.mjs';
import { isPromptEcho } from '../server/stt.mjs';

/** The intent without the detected language (checked separately). */
const intent = (p, ctx) => { const { lang, ...o } = parseIntent(p, ctx); return o; };
const check = (cases, ctx) => { for (const [p, want] of Object.entries(cases)) assert.deepEqual(intent(p, ctx), want, p); };

test('numbers: digits in both conventions, words in pt/en/es, scales, halves', () => {
  const cases = {
    '1.000': 1000, '70.500': 70500, '70,500': 70500, '1,5': 1.5, '0.25': 0.25, '0,1': 0.1, '1.234,56': 1234.56, '1,234.56': 1234.56,
    '60 mil': 60000, '70k': 70000, '1.5k': 1500, '70,5 mil': 70500, '$70,500': 70500,
    cinquenta: 50, 'setenta e cinco': 75, 'setenta mil e quinhentos': 70500, 'dois mil e quinhentos': 2500, 'cento e vinte': 120,
    'mil': 1000, 'um milhão': 1e6, 'um milhão e meio': 1.5e6, 'dois mil e meio': 2500, 'um e meio': 1.5, meio: 0.5,
    fifty: 50, 'seventy five': 75, 'five hundred': 500, 'a hundred': 100, 'two thousand five hundred': 2500, 'seventy thousand': 70000,
    'twenty five hundred': 2500,
    'zero virgula zero um': 0.01, 'dois ponto cinco mil': 2500, 'zero point five': 0.5, 'uno coma cinco': 1.5,
    'dos mil quinientos': 2500, 'setenta mil': 70000, 'cien': 100, 'ciento veinte': 120,
  };
  for (const [p, want] of Object.entries(cases)) assert.equal(parseNumber(p), want, p);
  assert.equal(parseNumber('nada'), null);
  assert.equal(parseNumber('um alarme'), null); // an article, not a number
});

test('what l0ck said on the glasses (18/11, Whisper small, pt)', () => {
  check({
    'Quero ver o gráfico do Bitcoin.': { action: 'show', coin: 'BTC' },
    'Ativa um alarme para quando o Bitcoin bater 70.500 dólares.': { action: 'alert', coin: 'BTC', price: 70500, direction: null },
    'Cria um alarme para quando o bitcoin passar de 70 mil dólares.': { action: 'alert', coin: 'BTC', price: 70000, direction: 'above' },
    'Adiciona o AKB como Tolkien favorito.': { action: 'watch', coin: 'OKB', on: true },
    'Adiciona ou KB como Tolkien favorito.': { action: 'watch', coin: 'OKB', on: true },
    'Adiciona o Tolkien da rede árbitro, um como favorito.': { action: 'watch', coin: 'ARB', on: true },
    'O que é isso?': { action: 'help' },
    'Tchau!': { action: 'unknown', reason: 'greet' },
    'E aí': { action: 'unknown', reason: 'greet' },
  });
});

test('pt: orders, alerts, watchlist, navigation', () => {
  check({
    'compra 50 dólares de bitcoin': { action: 'buy', coin: 'BTC', usd: 50 },
    'Compra cinquenta dólares de bitcoin.': { action: 'buy', coin: 'BTC', usd: 50 },
    'compra cinquenta de solana': { action: 'buy', coin: 'SOL', usd: 50 },
    'comprar 1.000 dólares de eth': { action: 'buy', coin: 'ETH', usd: 1000 },
    'compra mil dólares de solana': { action: 'buy', coin: 'SOL', usd: 1000 },
    'compra dois mil e quinhentos dólares de ethereum': { action: 'buy', coin: 'ETH', usd: 2500 },
    'compra um bitcoin': { action: 'buy', coin: 'BTC', qty: 1 },
    'compra 0,1 de bitcoin': { action: 'buy', coin: 'BTC', qty: 0.1 },
    'compra dos bitcoins': { action: 'unknown', reason: 'amount', coin: 'BTC' }, // pt "dos" = of the; es "dos" = 2: asked, never guessed
    'compra 50 de shiba inu': { action: 'buy', coin: 'SHIB', usd: 50 },
    'vende metade do solana': { action: 'sell', coin: 'SOL', fraction: 0.5 },
    'vende tudo de ether': { action: 'sell', coin: 'ETH', fraction: 1 },
    'vende 0,1 eth': { action: 'sell', coin: 'ETH', qty: 0.1 },
    'vende 10 dólares de bitcoin': { action: 'sell', coin: 'BTC', usd: 10 },
    'vende 30% do bitcoin': { action: 'sell', coin: 'BTC', fraction: 0.3 },
    'compra 100 de bitcoin se cair pra 60 mil': { action: 'autobuy', coin: 'BTC', usd: 100, price: 60000 },
    'compra cem dólares de bitcoin quando ele cair para sessenta mil': { action: 'autobuy', coin: 'BTC', usd: 100, price: 60000 },
    'me avisa se o sol passar de 200': { action: 'alert', coin: 'SOL', direction: 'above', price: 200 },
    'me avisa se o bitcoin cair abaixo de 60 mil': { action: 'alert', coin: 'BTC', direction: 'below', price: 60000 },
    'me avisa se o bitcoin bater setenta mil e quinhentos': { action: 'alert', coin: 'BTC', direction: null, price: 70500 },
    'me avisa se o ethereum passar de três mil e quinhentos': { action: 'alert', coin: 'ETH', direction: 'above', price: 3500 },
    'me avisa se o bitcoin cair 5% em uma hora': { action: 'move', coin: 'BTC', pct: 0.05, direction: 'down', window: '1h' },
    'me avisa se o eth subir 3% em 15 minutos': { action: 'move', coin: 'ETH', pct: 0.03, direction: 'up', window: '15m' },
    'me avisa se o solana mexer 5%': { action: 'move', coin: 'SOL', pct: 0.05, direction: 'any', window: '24h' },
    'quais são meus alertas': { action: 'alerts' },
    'apaga os alertas do bitcoin': { action: 'unalert', coin: 'BTC', all: false },
    'apaga todos os alertas': { action: 'unalert', all: true },
    'tira o doge dos favoritos': { action: 'watch', coin: 'DOGE', on: false },
    'segue o sui': { action: 'watch', coin: 'SUI', on: true },
    'mostra meus favoritos': { action: 'view', view: 'watchlist' },
    'vai pro início': { action: 'view', view: 'home' },
    'mostra minha carteira': { action: 'portfolio' },
    'quanto tá o btc': { action: 'price', coin: 'BTC' },
    'Vem de metade do Solana.': { action: 'sell', coin: 'SOL', fraction: 0.5 },
    'Mostra o ETRE1 no Semanal.': { action: 'show', coin: 'ETH', tf: '1W' },
    'Minha visa se o bitcoin cair abaixo de 60 mil.': { action: 'alert', coin: 'BTC', direction: 'below', price: 60000 },
    'Um dia estão as resistências.': { action: 'analysis' },
    'análise do bitcoin no diário': { action: 'analysis', coin: 'BTC', tf: '1D' },
    'mostra o solana no 4 horas': { action: 'show', coin: 'SOL', tf: '4H' },
    'põe o bitcoin no 4 horas': { action: 'show', coin: 'BTC', tf: '4H' },
    semana: { action: 'timeframe', tf: '1W' },
    'muda pro semanal': { action: 'timeframe', tf: '1W' },
    volta: { action: 'back' },
    'oi, compra 50 de bitcoin': { action: 'buy', coin: 'BTC', usd: 50 },
  });
});

test('en', () => {
  check({
    'buy fifty dollars of bitcoin': { action: 'buy', coin: 'BTC', usd: 50 },
    'buy a hundred dollars of ether': { action: 'buy', coin: 'ETH', usd: 100 },
    'buy 0.5 eth': { action: 'buy', coin: 'ETH', qty: 0.5 },
    'sell half of my solana': { action: 'sell', coin: 'SOL', fraction: 0.5 },
    'sell 2 sol': { action: 'sell', coin: 'SOL', qty: 2 },
    'buy 100 of solana if it drops to 120': { action: 'autobuy', coin: 'SOL', usd: 100, price: 120 },
    'alert me if bitcoin drops below 60000': { action: 'alert', coin: 'BTC', direction: 'below', price: 60000 },
    'tell me if bitcoin goes above 70k': { action: 'alert', coin: 'BTC', direction: 'above', price: 70000 },
    'set up an alert if eth drops to 2,500': { action: 'alert', coin: 'ETH', direction: 'below', price: 2500 },
    'once bitcoin hits 70k let me know': { action: 'alert', coin: 'BTC', direction: null, price: 70000 },
    'notify me if btc moves 2 percent in an hour': { action: 'move', coin: 'BTC', pct: 0.02, direction: 'any', window: '1h' },
    'remove my bitcoin alerts': { action: 'unalert', coin: 'BTC', all: false },
    'delete all alerts': { action: 'unalert', all: true },
    'add chainlink to my watchlist': { action: 'watch', coin: 'LINK', on: true },
    'show me bitcoin weekly': { action: 'show', coin: 'BTC', tf: '1W' },
    'where is the resistance': { action: 'analysis' },
    "what's the price of doge": { action: 'price', coin: 'DOGE' },
    'what can I say': { action: 'help' },
    'go back': { action: 'back' },
    'take me home': { action: 'view', view: 'home' },
    portfolio: { action: 'portfolio' },
  });
});

test('es', () => {
  check({
    'compra 50 dólares de bitcoin': { action: 'buy', coin: 'BTC', usd: 50 },
    'vende la mitad del ethereum': { action: 'sell', coin: 'ETH', fraction: 0.5 },
    'compra 50 dólares de bitcoin si baja a 60 mil': { action: 'autobuy', coin: 'BTC', usd: 50, price: 60000 },
    'avísame si el bitcoin pasa de setenta mil': { action: 'alert', coin: 'BTC', direction: 'above', price: 70000 },
    'agrega OKB a favoritos': { action: 'watch', coin: 'OKB', on: true },
    'muestra solana semanal': { action: 'show', coin: 'SOL', tf: '1W' },
    'borra mis alertas': { action: 'unalert', all: true },
    'qué puedo decir': { action: 'help' },
  });
});

test('the coin on screen fills in when none is said', () => {
  check({
    'compra mais 50 dele': { action: 'buy', coin: 'BTC', usd: 50 },
    'vende 30%': { action: 'sell', coin: 'BTC', fraction: 0.3 },
    'quanto tá?': { action: 'price', coin: 'BTC' },
    'me avisa quando chegar em 65 mil': { action: 'alert', coin: 'BTC', price: 65000, direction: null },
    'adiciona aos favoritos': { action: 'watch', coin: 'BTC', on: true },
    'analisa esse gráfico': { action: 'analysis', coin: 'BTC' },
    'mostra meus favoritos': { action: 'view', view: 'watchlist' }, // not "favorite the coin on screen"
  }, { coin: 'BTC' });
});

test('vague amounts and missing coins are asked back, never guessed', () => {
  for (const p of ['compra um pouco de bitcoin', 'buy some bitcoin', 'compra bitcoin', 'compra 0,1', 'vende algo de eth'])
    assert.equal(parseIntent(p).action, 'unknown', p);
  assert.equal(parseIntent('compra 50 de xyzfakecoin').reason, 'coin');
  assert.equal(parseIntent('me avisa se cair pra 60 mil').reason, 'coin');
  assert.equal(parseIntent('vende o bitcoin se cair pra 60 mil').reason, 'autosell');
  assert.match(askLine(parseIntent('compra um pouco de bitcoin')), /How much BTC/);
  assert.match(askLine(parseIntent('blá blá'), 'pt'), /^Não entendi\. Tente: compra/);
});

test('command words are never taken for coins; tickers that are words need capitals', () => {
  assert.equal(parseIntent('semana').action, 'timeframe');           // "semana" is two letters from "solana"
  assert.equal(parseIntent('me mostra o one').action, 'unknown');     // ONE is a coin, "one" a word
  const idx = buildCoinIndex({ tickers: ['BTC', 'ONE', 'NOT'], catalog: [] });
  assert.equal(parseIntent('compra 50 de ONE', { coins: idx }).coin, 'ONE'); // Whisper wrote it in capitals
});

test('language is detected from the words', () => {
  assert.equal(parseIntent('me avisa se o bitcoin passar de 70 mil').lang, 'pt');
  assert.equal(parseIntent('tell me if bitcoin goes above 70k').lang, 'en');
  assert.equal(parseIntent('avísame si el bitcoin pasa de setenta mil').lang, 'es');
});

test('speech-to-text prompt: Whisper repeating it (silence, noise) is dropped, real commands are not', () => {
  const p = sttPrompt('pt');
  assert.ok(isPromptEcho('Token, alerta, favoritos, compra, vende, dólares.', p));
  assert.ok(isPromptEcho('Bitcoin, Ethereum, Solana.', p));
  assert.ok(isPromptEcho('', p));
  assert.ok(!isPromptEcho('Compra 50 dólares de Bitcoin.', p));
  assert.ok(!isPromptEcho('Vende metade do Ethereum.', p));
  assert.ok(!isPromptEcho('Bitcoin', p)); // one word can be a real command ("bitcoin" = its price)
});

test('bench mis-hearings (Whisper small without prompt) still land', () => {
  check({
    'Comprasero,01 Bitcoin.': { action: 'buy', coin: 'BTC', qty: 0.01 },
    'Compram 100 dólares de solana, se cair para 120.': { action: 'autobuy', coin: 'SOL', usd: 100, price: 120 },
    'Mostra o do GECOIN no Semanal.': { action: 'show', coin: 'DOGE', tf: '1W' },
    'Me avisa-se a Tom Cohen subir 3%.': { action: 'move', coin: 'TON', pct: 0.03, direction: 'up', window: '24h' },
    'Adiciona o toque ainda à rede Arbitrum como favorito.': { action: 'watch', coin: 'ARB', on: true },
    'Adiciona o shine link aos favoritos.': { action: 'watch', coin: 'LINK', on: true },
  });
});

test('what l0ck said on the glasses (18/11, second round): any word order, past tense, "exclua", "no caso"', () => {
  check({
    'Eu quero que quando Bitcoin bateu 62 mil dólares faça uma compra de 150 dólares.': { action: 'autobuy', coin: 'BTC', usd: 150, price: 62000 },
    'Cria uma compra automática de 150 dólares em Bitcoin quando o Bitcoin bateu 62 mil dólares.': { action: 'autobuy', coin: 'BTC', usd: 150, price: 62000 },
    'Cria um alerta para quando Bitcoin bateu 70 mil.': { action: 'alert', coin: 'BTC', price: 70000, direction: null },
    'Cria um alerta para quando Bitcoin subir 10%.': { action: 'move', coin: 'BTC', pct: 0.1, direction: 'up', window: '24h' },
    'Exclua todos os alertas que eu tenho criado.': { action: 'unalert', all: true },
    'Quero que você remova todos os alertas que tem criado.': { action: 'unalert', all: true },
    'when bitcoin hits 60k buy 100 dollars': { action: 'autobuy', coin: 'BTC', usd: 100, price: 60000 },
    'me avisa caso o bitcoin caia pra 60 mil': { action: 'alert', coin: 'BTC', price: 60000, direction: 'below' },
  });
  // an answer is not a command: "no caso" is not a condition, a coin alone is marked bare (it may answer "which coin?")
  assert.equal(parseIntent('No caso, US$150 em Bitcoin.').action, 'price');
  assert.equal(parseIntent('solana').bare, true);
  assert.equal(parseIntent('quanto tá o solana').bare, undefined);
});

test('swap: one coin for another, by fraction, coin amount or dollars; the coin on screen gives', () => {
  check({
    'troca metade do eth por solana': { action: 'swap', from: 'ETH', to: 'SOL', fraction: 0.5 },
    'converte 100 dólares de bitcoin em ethereum': { action: 'swap', from: 'BTC', to: 'ETH', usd: 100 },
    'swap 0.5 eth for sol': { action: 'swap', from: 'ETH', to: 'SOL', qty: 0.5 },
    'trade all my doge for bitcoin': { action: 'swap', from: 'DOGE', to: 'BTC', fraction: 1 },
    'troca tudo de pepe por usdt': { action: 'swap', from: 'PEPE', to: 'USDT', fraction: 1 },
    'cambia la mitad del ethereum por solana': { action: 'swap', from: 'ETH', to: 'SOL', fraction: 0.5 },
    'troca pro diário': { action: 'timeframe', tf: '1D' }, // "troca" without coins is not a trade
  });
  check({
    'troca metade por solana': { action: 'swap', from: 'BTC', to: 'SOL', fraction: 0.5 },
    'troca 30% em ethereum': { action: 'swap', from: 'BTC', to: 'ETH', fraction: 0.3 },
  }, { coin: 'BTC' });
  assert.equal(parseIntent('troca o ethereum').reason, 'swap_to');
  assert.equal(parseIntent('troca ethereum por solana').reason, 'amount');
  assert.equal(parseIntent('compra 50 usdt de bitcoin').action, 'buy'); // USDT stays money outside a trade
});

test('review 19/11: phrases that moved money wrongly now ask or read right', () => {
  // a price with no amount is never a market buy of that many dollars
  for (const p of ['buy sol at 120', 'compra solana a 120', 'compra solana abaixo de 120', 'buy bitcoin at 60k'])
    assert.deepEqual([parseIntent(p).action, parseIntent(p).reason], ['unknown', 'amount'], p);
  // "por cento" is percent, not 100
  assert.equal(parseIntent('compra 100 dólares de solana se cair 5 por cento').reason, 'autobuy_pct');
  // a correction or a "don't" is never an order
  for (const p of ['não compra, vende 50 dólares de bitcoin', "don't buy, sell 50 dollars of bitcoin", 'sell, no wait, buy 50 dollars of bitcoin', 'não compra 50 dólares de bitcoin'])
    assert.equal(parseIntent(p).reason, 'side', p);
  // other money is never dollars
  for (const p of ['compra 50 reais de bitcoin', 'compra R$ 50 de bitcoin', 'compra €50 de bitcoin', 'compra 50 euros de ethereum'])
    assert.equal(parseIntent(p).reason, 'currency', p);
  // two numbers with nothing saying which is the price: ask
  for (const p of ['compra entre 50 e 60 dólares de bitcoin', 'vende 2 e 5 de ethereum', 'buy bitcoin 100 and 50', 'swap eth for sol at 3000'])
    assert.equal(parseIntent(p).action, 'unknown', p);
  assert.equal(parseIntent('vende 15 de solana').reason, 'sell_unit'); // 15 dollars or 15 SOL? ask
  check({
    'sell one and a half bitcoin': { action: 'sell', coin: 'BTC', qty: 1.5 },
    'sell one bitcoin and a half': { action: 'sell', coin: 'BTC', qty: 1.5 },
    'vende um bitcoin e meio': { action: 'sell', coin: 'BTC', qty: 1.5 },
    'sell half of my solana': { action: 'sell', coin: 'SOL', fraction: 0.5 },
    'sell half a bitcoin': { action: 'sell', coin: 'BTC', qty: 0.5 },
    'buy sol at 120 for 50 dollars': { action: 'autobuy', coin: 'SOL', usd: 50, price: 120 },
    'buy bitcoin at 60000 for 100 dollars': { action: 'autobuy', coin: 'BTC', usd: 100, price: 60000 },
    'compra 50 dólares de bitcoin a 60 mil': { action: 'autobuy', coin: 'BTC', usd: 50, price: 60000 },
    'compra bitcoin se cair pra 60 mil 100 dólares': { action: 'autobuy', coin: 'BTC', usd: 100, price: 60000 },
    'good night, buy 50 dollars of bitcoin': { action: 'buy', coin: 'BTC', usd: 50 },
    "it's a safe bet, buy 50 dollars of bitcoin": { action: 'buy', coin: 'BTC', usd: 50 },
    'if it gets near 60k buy 50 dollars of bitcoin': { action: 'autobuy', coin: 'BTC', usd: 50, price: 60000 },
    'sell either 50 dollars of bitcoin': { action: 'sell', coin: 'BTC', usd: 50 },
    'vende 1,250 bitcoin': { action: 'sell', coin: 'BTC', qty: 1.25 },
    'troca 100 usdt por bitcoin': { action: 'swap', from: 'USDT', to: 'BTC', qty: 100 },
    'compra 70 mil e 500 dólares de bitcoin': { action: 'buy', coin: 'BTC', usd: 70500 },
  });
});

test('a follow-up answer is only amounts, coins and small words; chatter is not joined', () => {
  for (const p of ['50 dólares', 'no caso, US$150 em Bitcoin', 'solana', 'cem dólares', '100 dollars']) assert.ok(answerOnly(p), p);
  for (const p of ['tá 90 mil', 'peraí, 2 segundos', 'nope 100', 'vende 50', 'e aí']) assert.ok(!answerOnly(p), p);
});

test('French, Italian and German vocabularies: the common commands, negation, decimals', () => {
  const run = (first, cases) => {
    const langs = [first, ...['en', 'pt', 'es', 'fr', 'it', 'de'].filter((l) => l !== first)];
    for (const [p, want] of Object.entries(cases)) { const { lang, ...o } = parseIntent(p, { langs }); assert.deepEqual(o, want, p); }
  };
  run('fr', {
    'achète cinquante dollars de bitcoin': { action: 'buy', coin: 'BTC', usd: 50 },
    'vends la moitié de mon ethereum': { action: 'sell', coin: 'ETH', fraction: 0.5 },
    'préviens-moi si le bitcoin dépasse soixante-dix mille dollars': { action: 'alert', coin: 'BTC', price: 70000, direction: 'above' },
    "achète 100 dollars de solana s'il tombe à 120": { action: 'autobuy', coin: 'SOL', usd: 100, price: 120 },
    'Préviens-moi si le Bitcoin dépasse 70 000 dollars.': { action: 'alert', coin: 'BTC', price: 70000, direction: 'above' },
    'ne vends pas mon bitcoin': { action: 'unknown', reason: 'side' },
  });
  run('it', {
    'compra cinquanta dollari di bitcoin': { action: 'buy', coin: 'BTC', usd: 50 },
    'Compraci in quanta dollari di Bitcoin.': { action: 'buy', coin: 'BTC', usd: 50 },
    'vendi metà del mio ethereum': { action: 'sell', coin: 'ETH', fraction: 0.5 },
    'avvisami se il bitcoin supera settantamila dollari': { action: 'alert', coin: 'BTC', price: 70000, direction: 'above' },
    'compra 100 dollari di solana se scende a 120': { action: 'autobuy', coin: 'SOL', usd: 100, price: 120 },
    'vendi 15 di solana': { action: 'unknown', reason: 'sell_unit', coin: 'SOL', n: 15, side: 'sell' },
    'non comprare bitcoin': { action: 'unknown', reason: 'side' },
  });
  run('de', {
    'kaufe 50 dollar bitcoin': { action: 'buy', coin: 'BTC', usd: 50 },
    'verkaufe die hälfte meines ethereum': { action: 'sell', coin: 'ETH', fraction: 0.5 },
    'kaufe 100 dollar solana wenn es auf 120 fällt': { action: 'autobuy', coin: 'SOL', usd: 100, price: 120 },
    'verkaufe 1,250 bitcoin': { action: 'sell', coin: 'BTC', qty: 1.25 },
    'kaufe nicht 50 dollar bitcoin': { action: 'unknown', reason: 'side' },
  });
  // and Portuguese with all of them loaded is unchanged
  run('pt', { 'compra 50 dólares de bitcoin no diário': { action: 'buy', coin: 'BTC', usd: 50 }, 'me avisa se o bitcoin cair 5% em vinte e quatro horas': { action: 'move', coin: 'BTC', pct: 0.05, direction: 'down', window: '24h' } });
});

// every phrase the lens shows in "What can I say" is understood, in its own language
test('help guide phrases parse to their operation', async () => {
  const { LANGS } = await import('../server/grammar/index.mjs');
  const want = { trade: ['buy', 'sell'], swap: ['swap'], alerts: ['alert', 'move', 'alerts'], auto: ['autobuy'], charts: ['show', 'analysis'],
    portfolio: ['portfolio', 'price'], watch: ['watch'], ask: ['perf', 'pnl', 'news', 'movers', 'sentiment', 'holding'] };
  for (const code of ['pt', 'en', 'es', 'fr', 'it', 'de']) {
    const g = LANGS[code].guide;
    // questions ("ask") have words in pt/en/es so far; the other languages list the operations only
    assert.deepEqual(Object.keys(g).filter((k) => k !== 'ask'), Object.keys(want).filter((k) => k !== 'ask'), code);
    if (['pt', 'en', 'es'].includes(code)) assert.ok(g.ask?.length, `${code} has questions`);
    for (const [k, phrases] of Object.entries(g)) for (const p of phrases) {
      const r = parseIntent(p, { langs: [code, ...['en', 'pt', 'es', 'fr', 'it', 'de'].filter((l) => l !== code)] });
      assert.ok(want[k].includes(r.action), `${code} ${k}: "${p}" -> ${JSON.stringify(r)}`);
    }
  }
});

test('questions: answered, never turned into orders or alerts', () => {
  const L = { langs: ['pt', 'en', 'es'] };
  const cases = {
    'quais dos meus ativos performaram melhor nos últimos 6 dias': { action: 'perf', order: 'best', days: 6 },
    'quais dos meus ativos foram pior na semana': { action: 'perf', order: 'worst', days: 7 },
    'como minhas moedas se saíram na semana': { action: 'perf', order: 'both', days: 7 },
    'qual foi o crescimento da minha carteira nos últimos 3 dias': { action: 'pnl', days: 3 },
    'quanto minha carteira perdeu no mês': { action: 'pnl', days: 30 },
    'which of my coins did best in the last 6 days': { action: 'perf', order: 'best', days: 6 },
    'how much did my portfolio grow this week': { action: 'pnl', days: 7 },
    'cuánto creció mi cartera esta semana': { action: 'pnl', days: 7 },
    'o que mais subiu no mercado hoje': { action: 'movers', order: 'best' },
    'biggest losers today': { action: 'movers', order: 'worst' },
    'notícias do bitcoin': { action: 'news', coin: 'BTC' },
    'news': { action: 'news' },
    'sentimento do ethereum': { action: 'sentiment', coin: 'ETH' },
    'quanto eu tenho de solana': { action: 'holding', coin: 'SOL' },
    // still orders and alerts, even with question words around
    'compra 50 dólares do que mais caiu': { action: 'unknown' },
    'me avisa se o bitcoin cair 5% na semana': { action: 'unknown' }, // no weekly window: asked, not turned into 24 h
    'vende o pior': { action: 'unknown' },
  };
  for (const [p, want] of Object.entries(cases)) {
    const r = parseIntent(p, L);
    for (const [k, v] of Object.entries(want)) assert.equal(r[k], v, `"${p}" -> ${JSON.stringify(r)}`);
  }
});
