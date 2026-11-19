// Alerts on Telegram: the app can't show anything on the glasses while it is closed (Even Hub rule), but the glasses
// mirror the phone's notifications. So each alert and each auto-buy result also goes out as a message from the app's
// Telegram bot; the phone notifies, the glasses show it.
//
// - One bot for the server (TELEGRAM_BOT_TOKEN from @BotFather). Long polling: outbound calls only, no open port.
// - Linking: the app asks for a one-use code (10 min) and opens t.me/<bot>?start=<code>; tapping Start sends
//   "/start <code>" to the bot, which ties that chat to the account. /stop (or Disconnect in the app) unties it.
// - Only the chat id is stored (DATA_DIR/telegram.json). Messages carry alert text only: no keys, no balances.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const API = 'https://api.telegram.org';
const CODE_MS = 10 * 60_000;

export class Telegram {
  constructor({ token = process.env.TELEGRAM_BOT_TOKEN, dir, log = () => {}, fetchFn = fetch }) {
    Object.assign(this, { token, log, fetchFn });
    this.file = path.join(dir, 'telegram.json');
    this.data = (() => { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { return {}; } })();
    this.data.links ??= {}; // uid -> chat id
    this.codes = new Map(); // code -> { uid, exp }
    this.username = null;
    this.offset = 0;
  }

  get on() { return Boolean(this.token && this.username); }

  #save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data), { mode: 0o600 });
    fs.renameSync(this.file + '.tmp', this.file);
  }

  async #call(method, body, timeoutMs = 15_000) {
    const r = await this.fetchFn(`${API}/bot${this.token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(timeoutMs),
    });
    const j = await r.json();
    if (!j.ok) throw new Error(`Telegram ${method}: ${j.description ?? r.status}`);
    return j.result;
  }

  /** Finds the bot's name and starts listening for /start and /stop. Without a token: off, silently. */
  async start() {
    if (!this.token) return;
    try { this.username = (await this.#call('getMe')).username; }
    catch (e) { this.log('telegram off:', e.message); return; }
    this.log(`telegram bot @${this.username} on (${Object.keys(this.data.links).length} linked)`);
    void this.#loop();
  }

  async #loop() {
    while (!this.stopped) {
      try {
        const updates = await this.#call('getUpdates', { offset: this.offset, timeout: 50, allowed_updates: ['message'] }, 60_000);
        for (const u of updates) { this.offset = u.update_id + 1; await this.handle(u.message).catch((e) => this.log('telegram', e.message)); }
      } catch (e) {
        if (!this.stopped) { this.log('telegram poll:', e.message); await new Promise((r) => setTimeout(r, 5_000)); }
      }
    }
  }

  stop() { this.stopped = true; }

  /** One message to the bot: "/start <code>" links, "/stop" unlinks, anything else gets the how-to. */
  async handle(msg) {
    if (!msg?.chat || msg.chat.type !== 'private') return;
    const chat = msg.chat.id;
    const text = String(msg.text ?? '').trim();
    const start = text.match(/^\/start(?:\s+([A-Za-z0-9_-]{6,64}))?$/);
    if (start?.[1]) {
      const c = this.codes.get(start[1]);
      this.codes.delete(start[1]);
      if (!c || c.exp < Date.now()) return this.say(chat, 'This link expired. Open the app again: Settings > Account > Connect Telegram.');
      for (const [uid, id] of Object.entries(this.data.links)) if (id === chat && uid !== c.uid) delete this.data.links[uid]; // one account per chat
      this.data.links[c.uid] = chat;
      this.#save();
      this.log(`[${c.uid.slice(0, 6)}] telegram linked`);
      return this.say(chat, 'Connected. Your OKX on G2 alerts and auto-buys will arrive here. Send /stop to turn them off.');
    }
    if (/^\/stop\b/.test(text)) {
      const was = Object.entries(this.data.links).filter(([, id]) => id === chat);
      for (const [uid] of was) delete this.data.links[uid];
      if (was.length) this.#save();
      return this.say(chat, was.length ? 'Alerts turned off here.' : 'Nothing was connected here.');
    }
    return this.say(chat, 'To get your alerts here, open OKX on G2: Settings > Account > Connect Telegram.');
  }

  say(chat, text) { return this.#call('sendMessage', { chat_id: chat, text, disable_web_page_preview: true }); }

  /** A one-use link for the app to open. */
  link(uid) {
    if (!this.on) throw new Error('Telegram alerts are not set up on this server');
    const now = Date.now();
    for (const [k, v] of this.codes) if (v.exp < now || v.uid === uid) this.codes.delete(k);
    const code = crypto.randomBytes(12).toString('base64url');
    this.codes.set(code, { uid, exp: now + CODE_MS });
    return `https://t.me/${this.username}?start=${code}`;
  }

  linked(uid) { return Boolean(this.data.links[uid]); }

  unlink(uid) {
    const chat = this.data.links[uid];
    if (!chat) return false;
    delete this.data.links[uid];
    this.#save();
    void this.say(chat, 'Alerts turned off from the app.').catch(() => {});
    return true;
  }

  /** An alert for this account, if it linked a chat. Never throws (an alert must not fail because Telegram did). */
  async notify(uid, text) {
    const chat = this.data.links[uid];
    if (!chat || !this.on) return;
    await this.say(chat, text).catch((e) => this.log(`[${uid.slice(0, 6)}] telegram send:`, e.message));
  }
}
