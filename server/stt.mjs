// Speech to text inside the backend: Whisper running in Node through transformers.js (ONNX, CPU).
// No Python, no GPU, no paid API, audio never leaves the backend. The model downloads once on first use.
//
// Whisper gets a vocabulary prompt (coin names + command words, as if said just before): on a synthesized bench of
// 22 commands in pt it took the right intent from 18 to 21 and wrote "token", "Dogecoin", "Toncoin" right.
// The price of a prompt: on silence or noise Whisper repeats it. A transcript made only of prompt words is dropped.
//
// Input: PCM 16 kHz, 16-bit, mono (what the G2 microphone sends through the Even SDK).
import os from 'node:os';
import path from 'node:path';
import { sttPrompt } from './intent.mjs';
import { normalize } from './grammar/text.mjs';

export const SAMPLE_RATE = 16000;
export const MODEL = process.env.STT_MODEL || 'onnx-community/whisper-small';
/** 'portuguese', 'english', 'spanish' (or pt/en/es), or empty for automatic detection (less reliable on short commands). */
export const LANGUAGE = process.env.STT_LANG ?? 'portuguese';
const CODES = { portuguese: 'pt', english: 'en', spanish: 'es', french: 'fr', german: 'de', italian: 'it' };
export const LANG_CODE = CODES[LANGUAGE.toLowerCase()] ?? (LANGUAGE.length === 2 ? LANGUAGE.toLowerCase() : '');
const USE_PROMPT = process.env.STT_PROMPT !== '0';
/** Less sound than this (30 ms frames above ~-34 dBFS) is a tap without speech: Whisper would invent words ("E aí", "TENHOS").
 * Measured on the G2 (18/11): taps without speech 0 ms, commands 2,000-6,400 ms; a short "Tchau" (synthesized) 390 ms. */
export const MIN_SPEECH_MS = Number(process.env.STT_MIN_SPEECH_MS ?? 150);

let loading = null;

async function load() {
  loading ??= (async () => {
    const t = await import('@huggingface/transformers');
    t.env.cacheDir = process.env.STT_CACHE || path.join(os.homedir(), '.cache', 'okx-g2', 'models');
    const dtype = process.env.STT_DTYPE || 'q8';
    const [processor, model] = await Promise.all([
      t.AutoProcessor.from_pretrained(MODEL),
      t.WhisperForConditionalGeneration.from_pretrained(MODEL, { dtype }),
    ]);
    return { processor, model, tok: processor.tokenizer };
  })();
  return loading;
}

/** Loads the model ahead of the first command (first load downloads it; later loads take a few seconds). */
export function warmUp() { return load().then(() => true, (e) => { loading = null; throw e; }); }

/** Decoder start: [<|startofprev|> prompt] <|startoftranscript|> <|lang|> <|transcribe|> <|notimestamps|>. */
function initTokens(tok, lang, prompt, task = 'transcribe') {
  const id = (s) => { const v = tok.convert_tokens_to_ids([s])[0]; if (v == null) throw new Error(`Whisper token ${s} missing`); return v; };
  const start = [id('<|startoftranscript|>'), ...(lang ? [id(`<|${lang}|>`), id(`<|${task}|>`), id('<|notimestamps|>')] : [])];
  return prompt ? [id('<|startofprev|>'), ...tok.encode(prompt, { add_special_tokens: false }), ...start] : start;
}

/** Whisper repeating its prompt (what it does on silence or noise): every word of the text is a prompt word. */
export function isPromptEcho(text, prompt) {
  const words = normalize(text).split(' ').filter((w) => w.length > 1);
  if (!words.length) return true;
  const vocab = new Set(normalize(prompt).split(' '));
  return words.length >= 2 && words.every((w) => vocab.has(w));
}

/** Loudness of the recording, logged with every command to tune for the G2 microphone. */
export function level(samples) {
  let peak = 0, sum = 0, loud = 0;
  const frame = 480; // 30 ms
  for (let i = 0; i < samples.length; i += frame) {
    let e = 0;
    for (let k = i; k < Math.min(i + frame, samples.length); k++) { const v = Math.abs(samples[k]); e += v * v; if (v > peak) peak = v; }
    const rms = Math.sqrt(e / frame);
    sum += rms; if (rms > 0.02) loud++;
  }
  const n = Math.ceil(samples.length / frame);
  return { peak: +peak.toFixed(3), rms: +(sum / n).toFixed(4), loudMs: loud * 30 };
}

/**
 * PCM s16le bytes -> { text, level }. task 'translate': Whisper writes English whatever was spoken (Chinese, Turkish,
 * Russian, Vietnamese, Indonesian: languages the grammar has no words for), so one grammar reads them all.
 */
// Whisper runs on the CPU: one recording at a time, a few waiting; past that the person is told to try again
// (many uploads at once would otherwise starve the whole server, alerts and orders included).
const RUN = { busy: false, queue: [] }, QUEUE_MAX = 6;
async function oneAtATime(fn) {
  if (RUN.busy) {
    if (RUN.queue.length >= QUEUE_MAX) throw Object.assign(new Error('Voice is busy right now. Try again in a moment'), { status: 503 });
    await new Promise((ok) => RUN.queue.push(ok));
  }
  RUN.busy = true;
  try { return await fn(); } finally { const next = RUN.queue.shift(); if (next) next(); else RUN.busy = false; }
}

export async function transcribe(pcm, { lang = LANG_CODE, prompt, task = 'transcribe' } = {}) {
  // no vocabulary prompt when translating: in tests Whisper copied its coin names into the translation ("CNC, Solana, Dogecoin")
  prompt ??= USE_PROMPT && task !== 'translate' ? sttPrompt(lang || 'en') : '';
  const buf = Buffer.isBuffer(pcm) ? pcm : Buffer.from(pcm);
  const samples = new Float32Array(Math.floor(buf.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = buf.readInt16LE(i * 2) / 32768;
  const lv = level(samples);
  if (lv.loudMs < MIN_SPEECH_MS) return { text: '', level: lv };
  const { processor, model, tok } = await load();
  const init = initTokens(tok, lang, prompt, task);
  const out = await oneAtATime(async () => {
    const { input_features } = await processor(samples);
    return model.generate({ inputs: input_features, decoder_input_ids: [init], max_new_tokens: 96 });
  });
  const ids = Array.from(out.tolist()[0], Number).slice(init.length);
  let text = tok.decode(ids, { skip_special_tokens: true }).trim();
  if (prompt && isPromptEcho(text, prompt)) text = '';
  return { text, level: lv };
}
