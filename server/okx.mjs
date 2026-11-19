// OKX REST client (API v5). Every private call goes to DEMO TRADING: the `x-simulated-trading: 1`
// header is hard-coded and there is no switch to turn it off. Live funds are out of scope by design.
import crypto from 'node:crypto';

export const BASE = 'https://openapi.okx.com'; // documented host for production and demo REST
export const WS_PUBLIC = 'wss://wspap.okx.com:8443/ws/v5/public';   // demo host: same public data
export const WS_PRIVATE = 'wss://wspap.okx.com:8443/ws/v5/private';

/** OK-ACCESS-SIGN: Base64(HMAC-SHA256(timestamp + METHOD + path(+query) + body, secret)). */
export function sign({ timestamp, method, path, body = '', secret }) {
  return crypto.createHmac('sha256', secret).update(timestamp + method.toUpperCase() + path + body).digest('base64');
}

export class OkxError extends Error {
  constructor(code, msg, path) { super(`OKX ${code}: ${msg} (${path})`); this.code = code; this.okxMsg = msg; }
}

export class Okx {
  /** creds: { key, secret, passphrase } or null (public data only). */
  constructor(creds = null, { fetchFn = fetch, now = () => Date.now() } = {}) {
    this.creds = creds;
    this.fetch = fetchFn;
    this.now = now;
    this.clockOffset = 0; // server time - local time; OKX rejects >30 s drift (error 50102)
  }

  get hasKey() { return Boolean(this.creds?.key && this.creds?.secret && this.creds?.passphrase); }

  async syncClock() {
    const [t] = await this.public('/api/v5/public/time');
    this.clockOffset = Number(t.ts) - this.now();
  }

  timestamp() { return new Date(this.now() + this.clockOffset).toISOString(); }

  async public(path, query) { return this.#request('GET', path, { query }); }
  async get(path, query) { return this.#request('GET', path, { query, auth: true }); }
  async post(path, body) { return this.#request('POST', path, { body, auth: true }); }

  async #request(method, path, { query, body, auth = false }) {
    const qs = query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null)).toString() : '';
    const full = path + (qs === '?' ? '' : qs);
    const bodyStr = body ? JSON.stringify(body) : '';
    const headers = { 'Content-Type': 'application/json', 'x-simulated-trading': '1' };
    if (auth) {
      if (!this.hasKey) throw new OkxError('NO_KEY', 'demo API key not configured', path);
      const timestamp = this.timestamp();
      Object.assign(headers, {
        'OK-ACCESS-KEY': this.creds.key,
        'OK-ACCESS-PASSPHRASE': this.creds.passphrase,
        'OK-ACCESS-TIMESTAMP': timestamp,
        'OK-ACCESS-SIGN': sign({ timestamp, method, path: full, body: bodyStr, secret: this.creds.secret }),
      });
    }
    // never wait forever: a hung call would hold a confirm open (the caller decides what a timeout means)
    const res = await this.fetch(BASE + full, { method, headers, body: bodyStr || undefined, signal: AbortSignal.timeout(this.timeoutMs ?? 10_000) });
    const json = await res.json();
    if (json.code !== '0') {
      // batch endpoints put the real reason on each item
      const item = Array.isArray(json.data) ? json.data.find((d) => d.sCode && d.sCode !== '0') : null;
      throw new OkxError(item?.sCode ?? json.code, item?.sMsg || json.msg, path);
    }
    return json.data;
  }
}

/** Credentials from the environment (.env). Never logged, never sent to the app. */
export function credsFromEnv(env = process.env) {
  const { OKX_DEMO_API_KEY: key, OKX_DEMO_SECRET: secret, OKX_DEMO_PASSPHRASE: passphrase } = env;
  return key && secret && passphrase ? { key, secret, passphrase } : null;
}
