// Kept for older imports: the grammar lives in ./grammar/ (one engine, one vocabulary file per language).
import { parseIntent as parse, LANGS, DEFAULT_LANGS } from './grammar/index.mjs';
import { normalize } from './grammar/text.mjs';
import { findNumbers } from './grammar/numbers.mjs';

export { buildCoinIndex, sttPrompt, answerOnly } from './grammar/index.mjs';
export { askLine, helpLines } from './grammar/say.mjs';
export const parseIntent = parse;

/** First number in a text ("60 mil", "1.000", "cinquenta"), or null. */
export function parseNumber(text, langs = DEFAULT_LANGS) {
  const lexes = langs.map((c) => LANGS[c]);
  const lex = {
    numbers: Object.assign({}, ...lexes.map((l) => l.numbers)),
    multipliers: Object.assign({}, ...lexes.map((l) => l.multipliers ?? {})),
    scales: Object.assign({}, ...lexes.map((l) => l.scales)),
    connectors: new Set(lexes.flatMap((l) => l.connectors)),
    halves: new Set(lexes.flatMap((l) => l.halves)),
    articles: new Set(lexes.flatMap((l) => l.articles)),
    decimals: new Set(lexes.flatMap((l) => l.decimals ?? [])),
  };
  return findNumbers(normalize(text).split(' '), lex)[0]?.value ?? null;
}
