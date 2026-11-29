// Numbers as people say them, in any of the loaded languages:
// "70.500" / "70,500" / "70,5 mil" / "70 k" / "setenta mil e quinhentos" / "seventy five hundred" / "dos mil quinientos" / "meio".

/** Digits -> number. "70.500" and "70,500" are thousands; "1,5" and "0.25" decimals; "1.234,56" / "1,234.56" both work. */
/** Languages that write the decimal with a comma. */
const COMMA_DECIMAL = new Set(['pt', 'es', 'fr', 'it', 'de', 'tr', 'ru', 'vi', 'id']);
export function parseDigits(raw, lang = '') {
  // pt/es write "1,250" for one and a quarter (Whisper too); en writes it for twelve hundred fifty
  if (COMMA_DECIMAL.has(lang) && /^\d{1,3},\d{3}$/.test(raw)) return Number(raw.replace(',', '.'));
  if (/^\d{1,3}([.,])\d{3}(\1\d{3})*$/.test(raw) && !/^0[.,]/.test(raw)) return Number(raw.replace(/[.,]/g, ''));
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(raw)) return Number(raw.replace(/\./g, '').replace(',', '.'));
  if (/^\d{1,3}(,\d{3})+\.\d+$/.test(raw)) return Number(raw.replace(/,/g, ''));
  if (/^\d+([.,]\d+)?$/.test(raw)) return Number(raw.replace(',', '.'));
  return null;
}

/**
 * Finds every number in the tokens. lex: merged lexicon { numbers, multipliers, scales, connectors, halves, articles }.
 * unitAt(i): true when token i is a unit that makes an article a number ("um" + "bitcoin", "a" + "thousand").
 * Returns [{ value, start, end }] (token positions, end exclusive).
 */
export function findNumbers(tokens, lex, unitAt = () => false, lang = '') {
  const spans = [];
  let i = 0;
  lex = { ...lex, lang };
  while (i < tokens.length) {
    const r = readNumber(tokens, i, lex, unitAt);
    if (r) { spans.push(r); i = r.end; } else i++;
  }
  return spans;
}

function kind(tok, lex) {
  if (/^\d[\d.,]*$/.test(tok)) { const v = parseDigits(tok, lex.lang); return v === null ? null : { t: 'digits', v }; }
  if (tok in lex.numbers) return { t: 'word', v: lex.numbers[tok] };
  if (tok in lex.multipliers) return { t: 'mult', v: lex.multipliers[tok] };
  if (tok in lex.scales) return { t: 'scale', v: lex.scales[tok] };
  if (lex.halves.has(tok)) return { t: 'half', v: 0.5 };
  if (lex.connectors.has(tok)) return { t: 'conn' };
  if (lex.decimals?.has(tok)) return { t: 'dec' };
  return null;
}

function readNumber(tokens, i, lex, unitAt) {
  const first = kind(tokens[i], lex);
  if (!first || first.t === 'conn' || first.t === 'scale' && first.v !== 1e3) {
    // "a thousand" / "a hundred" (an article that is a number)
    if (!(lex.articles.has(tokens[i]) && ['scale', 'mult'].includes(kind(tokens[i + 1] ?? '', lex)?.t))) return null;
  }
  // an article ("um", "a", "un") alone is a number only before a unit, a scale or "and a half"
  if (first?.t === 'word' && lex.articles.has(tokens[i])) {
    const next = kind(tokens[i + 1] ?? '', lex);
    const halfAfter = next?.t === 'conn' && kind(tokens[i + 2] ?? '', lex)?.t === 'half';
    if (!(next && ['scale', 'mult', 'dec'].includes(next.t)) && !halfAfter && !unitAt(i + 1)) return null;
  }
  let total = 0, cur = 0, j = i, prev = null, any = false, sc = 0; // sc = last scale said (mil, million)
  while (j < tokens.length) {
    let k = kind(tokens[j], lex);
    if (!k && lex.articles.has(tokens[j]) && ['scale', 'mult'].includes(kind(tokens[j + 1] ?? '', lex)?.t)) {
      if (prev?.t === 'half') { j++; continue; } // "half a million" = 0.5 x 1,000,000 (the "a" is not one more)
      k = { t: 'word', v: 1 };
    }
    if (!k) break;
    if (k.t === 'dec') {
      // "zero vírgula zero um" = 0.01, "dois ponto cinco mil" = 2,500: digits after the decimal word, one by one
      let digits = '', m = j + 1;
      for (; m < tokens.length; m++) {
        const d = kind(tokens[m], lex);
        if (d?.t === 'digits' && /^\d+$/.test(tokens[m])) digits += tokens[m];
        else if (d?.t === 'word' && d.v < 10 && Number.isInteger(d.v)) digits += String(d.v);
        else break;
      }
      if (!digits) break;
      cur += Number(`0.${digits}`); // also with nothing before: "point five" = 0.5 (was 5: the decimal word was dropped)
      any = true; prev = { t: 'digits', v: 0 }; j = m; continue;
    }
    if (k.t === 'conn') {
      // "e"/"and"/"y" continues a number only the way people count: after a scale ("mil e quinhentos", "70 mil e 500")
      // or a round number ("setenta e cinco", "cento e vinte"), or before a half ("um e meio", "one and a half").
      // Never between two plain numbers: "entre 50 e 60", "100 and 50" are two numbers.
      let nk = kind(tokens[j + 1] ?? '', lex), skip = 1;
      if (!nk && lex.articles.has(tokens[j + 1]) && kind(tokens[j + 2] ?? '', lex)?.t === 'half') { nk = { t: 'half' }; skip = 2; }
      if (!any || !nk || nk.t === 'conn' || nk.t === 'scale') break;
      const round = prev && (prev.t === 'scale' || prev.t === 'mult' || (prev.t === 'word' && prev.v >= 20 && prev.v % 10 === 0));
      if (nk.t !== 'half' && !(round && (prev.t === 'scale' || nk.v < prev.v))) break;
      prev = k; j += skip; continue;
    }
    if (k.t === 'digits' || k.t === 'word') {
      // digits right after a scale with no "e/and" start a new number: "60 mil 100 dólares" is 60,000 and 100
      // (words still continue: "dos mil quinientos" is how Spanish says 2,500)
      if (any && prev?.t === 'scale' && k.t === 'digits') break;
      // two plain numbers in a row are two numbers ("50 60"), except tens + units ("seventy five", "vinte cinco")
      if (any && prev && (prev.t === 'digits' || prev.t === 'word') && !(prev.v >= 20 && prev.v < 100 && prev.v % 10 === 0 && k.v < 10)
        && !(prev.v >= 100 && prev.v < 1000 && prev.v % 100 === 0 && k.v < 100)) break;
      cur += k.v;
    } else if (k.t === 'half') {
      if (any && prev?.t !== 'conn') break;
      // "um e meio" = 1.5, "dois mil e meio" = 2,500, "um milhão e meio" = 1,500,000
      if (prev?.t === 'conn' && cur === 0 && sc) total += 0.5 * sc; else cur += 0.5;
    } else if (k.t === 'mult') {
      cur = (cur || 1) * k.v;
    } else if (k.t === 'scale') {
      if (!any && k.v !== 1e3) break; // "milhão" alone is not a number; "mil" alone is 1000
      total += (cur || 1) * k.v; cur = 0; sc = k.v;
    }
    any = true; prev = k; j++;
  }
  if (!any) return null;
  // a connector at the end is not part of the number
  while (j > i && kind(tokens[j - 1], lex)?.t === 'conn') j--;
  return { value: total + cur, start: i, end: j, scaled: sc > 0 }; // scaled: said with mil/thousand/million
}
