// Accounts (server/auth.mjs): email + password. Sign in, create an account, forgot password (a 6-digit code by
// email, then a new password). Settings > Account: the email, connecting the OKX demo key, signing out.
// The glasses have no keyboard: the lens only says to use the phone. The phone screen and the lens are one page, so
// one session (a bearer token, src/config.ts) serves both.
import { call, getToken, setToken } from './config';
import { tr, setLang, getLang } from './i18n';
import { wireLang } from './topbar';
import { bus } from './bus';
import { MARK_SVG } from './mark';
import { parseCreds, pickPhoto, readQr, scanLive } from './qrscan';
import qrcode from 'qrcode-generator';

let tgPoll: ReturnType<typeof setInterval> | undefined; // the Telegram link wait (one at a time)

/**
 * Under sign-in and sign-up in a browser: a QR of this very address, to open the app on the G2 through the Even app's
 * developer mode (its QR is the plain URL). Inside the Even app it would point at itself, so it is not shown there.
 */
function glassesQr(): HTMLElement | null {
  if ((window as any).flutter_inappwebview) return null;
  const q = qrcode(0, 'M');
  q.addData(location.origin + '/app');
  q.make();
  const n = q.getModuleCount(), m = 4; // the quiet zone a reader needs around it
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  const code = h('div', { class: 'auth-qr-code' });
  code.innerHTML = `<svg viewBox="${-m} ${-m} ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges" aria-hidden="true"><rect x="${-m}" y="${-m}" width="${n + 2 * m}" height="${n + 2 * m}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  return h('div', { class: 'auth-qr' }, code, h('div', {},
    h('b', {}, 'On your G2 glasses'),
    h('p', { class: 'mut' }, 'In the Even app, turn on developer mode and scan this code. Then sign in there with the same account.')));
}

type Reply = { ok: boolean; error?: string; retryInMs?: number; triesLeft?: number; token?: string; email?: string; mode?: string; connected?: boolean };
const MIN = 8;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const lang = () => document.documentElement.lang || 'en';

const h = (tag: string, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === 'class' ? (el.className = v) : el.setAttribute(k, v);
  el.append(...kids);
  return el;
};

async function get(path: string): Promise<Reply | null> {
  try { const r = await call(path, { cache: 'no-store' }); return { ok: r.ok, ...(await r.json().catch(() => ({}))) }; } catch { return null; }
}
async function post(path: string, body: Record<string, string> = {}): Promise<Reply> {
  try {
    const r = await call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { ok: r.ok, ...((await r.json().catch(() => ({}))) as Omit<Reply, 'ok'>) };
  } catch { return { ok: false, error: "Can't reach the server" }; }
}

export async function signOut() {
  await post('/api/auth/logout').catch(() => {});
  setToken('');
  location.reload();
}

/** A password field with its own Show / Hide. */
function secret(id: string, autocomplete: string, cls = '') {
  const input = h('input', { type: 'password', id, autocomplete, required: '', maxlength: '128', ...(cls && { class: cls }) }) as HTMLInputElement;
  const show = h('button', { type: 'button', class: 'auth-show', 'aria-pressed': 'false', 'aria-controls': id }, 'Show') as HTMLButtonElement;
  show.onclick = () => {
    const on = input.type === 'password';
    input.type = on ? 'text' : 'password';
    show.textContent = on ? 'Hide' : 'Show';
    show.setAttribute('aria-pressed', String(on));
  };
  return { input, field: h('div', { class: 'auth-field' }, input, show) };
}
const plain = (id: string, attrs: Record<string, string>) => {
  const input = h('input', { id, required: '', ...attrs }) as HTMLInputElement;
  return { input, field: h('div', { class: 'auth-field' }, input) };
};
const emailField = (id: string, value = '') => {
  const f = plain(id, { type: 'email', autocomplete: 'email', inputmode: 'email', maxlength: '254', placeholder: 'you@example.com', autocapitalize: 'off', spellcheck: 'false' });
  f.input.value = value;
  return f;
};
const label = (id: string, text: string) => h('label', { for: id }, text);

/** The message line and the main button share these: a message, or a countdown that keeps the button off. */
function feedback(msg: HTMLElement, go: HTMLButtonElement) {
  let timer: ReturnType<typeof setInterval> | undefined;
  return {
    say(text: string) { msg.textContent = text; },
    wait(ms: number, template: string) {
      clearInterval(timer);
      const until = Date.now() + ms;
      go.disabled = true;
      const tick = () => {
        const s = Math.ceil((until - Date.now()) / 1000);
        if (s <= 0) { clearInterval(timer); go.disabled = false; msg.textContent = ''; return; }
        msg.textContent = template.replace('{n}', String(s));
      };
      tick(); timer = setInterval(tick, 1000);
    },
    stop() { clearInterval(timer); },
  };
}

/**
 * Resolves once there is a session. Until then the phone shows the account pages and the lens shows `onLens(text)`.
 * Returns false when the server can't be reached (the caller shows its own "can't reach" screen).
 */
export async function ensureSignedIn(onLens: (text: string) => void): Promise<boolean> {
  const s = await get('/api/auth/state');
  if (!s) return false;
  // "Try the demo" on the page about Blick opens /app?demo: the shared demo account, no sign-up (unless signed in)
  const wantsDemo = new URLSearchParams(location.search).has('demo');
  if (wantsDemo) history.replaceState(null, '', location.pathname + location.hash);
  if ((s as any).signedIn) return true;
  if (getToken()) setToken(''); // expired or revoked
  if (wantsDemo) { const r = await post('/api/auth/demo'); if (r.ok && r.token) { setToken(r.token); return true; } }
  let lensText = 'Sign in on the phone';
  onLens(lensText);
  document.body.classList.add('locked');
  const page = h('div', { class: 'auth', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'auth-title' });
  document.body.append(page);
  let email = ''; // carried between the pages, so it is typed once
  // the language, before there is an account: this page and the lens change at once; signing in or up saves it
  let chosen: string | null = null;
  const langBtn = h('button', { type: 'button', class: 'tool auth-lang', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, h('img', { alt: '' })) as HTMLButtonElement;
  const flag = wireLang(langBtn, { lang: () => getLang(), setLang: (l) => { chosen = l; setLang(l); flag.drawFlag(); onLens(lensText); } });

  return new Promise<boolean>((done) => {
    const finish = async (token: string) => {
      setToken(token);
      if (chosen) await post('/api/settings', { lang: chosen }); // the account takes the language picked here
      page.remove(); document.body.classList.remove('locked'); done(true);
    };

    /** One page: title, line under it, fields, message, main button, and links under it. */
    const view = (title: string, sub: string, fields: Node[], button: string, links: Node[] = []) => {
      const msg = h('p', { class: 'auth-msg', role: 'alert', 'aria-live': 'polite' });
      const go = h('button', { type: 'submit', class: 'btn buy auth-go' }, button) as HTMLButtonElement;
      const form = h('form', { class: 'auth-card', novalidate: '' },
        Object.assign(h('div', { class: 'brand' }), { innerHTML: `${MARK_SVG} Blick <span class="brand-for">for OKX</span>` }),
        h('h1', { id: 'auth-title' }, title),
        ...(sub ? [h('p', { class: 'mut' }, sub)] : []),
        ...fields, msg, go,
        ...(links.length ? [h('div', { class: 'auth-links' }, ...links)] : []),
      ) as HTMLFormElement;
      page.replaceChildren(langBtn, form);
      const first = [...form.querySelectorAll('input')].find((i) => !i.value) ?? form.querySelector('input');
      first?.focus();
      return { form, go, fb: feedback(msg, go) };
    };
    const link = (text: string, fn: () => void) => { const b = h('button', { type: 'button', class: 'auth-link' }, text); b.onclick = fn; return b; };
    const busy = async (go: HTMLButtonElement, p: Promise<Reply>) => { go.disabled = true; const r = await p; go.disabled = false; return r; };
    const tooMany = (fb: ReturnType<typeof feedback>, r: Reply, template: string) => { if (r.retryInMs) { fb.wait(r.retryInMs, template); return true; } return false; };

    const signIn = () => {
      const em = emailField('auth-email', email), pw = secret('auth-pw', 'current-password');
      const { form, go, fb } = view('Sign in', 'Your Blick account.', [label('auth-email', 'Email'), em.field, label('auth-pw', 'Password'), pw.field], 'Sign in',
        [link('Create an account', () => { email = em.input.value.trim(); fb.stop(); signUp(); }), link('Forgot password?', () => { email = em.input.value.trim(); fb.stop(); forgot(); })]);
      const demo = h('button', { type: 'button', class: 'btn auth-demo' }, 'Try the demo, no sign-up') as HTMLButtonElement;
      demo.onclick = async () => {
        fb.say('');
        const r = await busy(demo, post('/api/auth/demo'));
        if (r.ok && r.token) return finish(r.token);
        fb.say(r.error ?? 'Something went wrong');
      };
      form.insertBefore(demo, form.querySelector('.auth-links'));
      const qr = glassesQr(); if (qr) form.append(qr);
      form.onsubmit = async (e) => {
        e.preventDefault(); fb.say('');
        if (!EMAIL.test(em.input.value.trim())) { fb.say('Type a valid email'); return em.input.focus(); }
        if (!pw.input.value) return pw.input.focus();
        email = em.input.value.trim();
        const r = await busy(go, post('/api/auth/login', { email, password: pw.input.value }));
        if (r.ok && r.token) return finish(r.token);
        pw.input.select();
        if (tooMany(fb, r, 'Too many tries. Wait {n} s')) return;
        fb.say(r.triesLeft ? 'Wrong email or password. {n} tries left'.replace('{n}', String(r.triesLeft)) : (r.error ?? 'Something went wrong'));
      };
    };

    const signUp = () => {
      const em = emailField('auth-email', email), pw = secret('auth-pw', 'new-password'), pw2 = secret('auth-pw2', 'new-password');
      const { form, go, fb } = view('Create your account', 'Your email signs you in and gets a code if you forget the password.', [
        label('auth-email', 'Email'), em.field,
        label('auth-pw', 'Password'), pw.field, h('small', { class: 'mut auth-note' }, 'At least 8 characters.'),
        label('auth-pw2', 'Repeat the password'), pw2.field,
      ], 'Create account', [link('I already have an account', () => { email = em.input.value.trim(); fb.stop(); signIn(); })]);
      const qr = glassesQr(); if (qr) form.append(qr);
      form.onsubmit = async (e) => {
        e.preventDefault(); fb.say('');
        if (!EMAIL.test(em.input.value.trim())) { fb.say('Type a valid email'); return em.input.focus(); }
        if (pw.input.value.length < MIN) { fb.say('At least 8 characters'); return pw.input.focus(); }
        if (pw.input.value !== pw2.input.value) { fb.say("The two passwords don't match"); return pw2.input.focus(); }
        email = em.input.value.trim();
        const r = await busy(go, post('/api/auth/signup', { email, password: pw.input.value }));
        if (r.ok && r.token) { chosen ??= getLang(); return finish(r.token); } // a new account starts in the language on screen
        fb.say(r.error ?? 'Something went wrong');
      };
    };

    const forgot = () => {
      const em = emailField('auth-email', email);
      const { form, go, fb } = view('Forgot password', 'We will email you a 6-digit code to set a new password.', [label('auth-email', 'Email'), em.field], 'Send code',
        [link('Back to sign in', () => { email = em.input.value.trim(); fb.stop(); signIn(); }), link('I already have a code', () => { email = em.input.value.trim(); fb.stop(); reset(); })]);
      form.onsubmit = async (e) => {
        e.preventDefault(); fb.say('');
        if (!EMAIL.test(em.input.value.trim())) { fb.say('Type a valid email'); return em.input.focus(); }
        email = em.input.value.trim();
        const r = await busy(go, post('/api/auth/forgot', { email, lang: lang() }));
        if (r.ok) { fb.stop(); return reset(true); }
        if (tooMany(fb, r, 'Wait {n} s to ask for another code')) return;
        fb.say(r.error ?? 'Something went wrong');
      };
    };

    const reset = (justSent = false) => {
      const em = emailField('auth-email', email);
      const code = plain('auth-code', { inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]*', maxlength: '6', class: 'auth-code', placeholder: '000000' });
      const pw = secret('auth-pw', 'new-password'), pw2 = secret('auth-pw2', 'new-password');
      const again = link('Send a new code', () => void resend());
      const { form, go, fb } = view('New password', justSent ? 'The code is on its way to your email. It works for 15 minutes.' : 'Type the code from the email and choose a new password.', [
        label('auth-email', 'Email'), em.field,
        label('auth-code', 'Code from the email'), code.field,
        label('auth-pw', 'New password'), pw.field, label('auth-pw2', 'Repeat the password'), pw2.field,
      ], 'Save new password', [again, link('Back to sign in', () => { email = em.input.value.trim(); fb.stop(); signIn(); })]);
      if (justSent) code.input.focus();
      const resend = async () => {
        fb.say('');
        if (!EMAIL.test(em.input.value.trim())) { fb.say('Type a valid email'); return em.input.focus(); }
        const r = await post('/api/auth/forgot', { email: em.input.value.trim(), lang: lang() });
        if (r.ok) return fb.say('New code sent. The old one no longer works');
        if (r.retryInMs) return fb.say('Wait {n} s to ask for another code'.replace('{n}', String(Math.ceil(r.retryInMs / 1000))));
        fb.say(r.error ?? 'Something went wrong');
      };
      code.input.addEventListener('input', () => { code.input.value = code.input.value.replace(/\D/g, '').slice(0, 6); });
      form.onsubmit = async (e) => {
        e.preventDefault(); fb.say('');
        if (!EMAIL.test(em.input.value.trim())) { fb.say('Type a valid email'); return em.input.focus(); }
        if (code.input.value.length !== 6) { fb.say('The code has 6 digits'); return code.input.focus(); }
        if (pw.input.value.length < MIN) { fb.say('At least 8 characters'); return pw.input.focus(); }
        if (pw.input.value !== pw2.input.value) { fb.say("The two passwords don't match"); return pw2.input.focus(); }
        email = em.input.value.trim();
        const r = await busy(go, post('/api/auth/reset', { email, code: code.input.value, password: pw.input.value, lang: lang() }));
        if (r.ok && r.token) return finish(r.token);
        if (r.triesLeft) { code.input.select(); return fb.say('Wrong code. {n} tries left'.replace('{n}', String(r.triesLeft))); }
        fb.say(r.error ?? 'Something went wrong');
      };
    };

    signIn();
  });
}

// ---------- Settings > Account

/** The account's email (changed with the password) and the OKX connection. */
export async function mountAccount(box: HTMLElement) {
  const [s, o] = await Promise.all([get('/api/auth/state'), get('/api/okx')]);
  const who = h('p', { class: 'small', id: 'acct-mail' }, 'Signed in as {e}'.replace('{e}', s?.email ?? ''));
  box.replaceChildren(who, okxCard(Boolean(o?.connected)), await telegramCard(), emailForm(who));
}

/** Alerts on Telegram: the phone notifies, the glasses mirror it, with this app closed (server/telegram.mjs). */
async function telegramCard(): Promise<HTMLElement> {
  const box = h('div', { class: 'acct-okx' });
  const draw = async () => {
    const t = await get('/api/telegram') as (Reply & { available?: boolean; linked?: boolean }) | null;
    const msg = h('p', { class: 'auth-msg', role: 'status', 'aria-live': 'polite' });
    const head = (on: boolean, text: string) => h('p', { class: 'acct-status' }, h('span', { class: `dot ${on ? 'on' : ''}`, 'aria-hidden': 'true' }), text);
    if (!t?.available) { box.replaceChildren(head(false, 'Alerts on Telegram'), h('p', { class: 'mut small' }, 'Not set up on this server yet.')); return; }
    const note = h('p', { class: 'mut small' }, 'Your alerts and auto-buys also arrive as Telegram messages, so the glasses show them even with this app closed (turn on Telegram in the Even app notifications).');
    if (t.linked) {
      const off = h('button', { type: 'button', class: 'btn' }, 'Disconnect Telegram') as HTMLButtonElement;
      off.onclick = async () => { off.disabled = true; await post('/api/telegram/unlink'); void draw(); };
      box.replaceChildren(head(true, 'Alerts also go to Telegram'), note, off, msg);
      return;
    }
    const go = h('button', { type: 'button', class: 'btn buy' }, 'Connect Telegram') as HTMLButtonElement;
    go.onclick = async () => {
      go.disabled = true;
      const r = await post('/api/telegram/link') as Reply & { url?: string };
      go.disabled = false;
      if (!r.ok || !r.url) { msg.textContent = r.error ?? 'Something went wrong'; return; }
      // inside the Even app a link out replaces the app with no way back (phone.ts guardLinksOut): copy it there instead
      if ((window as any).flutter_inappwebview) await navigator.clipboard?.writeText(r.url).catch(() => {});
      else window.open(r.url, '_blank');
      msg.replaceChildren(h('span', {}, 'In Telegram, tap Start. Link: '), h('a', { href: r.url, target: '_blank', rel: 'noopener' }, r.url));
      const until = Date.now() + 10 * 60_000;
      clearInterval(tgPoll); // a second tap restarts the wait, it doesn't add another one
      const poll = tgPoll = setInterval(async () => {
        const now = await get('/api/telegram') as (Reply & { linked?: boolean }) | null;
        if (now?.linked || Date.now() > until || !box.isConnected) { clearInterval(poll); if (now?.linked) void draw(); }
      }, 3000);
    };
    box.replaceChildren(head(false, 'Alerts on Telegram'), note, go, msg);
  };
  await draw();
  return box;
}

/** The OKX key: connected (with the way out) or the three fields to paste. `inGuide`: inside the setup guide, whose steps already say where the key comes from. */
export function okxCard(connected: boolean, inGuide = false): HTMLElement {
  const box = h('div', { class: 'acct-okx' });
  const status = h('p', { class: 'acct-status' },
    h('span', { class: `dot ${connected ? 'on' : ''}`, 'aria-hidden': 'true' }),
    connected ? 'OKX demo account connected' : 'OKX account not connected yet');
  const msg = h('p', { class: 'auth-msg', role: 'status', 'aria-live': 'polite' });
  if (connected) {
    const off = h('button', { type: 'button', class: 'btn' }, 'Disconnect OKX') as HTMLButtonElement;
    off.onclick = async () => {
      if (!confirm(tr('Disconnect your OKX demo key? The app goes back to the setup guide.'))) return;
      off.disabled = true;
      const r = await post('/api/okx/disconnect');
      off.disabled = false;
      if (r.ok) location.reload(); else msg.textContent = r.error ?? 'Something went wrong';
    };
    box.append(status, off, msg);
    return box;
  }
  const field = (id: string, lab: string, type = 'text') => {
    const input = h('input', { id, class: 'field', type, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', maxlength: '64', required: '' }) as HTMLInputElement;
    return { input, el: h('label', { class: 'fld' }, h('span', { class: 'lab' }, lab), input) };
  };
  const key = field('okx-key', 'API key'), sec = field('okx-secret', 'Secret key', 'password'), pass = field('okx-pass', 'Passphrase', 'password');
  const go = h('button', { type: 'submit', class: 'btn buy' }, 'Connect OKX') as HTMLButtonElement;
  // the QR code OKX shows with a new key fills the key and the secret; the passphrase is typed (it is not in the QR)
  const fill = (c: { key: string; secret: string; passphrase?: string }, how: string) => {
    key.input.value = c.key; sec.input.value = c.secret;
    if (c.passphrase) pass.input.value = c.passphrase;
    msg.textContent = how; msg.classList.add('ok');
    (c.passphrase ? go : pass.input).focus();
  };
  const scan = async (from: 'camera' | 'album', b: HTMLButtonElement) => {
    msg.textContent = ''; msg.classList.remove('ok');
    // the camera live first (reads by itself, nothing to press); a photo when this page can't open it
    if (from === 'camera') {
      b.disabled = true;
      const live = await scanLive().catch((e) => ({ unavailable: String(e) }));
      b.disabled = false;
      if (live === 'cancel') return;
      if ('creds' in live) return fill(live.creds, 'API key and Secret key filled in from the QR code. Now type your passphrase.');
      // the live camera couldn't open here: say why (it shows in Activity too), then a photo instead
      console.warn('live camera unavailable:', live.unavailable);
      bus.emit('log', `live camera unavailable: ${live.unavailable}`);
    }
    const pic = await pickPhoto(from).catch(() => null);
    if (!pic) return;
    b.disabled = true; msg.textContent = 'Reading the QR code...';
    const text = await readQr(pic).catch(() => null);
    b.disabled = false;
    if (!text) { msg.textContent = 'No QR code found in this picture. Make the QR code bigger on the computer (Ctrl and +), keep it sharp in the middle of the photo and try again. Or open this app on the computer, sign in and paste the key there.'; return; }
    const c = parseCreds(text);
    if (!c) { msg.textContent = 'This QR code is not an OKX API key. Scan the one OKX shows next to your new key.'; return; }
    fill(c, 'API key and Secret key filled in from the QR code. Now type your passphrase.');
  };
  const cam = h('button', { type: 'button', class: 'btn scan-btn' }, 'Scan the QR code') as HTMLButtonElement;
  const pic = h('button', { type: 'button', class: 'btn ghost scan-btn' }, 'Use a screenshot') as HTMLButtonElement;
  cam.onclick = () => void scan('camera', cam);
  pic.onclick = () => void scan('album', pic);
  // "Copy credentials" on OKX copies both codes together: pasted into API key, they go to their own fields
  key.input.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text') ?? '';
    const c = text.trim().length > 40 ? parseCreds(text) : null;
    if (!c) return;
    e.preventDefault();
    fill(c, 'API key and Secret key pasted. Now type your passphrase.');
  });
  const form = h('form', { class: 'form acct-form', novalidate: '' },
    inGuide ? '' : h('p', { class: 'mut small' }, 'On okx.com: Trade > Demo trading, then your profile > Demo Trading API > Create V5 API key for demo trading. Tick Trade and Spot, never Withdraw.'),
    h('div', { class: 'scan-row' }, cam, pic),
    h('p', { class: 'mut small' }, 'The picture is read on this phone and never sent anywhere.'),
    key.el, sec.el, pass.el, msg, go) as HTMLFormElement;
  form.onsubmit = async (e) => {
    e.preventDefault(); msg.textContent = ''; msg.classList.remove('ok');
    const empty = [key, sec, pass].find((f) => !f.input.value.trim());
    if (empty) return empty.input.focus();
    go.disabled = true; msg.textContent = 'Checking the key with OKX...';
    const r = await post('/api/okx/connect', { key: key.input.value.trim(), secret: sec.input.value.trim(), passphrase: pass.input.value.trim() });
    go.disabled = false;
    if (r.ok) { sec.input.value = ''; pass.input.value = ''; location.reload(); return; }
    msg.textContent = r.error ?? 'Something went wrong';
  };
  box.append(status, form);
  return box;
}

function emailForm(who: HTMLElement): HTMLElement {
  const mail = h('input', { type: 'email', id: 'acct-new-mail', class: 'field', autocomplete: 'email', inputmode: 'email', maxlength: '254', placeholder: 'you@example.com', required: '' }) as HTMLInputElement;
  const pw = h('input', { type: 'password', id: 'acct-pw', class: 'field', autocomplete: 'current-password', maxlength: '128', required: '' }) as HTMLInputElement;
  const msg = h('p', { class: 'auth-msg', role: 'status', 'aria-live': 'polite' });
  const go = h('button', { type: 'submit', class: 'btn' }, 'Change email') as HTMLButtonElement;
  const form = h('form', { class: 'form acct-form', novalidate: '' },
    h('label', { class: 'fld' }, h('span', { class: 'lab' }, 'New email'), mail),
    h('label', { class: 'fld' }, h('span', { class: 'lab' }, 'Your password'), pw),
    msg, go) as HTMLFormElement;
  const wrap = h('details', { class: 'acct-more' }, h('summary', {}, 'Change email'), form);
  form.onsubmit = async (e) => {
    e.preventDefault(); msg.textContent = '';
    if (!EMAIL.test(mail.value.trim())) { msg.textContent = 'Type a valid email'; return mail.focus(); }
    if (!pw.value) return pw.focus();
    go.disabled = true;
    const r = await post('/api/auth/email', { email: mail.value.trim(), password: pw.value });
    go.disabled = false;
    if (r.ok) { who.textContent = 'Signed in as {e}'.replace('{e}', r.email ?? ''); mail.value = ''; pw.value = ''; msg.textContent = 'Saved'; return; }
    if (r.retryInMs) msg.textContent = 'Too many tries. Wait {n} s'.replace('{n}', String(Math.ceil(r.retryInMs / 1000)));
    else msg.textContent = r.triesLeft ? 'Wrong password. {n} tries left'.replace('{n}', String(r.triesLeft)) : (r.error ?? 'Something went wrong');
  };
  return wrap;
}
