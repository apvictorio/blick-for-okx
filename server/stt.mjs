// Speech to text inside the backend: Whisper running in Node through transformers.js (ONNX, CPU).
// No Python, no GPU, no paid API, audio never leaves the backend. The model downloads once on first use.
//
// Input: PCM 16 kHz, 16-bit, mono (what the G2 microphone sends through the Even SDK).
import os from 'node:os';
import path from 'node:path';

export const SAMPLE_RATE = 16000;
export const MODEL = process.env.STT_MODEL || 'onnx-community/whisper-small';
/** 'portuguese', 'english'... or empty for automatic detection (less reliable on very short commands). */
export const LANGUAGE = process.env.STT_LANG ?? 'portuguese';

let loading = null;

async function pipeline() {
  loading ??= (async () => {
    const t = await import('@huggingface/transformers');
    t.env.cacheDir = process.env.STT_CACHE || path.join(os.homedir(), '.cache', 'okx-g2', 'models');
    return t.pipeline('automatic-speech-recognition', MODEL, { dtype: process.env.STT_DTYPE || 'q8' });
  })();
  return loading;
}

/** Loads the model ahead of the first command (first load downloads it; later loads take a few seconds). */
export function warmUp() { return pipeline().then(() => true, (e) => { loading = null; throw e; }); }

/** PCM s16le bytes -> text. */
export async function transcribe(pcm) {
  const buf = Buffer.isBuffer(pcm) ? pcm : Buffer.from(pcm);
  const samples = new Float32Array(Math.floor(buf.length / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = buf.readInt16LE(i * 2) / 32768;
  const asr = await pipeline();
  const out = await asr(samples, { ...(LANGUAGE ? { language: LANGUAGE } : {}), task: 'transcribe', chunk_length_s: 30 });
  return String(out?.text ?? '').trim();
}
