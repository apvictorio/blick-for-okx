// Accounts: email + password, one per person. Each account has its own OKX key, alerts and settings (space.mjs).
//
// - Password: scrypt with a random salt (node:crypto, no dependency); only the hash is on disk.
// - Session: 32 random bytes the app keeps and sends as "Authorization: Bearer ...". Not a cookie: the published app
//   runs from the Even app's WebView and calls this server cross-origin, where cookies don't travel. The server keeps
//   only the token's SHA-256, on disk, so a restart doesn't sign anyone out. 30 days.
// - Sign-in says when there is no account with that email (sign-up already tells, hiding it here only confused
//   people). Tries are counted per email, known or not: 5 free, then a wait that doubles (30 s, 60 s... up to 15 min).
// - Forgot password: a 6-digit code to the account's email, 15 minutes, 5 tries; then a new password, and every
//   session of that account ends.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SESSION_DAYS = 30;
export const MIN_LEN = 8;
const MAX_LEN = 128;
const FREE_TRIES = 5;
const CODE_MINUTES = 15;
const CODE_TRIES = 5;
const RESEND_GAP_MS = 60_000;
const SIGNUPS_PER_HOUR = 200;     // the whole server (per address: Limiter in server.mjs)
const SESSIONS_PER_ACCOUNT = 20;   // a new sign-in past this ends the oldest
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
// Each hash is ~15 ms of CPU on libuv's 4-thread pool, which also runs file and DNS work for every account's OKX calls.
// At most 2 at a time, and a short queue: a flood of sign-ins is refused instead of slowing alerts and orders.
const HASHING = { running: 0, queue: [] };
const HASH_PARALLEL = 2, HASH_QUEUE = 32;
async function scrypt(pw, salt) {
  if (HASHING.running >= HASH_PARALLEL) {
    if (HASHING.queue.length >= HASH_QUEUE) throw new AuthError('Busy right now. Try again in a moment', 503);
    await new Promise((ok) => HASHING.queue.push(ok));
  }
  HASHING.running++;
  try { return await new Promise((ok, no) => crypto.scrypt(pw.normalize('NFC'), salt, 64, SCRYPT, (e, k) => (e ? no(e) : ok(k)))); }
  finally { HASHING.running--; HASHING.queue.shift()?.(); }
}

/** Requests per address in a sliding window (sign-in, sign-up, codes). Memory only; old addresses are swept. */
export class Limiter {
  constructor({ max, windowMs, now = () => Date.now() }) { Object.assign(this, { max, windowMs, now }); this.hits = new Map(); }
  /** Counts one; throws 429 past the limit. */
  hit(key) {
    const now = this.now(), from = now - this.windowMs;
    const h = (this.hits.get(key) ?? []).filter((t) => t > from);
    if (h.length >= this.max) throw new AuthError('Too many tries from here. Try again later', 429, { retryInMs: h[0] + this.windowMs - now });
    h.push(now); this.hits.set(key, h);
    if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (!(v.at(-1) > from)) this.hits.delete(k);
  }
}
// a hash nobody's password matches: unknown emails cost the same time as known ones
const DUMMY = { salt: crypto.randomBytes(16).toString('base64'), hash: crypto.randomBytes(64).toString('base64') };

export class AuthError extends Error {
  constructor(msg, status = 400, extra = {}) { super(msg); this.status = status; Object.assign(this, extra); }
}

export const normEmail = (email) => String(email ?? '').trim().toLowerCase();
export function checkEmail(email) {
  const e = normEmail(email);
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw new AuthError('Type a valid email');
  return e;
}
export function mask(email) {
  if (!email) return null;
  const [user, domain] = email.split('@');
  return `${user.slice(0, Math.min(2, user.length - 1))}${'*'.repeat(Math.max(1, user.length - 2))}@${domain}`;
}

export class Accounts {
  constructor({ dir, now = () => Date.now() }) {
    this.file = path.join(dir, 'accounts.json');
    this.now = now;
    this.locks = new Map();     // email -> { fails, until, at }  (memory: a restart forgives, which is fine)
    this.verifying = new Map(); // email -> the check in progress: checks of one email go one at a time
    this.asked = new Map();     // email -> [times a code was asked]  (memory, for emails without an account too)
    this.signups = [];          // times of the last signups (a flood of new accounts is refused)
    this.data = (() => { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return {}; } })();
    this.data.users ??= {};
    this.data.sessions ??= {};
  }

  #save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  ids() { return Object.keys(this.data.users); }
  emailOf(uid) { return this.data.users[uid]?.email ?? null; }
  uidOf(email) { const e = normEmail(email); return Object.keys(this.data.users).find((id) => this.data.users[id].email === e) ?? null; }

  #check(pw) {
    if (typeof pw !== 'string' || pw.length < MIN_LEN) throw new AuthError(`At least ${MIN_LEN} characters`);
    if (pw.length > MAX_LEN) throw new AuthError('Too long');
  }

  async #hashOf(pw) {
    const salt = crypto.randomBytes(16);
    return { salt: salt.toString('base64'), hash: (await scrypt(pw, salt)).toString('base64'), set: this.now() };
  }

  async #matches(pw, stored) {
    if (typeof pw !== 'string' || pw.length > MAX_LEN) pw = '';
    const got = await scrypt(pw, Buffer.from(stored.salt, 'base64'));
    return crypto.timingSafeEqual(got, Buffer.from(stored.hash, 'base64'));
  }

  /** Forgets wrong tries and code requests older than an hour (emails nobody tries again would stay forever). */
  #sweep() {
    const old = this.now() - 3_600_000;
    if (this.locks.size > 1000) for (const [e, l] of this.locks) if (l.at < old && l.until < this.now()) this.locks.delete(e);
    if (this.asked.size > 1000) for (const [e, a] of this.asked) if (!(a.at(-1) > old)) this.asked.delete(e);
  }

  /**
   * The password of `email` (or of nobody), counted against the wrong-tries limit of that email. Checks of the same
   * email wait for each other: a burst sent at once used to read the same "0 wrong tries" and all be checked.
   */
  #verify(email, pw) {
    const run = (this.verifying.get(email) ?? Promise.resolve()).catch(() => {}).then(() => this.#verifyOne(email, pw));
    this.verifying.set(email, run);
    run.catch(() => {}).finally(() => { if (this.verifying.get(email) === run) this.verifying.delete(email); });
    return run;
  }

  async #verifyOne(email, pw) {
    this.#sweep();
    const lock = this.locks.get(email) ?? { fails: 0, until: 0 };
    const wait = lock.until - this.now();
    if (wait > 0) throw new AuthError('Too many tries', 429, { retryInMs: wait });
    const uid = this.uidOf(email);
    const ok = await this.#matches(pw, uid ? this.data.users[uid].password : DUMMY);
    if (ok && uid) { this.locks.delete(email); return uid; }
    lock.fails++; lock.at = this.now();
    this.locks.set(email, lock);
    if (!uid) {
      if (lock.fails > FREE_TRIES * 2) { lock.until = this.now() + 60_000; throw new AuthError('Too many tries', 429, { retryInMs: 60_000 }); }
      throw new AuthError('There is no account with this email. Create one', 404);
    }
    if (lock.fails >= FREE_TRIES) {
      const ms = Math.min(15 * 60_000, 30_000 * 2 ** (lock.fails - FREE_TRIES));
      lock.until = this.now() + ms;
      throw new AuthError('Wrong email or password', 401, { retryInMs: ms });
    }
    throw new AuthError('Wrong email or password', 401, { triesLeft: FREE_TRIES - lock.fails });
  }

  #newSession(uid, cap = SESSIONS_PER_ACCOUNT) {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = this.now();
    for (const [k, s] of Object.entries(this.data.sessions)) if (s.exp < now) delete this.data.sessions[k];
    const mine = Object.entries(this.data.sessions).filter(([, s]) => s.uid === uid).sort((a, b) => a[1].created - b[1].created);
    for (const [k] of mine.slice(0, Math.max(0, mine.length - cap + 1))) delete this.data.sessions[k];
    this.data.sessions[sha(token)] = { uid, exp: now + SESSION_DAYS * 86_400_000, created: now };
    this.#save();
    return token;
  }

  async signup(email, pw) {
    const e = checkEmail(email);
    this.#check(pw);
    const now = this.now();
    this.signups = this.signups.filter((t) => t > now - 3_600_000);
    if (this.signups.length >= SIGNUPS_PER_HOUR) throw new AuthError('Too many new accounts right now. Try again later', 429);
    if (this.uidOf(e)) throw new AuthError('There is already an account with this email. Sign in instead', 409);
    this.signups.push(now); // counted now: sign-ups sent at once all saw room under the limit when it was counted after
    let password;
    try { password = await this.#hashOf(pw); }
    catch (err) { this.signups.splice(this.signups.indexOf(now), 1); throw err; }
    if (this.uidOf(e)) throw new AuthError('There is already an account with this email. Sign in instead', 409);
    const uid = crypto.randomBytes(8).toString('hex');
    this.data.users[uid] = { email: e, password, created: now };
    return { uid, token: this.#newSession(uid) };
  }

  /** A session for the shared demo account (DEMO_EMAIL), opened without its password by "Try the demo". */
  demoSession(email) {
    const uid = this.uidOf(email);
    if (!uid) throw new AuthError('The demo is not available right now', 404);
    return { uid, token: this.#newSession(uid, 1000) }; // many people at once: none pushes the others out
  }

  async login(email, pw) {
    const uid = await this.#verify(normEmail(email), pw);
    return { uid, token: this.#newSession(uid) };
  }

  /** The account a token belongs to, or null. */
  session(token) {
    if (!token) return null;
    const s = this.data.sessions[sha(token)];
    return s && s.exp > this.now() && this.data.users[s.uid] ? s.uid : null;
  }

  logout(token) {
    if (token && this.data.sessions[sha(token)]) { delete this.data.sessions[sha(token)]; this.#save(); }
  }

  /** Signed in, with the password again (a borrowed session must not be able to take the account elsewhere). */
  async setEmail(uid, pw, email) {
    const e = checkEmail(email);
    await this.#verify(this.emailOf(uid), pw);
    const other = this.uidOf(e);
    if (other && other !== uid) throw new AuthError('There is already an account with this email', 409);
    this.data.users[uid].email = e;
    this.#save();
    return e;
  }

  /** A new code for `email`: { code, email, uid } to send. Limits per email: one a minute, five an hour; each code replaces the last. */
  startReset(email) {
    const e = normEmail(email);
    const now = this.now();
    this.#sweep();
    const asked = (this.asked.get(e) ?? []).filter((t) => t > now - 3_600_000);
    const last = asked.at(-1) ?? 0;
    if (now - last < RESEND_GAP_MS) throw new AuthError('Wait a minute before asking for another code', 429, { retryInMs: RESEND_GAP_MS - (now - last) });
    if (asked.length >= 5) throw new AuthError('Too many codes. Try again later', 429, { retryInMs: asked[0] + 3_600_000 - now });
    const uid = this.uidOf(e);
    if (!uid) throw new AuthError('There is no account with this email. Create one', 404);
    this.asked.set(e, [...asked, now]);
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    this.data.users[uid].reset = { hash: sha(code), exp: now + CODE_MINUTES * 60_000, tries: 0 };
    this.#save();
    return { code, email: e, uid };
  }

  /** The code from the email and a new password: every session of the account ends, a new one starts here. */
  async finishReset(email, code, pw) {
    const uid = this.uidOf(email);
    const u = uid && this.data.users[uid];
    const r = u?.reset;
    if (!r?.hash || r.exp < this.now()) throw new AuthError('This code expired. Ask for a new one', 410);
    this.#check(pw);
    if (!crypto.timingSafeEqual(Buffer.from(sha(String(code ?? '').trim())), Buffer.from(r.hash))) {
      r.tries++;
      if (r.tries >= CODE_TRIES) { delete u.reset; this.#save(); throw new AuthError('Too many wrong codes. Ask for a new one', 410); }
      this.#save();
      throw new AuthError('Wrong code', 401, { triesLeft: CODE_TRIES - r.tries });
    }
    u.password = await this.#hashOf(pw);
    delete u.reset;
    for (const [k, s] of Object.entries(this.data.sessions)) if (s.uid === uid) delete this.data.sessions[k];
    this.locks.delete(u.email);
    return { uid, token: this.#newSession(uid) };
  }
}

/** The session token from "Authorization: Bearer ...". */
export function bearer(req) {
  const m = String(req.headers.authorization ?? '').match(/^Bearer ([A-Za-z0-9_-]{20,})$/);
  return m ? m[1] : '';
}
