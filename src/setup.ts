// The setup guide: the only screen (with Settings) of an account that has no OKX key yet. It walks through making an
// OKX Demo Trading API key and ends with the fields to paste it. Once the key is connected the server tells every
// open app to reload, and the whole app opens instead of this (phone.ts applyMode).
//
// Pictures: public/tutorial/step-<n>.webp, made by tools/tutorial-shots.py from okx.com screenshots (what to click
// outlined, anything private hidden). A step whose picture is missing shows its text only.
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
    text: ['On a computer, open okx.com and sign in (no account yet? Sign up there, it is free). In the top menu, open Trade.'],
    link: { href: 'https://www.okx.com', label: 'Open okx.com' },
    shot: 1,
  },
  {
    title: 'Switch to Demo trading',
    text: ['In the Trade menu, click Demo trading. A Demo trading tag shows next to the OKX logo: you are in the practice account, with test money.'],
    shot: 2,
  },
  {
    title: 'Open Demo Trading API',
    text: ['Click the profile icon (top right) and choose Demo Trading API.'],
    shot: 3,
  },
  {
    title: 'Create the key',
    text: ['Click Create V5 API key for demo trading.'],
    shot: 4,
  },
  {
    title: 'Fill in the form',
    text: ['Set it up like this:'],
    points: [
      'API key name: anything, for example G2.',
      'Used for: API trading.',
      'Permissions: tick Trade (Read is always on). Never tick Withdraw: the app refuses keys that can withdraw.',
      'Markets: tick Spot. Crypto: leave All.',
      'Trusted IP addresses: leave it off. Demo trading keys never expire.',
      'Passphrase: 8 to 32 characters, with an uppercase letter, a lowercase letter, a number and a symbol. Write it down: OKX cannot show it again.',
    ],
    shot: 5,
  },
  {
    title: 'Submit',
    text: ['Click Submit all. OKX may ask for your verification code.'],
    shot: 6,
  },
  {
    title: 'Your key is ready',
    text: ['OKX shows the API key, the Secret key and a QR code with both. Keep this window open on the computer.'],
    shot: 7,
  },
];

function figure(n: number): HTMLElement {
  const img = h('img', { src: `/tutorial/step-${n}.webp`, alt: '', loading: 'lazy', decoding: 'async' }) as HTMLImageElement;
  const fig = h('figure', { class: 'setup-shot' }, img, h('figcaption', { class: 'mut small' }, 'Tap to enlarge'));
  img.onerror = () => fig.remove(); // no screenshot for this step yet: text only
  // on a phone the okx.com text is small: a tap shows the picture at full size (scroll sideways), another tap closes
  img.onclick = () => {
    const big = h('div', { class: 'shot-zoom', role: 'dialog', 'aria-label': 'Picture' }, h('img', { src: img.src, alt: '' }));
    big.onclick = () => big.remove();
    document.body.append(big);
  };
  return fig;
}

export function mountSetup(box: HTMLElement) {
  const intro = h('div', { class: 'card setup-intro' },
    h('p', { class: 'setup-lead' }, 'Connect your OKX account to start'),
    h('p', { class: 'mut' }, 'One time, about 5 minutes. The app trades on OKX Demo Trading: practice money, nothing real.'),
    h('p', { class: 'mut small' }, 'The pictures show okx.com in English (switch with the globe icon, top right).'),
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
    h('div', { class: 'setup-head' }, h('span', { class: 'setup-n', 'aria-hidden': 'true' }, String(STEPS.length + 1)), h('h2', {}, 'Scan it here')),
    h('p', {}, 'First make the QR code big on the computer (Ctrl and +). Tap Scan the QR code and point the phone at the QR code on the computer: the API key and the Secret key fill in. Type your passphrase and tap Connect OKX. The app checks the key with OKX before saving it.'),
    h('p', { class: 'mut small' }, 'Or open {x} on the computer, sign in with the same email, click Copy credentials on OKX and paste into API key: both fields fill in.'.replace('{x}', location.host)),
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
