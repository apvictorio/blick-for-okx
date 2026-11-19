// German. Vocabulary only: the engine (../index.mjs) does the rest. Umlauts are optional everywhere (text is compared
// without them: "fällt" and "fallt" are the same word here). "ß" does not survive normalize() (it becomes a space),
// so the few words that need it are glued back in `repairs` ("drei ig" -> "dreissig", "schlie en" -> "schliessen").

// German writes numbers as one word ("fünfundzwanzig", "zweihundertfünfzig", "siebzigtausend"): the engine adds up
// separate words only, so these become digits first. Separate words still work as usual ("zwei hundert", "70 tausend").
const U = '(?:eins|ein|zwei|zwo|drei|vier|fuenf|funf|sechs|sieben|acht|neun)';
const TEEN = '(?:zehn|elf|zwoelf|zwolf|dreizehn|vierzehn|fuenfzehn|funfzehn|sechzehn|siebzehn|achtzehn|neunzehn)';
const T = '(?:zwanzig|dreissig|vierzig|fuenfzig|funfzig|sechzig|siebzig|achtzig|neunzig)';
const U99 = `(?:${U}und${T}|${T}|${TEEN}|${U})`;
const H = `(?:(?:${U} ?)?hundert(?:und)?(?:${U99})?|${U99})`;
// "zweitausend fünfhundert" is one number too (Whisper sometimes splits after "tausend")
const N = `(?:(?:${H} ?)?(?:einhalb)?tausend(?:und)?(?: ?${H})?|${H}(?:einhalb)?|anderthalb(?:tausend)?)`;
const COMPOUND = new RegExp(`(?<=^| )${N}(?= |$)`, 'g');
const PART_VALUE = {
  ein: 1, eins: 1, zwei: 2, zwo: 2, drei: 3, vier: 4, funf: 5, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9,
  zehn: 10, elf: 11, zwolf: 12, zwoelf: 12, dreizehn: 13, vierzehn: 14, funfzehn: 15, fuenfzehn: 15, sechzehn: 16,
  siebzehn: 17, achtzehn: 18, neunzehn: 19, zwanzig: 20, dreissig: 30, vierzig: 40, funfzig: 50, fuenfzig: 50,
  sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90,
};
const PARTS = new RegExp(`(${[...Object.keys(PART_VALUE), 'hundert', 'tausend', 'und', 'einhalb', 'anderthalb']
  .sort((a, b) => b.length - a.length).join('|')})`, 'y');

/** "funfundzwanzig" -> "25", "zweitausend funfhundert" -> "2500", "zweieinhalb" -> "2.5". A single plain word stays. */
function compound(word) {
  const s = word.replace(/ /g, '');
  let total = 0, cur = 0, parts = 0, at = 0;
  while (at < s.length) {
    PARTS.lastIndex = at;
    const m = PARTS.exec(s);
    if (!m) return word; // not all parts read: leave it alone
    at = PARTS.lastIndex;
    const p = m[1];
    if (p === 'und') continue;
    parts++;
    if (p === 'hundert') cur = (cur || 1) * 100;
    else if (p === 'tausend') { total += (cur || 1) * 1000; cur = 0; }
    else if (p === 'einhalb') cur += 0.5;
    else if (p === 'anderthalb') cur += 1.5;
    else cur += PART_VALUE[p];
  }
  return parts >= 2 || s === 'anderthalb' ? String(total + cur) : word;
}

export default {
  code: 'de',
  /** Whisper mis-hearings, fixed before anything else (regex on the normalized text, no accents). */
  repairs: [
    // "ß" became a space in normalize()
    [/drei ig/g, 'dreissig'], [/\bgro (er|ere|eren|es)\b/g, 'grosser'], [/\bschlie( en| e)?(?= |$)/g, 'schliessen'],
    [/\b(o|oh|ok|okay) (kb|k b|ka be|kabe|ka b|be)\b/, 'okb'], [/\bo k b\b/, 'okb'], [/\b(akb|ocb|okbe|okabe|oqb)\b/, 'okb'],
    [/\btolkiens?\b/, 'token'], [/\b(tocken|tokken|toukan|toke n)\b/, 'token'],
    [/\barbitrium\b/, 'arbitrum'], [/\barbi ?tr(u|o)m\b/, 'arbitrum'], [/\barbitron\b/, 'arbitrum'],
    [COMPOUND, compound],
  ],
  words: {
    /** money that is not dollars: refused, never read as USD */
    otherMoney: ['euro', 'euros', 'eur', 'pfund', 'gbp', 'real', 'reais', 'brl', 'franken', 'chf', 'yen', 'yuan', 'lira', 'rubel'],
    /** right before a buy/sell word: the sentence is a correction or a "don't" */
    negation: ['nicht', 'kein', 'keine', 'keinen', 'nie', 'niemals'],
    swap: ['tausch', 'tausche', 'tauschen', 'umtauschen', 'eintauschen', 'wechsel', 'wechsle', 'wechseln', 'konvertier', 'konvertiere',
      'konvertieren', 'umwandeln', 'wandle', 'wandel', 'swap', 'swappe', 'swappen'],
    /** "in"/"gegen"/"für": the coin after it is the one you get */
    into: ['in', 'gegen', 'fur', 'zu', 'nach'],
    buy: ['kauf', 'kaufe', 'kaufen', 'kauft', 'kaufst', 'einkaufen', 'nachkaufen', 'zukaufen', 'hol mir', 'besorg mir', 'erwerben', 'erwerbe'],
    sell: ['verkauf', 'verkaufe', 'verkaufen', 'verkauft', 'verkaufst', 'abstossen', 'liquidiere', 'liquidieren', 'glattstellen'],
    alert: ['alarm', 'alarme', 'alarmiere', 'alarmier', 'benachrichtige', 'benachrichtigen', 'benachrichtigung', 'warne', 'warn', 'warne mich',
      'warnung', 'sag mir wenn', 'sag mir falls', 'sag mir sobald', 'sag mir bescheid', 'sag bescheid', 'gib mir bescheid', 'gib bescheid',
      'bescheid', 'melde dich', 'meld dich', 'erinnere mich', 'erinner mich', 'erinnerung', 'preisalarm', 'alert'],
    alertsNoun: ['alarm', 'alarme', 'alert', 'alerts', 'warnung', 'warnungen', 'benachrichtigung', 'benachrichtigungen', 'preisalarm', 'preisalarme',
      'erinnerung', 'erinnerungen'],
    create: ['erstelle', 'erstell', 'erstellen', 'leg an', 'lege an', 'anlegen', 'setz', 'setze', 'stell', 'stelle', 'einrichten', 'richte ein',
      'aktivier', 'aktiviere', 'aktivieren', 'mach', 'mache', 'machen', 'neuer', 'neue', 'neues', 'neuen', 'programmiere', 'plane', 'planen'],
    remove: ['losch', 'losche', 'loschen', 'loesche', 'loeschen', 'entfern', 'entferne', 'entfernen', 'streich', 'streiche', 'streichen',
      'storniere', 'stornieren', 'storno', 'abbrechen', 'brich ab', 'deaktivier', 'deaktiviere', 'deaktivieren', 'schalt aus', 'schalte aus',
      'ausschalten', 'nimm raus', 'raus', 'weg', 'entfolgen', 'nicht mehr folgen', 'leeren', 'leere'],
    list: ['welche', 'welcher', 'liste', 'auflisten', 'meine', 'mein', 'zeig', 'zeige', 'anzeigen', 'habe', 'hab', 'wie viele'],
    watch: ['watchlist', 'favoriten', 'favorit', 'favorisieren', 'favorisiere', 'merkliste', 'beobachtungsliste', 'folgen', 'folge',
      'beobachten', 'beobachte', 'verfolgen', 'verfolge', 'stern'],
    add: ['fug', 'fuge', 'fugen', 'hinzufugen', 'fug hinzu', 'fuge hinzu', 'setz', 'setze', 'setzen', 'pack', 'packe', 'speicher', 'speichere',
      'speichern', 'merk', 'merke', 'markier', 'markiere', 'folge', 'folgen', 'beobachte', 'beobachten', 'aufnehmen', 'nimm auf'],
    // "falls" is "if" here (not the English verb); "im fall" too
    condition: ['wenn', 'falls', 'sobald', 'sofern', 'im fall', 'fur den fall', 'wann immer'],
    down: ['fallt', 'faellt', 'fallen', 'sinkt', 'sinken', 'gesunken', 'gefallen', 'fiel', 'runter', 'runtergeht', 'unter', 'unterhalb',
      'weniger als', 'tiefer', 'niedriger', 'billiger', 'absturzt', 'absturzen', 'einbricht', 'einbrechen', 'verliert', 'verlieren', 'nachgibt',
      'rutscht', 'rutschen', 'fallend', 'sinkend', 'crasht'],
    up: ['steigt', 'steigen', 'gestiegen', 'stieg', 'uber', 'oberhalb', 'hoher', 'mehr als', 'ubersteigt', 'ubersteigen', 'uberschreitet',
      'uberschreiten', 'durchbricht', 'durchbrechen', 'klettert', 'klettern', 'springt', 'springen', 'hoch', 'rauf', 'nach oben', 'zulegt',
      'zulegen', 'steigend', 'ausbricht', 'grosser', 'groesser', 'teurer'],
    // verbs come last in a German clause ("wenn bitcoin 70.000 erreicht"): "bei"/"auf" before the number do the job
    reach: ['erreicht', 'erreichen', 'erreiche', 'trifft', 'treffen', 'kommt', 'landet', 'landen', 'liegt', 'steht', 'ist', 'bei', 'auf',
      'kostet', 'kosten', 'notiert'],
    move: ['bewegt', 'bewegen', 'bewegung', 'schwankt', 'schwanken', 'andert', 'andern', 'verandert', 'verandern'],
    half: ['halfte', 'die halfte'],
    all: ['alles', 'alle', 'ganz', 'ganze', 'ganzen', 'komplett', 'gesamt', 'gesamten', 'vollstandig'],
    vague: ['etwas', 'bisschen', 'ein bisschen', 'ein paar', 'paar', 'einige', 'irgendwas', 'irgendein', 'irgendeine', 'ein wenig', 'wenig'],
    usd: ['dollar', 'dollars', 'usd', 'usdt', 'mause', 'kroten', 'ocken'],
    pct: ['prozent', 'pct'],
    more: ['mehr', 'nochmal', 'noch mal', 'wieder', 'erneut'],
    show: ['zeig', 'zeige', 'zeigen', 'zeig mir', 'anzeigen', 'offne', 'offnen', 'oeffne', 'mach auf', 'geh zu', 'gehe zu', 'geh auf',
      'chart', 'charts', 'diagramm', 'ansehen', 'sehen', 'will sehen', 'schau', 'schau mal', 'guck'],
    analysis: ['widerstand', 'widerstande', 'unterstutzung', 'unterstutzungen', 'support', 'trend', 'trends', 'trendlinie', 'trendlinien',
      'analyse', 'analysiere', 'analysieren', 'chartanalyse', 'charttechnik', 'muster', 'formation', 'zone', 'zonen', 'lies den chart',
      'lies das chart', 'deutung'],
    price: ['wie viel', 'wieviel', 'wie hoch', 'preis', 'kurs', 'wert', 'kostet', 'steht', 'was kostet', 'notiert'],
    portfolio: ['portfolio', 'portfolios', 'depot', 'guthaben', 'saldo', 'kontostand', 'vermogen', 'mein geld', 'meine coins', 'meine munzen',
      'bestand', 'bestande', 'positionen', 'wallet'],
    home: ['start', 'startseite', 'startbildschirm', 'home', 'hauptmenu', 'menu', 'anfang', 'ubersicht'],
    market: ['markt', 'markte', 'alle coins', 'alle munzen', 'coins', 'munzen', 'katalog', 'top 100', 'marktubersicht'],
    help: ['hilfe', 'hilf mir', 'was kann ich sagen', 'was kann ich', 'was kannst du', 'befehle', 'wie funktioniert', 'wie geht das',
      'was ist das', 'wer bist du', 'was soll ich sagen'],
    back: ['zuruck', 'zurueck', 'geh zuruck', 'schliessen', 'schliess', 'schliesse', 'verlassen', 'beenden', 'vorherige', 'abbrechen',
      'vergiss es', 'lass es', 'egal', 'raus'],
    greet: ['hallo', 'hi', 'hey', 'servus', 'moin', 'guten morgen', 'guten tag', 'guten abend', 'gute nacht', 'tschuss', 'ciao', 'danke',
      'danke schon', 'vielen dank', 'alles klar', 'wie gehts'],
    token: ['token', 'tokens', 'coin', 'coins', 'munze', 'munzen', 'krypto', 'kryptowahrung', 'kryptowahrungen', 'netzwerk', 'asset', 'assets'],
    it: ['davon', 'dieser', 'diese', 'dieses', 'diesen', 'diesem', 'den hier', 'das hier', 'es', 'ihn'],
  },
  // not a bare "tag": "guten tag" is a greeting
  timeframes: {
    '15m': ['15 minuten', 'funfzehn minuten', '15 min', '15m', 'viertelstunde', 'viertel stunde'],
    '1H': ['1 stunde', 'eine stunde', 'einer stunde', 'stundlich', 'stundenchart', 'pro stunde', '1h', '60 minuten', 'sechzig minuten'],
    '4H': ['4 stunden', 'vier stunden', '4h', 'vierstundenchart'],
    '1D': ['taglich', 'tageschart', 'tagesansicht', 'tageskerze', '1 tag', 'ein tag', 'einen tag', 'einem tag', '24 stunden',
      'vierundzwanzig stunden', 'heute', '1d', '24h'],
    '1W': ['wochentlich', 'wochenchart', 'wochenansicht', 'woche', '1 woche', 'eine woche', 'einer woche', '1w', '7 tage', 'sieben tage'],
  },
  numbers: {
    null: 0, eins: 1, ein: 1, eine: 1, einen: 1, zwei: 2, zwo: 2, drei: 3, vier: 4, funf: 5, fuenf: 5, sechs: 6, sieben: 7, acht: 8,
    neun: 9, zehn: 10, elf: 11, zwolf: 12, zwoelf: 12, dreizehn: 13, vierzehn: 14, funfzehn: 15, fuenfzehn: 15, sechzehn: 16,
    siebzehn: 17, achtzehn: 18, neunzehn: 19,
    zwanzig: 20, dreissig: 30, vierzig: 40, funfzig: 50, fuenfzig: 50, sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90,
  },
  /** "hundert" multiplies what came before ("zwei hundert"), like English "hundred". */
  multipliers: { hundert: 100 },
  scales: { tausend: 1e3, tsd: 1e3, k: 1e3, million: 1e6, millionen: 1e6, mio: 1e6, milliarde: 1e9, milliarden: 1e9, mrd: 1e9 },
  decimals: ['komma', 'punkt'],
  connectors: ['und'],
  halves: ['halb', 'einhalb', 'halbe', 'halben'],
  /** Words that are numbers but usually articles ("erstelle EINEN alarm"): only numbers when a unit or scale follows. */
  articles: ['ein', 'eine', 'einen', 'einem', 'einer'],
  /** Vocabulary hint for Whisper (as if said just before): command words; the coin names are added by the engine. */
  prompt: 'Token, Alarm, Favoriten, kaufe, verkaufe, Dollar.',
  examples: ['kaufe bitcoin für 50 dollar', 'verkaufe die hälfte von meinem ethereum', 'sag mir, wenn bitcoin über 70k steigt',
    'kaufe solana für 100 dollar, wenn der kurs auf 120 fällt', 'füge OKB zu meinen favoriten hinzu', 'zeig bitcoin im tageschart', 'chartanalyse'],
  // "what can I say", by kind of operation (each phrase is checked in tests/grammar.test.mjs)
  guide: {
    trade: ["kaufe bitcoin für 50 dollar", "verkaufe die hälfte von meinem ethereum"],
    swap: ["tausche die hälfte von meinem ethereum gegen solana"],
    alerts: ["sag mir, wenn bitcoin über 70k steigt", "sag mir, wenn solana in einer stunde um 5% fällt", "welche alarme habe ich"],
    auto: ["kaufe solana für 100 dollar, wenn der kurs auf 120 fällt"],
    charts: ["zeig ethereum im 4-stunden-chart", "chartanalyse"],
    portfolio: ["mein portfolio", "wie viel kostet bitcoin"],
    watch: ["füge OKB zu meinen favoriten hinzu", "entferne pepe aus meinen favoriten"],
  },
};
