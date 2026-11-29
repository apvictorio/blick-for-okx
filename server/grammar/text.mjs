// Text helpers shared by the grammar.

export const deaccent = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * What speech-to-text (or typing) gives -> lowercase, no accents, numbers and signs spaced out:
 * "$70,500" -> "70,500 usd", "5%" -> "5 %", "70k" -> "70 k", "twenty-five" -> "twenty five".
 */
export function normalize(raw) {
  let t = deaccent(String(raw).normalize('NFC')).toLowerCase();
  // other money first: "R$ 50", "€50", "50 €" must not end up as dollars
  t = t.replace(/r\$\s*(\d[\d.,]*)/g, '$1 brl').replace(/€\s*(\d[\d.,]*)/g, '$1 eur').replace(/(\d[\d.,]*)\s*€/g, '$1 eur')
    .replace(/£\s*(\d[\d.,]*)/g, '$1 gbp').replace(/(\d[\d.,]*)\s*£/g, '$1 gbp').replace(/[€£]/g, ' eur ');
  t = t.replace(/(us)?\$\s*(\d[\d.,]*)/g, '$2 usd').replace(/(\d[\d.,]*)\s*\$/g, '$1 usd');
  t = t.replace(/(\d)\s*%/g, '$1 %');
  t = t.replace(/(\d)(k|mil|mi|bi|m|h|d|w|min)\b/g, '$1 $2');
  t = t.replace(/(\d+) (m|h|d|w|min)\b/g, '$1$2'); // timeframes stay glued: "15m", "4h", "1d", "1w"
  t = t.replace(/(\d+)min\b/g, '$1 min');
  t = t.replace(/[‘’´`]/g, "'").replace(/(\w)-(\w)/g, '$1 $2');
  // ".5" / ",5" typed or written by Whisper: a leading decimal mark is 0.5, not 5
  t = t.replace(/(^|\s)[.,](\d)/g, '$10.$2');
  // punctuation goes, except . and , between digits (thousands / decimals) and the apostrophe inside words
  t = t.replace(/(?<!\d)[.,]|[.,](?!\d)/g, ' ').replace(/[^a-z0-9.,%'#: ]/g, ' ').replace(/(^|\s)'|'(\s|$)/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

/** Tokens Whisper wrote in capitals ("AKB", "ARB"): likely tickers. Lowercased, no accents. */
export function capsOf(raw) {
  return new Set((String(raw).match(/\b[A-Z][A-Z0-9]{1,9}\b/g) ?? []).map((w) => deaccent(w).toLowerCase()));
}

export function levenshtein(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Phrase list -> matcher over a token list. Returns [{ start, end, phrase }] (token positions, end exclusive). */
export function phraseMatcher(list) {
  const alts = [...new Set(list.map((p) => deaccent(p.toLowerCase())))].sort((a, b) => b.length - a.length);
  if (!alts.length) return () => [];
  const re = new RegExp(`(?<=^| )(${alts.map(esc).join('|')})(?= |$)`, 'g');
  return (tokens) => {
    const s = tokens.join(' ');
    const out = [];
    for (const m of s.matchAll(re)) {
      const start = m.index === 0 ? 0 : s.slice(0, m.index).trimEnd().split(' ').length;
      out.push({ start, end: start + m[1].split(' ').length, phrase: m[1] });
    }
    return out;
  };
}
