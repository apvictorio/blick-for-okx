// What the app answers when it needs one more thing, per interface language (the setting comes later; 'en' for now).
// Examples of what to say follow the language the person spoke (the lexicon's own examples).
import { LANGS } from './index.mjs';

const T = {
  en: {
    coin: () => 'Which coin?',
    side: () => 'Buy or sell? Say it again in one go',
    currency: () => 'Only dollars for now. Say it in dollars',
    sell_unit: (c, o) => { const v = o.side === 'buy' ? 'buy' : 'sell'; return `Dollars or ${c}? Say "${v} ${num(o.n, o.ui)} dollars of ${c}" or "${v} ${num(o.n, o.ui)} ${c}"`; },
    swap_to: (c) => `Trade ${c} for which coin?`,
    amount: (c, o) => (o.usdOnly ? `How many dollars of ${c}?` : `How much ${c}?`),
    price: (c) => `At what price${c ? ` for ${c}` : ''}?`,
    autobuy_pct: () => 'Auto-buy needs a price. Try: buy 100 of bitcoin if it drops to 60k',
    autosell: () => "Auto-sell isn't available. Try an alert: tell me if bitcoin drops to 60k",
    question: () => 'That sounds like a question. To trade, say it as an order: buy 50 dollars of bitcoin',
    later: () => 'Orders go now. To wait for a price: buy 50 of bitcoin if it drops to 60k',
    two_coins: () => 'One coin at a time. Say the order again',
    one_thing: () => 'One thing at a time: the order first, then the alert',
    window: () => 'Moves can be watched over 15 minutes, 1 hour or 24 hours. Which one?',
    greet: () => 'Hi! Hold and say what you want',
    empty: () => "Didn't hear anything",
    'not understood': () => "Didn't get that",
    try: 'Try',
    help: 'You can say',
  },
  pt: {
    coin: () => 'Qual moeda?',
    side: () => 'Comprar ou vender? Fale de novo, de uma vez',
    currency: () => 'Por enquanto só em dólares. Fale o valor em dólares',
    sell_unit: (c, o) => { const v = o.side === 'buy' ? 'compra' : 'vende'; return `Dólares ou ${c}? Diga "${v} ${num(o.n, o.ui)} dólares de ${c}" ou "${v} ${num(o.n, o.ui)} ${c}"`; },
    swap_to: (c) => `Trocar ${c} por qual moeda?`,
    amount: (c, o) => (o.usdOnly ? `Quantos dólares de ${c}?` : `Quanto de ${c}?`),
    price: (c) => `Em que preço${c ? ` o ${c}` : ''}?`,
    autobuy_pct: () => 'Compra automática precisa de um preço. Ex.: compra 100 de bitcoin se cair pra 60 mil',
    autosell: () => 'Venda automática não existe. Tente um alerta: me avisa se o bitcoin cair pra 60 mil',
    question: () => 'Isso parece uma pergunta. Para negociar, fale como ordem: compra 50 dólares de bitcoin',
    later: () => 'Ordens saem na hora. Para esperar um preço: compra 50 de bitcoin se cair pra 60 mil',
    two_coins: () => 'Uma moeda por vez. Fale a ordem de novo',
    one_thing: () => 'Uma coisa por vez: primeiro a ordem, depois o alerta',
    window: () => 'Dá para acompanhar em 15 minutos, 1 hora ou 24 horas. Qual?',
    greet: () => 'Oi! Segure e diga o que quer',
    empty: () => 'Não ouvi nada',
    'not understood': () => 'Não entendi',
    try: 'Tente',
    help: 'Você pode dizer',
  },
  es: {
    coin: () => '¿Qué moneda?',
    side: () => '¿Comprar o vender? Dilo de nuevo, de una vez',
    currency: () => 'Por ahora solo en dólares. Dilo en dólares',
    sell_unit: (c, o) => { const v = o.side === 'buy' ? 'compra' : 'vende'; return `¿Dólares o ${c}? Di "${v} ${num(o.n, o.ui)} dólares de ${c}" o "${v} ${num(o.n, o.ui)} ${c}"`; },
    swap_to: (c) => `¿Cambiar ${c} por qué moneda?`,
    amount: (c, o) => (o.usdOnly ? `¿Cuántos dólares de ${c}?` : `¿Cuánto ${c}?`),
    price: (c) => `¿A qué precio${c ? ` ${c}` : ''}?`,
    autobuy_pct: () => 'La compra automática necesita un precio. Ej.: compra 100 de bitcoin si baja a 60 mil',
    autosell: () => 'No hay venta automática. Prueba una alerta: avísame si el bitcoin baja a 60 mil',
    question: () => 'Eso parece una pregunta. Para operar, dilo como orden: compra 50 dólares de bitcoin',
    later: () => 'Las órdenes salen ya. Para esperar un precio: compra 50 de bitcoin si baja a 60 mil',
    two_coins: () => 'Una moneda a la vez. Di la orden de nuevo',
    one_thing: () => 'Una cosa a la vez: primero la orden, luego la alerta',
    window: () => '¿En 15 minutos, 1 hora o 24 horas?',
    greet: () => '¡Hola! Mantén pulsado y di lo que quieres',
    empty: () => 'No escuché nada',
    'not understood': () => 'No entendí',
    try: 'Prueba',
    help: 'Puedes decir',
  },
};

const examples = (lang) => (LANGS[lang] ?? LANGS.en).examples;
/** A number the way the interface language writes it (1,000,000 / 1.000.000). */
const num = (n, ui = 'en') => Number(n).toLocaleString(ui === 'pt' ? 'pt-BR' : ui === 'es' ? 'es-ES' : 'en-US', { useGrouping: 'always' });

/** An 'unknown' intent -> the line for the lens, in the interface language, with an example in the spoken one. */
export function askLine(intent, ui = 'en') {
  const t = T[ui] ?? T.en;
  const f = t[intent.reason] ?? t['not understood'];
  const line = f(intent.coin, { ...intent, ui });
  if (['not understood', 'greet'].includes(intent.reason)) return `${line}. ${t.try}: ${examples(intent.lang ?? ui)[0]}`;
  return line;
}

/** "What can I say": a title and a few examples in the language the person spoke. */
export function helpLines(lang, ui = 'en') {
  const L = LANGS[lang ?? ui] ?? LANGS.en;
  return { title: (T[ui] ?? T.en).help, lines: L.examples, guide: L.guide };
}
