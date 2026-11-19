// One-off: the single-user data from before accounts (alerts, settings, watchlist in the data folder) becomes the data
// of one account. Run with the server stopped, after creating the account in the app:
//   node tools/import-legacy.mjs you@example.com
// The old files move to <data>/legacy-<date>/ (nothing is deleted). The OKX key is NOT imported: connect it in the app
// (Settings > Account), which checks it is a demo key without withdrawal.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Accounts } from '../server/auth.mjs';

try { process.loadEnvFile(new URL('../.env', import.meta.url)); } catch { /* no .env */ }
const DATA_DIR = process.env.DATA_DIR || path.join(os.homedir(), '.local', 'share', 'okx-g2');
const email = process.argv[2];
if (!email) { console.error('Usage: node tools/import-legacy.mjs <email of the account>'); process.exit(1); }

const accounts = new Accounts({ dir: DATA_DIR });
const uid = accounts.uidOf(email);
if (!uid) { console.error(`No account with ${email}. Create it in the app first.`); process.exit(1); }
const dir = path.join(DATA_DIR, 'users', uid);
fs.mkdirSync(dir, { recursive: true });
const keep = path.join(DATA_DIR, `legacy-${new Date().toISOString().slice(0, 10)}`);
fs.mkdirSync(keep, { recursive: true });

for (const f of ['alerts.json', 'settings.json', 'watchlist.json']) {
  const from = path.join(DATA_DIR, f);
  if (!fs.existsSync(from)) continue;
  fs.copyFileSync(from, path.join(dir, f));
  fs.renameSync(from, path.join(keep, f));
  console.log('moved', f);
}
for (const f of ['auth.json']) if (fs.existsSync(path.join(DATA_DIR, f))) { fs.renameSync(path.join(DATA_DIR, f), path.join(keep, f)); console.log('kept aside', f); }

console.log(`done: ${email} -> users/${uid}`);
