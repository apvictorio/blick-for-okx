// The app's own password. Nothing reaches /api/* without a session; a session starts with the password.
// The first open has no password yet: the app asks to create one (only then is /api/auth/setup accepted).
//
// - Password: scrypt with a random salt (node:crypto, no dependency); only the hash is on disk.
// - Session: 32 random bytes in an HttpOnly cookie (the page's scripts never see it); the server keeps only its
//   SHA-256, on disk, so a restart doesn't log anyone out. 30 days.
// - Wrong passwords: 5 free tries, then a wait that doubles (30 s, 60 s... up to 15 min). Counted for the whole
//   server, not per address: there is one account, and an attacker can change address.
// - Forgot password: a 6-digit code to the recovery email given when the password was made (see startReset).
// Who the person is (OKX account, a new device) comes later; this is the gate.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const COOKIE = 'okxg2_session';
export const SESSION_DAYS = 30;
export const MIN_LEN = 8;
const MAX_LEN = 128;
const FREE_TRIES = 5;
const CODE_MINUTES = 15;
const CODE_TRIES = 5;
const RESEND_GAP_MS = 60_000;
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const scrypt = (pw, salt) => new Promise((ok, no) => crypto.scrypt(pw.normalize('NFC'), salt, 64, SCRYPT, (e, k) => (e ? no(e) : ok(k))));

export class AuthError extends Error {
  constructor(msg, status = 400, extra = {}) { super(msg); this.status = status; Object.assign(this, extra); }
}

export class Auth {
  constructor({ dir, now = () => Date.now() }) {
    this.file = path.join(dir, 'auth.json');
    this.now = now;
    this.fails = 0;
    this.lockedUntil = 0;
    this.data = (() => { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return { password: null, sessions: {} }; } })();
    this.data.sessions ??= {};
  }

  #save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  get hasPassword() { return Boolean(this.data.password); }

  #check(pw) {
    if (typeof pw !== 'string' || pw.length < MIN_LEN) throw new AuthError(`At least ${MIN_LEN} characters`);
    if (pw.length > MAX_LEN) throw new AuthError('Too long');
  }

  #newSession() {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = this.now();
    // drop the expired ones while we are here
    for (const [k, s] of Object.entries(this.data.sessions)) if (s.exp < now) delete this.data.sessions[k];
    this.data.sessions[sha(token)] = { exp: now + SESSION_DAYS * 86_400_000, created: now };
    this.#save();
    return token;
  }

  /** The recovery email, partly hidden (the sign-in page shows where the code will go). */
  get maskedEmail() {
    const e = this.data.email;
    if (!e) return null;
    const [user, domain] = e.split('@');
    return `${user.slice(0, Math.min(2, user.length - 1))}${'*'.repeat(Math.max(1, user.length - 2))}@${domain}`;
  }

  #checkEmail(email) {
    const e = String(email ?? '').trim().toLowerCase();
    if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw new AuthError('Type a valid email');
    return e;
  }

  async #setPassword(pw) {
    const salt = crypto.randomBytes(16);
    const hash = await scrypt(pw, salt);
    return { salt: salt.toString('base64'), hash: hash.toString('base64'), set: this.now() };
  }

  /** The password, counted against the wrong-tries limit (sign-in and changing the email). */
  async #verify(pw) {
    const wait = this.lockedUntil - this.now();
    if (wait > 0) throw new AuthError('Too many tries', 429, { retryInMs: wait });
    if (typeof pw !== 'string' || pw.length > MAX_LEN) pw = '';
    const { salt, hash } = this.data.password;
    const got = await scrypt(pw, Buffer.from(salt, 'base64'));
    if (!crypto.timingSafeEqual(got, Buffer.from(hash, 'base64'))) {
      this.fails++;
      if (this.fails >= FREE_TRIES) {
        const ms = Math.min(15 * 60_000, 30_000 * 2 ** (this.fails - FREE_TRIES));
        this.lockedUntil = this.now() + ms;
        throw new AuthError('Wrong password', 401, { retryInMs: ms });
      }
      throw new AuthError('Wrong password', 401, { triesLeft: FREE_TRIES - this.fails });
    }
    this.fails = 0; this.lockedUntil = 0;
  }

  /** First open only: creates the password (and the recovery email) and returns a session token. */
  async setup(pw, email) {
    if (this.hasPassword) throw new AuthError('A password already exists', 409);
    this.#check(pw);
    const e = this.#checkEmail(email);
    const password = await this.#setPassword(pw);
    if (this.hasPassword) throw new AuthError('A password already exists', 409); // two first opens at once
    Object.assign(this.data, { password, email: e });
    return this.#newSession();
  }

  async login(pw) {
    if (!this.hasPassword) throw new AuthError('Create a password first', 409);
    await this.#verify(pw);
    return this.#newSession();
  }

  /** Signed in, with the password again (a borrowed session must not be able to move the recovery elsewhere). */
  async setEmail(token, pw, email) {
    if (!this.valid(token)) throw new AuthError('Sign in', 401);
    const e = this.#checkEmail(email);
    await this.#verify(pw);
    this.data.email = e;
    this.#save();
    return this.maskedEmail;
  }

  // ---- forgot password: a 6-digit code to the recovery email, 15 minutes, 5 tries; then a new password.
  // Only the code's hash is kept. Sending: one per minute, five per hour (each one replaces the last).

  /** Makes a new code. Returns { code, email } for the caller to send. */
  startReset() {
    if (!this.hasPassword) throw new AuthError('Create a password first', 409);
    if (!this.data.email) throw new AuthError('No recovery email on this account', 409);
    const now = this.now();
    const sent = (this.data.reset?.sent ?? []).filter((t) => t > now - 3_600_000);
    const last = sent.at(-1) ?? 0;
    if (now - last < RESEND_GAP_MS) throw new AuthError('Wait a minute before asking for another code', 429, { retryInMs: RESEND_GAP_MS - (now - last) });
    if (sent.length >= 5) throw new AuthError('Too many codes. Try again later', 429, { retryInMs: sent[0] + 3_600_000 - now });
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    this.data.reset = { hash: sha(code), exp: now + CODE_MINUTES * 60_000, tries: 0, sent: [...sent, now] };
    this.#save();
    return { code, email: this.data.email };
  }

  /** The code from the email and a new password: every old session ends, a new one starts here. */
  async finishReset(code, pw) {
    const r = this.data.reset;
    const now = this.now();
    if (!r?.hash || r.exp < now) throw new AuthError('This code expired. Ask for a new one', 410);
    this.#check(pw);
    if (!crypto.timingSafeEqual(Buffer.from(sha(String(code ?? '').trim())), Buffer.from(r.hash))) {
      r.tries++;
      if (r.tries >= CODE_TRIES) { delete r.hash; this.#save(); throw new AuthError('Too many wrong codes. Ask for a new one', 410); }
      this.#save();
      throw new AuthError('Wrong code', 401, { triesLeft: CODE_TRIES - r.tries });
    }
    this.data.password = await this.#setPassword(pw);
    this.data.reset = { sent: r.sent };   // the code is spent
    this.data.sessions = {};              // whoever had a session before is out
    this.fails = 0; this.lockedUntil = 0;
    return this.#newSession();
  }

  valid(token) {
    if (!token || !this.hasPassword) return false;
    const s = this.data.sessions[sha(token)];
    return Boolean(s && s.exp > this.now());
  }

  logout(token) {
    if (token && this.data.sessions[sha(token)]) { delete this.data.sessions[sha(token)]; this.#save(); }
  }
}

/** The session token from a request's Cookie header. */
export function tokenOf(req) {
  const m = String(req.headers.cookie ?? '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]+)`));
  return m ? m[1] : '';
}

/** Set-Cookie for a session (or for clearing it). Not `Secure`: the dev server is plain http over Tailscale. */
export function cookie(token) {
  return token
    ? `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_DAYS * 86_400}`
    : `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;
}
