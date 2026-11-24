// Walks the app in a language and lists every text that reached the screen without a translation (phone and lens).
// Headless Chrome, doesn't touch any open browser. Needs the opt-in recorder in src/i18n.ts.
// Usage: node tools/i18n-sweep.mjs <app url> <session token or ""> <lang> [out.json]
//   with a token: every tab of the phone, then the lens menu (each card opened and closed with the keyboard);
//   with "": the sign-in, sign-up and forgot-password pages.
// The language is the account's (Settings): set it on the server first (POST /api/settings {lang}).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [url, token, lang, out] = process.argv.slice(2);
const port = 9300 + Math.floor(Math.random() * 400);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'okxg2-sweep-'));
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) { await sleep(200); target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => null); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0; const waiting = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } });
const cdp = (method, params = {}) => new Promise((r) => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expr) => (await cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;

await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await cdp('Page.enable');
await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('okx-g2-i18n-miss','1');${token ? `localStorage.setItem('okx-g2-session',${JSON.stringify(token)});` : `localStorage.removeItem('okx-g2-session');`}localStorage.setItem('okx-g2-lang',${JSON.stringify(lang)});` });
await cdp('Page.navigate', { url });
await sleep(7000);

const key = async (k, wait = 700) => { await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true }))`); await sleep(wait); };
if (token) {
  // every tab and segment of the phone
  for (const t of ['portfolio', 'markets', 'chart', 'trade', 'alerts', 'auto', 'news', 'settings', 'setup']) {
    await ev(`(document.querySelector('[data-tab="${t}"]') || {}).click?.()`); await sleep(2500);
  }
  await ev(`document.getElementById('lang-btn')?.click()`); await sleep(500); await key('Escape', 300);
  await ev(`(document.querySelector('[data-tab="portfolio"]') || {}).click?.()`); await sleep(800);
  // the lens: for each card of the menu, from a fresh page (Home): open the menu, walk to the card, open it, one
  // level deeper, and keep what was missed (a reload clears the page's list)
  const found = new Set(JSON.parse((await ev(`JSON.stringify([...(window.__i18nMiss || [])])`)) ?? '[]'));
  for (let i = 0; i < 11; i++) {
    await cdp('Page.reload'); await sleep(7000);
    await key('Enter', 1500);                                  // Home -> menu
    for (let j = 0; j < i; j++) await key('ArrowDown', 350);   // to card i
    await key('Enter', 2500);                                  // open it
    await key('ArrowDown', 800); await key('Enter', 2500);     // one level deeper
    for (const m of JSON.parse((await ev(`JSON.stringify([...(window.__i18nMiss || [])])`)) ?? '[]')) found.add(m);
  }
  globalThis.lensFound = found;
} else {
  // sign in, then its links one at a time (sign up, forgot password), back to sign in in between
  for (let i = 0; i < 2; i++) {
    await ev(`document.querySelectorAll('.auth-link')[${i}]?.click()`); await sleep(1200);
    await ev(`[...document.querySelectorAll('.auth-link')].pop()?.click()`); await sleep(1200);
  }
}
const misses = await ev(`JSON.stringify([...(window.__i18nMiss || [])])`);
const list = [...new Set([...JSON.parse(misses ?? '[]'), ...(globalThis.lensFound ?? [])])]
  .filter((s) => !/^\d\d:\d\d:\d\d  /.test(s)); // the Activity log (developer notes, English on purpose)
if (out) fs.writeFileSync(out, JSON.stringify(list, null, 1));
console.log(`${list.length} untranslated texts (${lang})`);
for (const s of list) console.log('  ' + JSON.stringify(s).slice(0, 150));
ws.close(); chrome.kill(); await sleep(500); try { fs.rmSync(prof, { recursive: true, force: true }); } catch { /* Chrome still closing */ }
process.exit(0);
