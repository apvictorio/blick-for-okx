// The setup guide: the only screen (with Settings) of an account that has no OKX key yet. It walks through making an
// OKX Demo Trading API key and ends with the fields to paste it. Once the key is connected the server tells every
// open app to reload, and the whole app opens instead of this (phone.ts applyMode).
//
// Screenshots: public/tutorial/step-<n>.png, taken from okx.com in English. A step whose picture is missing shows
// its text only, so the guide works before (and without) them.
import { okxCard } from './auth';

const h = (tag: string, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === 'class' ? (el.className = v) : el.setAttribute(k, v);
  el.append(...kids);
  return el;
};

type Step = { title: string; text: string[]; points?: string[]; link?: { href: string; label: string }; shot?: number };

const STEPS: Step[] = [
  {
    title: 'Sign in to OKX',
    text: ['Open okx.com in a browser, on a computer or on this phone, and sign in. No OKX account yet? Sign up there first, it is free.'],
    link: { href: 'https://www.okx.com', label: 'Open okx.com' },
    shot: 1,
  },
  {
    title: 'Switch to Demo Trading',
    text: ['In the top menu open Trade, then Demo trading. OKX switches to a practice account with test money, separate from your real one.'],
    shot: 2,
  },
  {
    title: 'Open Demo Trading API',
    text: ['Still in Demo Trading, open your profile (top right), then Demo Trading API, then Create Demo Trading API key.'],
    shot: 3,
  },
  {
    title: 'Fill in the form',
    text: ['Set it up like this:'],
    points: [
      'Name: anything, for example OKX on G2.',
      'Permissions: turn on Read and Trade. Leave Withdraw off: the app refuses keys that can withdraw.',
      'Coins: pick the ones you want to trade from the glasses. The key only trades the coins you pick.',
      'IP address: leave it empty. Demo keys never expire.',
      'Passphrase: make one up and write it down. OKX cannot show it to you again.',
    ],
    shot: 4,
  },
  {
    title: 'Confirm and copy',
    text: ['Confirm with your OKX verification code. OKX then shows the API key and the Secret key: copy both and keep them with the passphrase.'],
    shot: 5,
  },
];

function figure(n: number): HTMLElement {
  const img = h('img', { src: `/tutorial/step-${n}.png`, alt: '', loading: 'lazy', decoding: 'async' }) as HTMLImageElement;
  const fig = h('figure', { class: 'setup-shot' }, img);
  img.onerror = () => fig.remove(); // no screenshot for this step yet: text only
  return fig;
}

export function mountSetup(box: HTMLElement) {
  const intro = h('div', { class: 'card setup-intro' },
    h('p', { class: 'setup-lead' }, 'Connect your OKX account to start'),
    h('p', { class: 'mut' }, 'One time, about 5 minutes. The app trades on OKX Demo Trading: practice money, nothing real.'),
    h('ul', { class: 'setup-facts' },
      h('li', {}, 'Your key can read and trade. It can never withdraw.'),
      h('li', {}, 'It is stored encrypted and used only to talk to OKX.'),
      h('li', {}, 'You can disconnect it any time in Settings.')));

  const list = h('ol', { class: 'setup-steps' });
  STEPS.forEach((s, i) => {
    const li = h('li', { class: 'card setup-step' },
      h('div', { class: 'setup-head' }, h('span', { class: 'setup-n', 'aria-hidden': 'true' }, String(i + 1)), h('h2', {}, s.title)),
      ...s.text.map((t) => h('p', {}, t)));
    if (s.points) li.append(h('ul', { class: 'setup-points' }, ...s.points.map((p) => h('li', {}, p))));
    if (s.link) li.append(h('a', { class: 'btn', href: s.link.href, target: '_blank', rel: 'noopener' }, s.link.label));
    if (s.shot) li.append(figure(s.shot));
    list.append(li);
  });

  // the last step is the form itself; on a computer the keys can be pasted in this app opened there
  const last = h('li', { class: 'card setup-step' },
    h('div', { class: 'setup-head' }, h('span', { class: 'setup-n', 'aria-hidden': 'true' }, String(STEPS.length + 1)), h('h2', {}, 'Paste them here')),
    h('p', {}, 'Paste the three values and tap Connect OKX. The app checks the key with OKX before saving it.'),
    h('p', { class: 'mut small' }, 'Made the key on a computer? Open {x} there, sign in with the same email and paste them there.'.replace('{x}', location.host)),
    okxCard(false, true));
  list.append(last);

  const help = h('details', { class: 'card setup-help' },
    h('summary', {}, 'Something went wrong?'),
    h('ul', { class: 'setup-points' },
      h('li', {}, '"This is a live-trading key": it was made outside Demo Trading. Switch to Demo Trading (step 2) and make a new one there.'),
      h('li', {}, '"This key can withdraw money": make a new key with Read and Trade only.'),
      h('li', {}, '"This key can only read": edit the key on OKX and turn on Trade.'),
      h('li', {}, '"OKX refused this key": one of the three values is wrong. Copy them again, with no spaces.'),
      h('li', {}, 'OKX accounts made on app.okx.com (US, Australia) or my.okx.com (Europe) are not supported yet.')));

  box.replaceChildren(intro, list, help);
}
