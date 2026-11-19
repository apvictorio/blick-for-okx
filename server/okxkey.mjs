// Connecting an OKX key to an account: demo only, never one that can withdraw. Used by the server (Settings >
// Account > Connect OKX) and by tools/connect-okx.mjs.
import { Okx, OkxError } from './okx.mjs';

export async function checkKey(creds) {
  const o = new Okx(creds);
  await o.syncClock();
  let c;
  try { [c] = await o.get('/api/v5/account/config'); }
  catch (e) {
    if (!(e instanceof OkxError)) throw new Error("Couldn't reach OKX. Try again");
    if (e.code === '50101') throw new Error('This is a live-trading key. Create a demo trading key on OKX (Demo trading > profile > Demo Trading API)');
    if (['50100', '50104', '50105', '50111', '50113', '50114'].includes(e.code)) throw new Error('OKX refused this key. Check the API key, the secret key and the passphrase');
    throw new Error(`OKX refused this key: ${e.okxMsg}`);
  }
  const perm = String(c.perm ?? '');
  if (perm.includes('withdraw')) throw new Error('This key can withdraw money. Create one with Read and Trade only');
  if (!perm.includes('trade')) throw new Error('This key can only read. Turn on Trade so the app can place orders');
  return { okxUid: c.uid, perm };
}
export const keyField = (v, name) => {
  const s = String(v ?? '').trim();
  if (!s || s.length > 64 || /\s/.test(s)) throw new Error(`Paste the ${name}`);
  return s;
};

