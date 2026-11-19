// The app's password, in front of everything (server/auth.mjs). The first open creates it; later opens type it.
// The glasses have no keyboard: the lens only says to use the phone, and the session (an HttpOnly cookie) is shared,
// because the phone screen and the lens are the same page.

type State = { hasPassword: boolean; signedIn: boolean };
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

async function post(path: string, password: string) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-OKX-G2': '1' }, body: JSON.stringify({ password }) });
  return { ok: r.ok, ...((await r.json().catch(() => ({}))) as { error?: string; retryInMs?: number; triesLeft?: number }) };
}

export async function signOut() {
  await fetch('/api/auth/logout', { method: 'POST', headers: { 'X-OKX-G2': '1' } }).catch(() => {});
  location.reload();
}

/**
 * Resolves once there is a session. Until then the phone shows the password page and the lens shows `onLens(text)`.
 * Returns false when the server can't be reached (the caller shows its own "can't reach" screen).
 */
export async function ensureSignedIn(onLens: (text: string) => void): Promise<boolean> {
  const s = await state();
  if (!s) return false;
  if (s.signedIn) return true;
  const creating = !s.hasPassword;
  onLens(creating ? 'Create your password\non the phone' : 'Enter your password\non the phone');
  document.body.classList.add('locked');

  const pw = h('input', { type: 'password', id: 'auth-pw', autocomplete: creating ? 'new-password' : 'current-password', required: '', minlength: String(MIN), maxlength: '128' }) as HTMLInputElement;
  const pw2 = h('input', { type: 'password', id: 'auth-pw2', autocomplete: 'new-password', required: '', maxlength: '128' }) as HTMLInputElement;
  const show = h('button', { type: 'button', class: 'auth-show', 'aria-pressed': 'false' }, 'Show') as HTMLButtonElement;
  const msg = h('p', { class: 'auth-msg', role: 'alert', 'aria-live': 'polite' });
  const go = h('button', { type: 'submit', class: 'btn buy auth-go' }, creating ? 'Create password' : 'Sign in') as HTMLButtonElement;
  const form = h('form', { class: 'auth-card', novalidate: '' },
    h('div', { class: 'brand' }, h('span', { class: 'logo' }, 'G2'), ' OKX on G2'),
    h('h1', {}, creating ? 'Create a password' : 'Welcome back'),
    h('p', { class: 'mut' }, creating ? 'It keeps this app locked to you. At least 8 characters.' : 'Type your password to open the app.'),
    h('label', { for: 'auth-pw' }, 'Password'),
    h('div', { class: 'auth-field' }, pw, show),
    ...(creating ? [h('label', { for: 'auth-pw2' }, 'Repeat the password'), h('div', { class: 'auth-field' }, pw2)] : []),
    msg, go,
  );
  const page = h('div', { class: 'auth', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'auth-title' }, form);
  form.querySelector('h1')!.id = 'auth-title';
  document.body.append(page);
  pw.focus();

  show.onclick = () => {
    const on = pw.type === 'password';
    for (const i of [pw, pw2]) i.type = on ? 'text' : 'password';
    show.textContent = on ? 'Hide' : 'Show';
    show.setAttribute('aria-pressed', String(on));
  };

  let lockTimer: ReturnType<typeof setInterval> | undefined;
  const lockFor = (ms: number) => {
    const until = Date.now() + ms;
    go.disabled = true;
    const tick = () => {
      const s = Math.ceil((until - Date.now()) / 1000);
      if (s <= 0) { clearInterval(lockTimer); go.disabled = false; msg.textContent = ''; return; }
      msg.textContent = `Too many tries. Wait {n} s`.replace('{n}', String(s));
    };
    tick(); lockTimer = setInterval(tick, 1000);
  };

  return new Promise<boolean>((done) => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      msg.textContent = '';
      if (pw.value.length < MIN) { msg.textContent = 'At least 8 characters'; pw.focus(); return; }
      if (creating && pw.value !== pw2.value) { msg.textContent = "The two passwords don't match"; pw2.focus(); return; }
      go.disabled = true;
      const r = await post(creating ? '/api/auth/setup' : '/api/auth/login', pw.value).catch(() => ({ ok: false, error: "Can't reach the server" } as { ok: boolean; error?: string; retryInMs?: number; triesLeft?: number }));
      go.disabled = false;
      if (r.ok) {
        page.remove();
        document.body.classList.remove('locked');
        done(true);
        return;
      }
      if (r.retryInMs) { lockFor(r.retryInMs); pw.select(); return; }
      msg.textContent = r.triesLeft ? `Wrong password. {n} tries left`.replace('{n}', String(r.triesLeft)) : (r.error ?? 'Something went wrong');
      pw.select();
    };
  });
}
