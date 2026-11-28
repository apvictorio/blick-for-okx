// Dev-only: sends the #lens preview to the dev server's lens mirror (dev/lens_mirror.mjs), so the computer can show
// the glasses live on a screen share. Only streams while the viewer page is open; otherwise it just asks every 5 s.
const ASK_MS = 5000;
const FRAME_MS = 120; // at most ~8 frames/s, only on change

export function streamLens(lens: HTMLElement) {
  let watching = false;
  let dirty = true;
  let sending = false;
  let timer: number | undefined;
  let short = false; // the pending timer is a frame, not the 5 s ask

  const frame = () => {
    // canvas pixels are not in innerHTML: each canvas becomes an <img> with its PNG, same place
    const copy = lens.cloneNode(true) as HTMLElement;
    const live = lens.querySelectorAll('canvas');
    copy.querySelectorAll('canvas').forEach((c, i) => {
      const img = document.createElement('img');
      img.src = live[i].toDataURL('image/png');
      img.className = c.className;
      img.setAttribute('style', c.getAttribute('style') ?? '');
      c.replaceWith(img);
    });
    return { html: copy.innerHTML };
  };

  const schedule = () => {
    if (timer !== undefined) return;
    short = watching && dirty;
    timer = window.setTimeout(send, short ? FRAME_MS : ASK_MS);
  };

  const send = async () => {
    timer = undefined;
    sending = true;
    const withFrame = watching && dirty;
    if (withFrame) dirty = false;
    try {
      const r = await fetch('/__mirror', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(withFrame ? frame() : {}) });
      const { watching: w } = await r.json();
      if (w && !watching) dirty = true; // a viewer just opened: send the current state
      watching = !!w;
    } catch {
      watching = false;
    } finally {
      sending = false;
    }
    schedule();
  };

  new MutationObserver(() => {
    dirty = true;
    // rate-limited, never postponed forever: a queued frame stays; only the long ask is swapped for a frame
    if (!watching || sending || (timer !== undefined && short)) return;
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    schedule();
  }).observe(lens, { childList: true, subtree: true, characterData: true, attributes: true });
  schedule();
}
