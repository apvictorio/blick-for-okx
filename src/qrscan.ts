// Reading the OKX key from the QR code OKX shows when a key is made, so nobody has to copy two long codes by hand.
// The QR holds {"apiKey":"…","secretKey":"…"} (seen on okx.com, 24/11/2026); the passphrase is never in it.
// The picture is read here, on the phone: it never goes to our server.
import { bus } from './bus';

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

/** The text in the QR code of a picture, or null. The phone's own reader first, then jsQR at a few sizes. */
export async function readQr(pic: Blob): Promise<string | null> {
  const bmp = await createImageBitmap(pic);
  try {
    const BD = (window as any).BarcodeDetector;
    if (BD) {
      try { const found = await new BD({ formats: ['qr_code'] }).detect(bmp); if (found[0]?.rawValue) return found[0].rawValue; } catch { /* not supported here */ }
    }
    const { default: jsQR } = await import('jsqr');
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    // a photo of a screen: the QR is a small part of a big picture. Whole picture at a few sizes, then the middle
    // (where the camera was pointed) at full detail. Each try is at most 1600 px wide.
    const tries: [number, number][] = [[1, 1600], [1, 1000], [1, 640], [0.6, 1600], [0.35, 1600]]; // [part of the picture, max px]
    for (const [part, max] of tries) {
      const sw = bmp.width * part, sh = bmp.height * part;
      const k = Math.min(1, max / Math.max(sw, sh));
      canvas.width = Math.round(sw * k); canvas.height = Math.round(sh * k);
      ctx.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
      const px = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const r = jsQR(px.data, px.width, px.height, { inversionAttempts: 'attemptBoth' });
      if (r?.data) return r.data;
    }
    return null;
  } finally { bmp.close(); }
}
