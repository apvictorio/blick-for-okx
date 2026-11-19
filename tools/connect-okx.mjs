// Connects the OKX demo key in .env (OKX_DEMO_*) to an account, with the same checks as the app (demo key, no
// withdrawal). Then restart the backend so the account picks it up:
//   node tools/connect-okx.mjs you@example.com && systemctl --user restart okx-g2-servidor
import os from 'node:os';
import path from 'node:path';
import { Accounts } from '../server/auth.mjs';
import { Vault } from '../server/vault.mjs';
import { credsFromEnv } from '../server/okx.mjs';
import { checkKey } from '../server/okxkey.mjs';

try { process.loadEnvFile(new URL('../.env', import.meta.url)); } catch { /* no .env */ }
const DATA_DIR = process.env.DATA_DIR || path.join(os.homedir(), '.local', 'share', 'okx-g2');
const email = process.argv[2];
const creds = credsFromEnv();
if (!email || !creds) { console.error('Usage: node tools/connect-okx.mjs <email>  (with OKX_DEMO_* in .env)'); process.exit(1); }
const uid = new Accounts({ dir: DATA_DIR }).uidOf(email);
if (!uid) { console.error(`No account with ${email}`); process.exit(1); }
try {
  const info = await checkKey(creds);
  new Vault({ dir: DATA_DIR, log: () => {} }).write(path.join(DATA_DIR, 'users', uid), creds);
  console.log(`connected: ${info.perm} -> users/${uid}`);
} catch (e) { console.error('refused:', e.message); process.exit(2); }
