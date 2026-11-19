// French. Vocabulary only: the engine (../index.mjs) does the rest. Accents are optional everywhere
// (text is compared without them), so "achète" and "achete" are the same word here.

// 70-99 are said as sums ("soixante-dix" = 60 + 10, "quatre-vingt-dix-sept" = 4 x 20 + 10 + 7) that the engine can't add up.
// They are rewritten as the Belgian/Swiss words (septante, octante, nonante) listed in `numbers`: one word per ten, so they
// still combine like any other ("deux mille quatre-vingts" = 2080, "soixante-dix mille" = 70000). Hyphens are spaces by now.
const TEENS = { onze: 'un', douze: 'deux', treize: 'trois', quatorze: 'quatre', quinze: 'cinq', seize: 'six' };
const TEEN = Object.keys(TEENS).join('|');

export default {
  code: 'fr',
  /** Whisper mis-hearings, fixed before anything else (regex on the normalized text, no accents). */
  repairs: [
    // elisions: "d'ethereum", "l'okb", "s'il baisse", "n'achete pas" -> separate words
    [/\bjusqu'/g, 'jusque '], [/\bs'(il|ils)\b/g, 'si $1'], [/\bqu'(?=[a-z])/g, 'que '], [/\b([cdjlmnst])'(?=[a-z])/g, '$1e '],
    [/\b(o|oh|au|eau|ok) (ka be|ca be|cabe|kabe|k b|kb|qb)\b/, 'okb'], [/\b(akb|ocb|ocabe|okabe|okbe|oqb)\b/, 'okb'],
    [/\btolkiens?\b/, 'token'], [/\b(tokene|tokenne|toquene|toquen|tokken)s?\b/, 'token'],
    [/\barbitre,? ?(um|hum|homme|rhum|un|1)\b/, 'arbitrum'], [/\barbitri?um\b/, 'arbitrum'], [/\barbitrome\b/, 'arbitrum'],
    // compound numbers (order matters: 90s before 80s, 70s before the teens)
    [/\bquatre vingts? (et )?dix\b/g, 'nonante'],
    [new RegExp(`\\bquatre vingts? (et )?(${TEEN})\\b`, 'g'), (_, _et, t) => `nonante ${TEENS[t]}`],
    [/\bquatre vingts?\b/g, 'octante'],
    [/\bsoixante (et )?dix\b/g, 'septante'],
    [new RegExp(`\\bsoixante (et )?(${TEEN})\\b`, 'g'), (_, _et, t) => `septante ${TEENS[t]}`],
    [/\bdix (sept|huit|neuf)\b/g, 'dix$1'],
    // "deux cents" -> "deux cent" (only "cent" multiplies: English "50 cents" stays cents)
    [/\b(deux|trois|quatre|cinq|six|sept|huit|neuf) cents\b/g, '$1 cent'],
    // "vingt-quatre heures" is a day, not "quatre heures" (4H)
    [/\bvingt quatre heures\b/g, '24 heures'],
    // thousands written with a space: "70 000" -> "70000", "1 000 000" -> "1000000"
    [/(?<=\d) (?=\d{3}(?!\d))/g, ''],
  ],
  words: {
    /** money that is not dollars: refused, never read as USD */
    otherMoney: ['euro', 'euros', 'eur', 'livre', 'livres', 'livre sterling', 'gbp', 'real', 'reais', 'brl', 'yen', 'yens',
      'peso', 'pesos', 'franc', 'francs', 'chf'],
    /** right before a buy/sell word: the sentence is a correction or a "don't" */
    negation: ['ne', 'pas', 'jamais', 'non'],
    swap: ['echange', 'echanger', 'echangez', 'convertis', 'convertir', 'convertissez', 'conversion', 'troque', 'troquer', 'swap'],
    /** "contre"/"en"/"pour": the coin after it is the one you get */
    into: ['contre', 'en', 'pour', 'vers'],
    buy: ['achete', 'acheter', 'achetez', 'achetons', 'achat', 'je veux acheter', 'acquiers', 'acquerir'],
    sell: ['vends', 'vend', 'vendre', 'vendez', 'vendons', 'vendu', 'vente', 'je veux vendre', 'liquide', 'liquider'],
    alert: ['alerte', 'alertes', 'alerter', 'alerte moi', 'previens', 'previens moi', 'prevenez moi', 'avertis moi', 'notifie',
      'notifie moi', 'notification', 'notifications', 'alarme', 'alarmes', 'rappelle moi', 'dis moi', 'signale moi'],
    alertsNoun: ['alerte', 'alertes', 'alarme', 'alarmes', 'notifications', 'rappels'],
    create: ['cree', 'creer', 'creez', 'mets', 'mettre', 'mettez', 'active', 'activer', 'activez', 'programme', 'programmer',
      'configure', 'configurer', 'definis', 'definir', 'fais', 'faire', 'faites', 'place', 'placer', 'je veux un', 'je veux une',
      'nouveau', 'nouvelle'],
    remove: ['supprime', 'supprimer', 'supprimez', 'efface', 'effacer', 'effacez', 'retire', 'retirer', 'retirez', 'enleve',
      'enlever', 'enlevez', 'annule', 'annuler', 'annulez', 'desactive', 'desactiver', 'desactivez', 'vide', 'vider',
      'arrete de suivre', 'ne plus suivre', 'vire', 'virer'],
    list: ['quels', 'quelles', 'quel', 'quelle', 'liste', 'lister', 'mes', 'mon', 'montre', 'affiche', 'voir', 'je ai', 'ai je'],
    watch: ['favori', 'favoris', 'favorite', 'favorites', 'watchlist', 'liste de suivi', 'liste de surveillance', 'suivi', 'suivis',
      'suivre', 'etoile'],
    add: ['ajoute', 'ajouter', 'ajoutez', 'inclus', 'inclure', 'enregistre', 'enregistrer', 'sauvegarde', 'sauvegarder', 'garde',
      'garder', 'marque', 'marquer', 'suivre', 'mets', 'mettre'],
    condition: ['si', 'quand', 'lorsque', 'des que', 'sitot que', 'au moment ou', 'dans le cas ou'],
    down: ['baisse', 'baisser', 'baissera', 'descend', 'descendre', 'descendra', 'chute', 'chuter', 'tombe', 'tomber', 'tombera',
      'sous', 'en dessous', 'au dessous', 'moins de', 'inferieur', 'recule', 'reculer', 'plonge', 'plonger', 'perd', 'perdre',
      'degringole', 'en baisse'],
    up: ['monte', 'monter', 'montera', 'depasse', 'depasser', 'depassera', 'au dessus', 'plus de', 'superieur', 'grimpe', 'grimper',
      'franchit', 'franchir', 'casse', 'casser', 'hausse', 'en hausse', 'envole', 'gagne', 'gagner', 'augmente', 'augmenter'],
    // Whisper often writes the past ("a atteint") for what was said as "atteint"
    reach: ['atteint', 'atteindre', 'atteindra', 'atteigne', 'arrive', 'arriver', 'arrivera', 'touche', 'toucher', 'touchera',
      'passe', 'passer', 'passera', 'vaut', 'valoir', 'vaudra', 'est a', 'sera a', 'coute'],
    move: ['bouge', 'bouger', 'varie', 'varier', 'oscille', 'osciller', 'fluctue', 'fluctuer'],
    half: ['moitie', 'la moitie'],
    all: ['tout', 'tous', 'toute', 'toutes', 'totalite', 'la totalite', 'entier'],
    vague: ['un peu', 'peu', 'un petit peu', 'quelques', 'certains', 'certaines', 'n importe'],
    usd: ['dollar', 'dollars', 'usd', 'usdt', 'dollars us', 'dollars americains'],
    pct: ['pour cent', 'pourcent', 'pct'],
    more: ['plus', 'encore', 'de nouveau', 'a nouveau'],
    show: ['montre', 'montrer', 'montrez', 'affiche', 'afficher', 'affichez', 'ouvre', 'ouvrir', 'ouvrez', 'voir', 'va', 'va sur',
      'aller', 'graphique', 'graphiques', 'je veux voir', 'fais voir'],
    analysis: ['resistance', 'resistances', 'support', 'supports', 'tendance', 'tendances', 'analyse', 'analyser', 'analysez',
      'figure', 'figures', 'zone', 'zones', 'lecture', 'lis le graphique', 'lire le graphique', 'ligne de tendance', 'niveaux'],
    price: ['combien', 'a combien', 'prix', 'cours', 'cotation', 'valeur', 'vaut', 'coute'],
    portfolio: ['portefeuille', 'portfolio', 'wallet', 'solde', 'soldes', 'patrimoine', 'mon argent', 'mes cryptos', 'mes actifs',
      'actifs', 'positions'],
    home: ['accueil', 'ecran principal', 'principal', 'debut', 'home', 'menu'],
    market: ['marche', 'marches', 'toutes les cryptos', 'cryptos', 'catalogue', 'top 100'],
    help: ['aide', 'aide moi', 'au secours', 'que puis je dire', 'je peux dire quoi', 'que sais tu faire', 'que peux tu faire',
      'commandes', 'comment ca marche', 'comment ca fonctionne', 'qui es tu', 'options'],
    back: ['retour', 'reviens', 'revenir', 'sors', 'sortir', 'quitte', 'quitter', 'ferme', 'fermer', 'precedent', 'laisse tomber', 'oublie'],
    greet: ['salut', 'bonjour', 'bonsoir', 'coucou', 'au revoir', 'merci', 'merci beaucoup', 'ca va', 'de accord', 'super'],
    token: ['token', 'tokens', 'jeton', 'jetons', 'crypto', 'cryptos', 'cryptomonnaie', 'cryptomonnaies', 'monnaie', 'actif', 'reseau'],
    it: ['ca', 'cela', 'ceci', 'celui ci', 'celle ci', 'cette crypto', 'cette monnaie', 'ce token', 'de ca'],
  },
  timeframes: {
    '15m': ['15 minutes', 'quinze minutes', '15 min', '15m', 'quart d heure', 'quart de heure'],
    '1H': ['1 heure', 'une heure', 'horaire', 'par heure', '1h', '60 minutes', 'soixante minutes'],
    '4H': ['4 heures', 'quatre heures', '4h'],
    '1D': ['journalier', 'quotidien', '1 jour', 'un jour', '24 heures', "aujourd'hui", '1d', '24h'],
    '1W': ['hebdo', 'hebdomadaire', 'semaine', '1 semaine', 'une semaine', '1w', '7 jours', 'sept jours'],
  },
  numbers: {
    zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10,
    onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, dixsept: 17, dixhuit: 18, dixneuf: 19,
    vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, septante: 70, octante: 80, huitante: 80, nonante: 90,
  },
  /** "cent" multiplies what came before ("deux cents", see repairs), like English "hundred". */
  multipliers: { cent: 100 },
  scales: { mille: 1e3, k: 1e3, million: 1e6, millions: 1e6, milliard: 1e9, milliards: 1e9 },
  decimals: ['virgule', 'point'],
  connectors: ['et'],
  halves: ['demi', 'demie'],
  /** Words that are numbers but usually articles ("cree UNE alerte"): only numbers when a unit or scale follows. */
  articles: ['un', 'une'],
  /** Vocabulary hint for Whisper (as if said just before): command words; the coin names are added by the engine. */
  prompt: 'Token, alerte, favoris, achète, vends, dollars.',
  examples: ['achète 50 dollars de bitcoin', 'vends la moitié de mon ethereum', 'préviens-moi si le bitcoin dépasse 70 mille',
    "achète 100 de solana s'il baisse à 120", 'ajoute OKB à mes favoris', 'montre le bitcoin en journalier', 'lecture du graphique'],
  // "what can I say", by kind of operation (each phrase is checked in tests/grammar.test.mjs)
  guide: {
    trade: ["achète 50 dollars de bitcoin", "vends la moitié de mon ethereum"],
    swap: ["échange la moitié de mon ethereum contre du solana"],
    alerts: ["préviens-moi si le bitcoin dépasse 70 mille", "préviens-moi si solana baisse de 5% en une heure", "quelles sont mes alertes"],
    auto: ["achète 100 de solana s'il baisse à 120"],
    charts: ["montre ethereum en 4 heures", "lecture du graphique"],
    portfolio: ["mon portefeuille", "combien vaut le bitcoin"],
    watch: ["ajoute OKB à mes favoris", "retire pepe de mes favoris"],
  },
};
