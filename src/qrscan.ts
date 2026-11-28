// Reading the OKX key from the QR code OKX shows when a key is made, so nobody has to copy two long codes by hand.
// The QR holds {"apiKey":"…","secretKey":"…"} (seen on okx.com, 24/11/2026); the passphrase is never in it.
// The picture is read here, on the phone: it never goes to our server.
import { bus } from './bus';
// zxing-cpp (the reader Android's own scanner libraries build on), as WebAssembly. Served from this app, never from a
// CDN (the Even app only lets the page reach our own backend), and only loaded when a QR code is read.
import zxingWasm from 'zxing-wasm/reader/zxing_reader.wasm?url';

export type OkxCreds = { key: string; secret: string; passphrase?: string };

/** The OKX QR (JSON), or any text with the key and the secret in it (what OKX's "Copy credentials" copies). */
export function parseCreds(text: string): OkxCreds | null {
  const t = text.trim();
  try {
    const o = JSON.parse(t);
    const key = o?.apiKey ?? o?.apikey ?? o?.api_key, secret = o?.secretKey ?? o?.secretkey ?? o?.secret_key;
    if (typeof key === 'string' && typeof secret === 'string' && key.trim() && secret.trim()) {
      return { key: key.trim(), secret: secret.trim(), passphrase: typeof o.passphrase === 'string' ? o.passphrase : undefined };
    }
  } catch { /* not JSON: look for the two shapes */ }
  const key = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i.exec(t)?.[0];
  const secret = key ? /\b[0-9A-F]{32}\b/i.exec(t.replace(key, ''))?.[0] : undefined;
  return key && secret ? { key, secret } : null;
}

/** A photo from the camera or a picture from the gallery: the Even app's own (SDK) inside it, the browser's outside. */
export async function pickPhoto(from: 'camera' | 'album'): Promise<Blob | null> {
  const viaApp = bus.actions?.photo;
  if (viaApp) {
    const a = await viaApp(from);
    if (!a?.base64) return null;
    const b64 = a.base64.includes(',') ? a.base64.slice(a.base64.indexOf(',') + 1) : a.base64;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: a.mimeType || 'image/jpeg' });
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (from === 'camera') input.setAttribute('capture', 'environment'); // phones open the camera; computers a file chooser
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

type Zxing = typeof import('zxing-wasm/reader');
let zxingP: Promise<Zxing> | null = null;
/** zxing, ready to read (the module and its .wasm load once, on the first QR). */
function zxing(): Promise<Zxing> {
  zxingP ??= import('zxing-wasm/reader').then(async (z) => {
    await z.prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? zxingWasm : prefix + path) }, fireImmediately: true });
    return z;
  });
  zxingP.catch(() => { zxingP = null; }); // a failed load can be tried again next time
  return zxingP;
}
async function zxRead(img: ImageData): Promise<string | null> {
  const z = await zxing();
  const r = await z.readBarcodes(img, { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 1 });
  return r[0]?.text || null;
}

/**
 * The text in the QR code of a picture, or null. The phone's own reader first, then zxing (fast, sturdy with photos
 * of a screen), then jsQR at a few sizes as a last try. Measured on synthetic photos of a monitor (tilt, blur, glare,
 * screen pixels, JPEG): zxing read 80/80 where jsQR read 75/80, in ~10 ms instead of ~1 s; on 80 harder ones (small,
 * very blurred) they tied, so a sharp photo matters more than the reader.
 * What happened goes to Activity (picture size and who read it), so a failure can be looked into.
 */
export async function readQr(pic: Blob): Promise<string | null> {
  const t0 = performance.now();
  const bmp = await createImageBitmap(pic);
  const size = `${bmp.width}x${bmp.height}, ${Math.round(pic.size / 1024)} KB`;
  const done = (text: string | null, by: string) => {
    bus.emit('log', text ? `QR read by ${by} in ${Math.round(performance.now() - t0)} ms (photo ${size})` : `no QR found (photo ${size}, ${Math.round(performance.now() - t0)} ms)`);
    return text;
  };
  try {
    const BD = (window as any).BarcodeDetector;
    if (BD) {
      try { const found = await new BD({ formats: ['qr_code'] }).detect(bmp); if (found[0]?.rawValue) return done(found[0].rawValue, 'the phone'); } catch { /* not supported here */ }
    }
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'high';
    /** part of the picture around its middle (where the camera was pointed), at most max px on its long side */
    const view = (part: number, max: number) => {
      const sw = bmp.width * part, sh = bmp.height * part;
      const k = Math.min(1, max / Math.max(sw, sh));
      canvas.width = Math.round(sw * k); canvas.height = Math.round(sh * k);
      ctx.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
      return ctx.getImageData(0, 0, canvas.width, canvas.height);
    };
    for (const [part, max] of [[1, 2400], [0.6, 2000], [1, 1000]] as const) {
      const text = await zxRead(view(part, max)).catch((e) => { console.warn('zxing:', e); return null; });
      if (text) return done(text, 'zxing');
    }
    // last try: jsQR, the reader this app used before zxing
    const { default: jsQR } = await import('jsqr');
    for (const [part, max] of [[1, 1600], [1, 640], [0.35, 1600]] as const) {
      const px = view(part, max);
      const r = jsQR(px.data, px.width, px.height, { inversionAttempts: 'attemptBoth' });
      if (r?.data) return done(r.data, 'jsQR');
    }
    return done(null, '');
  } finally { bmp.close(); }
}

/**
 * The camera live, full screen, reading every few frames until an OKX key's QR code shows up: no photo to take.
 * 'unavailable' when this page can't open the camera (the Even app's WebView may not let it; then the caller takes a
 * photo through the SDK instead). Labels come in English and are translated by the page (i18n watches the DOM).
 */
export async function scanLive(): Promise<{ creds: OkxCreds } | 'cancel' | { unavailable: string }> {
  // the browser opens the camera only on a secure page (https or localhost): on plain http there is no mediaDevices
  if (!window.isSecureContext) return { unavailable: 'not a secure page (http)' };
  if (!navigator.mediaDevices?.getUserMedia) return { unavailable: 'no camera access in this browser' };
  let stream: MediaStream;
  try {
    // a host that never answers the permission request would leave this hanging: give up after a while
    stream = await Promise.race([
      navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } }),
      new Promise<never>((_, no) => setTimeout(() => no(new Error('no answer')), 15_000)),
    ]);
  } catch (e) { return { unavailable: `${(e as Error).name || 'Error'}: ${(e as Error).message}` }; }

  const video = document.createElement('video');
  video.setAttribute('playsinline', ''); video.muted = true; video.srcObject = stream;
  const hint = document.createElement('p');
  hint.className = 'qr-hint';
  hint.textContent = 'Point at the QR code on the computer';
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'btn qr-close'; close.textContent = 'Cancel';
  const frame = document.createElement('div'); frame.className = 'qr-frame';
  const box = document.createElement('div');
  box.className = 'qr-live'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Scan the QR code');
  box.append(video, frame, hint, close);
  document.body.append(box);

  const BD = (window as any).BarcodeDetector;
  let detector: any = null;
  if (BD) { try { detector = new BD({ formats: ['qr_code'] }); } catch { /* not supported here */ } }
  if (!detector) void zxing().catch(() => {}); // start loading now, so the first frames already get read
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  /** One frame: the phone's own reader on the whole picture, or zxing on the middle square (where the frame is). */
  const read = async (): Promise<string | null> => {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h) return null;
    if (detector) { const f = await detector.detect(video).catch(() => []); return f[0]?.rawValue ?? null; }
    const side = Math.min(w, h) * 0.8;
    const k = Math.min(1, 1080 / side);
    canvas.width = canvas.height = Math.round(side * k);
    ctx.drawImage(video, (w - side) / 2, (h - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
    const px = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return zxRead(px).catch(() => null);
  };

  return new Promise((resolve) => {
    let over = false;
    const end = (r: { creds: OkxCreds } | 'cancel') => {
      if (over) return;
      over = true;
      stream.getTracks().forEach((t) => t.stop());
      box.remove();
      document.removeEventListener('visibilitychange', away);
      resolve(r);
    };
    const away = () => { if (document.hidden) end('cancel'); }; // the camera never stays on behind the app's back
    document.addEventListener('visibilitychange', away);
    close.onclick = () => end('cancel');
    void video.play().catch(() => {});
    const tick = async () => {
      if (over) return;
      const text = await read().catch(() => null);
      if (over) return;
      if (text) {
        const c = parseCreds(text);
        if (c) { navigator.vibrate?.(60); return end({ creds: c }); }
        hint.textContent = 'This QR code is not an OKX API key';
      }
      setTimeout(() => void tick(), 120); // about 6 reads a second: quick, without heating the phone
    };
    void tick();
  });
}
