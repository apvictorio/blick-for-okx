// Each account's OKX key, sealed on disk with AES-256-GCM. The master secret is APP_SECRET (.env, or the server's
// environment), never in the data folder; without it (development) one is made in the data folder and the log says so.
// Keys never leave the server: not to the app, not to the log.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export class Vault {
  constructor({ secret = process.env.APP_SECRET, dir, log = () => {} }) {
    if (!secret) {
      const file = path.join(dir, 'secret.key');
      try { secret = fs.readFileSync(file, 'utf8').trim(); } catch {
        secret = crypto.randomBytes(32).toString('base64');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, secret, { mode: 0o600 });
      }
      log('APP_SECRET not set: OKX keys are sealed with', file, '(fine for development; set APP_SECRET on a server)');
    }
    this.key = crypto.createHash('sha256').update(String(secret)).digest();
  }

  seal(obj) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
    return { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
  }

  open(sealed) {
    const d = crypto.createDecipheriv('aes-256-gcm', this.key, Buffer.from(sealed.iv, 'base64'));
    d.setAuthTag(Buffer.from(sealed.tag, 'base64'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(sealed.data, 'base64')), d.final()]).toString('utf8'));
  }

  /** The OKX key of an account, from <dir>/okx.json, or null. */
  read(dir) {
    try { return this.open(JSON.parse(fs.readFileSync(path.join(dir, 'okx.json'), 'utf8'))); } catch { return null; }
  }

  write(dir, creds) {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'okx.json');
    fs.writeFileSync(file + '.tmp', JSON.stringify(this.seal(creds)), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  }

  remove(dir) { fs.rmSync(path.join(dir, 'okx.json'), { force: true }); }
}
