// Voice bench: recordings -> the backend's speech-to-text -> the grammar, against the intended phrase.
// A folder holds frases.txt (one phrase per line; "(...)" = no speech expected) and 01.pcm, 02.pcm... (16 kHz s16le mono).
// Usage: node tools/voice-bench.mjs <folder> [<folder>...]     (STT_PROMPT=0 to compare without the prompt)
import fs from 'node:fs';
import path from 'node:path';
import { transcribe, warmUp } from '../server/stt.mjs';
import { parseIntent } from '../server/intent.mjs';

await warmUp();
const strip = (o) => { const { lang, ...r } = o; return JSON.stringify(r); };
let right = 0, total = 0, ms = 0;
for (const dir of process.argv.slice(2)) {
  const phrases = fs.readFileSync(path.join(dir, 'frases.txt'), 'utf8').split('\n').filter(Boolean);
  for (const [i, want] of phrases.entries()) {
    const pcm = fs.readFileSync(path.join(dir, `${String(i + 1).padStart(2, '0')}.pcm`));
    const t0 = Date.now();
    const { text, level } = await transcribe(pcm);
    ms += Date.now() - t0; total++;
    const silent = want.startsWith('(');
    const ok = silent ? text === '' || parseIntent(text).action === 'unknown' : strip(parseIntent(text)) === strip(parseIntent(want));
    right += ok;
    console.log(`${ok ? 'ok ' : 'ERR'} ${want.padEnd(62)} -> ${JSON.stringify(text)}  ${JSON.stringify(level)}`);
  }
}
console.log(`\n${right}/${total} right, ${Math.round(ms / total)} ms per command`);
