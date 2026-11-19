import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { icon } from '../server/icons.mjs';

test('coin icons: fetched once from the OKX CDN, cached on disk, a missing one remembered, bad tickers refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'okxg2-icons-'));
  const calls = [];
  const fetchFn = async (url) => {
    calls.push(url);
    return url.endsWith('/btc.png')
      ? { ok: true, headers: new Map([['content-type', 'image/png']]), arrayBuffer: async () => new Uint8Array([137, 80, 78, 71]).buffer }
      : { ok: false, headers: new Map([['content-type', 'text/html']]) };
  };
  assert.deepEqual([...(await icon('BTC', { fetchFn, dir }))], [137, 80, 78, 71]);
  await icon('btc', { fetchFn, dir });
  assert.equal(calls.length, 1); // second time from disk
  assert.match(calls[0], /static\.okx\.com\/cdn\/oksupport\/asset\/currency\/icon\/btc\.png$/);
  assert.equal(await icon('NOPE', { fetchFn, dir }), null);
  assert.equal(await icon('NOPE', { fetchFn, dir }), null);
  assert.equal(calls.length, 2); // missing remembered
  assert.equal(await icon('../etc', { fetchFn, dir }), null);
  assert.equal(calls.length, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});
