// The app's password, in front of everything (server/auth.mjs). The first open creates it (with a recovery email);
// later opens type it; "Forgot password" mails a 6-digit code that lets you set a new one.
// The glasses have no keyboard: the lens only says to use the phone, and the session (an HttpOnly cookie) is shared,
// because the phone screen and the lens are the same page.

type State = { hasPassword: boolean; signedIn: boolean; recovery: string | null };
type Reply = { ok: boolean; error?: string; retryInMs?: number; triesLeft?: number; to?: string; recovery?: string };
const MIN = 8;

const h = (tag: string, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === 'class' ? (el.className = v) : el.setAttribute(k, v);
  el.append(...kids);
  return el;
};

async function state(): Promise<State | null> {
  try {
    const r = await fetch('/api/auth/state', { cache: 'no-store' });
    return r.ok ? ((await r.json()) as State) : null;
  } catch { return null; }
}

async function post(path: string, body: Record<string, string>): Promise<Reply> {
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OKX-G2': '1' }, body: JSON.stringify(body) });
    return { ok: r.ok, ...((await r.json().catch(() => ({}))) as Omit<Reply, 'ok'>) };
  } catch { return { ok: false, error: "Can't reach the server" }; }
}

export async function signOut() {
  await fetch('/api/auth/logout', { method: 'POST', headers: { 'X-OKX-G2': '1' } }).catch(() => {});
  location.reload();
}

/** A password field with its own Show / Hide. */
function secret(id: string, autocomplete: string) {
  const input = h('input', { type: 'password', id, autocomplete, required: '', maxlength: '128' }) as HTMLInputElement;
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
 * Resolves once there is a session. Until then the phone shows the password pages and the lens shows `onLens(text)`.
 * Returns false when the server can't be reached (the caller shows its own "can't reach" screen).
 */
export async function ensureSignedIn(onLens: (text: string) => void): Promise<boolean> {
  const s = await state();
  if (!s) return false;
  if (s.signedIn) return true;
  document.body.classList.add('locked');
  const page = h('div', { class: 'auth', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'auth-title' });
  document.body.append(page);
  let recovery = s.recovery;

  return new Promise<boolean>((done) => {
    const finish = () => { page.remove(); document.body.classList.remove('locked'); done(true); };

    /** One page: title, line under it, fields, message, main button, and links under it. */
    const view = (title: string, sub: string, fields: Node[], button: string, links: Node[] = []) => {
      const msg = h('p', { class: 'auth-msg', role: 'alert', 'aria-live': 'polite' });
      const go = h('button', { type: 'submit', class: 'btn buy auth-go' }, button) as HTMLButtonElement;
      const form = h('form', { class: 'auth-card', novalidate: '' },
        h('div', { class: 'brand' }, h('span', { class: 'logo' }, 'G2'), ' OKX on G2'),
        h('h1', { id: 'auth-title' }, title),
        h('p', { class: 'mut' }, sub),
        ...fields, msg, go,
        ...(links.length ? [h('div', { class: 'auth-links' }, ...links)] : []),
      ) as HTMLFormElement;
      page.replaceChildren(form);
      (form.querySelector('input') as HTMLInputElement | null)?.focus();
      return { form, go, fb: feedback(msg, go) };
    };
    const link = (text: string, fn: () => void) => { const b = h('button', { type: 'button', class: 'auth-link' }, text); b.onclick = fn; return b; };
    const busy = async (go: HTMLButtonElement, p: Promise<Reply>) => { go.disabled = true; const r = await p; go.disabled = false; return r; };

    // ---- first open: password + repeat + recovery email
    const create = () => {
      onLens('Create your password\non the phone');
      const pw = secret('auth-pw', 'new-password'), pw2 = secret('auth-pw2', 'new-password');
      const mail = plain('auth-mail', { type: 'email', autocomplete: 'email', inputmode: 'email', maxlength: '254', placeholder: 'you@example.com' });
      const { form, go, fb } = view('Create a password', 'It keeps this app locked to you. At least 8 characters.', [
        label('auth-pw', 'Password'), pw.field, label('auth-pw2', 'Repeat the password'), pw2.field,
        label('auth-mail', 'Email to recover the password'), mail.field,
        h('small', { class: 'mut auth-note' }, 'Only used to send a code if you forget the password.'),
      ], 'Create password');
      form.onsubmit = async (e) => {
        e.preventDefault(); fb.say('');
        if (pw.input.value.length < MIN) { fb.say('At least 8 characters'); return pw.input.focus(); }
        if (pw.input.value !== pw2.input.value) { fb.say("The two passwords don't match"); return pw2.input.focus(); }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail.input.value.trim())) { fb.say('Type a valid email'); return mail.input.focus(); }
        const r = await busy(go, post('/api/auth/setup', { password: pw.input.value, email: mail.input.value.trim() }));
        if (r.ok) return finish();
        fb.say(r.error ?? 'Something went wrong');
      };
    };

    // ---- later opens
    const signIn = () => {
      onLens('Enter your password\non the phone');
      const pw = secret('auth-pw', 'current-password');
      const { form, go, fb } = view('Welcome back', 'Type your password to open the app.', [label('auth-pw', 'Password'), pw.field], 'Sign in',
        [link('Forgot password?', () => { fb.stop(); forgot(); })]);
      form.onsubmit = async (e) => {
        e.preventDefault(); fb.say('');
        if (!pw.input.value) return pw.input.focus();
        const r = await busy(go, post('/api/auth/login', { password: pw.input.value }));
        if (r.ok) return finish();
        pw.input.select();
        if (r.retryInMs) return fb.wait(r.retryInMs, 'Too many tries. Wait {n} s');
        fb.say(r.triesLeft ? 'Wrong password. {n} tries left'.replace('{n}', String(r.triesLeft)) : (r.error ?? 'Something went wrong'));
      };
    };

    // ---- forgot: where the code goes, then send it
    const forgot = () => {
      if (!recovery) {
        const { form } = view('Forgot password', 'This account has no recovery email. Ask whoever runs this server to reset it.', [], 'Back');
        form.onsubmit = (e) => { e.preventDefault(); signIn(); };
        return;
      }
      const { form, go, fb } = view('Forgot password', 'We will email a 6-digit code to {e}.'.replace('{e}', recovery), [], 'Send code',
        [link('Back to sign in', () => { fb.stop(); signIn(); }), link('I already have a code', () => { fb.stop(); reset(); })]);
      form.onsubmit = async (e) => {
        e.preventDefault(); fb.say('');
        const r = await busy(go, post('/api/auth/forgot', {}));
        if (r.ok) { if (r.to) recovery = r.to; fb.stop(); return reset(); }
        if (r.retryInMs) return fb.wait(r.retryInMs, 'Wait {n} s to ask for another code');
        fb.say(r.error ?? 'Something went wrong');
      };
    };

    // ---- the code from the email + a new password
    const reset = () => {
      const code = plain('auth-code', { inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]*', maxlength: '6', class: 'auth-code', placeholder: '000000' });
      const pw = secret('auth-pw', 'new-password'), pw2 = secret('auth-pw2', 'new-password');
      const again = link('Send a new code', () => void resend());
      const { form, go, fb } = view('New password', 'Type the code we sent to {e} and choose a new password.'.replace('{e}', recovery ?? ''), [
        label('auth-code', 'Code from the email'), code.field,
        label('auth-pw', 'New password'), pw.field, label('auth-pw2', 'Repeat the password'), pw2.field,
      ], 'Save new password', [again, link('Back to sign in', () => { fb.stop(); signIn(); })]);
      const resend = async () => {
        fb.say('');
        const r = await post('/api/auth/forgot', {});
        if (r.ok) return fb.say('New code sent. The old one no longer works');
        if (r.retryInMs) return fb.say('Wait {n} s to ask for another code'.replace('{n}', String(Math.ceil(r.retryInMs / 1000))));
        fb.say(r.error ?? 'Something went wrong');
      };
      code.input.addEventListener('input', () => { code.input.value = code.input.value.replace(/\D/g, '').slice(0, 6); });
      form.onsubmit = async (e) => {
        e.preventDefault(); fb.say('');
        if (code.input.value.length !== 6) { fb.say('The code has 6 digits'); return code.input.focus(); }
        if (pw.input.value.length < MIN) { fb.say('At least 8 characters'); return pw.input.focus(); }
        if (pw.input.value !== pw2.input.value) { fb.say("The two passwords don't match"); return pw2.input.focus(); }
        const r = await busy(go, post('/api/auth/reset', { code: code.input.value, password: pw.input.value }));
        if (r.ok) return finish();
        if (r.triesLeft) { code.input.select(); return fb.say('Wrong code. {n} tries left'.replace('{n}', String(r.triesLeft))); }
        fb.say(r.error ?? 'Something went wrong');
      };
    };

    if (s.hasPassword) signIn(); else create();
  });
}

/** Settings > Account: the recovery email (shown hidden), changed with the password. */
export async function mountAccount(box: HTMLElement) {
  const s = await state();
  const now = h('p', { class: 'mut small', id: 'acct-mail' }, s?.recovery ? 'Recovery email: {e}'.replace('{e}', s.recovery) : 'No recovery email yet: add one so you can reset a forgotten password.');
  const mail = h('input', { type: 'email', id: 'acct-new-mail', class: 'field', autocomplete: 'email', inputmode: 'email', maxlength: '254', placeholder: 'you@example.com', required: '' }) as HTMLInputElement;
  const pw = h('input', { type: 'password', id: 'acct-pw', class: 'field', autocomplete: 'current-password', maxlength: '128', required: '' }) as HTMLInputElement;
  const msg = h('p', { class: 'auth-msg', role: 'status', 'aria-live': 'polite' });
  const go = h('button', { type: 'submit', class: 'btn' }, s?.recovery ? 'Change email' : 'Save email') as HTMLButtonElement;
  const form = h('form', { class: 'form acct-form', novalidate: '' },
    h('label', { class: 'fld' }, h('span', { class: 'lab' }, 'New recovery email'), mail),
    h('label', { class: 'fld' }, h('span', { class: 'lab' }, 'Your password'), pw),
    msg, go) as HTMLFormElement;
  box.replaceChildren(now, form);
  form.onsubmit = async (e) => {
    e.preventDefault(); msg.textContent = '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail.value.trim())) { msg.textContent = 'Type a valid email'; return mail.focus(); }
    if (!pw.value) return pw.focus();
    go.disabled = true;
    const r = await post('/api/auth/email', { email: mail.value.trim(), password: pw.value });
    go.disabled = false;
    if (r.ok) { now.textContent = 'Recovery email: {e}'.replace('{e}', r.recovery ?? ''); mail.value = ''; pw.value = ''; msg.textContent = 'Saved'; return; }
    if (r.retryInMs) msg.textContent = 'Too many tries. Wait {n} s'.replace('{n}', String(Math.ceil(r.retryInMs / 1000)));
    else msg.textContent = r.triesLeft ? 'Wrong password. {n} tries left'.replace('{n}', String(r.triesLeft)) : (r.error ?? 'Something went wrong');
  };
}
