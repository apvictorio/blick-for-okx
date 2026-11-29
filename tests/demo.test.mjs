import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { Accounts, AuthError } from '../server/auth.mjs';

test('demo session: opens the demo account without its password; many sessions at once stay valid', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blick-demo-'));
  const a = new Accounts({ dir });
  const { uid } = await a.signup('try@example.com', 'a-long-random-password');
  assert.throws(() => a.demoSession('nobody@example.com'), AuthError);
  const tokens = Array.from({ length: 40 }, () => a.demoSession('try@example.com').token);
  assert.ok(tokens.every((t) => a.session(t) === uid), 'the 21st juror must not sign the first one out');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('cloud speech gets a valid 16 kHz mono WAV', async () => {
  const { wav } = await import('../server/stt.mjs');
  const pcm = Buffer.alloc(3200);
  const w = wav(pcm);
  assert.equal(w.length, 44 + 3200);
  assert.equal(w.toString('ascii', 0, 4), 'RIFF');
  assert.equal(w.readUInt32LE(24), 16000);
  assert.equal(w.readUInt16LE(22), 1);
  assert.equal(w.readUInt32LE(40), 3200);
});
