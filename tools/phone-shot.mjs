// Screenshot of the phone panel as a phone sees it (headless Chrome, mobile emulation), plus a check that nothing
// makes the page wider than the screen. Doesn't touch any open browser.
// Usage: node tools/phone-shot.mjs <url> <out.png> [width=390] [height=1400] [js to run first, e.g. clicks] [ms to wait after it]
// CHROME_ARGS='<flags>' adds Chrome flags (e.g. a fake camera: --use-fake-device-for-media-stream --use-file-for-fake-video-capture=x.y4m).
// PRELOAD=<js> runs before the page's own scripts (e.g. a session token in localStorage, so the app opens signed in).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [url, out, width = '390', height = '1400', script = '', after = '1500'] = process.argv.slice(2);
const port = 9300 + Math.floor(Math.random() * 400);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'okxg2-shot-'));
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, ...(process.env.CHROME_ARGS ? process.env.CHROME_ARGS.split(' ') : []), 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) { await sleep(200); target = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => null); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0; const waiting = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } });
const cdp = (method, params = {}) => new Promise((r) => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
await cdp('Emulation.setDeviceMetricsOverride', { width: +width, height: +height, deviceScaleFactor: 2, mobile: true });
await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
await cdp('Page.enable');
if (process.env.PRELOAD) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: process.env.PRELOAD });
await cdp('Page.navigate', { url });
await sleep(6000);
const ev = async (expr) => (await cdp('Runtime.evaluate', { expression: expr, returnByValue: true })).result?.result?.value;
if (script) { await ev(script); await sleep(+after); }
const wide = await ev(`JSON.stringify({ page: document.documentElement.scrollWidth, screen: innerWidth, culprits: [...document.querySelectorAll('body *')].filter((el) => el.getBoundingClientRect().right > innerWidth + 1 && !el.closest('.chips') && getComputedStyle(el).position !== 'fixed').slice(0, 5).map((el) => el.tagName + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '')) })`);
const shot = await cdp('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
console.log(wide);
const note = await ev('window.__r ? window.__r.join(" | ") : ""'); if (note) console.log(note);
ws.close();
await new Promise((r) => { chrome.once('exit', r); chrome.kill(); });
try { fs.rmSync(prof, { recursive: true, force: true, maxRetries: 3 }); } catch { /* chrome may leave a lock behind for a moment */ }
