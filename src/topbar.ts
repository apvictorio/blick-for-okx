// Two round buttons left of the Settings gear: light / dark screen, and the app language as a flag (a tap opens the
// other flags). The language is the same setting as in Settings (saved on the server); the screen mode is this
// phone's own choice (saved here, applied before the page draws: index.html).
import { LANGS, LANG_NAMES, type Lang } from './i18n';
import us from 'flag-icons/flags/1x1/us.svg?url';
import br from 'flag-icons/flags/1x1/br.svg?url';
import cn from 'flag-icons/flags/1x1/cn.svg?url';
import fr from 'flag-icons/flags/1x1/fr.svg?url';
import it from 'flag-icons/flags/1x1/it.svg?url';
import de from 'flag-icons/flags/1x1/de.svg?url';
import tr from 'flag-icons/flags/1x1/tr.svg?url';
import ru from 'flag-icons/flags/1x1/ru.svg?url';
import vn from 'flag-icons/flags/1x1/vn.svg?url';
import id from 'flag-icons/flags/1x1/id.svg?url';

// Spain without the coat of arms (82 KB in the set, a speck at this size)
const es = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><path fill="#AA151B" d="M0 0h4v4H0z"/><path fill="#F1BF00" d="M0 1h4v2H0z"/></svg>');
/** A language is a flag: the country most of the app's users of it would expect. */
const FLAG: Record<Lang, string> = { en: us, pt: br, es, zh: cn, fr, it, de, tr, ru, vi: vn, id };

const THEME_KEY = 'okx-g2-theme';
export type Theme = 'dark' | 'light';
export const theme = (): Theme => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';

export function initTopbar(o: { lang: () => string; setLang: (l: Lang) => void; onTheme: (t: Theme) => void }) {
  const themeBtn = document.getElementById('theme-btn') as HTMLButtonElement;
  const langBtn = document.getElementById('lang-btn') as HTMLButtonElement;

  // ---- screen mode: the button shows where a tap goes (sun = to light, moon = to dark)
  const drawTheme = () => {
    const t = theme();
    themeBtn.innerHTML = t === 'dark' ? SUN : MOON;
    themeBtn.setAttribute('aria-label', t === 'dark' ? 'Light mode' : 'Dark mode');
    themeBtn.title = themeBtn.getAttribute('aria-label')!;
  };
  themeBtn.onclick = () => {
    const next: Theme = theme() === 'dark' ? 'light' : 'dark';
    if (next === 'light') document.documentElement.dataset.theme = 'light'; else delete document.documentElement.dataset.theme;
    try { localStorage.setItem(THEME_KEY, next); } catch { /* this visit only */ }
    drawTheme();
    o.onTheme(next);
  };
  drawTheme();

  return wireLang(langBtn, o);
}

/**
 * A round flag button for the language: shows the one in use, a tap opens all of them. Used left of the gear and
 * on the sign-in pages (before there is an account to save the choice in).
 */
export function wireLang(langBtn: HTMLButtonElement, o: { lang: () => string; setLang: (l: Lang) => void }) {
  const flag = langBtn.querySelector('img') as HTMLImageElement;
  const drawFlag = () => {
    const l = (LANGS as string[]).includes(o.lang()) ? (o.lang() as Lang) : 'en';
    flag.src = FLAG[l];
    langBtn.setAttribute('aria-label', `Language: ${LANG_NAMES[l]}`);
    langBtn.title = LANG_NAMES[l];
  };
  let pop: HTMLElement | null = null;
  const closePop = () => { pop?.remove(); pop = null; langBtn.setAttribute('aria-expanded', 'false'); };
  langBtn.onclick = (e) => {
    e.stopPropagation();
    if (pop) return closePop();
    pop = document.createElement('div');
    pop.className = 'lang-pop';
    pop.setAttribute('role', 'menu');
    pop.setAttribute('data-no-i18n', ''); // each language in its own words
    for (const l of LANGS) {
      const b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(l === o.lang()));
      b.innerHTML = `<img src="${FLAG[l]}" alt="">`;
      b.append(LANG_NAMES[l]);
      b.onclick = () => { closePop(); if (l !== o.lang()) o.setLang(l); };
      pop.append(b);
    }
    // under the button on the phone (top right), beside it on a computer (the sidebar), always inside the screen
    const r = langBtn.getBoundingClientRect();
    if (r.left < innerWidth / 2) pop.style.left = `${Math.round(r.left)}px`; else pop.style.right = `${Math.max(12, Math.round(innerWidth - r.right))}px`;
    if (r.bottom + 510 > innerHeight && r.top > innerHeight / 2) pop.style.bottom = `${Math.round(innerHeight - r.top + 8)}px`;
    else pop.style.top = `${Math.round(r.bottom + 8)}px`;
    document.body.append(pop);
    langBtn.setAttribute('aria-expanded', 'true');
    (pop.querySelector('[aria-checked="true"]') as HTMLElement | null)?.focus();
  };
  document.addEventListener('click', (e) => { if (pop && !pop.contains(e.target as Node)) closePop(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop) { closePop(); langBtn.focus(); } });
  addEventListener('resize', closePop);
  drawFlag();
  return { drawFlag };
}
