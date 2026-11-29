/// <reference types="vite/client" />
// Where the backend is, and the session that goes with every call.
// - Development: the Vite server proxies /api, so the base is '' (same origin).
// - Published (.ehpk): set VITE_API_BASE=https://your-backend at build time and whitelist it in app.json.
// The session is a bearer token kept in this WebView's storage (the published app calls the backend cross-origin,
// where cookies don't travel).

export const API = String(import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '');
export const url = (path: string) => API + path;

const KEY = 'okx-g2-session';
let memory = ''; // storage can be off (private mode): the session then lasts while the app is open
export function getToken(): string {
  try { return localStorage.getItem(KEY) ?? memory; } catch { return memory; }
}
export function setToken(t: string) {
  memory = t;
  try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch { /* memory only */ }
}

/** fetch() to the backend with the session. */
export function call(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const t = getToken();
  if (t) headers.set('Authorization', `Bearer ${t}`);
  // never wait forever: a hung connection would leave the lens on "Sending to OKX..." with no way out
  // (the server bounds its own OKX calls at 10 s; speech can queue behind other recordings)
  const ms = path.startsWith('/api/voice') ? 90_000 : 30_000;
  return fetch(url(path), { signal: AbortSignal.timeout(ms), ...init, headers }).catch((e) => {
    if (e?.name === 'TimeoutError') throw new Error('No answer from the server. If it was an order, check Activity before trying again');
    throw e;
  });
}
