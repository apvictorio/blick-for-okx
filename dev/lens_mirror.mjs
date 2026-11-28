// Dev-only lens mirror on the computer (to show the glasses on a screen share). The phone posts the #lens preview
// to POST /__mirror on the vite dev server; http://<HOST>:5174/__mirror shows it live (SSE). It lives in the dev
// server only: never in the build, never behind the public tunnel. Frames stay in memory, and only while a viewer
// page is open; with nobody watching, incoming frames are dropped.
import { randomBytes } from 'node:crypto';

const MAX_FRAME = 4_000_000;

export function lensMirror() {
  const viewers = new Set();
  let last = null;

  const readBody = (req) => new Promise((ok, fail) => {
    const parts = [];
    let total = 0;
    req.on('data', (p) => { total += p.length; if (total > MAX_FRAME) { fail(new Error('too big')); req.destroy(); } else parts.push(p); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts).toString('utf8') || '{}')); } catch (e) { fail(e); } });
    req.on('error', fail);
  });

  return {
    name: 'lens-mirror',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = (req.url ?? '').split('?')[0];
        if (path !== '/__mirror' && path !== '/__mirror/stream') return next();
        if (req.method === 'POST' && path === '/__mirror') {
          try {
            const body = await readBody(req);
            if (typeof body.html === 'string' && viewers.size) {
              last = JSON.stringify({ html: body.html, alert: !!body.alert });
              for (const v of viewers) v.write(`data: ${last}\n\n`);
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ watching: viewers.size > 0 }));
          } catch {
            res.writeHead(400); res.end();
          }
          return;
        }
        if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
        if (path === '/__mirror/stream') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
          res.write(': ok\n\n');
          if (last) res.write(`data: ${last}\n\n`);
          viewers.add(res);
          const beat = setInterval(() => res.write(': beat\n\n'), 15000);
          req.on('close', () => { clearInterval(beat); viewers.delete(res); if (!viewers.size) last = null; });
          return;
        }
        const nonce = randomBytes(16).toString('base64');
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          // the phone's html goes in through innerHTML: scripts only with this page's nonce, images only data:
          'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'`,
        });
        res.end(PAGE.replace('__NONCE__', nonce));
      });
    },
  };
}

// Same #lens rules as index.html.
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Glasses (G2)</title>
<style>
  :root { --lens: #3DFF7F; }
  html, body { margin: 0; height: 100%; background: #000; overflow: hidden; }
  #stage { position: absolute; inset: 0; display: grid; place-items: center; }
  #wrap { position: relative; width: min(100vw, 200vh); aspect-ratio: 2 / 1; overflow: hidden; background: #000; }
  #lens { position: absolute; left: 0; top: 0; width: 576px; height: 288px; transform-origin: 0 0; }
  #lens .box { position: absolute; color: var(--lens); font: 21px/1.38 system-ui, sans-serif; white-space: pre-wrap; overflow: hidden; box-sizing: border-box; }
  #lens .bordered { border: 2px solid var(--lens); border-radius: 8px; padding: 8px; }
  #lens .padded { padding: 10px; }
  #lens .img { position: absolute; filter: sepia(1) hue-rotate(65deg) saturate(6) brightness(.95); }
  #lens .list div { padding: 4px 10px; border: 2px solid transparent; border-radius: 6px; }
  #lens .list div.sel { border-color: var(--lens); }
  #state { position: fixed; left: 12px; bottom: 8px; font: 13px system-ui, sans-serif; color: #666; }
</style></head>
<body><div id="stage"><div id="wrap"><div id="lens"></div></div></div>
<div id="state">waiting for the phone (open the app in the Even app)</div>
<script nonce="__NONCE__">
  const wrap = document.getElementById('wrap'), lens = document.getElementById('lens'), state = document.getElementById('state');
  new ResizeObserver(() => { lens.style.transform = 'scale(' + (wrap.clientWidth / 576) + ')'; }).observe(wrap);
  const src = new EventSource('/__mirror/stream');
  src.onmessage = (e) => { const f = JSON.parse(e.data); lens.innerHTML = f.html; state.textContent = ''; };
  src.onerror = () => { state.textContent = 'no connection to the dev server'; };
</script></body></html>`;
