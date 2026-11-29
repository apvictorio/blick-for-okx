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
