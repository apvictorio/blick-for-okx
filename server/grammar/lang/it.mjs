// Italian. Vocabulary only: the engine (../index.mjs) does the rest. Accents are optional everywhere
// (text is compared without them), so "metà" and "meta" are the same word here.

// Italian writes numbers as one word ("duemilacinquecento", "settantacinque", "ventuno"). They are split into words the
// engine adds up like Spanish "dos mil quinientos": "due mila cinquecento", "settanta cinque", "venti uno" (elided tens and
// "cent" come back whole; hundreds stay one word, "duecento", listed in `numbers`, since pt reads "cento" as 100 too).
const PARTS = ['diciassette', 'diciannove', 'quattordici', 'diciotto', 'quindici', 'tredici', 'undici', 'dodici', 'sedici', 'dieci',
  'venti', 'vent', 'trenta', 'trent', 'quaranta', 'quarant', 'cinquanta', 'cinquant', 'sessanta', 'sessant', 'settanta', 'settant',
  'ottanta', 'ottant', 'novanta', 'novant', 'cento', 'cent', 'mille', 'mila', 'milioni', 'milione',
  'quattro', 'cinque', 'sette', 'otto', 'nove', 'uno', 'due', 'tre', 'sei'];
const WHOLE = { vent: 'venti', trent: 'trenta', quarant: 'quaranta', cinquant: 'cinquanta', sessant: 'sessanta', settant: 'settanta',
  ottant: 'ottanta', novant: 'novanta', cent: 'cento' };
/** "settantotto" -> ["settant", "otto"]; null when the word is not made only of number parts. */
function numberParts(w, from = 0) {
  if (from === w.length) return [];
  for (const p of PARTS) {
    if (!w.startsWith(p, from)) continue;
    const rest = numberParts(w, from + p.length);
    if (rest) return [p, ...rest];
  }
  return null;
}
function splitNumber(w) {
  const parts = numberParts(w);
  if (!parts || parts.length < 2) return w;
  const out = [];
  for (const p of parts.map((x) => WHOLE[x] ?? x)) {
    // "due" + "cento" -> "duecento"
    if (p === 'cento' && ['due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove'].includes(out.at(-1))) out.push(`${out.pop()}cento`);
    else out.push(p);
  }
  return out.join(' ');
}

export default {
  code: 'it',
  /** Whisper mis-hearings, fixed before anything else (regex on the normalized text, no accents). */
  repairs: [
    [/\b(compra|vendi)ci in quanta\b/, '$1 cinquanta'], // "compra cinquanta" heard as "compraci in quanta" (bench 19/11)
    // elisions: "dell'ethereum", "l'okb", "un'ora" -> separate words
    [/\b(l|dell|nell|sull|all|dall|un|quest|quell|c|d|quant|com|dov)'(?=[a-z])/g, '$1 '],
    [/\b(o|oh|ok) (cappa bi|kappa bi|cappabi|kappabi|k b|kb)\b/, 'okb'], [/\b(akb|ocb|okappabi|ocappabi|okkabi)\b/, 'okb'],
    [/\btolkiens?\b/, 'token'], [/\b(tochen|tokken|tokenn)\b/, 'token'],
    [/\barbitr[oi],? ?(uno|um|1)\b/, 'arbitrum'], [/\barbitrium\b/, 'arbitrum'],
    [/\b[a-z]{5,}\b/g, splitNumber],
    // after the split: "ventiquattro ore" is a day, not "quattro ore" (4H)
    [/\bventi quattro ore\b/g, '24 ore'],
  ],
  words: {
    /** money that is not dollars: refused, never read as USD */
    otherMoney: ['euro', 'eur', 'sterlina', 'sterline', 'gbp', 'real', 'reais', 'brl', 'yen', 'peso', 'pesos', 'franco', 'franchi', 'chf'],
    /** right before a buy/sell word: the sentence is a correction or a "don't" */
    negation: ['non', 'mai'],
    swap: ['scambia', 'scambiare', 'scambiami', 'converti', 'convertire', 'convertimi', 'conversione', 'cambia', 'cambiare', 'swap'],
    /** "in"/"con"/"per": the coin after it is the one you get */
    into: ['in', 'con', 'per'],
    buy: ['compra', 'comprare', 'compri', 'compriamo', 'comprami', 'voglio comprare', 'acquista', 'acquistare', 'acquisto'],
    sell: ['vendi', 'vende', 'vendere', 'vendimi', 'vendiamo', 'voglio vendere', 'vendita', 'liquida', 'liquidare'],
    alert: ['avvisa', 'avvisami', 'avviso', 'avvisi', 'allerta', 'allarme', 'allarmi', 'notifica', 'notificami', 'notifiche',
      'ricordami', 'dimmi', 'segnalami', 'fammi sapere'],
    alertsNoun: ['avviso', 'avvisi', 'allerta', 'allerte', 'allarme', 'allarmi', 'notifiche', 'promemoria'],
    create: ['crea', 'creare', 'crei', 'imposta', 'impostare', 'metti', 'mettere', 'attiva', 'attivare', 'programma', 'programmare',
      'configura', 'configurare', 'definisci', 'fai', 'fare', 'voglio un', 'voglio una', 'nuovo', 'nuova'],
    remove: ['elimina', 'eliminare', 'cancella', 'cancellare', 'rimuovi', 'rimuovere', 'togli', 'togliere', 'disattiva', 'disattivare',
      'annulla', 'annullare', 'svuota', 'leva', 'levare', 'smetti di seguire', 'non seguire piu'],
    list: ['quali', 'quale', 'lista', 'elenca', 'elenco', 'miei', 'mie', 'mio', 'mia', 'mostra', 'mostrare', 'vedi', 'vedere', 'ho', 'quanti', 'quante'],
    watch: ['preferiti', 'preferito', 'preferita', 'watchlist', 'lista di osservazione', 'seguiti', 'seguire', 'segui', 'stella'],
    add: ['aggiungi', 'aggiungere', 'aggiungimi', 'includi', 'includere', 'salva', 'salvare', 'segna', 'segnare', 'segui', 'seguire',
      'metti', 'mettere'],
    condition: ['se', 'quando', 'appena', 'non appena', 'nel caso', 'qualora', 'nel momento in cui'],
    down: ['scende', 'scendere', 'scenda', 'sceso', 'cala', 'calare', 'cali', 'sotto', 'al di sotto', 'meno di', 'inferiore', 'crolla',
      'crollare', 'crolli', 'perde', 'perdere', 'scendendo', 'ribasso', 'in calo', 'giu', 'precipita'],
    up: ['sale', 'salire', 'salga', 'salito', 'sopra', 'al di sopra', 'supera', 'superare', 'superi', 'oltre', 'piu di', 'superiore',
      'sfonda', 'sfondare', 'rompe', 'rompere', 'vola', 'guadagna', 'guadagnare', 'aumenta', 'salendo', 'rialzo', 'in rialzo'],
    // Whisper often writes the past ("ha raggiunto") for what was said as "raggiunge"
    reach: ['arriva', 'arrivare', 'arrivi', 'arrivato', 'raggiunge', 'raggiungere', 'raggiunga', 'raggiunto', 'tocca', 'toccare', 'tocchi',
      'vale', 'valere', 'costa', 'e a', 'sara a', 'va a'],
    move: ['muove', 'muovere', 'si muove', 'varia', 'variare', 'oscilla', 'oscillare'],
    half: ['meta', 'la meta'],
    all: ['tutto', 'tutti', 'tutta', 'tutte', 'intero', 'totale'],
    vague: ['un po', 'po', 'poco', 'pochino', 'qualche', 'alcuni', 'alcune', 'qualsiasi'],
    usd: ['dollaro', 'dollari', 'usd', 'usdt', 'dollari americani'],
    pct: ['per cento', 'percento', 'pct'],
    more: ['piu', 'ancora', 'di nuovo'],
    show: ['mostra', 'mostrare', 'mostrami', 'apri', 'aprire', 'vedi', 'vedere', 'fammi vedere', 'vai', 'vai su', 'vai a', 'grafico',
      'grafici', 'visualizza', 'voglio vedere'],
    analysis: ['resistenza', 'resistenze', 'supporto', 'supporti', 'tendenza', 'tendenze', 'trend', 'analisi', 'analizza', 'analizzare',
      'pattern', 'figura', 'zona', 'zone', 'lettura', 'leggi il grafico', 'trendline', 'linea di tendenza', 'livelli'],
    price: ['quanto', 'quant', 'prezzo', 'quotazione', 'valore', 'vale', 'costa'],
    portfolio: ['portafoglio', 'portfolio', 'wallet', 'saldo', 'saldi', 'patrimonio', 'i miei soldi', 'le mie cripto', 'i miei asset',
      'asset', 'posizioni'],
    home: ['home', 'inizio', 'schermata principale', 'principale', 'menu'],
    market: ['mercato', 'mercati', 'tutte le cripto', 'cripto', 'criptovalute', 'catalogo', 'top 100'],
    help: ['aiuto', 'aiutami', 'cosa posso dire', 'cosa sai fare', 'cosa fai', 'comandi', 'come funziona', 'come si usa', 'chi sei', 'opzioni'],
    back: ['indietro', 'torna', 'tornare', 'esci', 'uscire', 'chiudi', 'chiudere', 'precedente', 'lascia stare', 'lascia perdere', 'dimentica'],
    greet: ['ciao', 'salve', 'buongiorno', 'buonasera', 'buonanotte', 'arrivederci', 'grazie', 'va bene', 'come va'],
    token: ['token', 'moneta', 'monete', 'cripto', 'criptovaluta', 'criptovalute', 'asset', 'rete', 'gettone'],
    it: ['questo', 'questa', 'quello', 'quella', 'di questo', 'di questa', 'questa moneta', 'questa cripto'],
  },
  timeframes: {
    '15m': ['15 minuti', 'quindici minuti', '15 min', '15m', 'quarto d ora'],
    '1H': ['1 ora', 'un ora', 'una ora', 'orario', 'oraria', '1h', '60 minuti', 'sessanta minuti'],
    '4H': ['4 ore', 'quattro ore', '4h'],
    // "ventiquattro ore" arrives as "24 ore" (see repairs)
    '1D': ['giornaliero', 'giornaliera', 'quotidiano', '1 giorno', 'un giorno', '24 ore', 'oggi', '1d', '24h'],
    '1W': ['settimanale', 'settimana', '1 settimana', 'una settimana', '1w', '7 giorni', 'sette giorni'],
  },
  numbers: {
    zero: 0, uno: 1, un: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10,
    undici: 11, dodici: 12, tredici: 13, quattordici: 14, quindici: 15, sedici: 16, diciassette: 17, diciotto: 18, diciannove: 19,
    venti: 20, trenta: 30, quaranta: 40, cinquanta: 50, sessanta: 60, settanta: 70, ottanta: 80, novanta: 90,
    cento: 100, duecento: 200, trecento: 300, quattrocento: 400, cinquecento: 500, seicento: 600, settecento: 700,
    ottocento: 800, novecento: 900,
  },
  scales: { mila: 1e3, mille: 1e3, k: 1e3, milione: 1e6, milioni: 1e6, mln: 1e6, miliardo: 1e9, miliardi: 1e9 },
  decimals: ['virgola', 'punto'],
  connectors: ['e'],
  halves: ['mezzo', 'mezza'],
  /** Words that are numbers but usually articles ("crea UN avviso"): only numbers when a unit or scale follows. */
  articles: ['un', 'uno', 'una'],
  /** Vocabulary hint for Whisper (as if said just before): command words; the coin names are added by the engine. */
  prompt: 'Token, avviso, preferiti, compra, vendi, dollari.',
  examples: ['compra 50 dollari di bitcoin', 'vendi metà del mio ethereum', 'avvisami se bitcoin supera 70 mila',
    'compra 100 di solana se scende a 120', 'aggiungi OKB ai preferiti', 'mostra bitcoin giornaliero', 'lettura del grafico'],
  // "what can I say", by kind of operation (each phrase is checked in tests/grammar.test.mjs)
  guide: {
    trade: ["compra 50 dollari di bitcoin", "vendi metà del mio ethereum"],
    swap: ["scambia metà del mio ethereum con solana"],
    alerts: ["avvisami se bitcoin supera 70 mila", "avvisami se solana scende del 5% in un'ora", "quali sono i miei avvisi"],
    auto: ["compra 100 di solana se scende a 120"],
    charts: ["mostra ethereum a 4 ore", "lettura del grafico"],
    portfolio: ["il mio portafoglio", "quanto vale bitcoin"],
    watch: ["aggiungi OKB ai preferiti", "togli pepe dai preferiti"],
  },
};
