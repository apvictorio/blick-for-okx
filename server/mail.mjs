// Email, for one thing only: the forgot-password code (and the note that the password changed).
// Sent with Resend (https://resend.com, one HTTPS call, no dependency): RESEND_API_KEY and MAIL_FROM in .env, where
// MAIL_FROM is an address on a domain verified in Resend ("OKX on G2 <no-reply@yourdomain>").
// Without a key (development) nothing is sent: the message goes to the server log instead, and says so.

const TEXT = {
  en: {
    codeSubject: (c) => `${c} is your OKX on G2 code`,
    code: (c) => `Your code to set a new password in OKX on G2:\n\n${c}\n\nIt works for 15 minutes. If you didn't ask for it, ignore this email: your password stays as it is.`,
    changedSubject: 'Your OKX on G2 password was changed',
    changed: "The password of OKX on G2 was changed just now, and every phone that was signed in was signed out.\n\nIf it wasn't you, ask for a new code on the sign-in page and set a password only you know.",
  },
  pt: {
    codeSubject: (c) => `${c} é seu código do OKX on G2`,
    code: (c) => `Seu código para criar uma senha nova no OKX on G2:\n\n${c}\n\nEle vale por 15 minutos. Se não foi você que pediu, ignore este e-mail: sua senha continua a mesma.`,
    changedSubject: 'A senha do OKX on G2 foi trocada',
    changed: 'A senha do OKX on G2 acabou de ser trocada, e todos os celulares conectados foram desconectados.\n\nSe não foi você, peça um código novo na tela de entrada e crie uma senha que só você saiba.',
  },
  es: {
    codeSubject: (c) => `${c} es tu código de OKX on G2`,
    code: (c) => `Tu código para crear una contraseña nueva en OKX on G2:\n\n${c}\n\nVale por 15 minutos. Si no lo pediste, ignora este correo: tu contraseña sigue igual.`,
    changedSubject: 'Se cambió la contraseña de OKX on G2',
    changed: 'La contraseña de OKX on G2 se acaba de cambiar y se cerró la sesión en todos los teléfonos.\n\nSi no fuiste tú, pide un código nuevo en la pantalla de inicio y crea una contraseña que solo tú sepas.',
  },
};
const t = (lang) => TEXT[lang] ?? TEXT.en;

export class Mail {
  constructor({ key = process.env.RESEND_API_KEY, from = process.env.MAIL_FROM, log = console.log, fetchFn = fetch } = {}) {
    Object.assign(this, { key, from, log, fetchFn });
  }

  get live() { return Boolean(this.key && this.from); }

  async #send(to, subject, text) {
    if (!this.live) {
      this.log(`[mail not configured: RESEND_API_KEY / MAIL_FROM] to ${to} · ${subject}\n${text}`);
      return;
    }
    const r = await this.fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: this.from, to: [to], subject, text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      this.log('mail failed', r.status, j.message ?? '');
      throw new Error("Couldn't send the email. Try again in a minute");
    }
  }

  code(to, code, lang) { return this.#send(to, t(lang).codeSubject(code), t(lang).code(code)); }
  changed(to, lang) { return this.#send(to, t(lang).changedSubject, t(lang).changed); }
}
