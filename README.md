# Blick for OKX

*Blick* is German for a glance (*auf einen Blick*: at a glance).

Your OKX portfolio on Even Realities G2 smart glasses: see it at a glance, buy or sell spot by voice, confirm with one tap, get alerts while your hands are busy.

Built for the **Heads Up Hackathon** (Even Realities × TVM Ventures), track **03 · Exchanges & Stocks**.

> **Try it now:** https://blick.h0rizonlabs.xyz → **Try the demo**. A shared account already connected to OKX demo trading, no sign-up. Its email, password, OKX key, currency and limit per trade are locked, and a language change applies only to the visitor's screen; orders, alerts and auto-buys are shared. The app itself is at `/app`.

## Screens

Real screens from the app (OKX demo account), as the G2 lens and the phone show them:

| Portfolio on the lens | Voice order: preview, then one tap |
|---|---|
| ![Portfolio on the lens](docs/img/lens-portfolio.png) | ![Buy preview on the lens](docs/img/lens-buy.png) |
| **Auto-buy as an OKX trigger order** | **Chart reading (descriptive, never advice)** |
| ![Auto-buy preview on the lens](docs/img/lens-autobuy.png) | ![Chart reading on the lens](docs/img/lens-chart-reading.png) |

<p>
<img src="docs/img/phone-portfolio.png" alt="Phone: portfolio" width="260">
<img src="docs/img/phone-chart.png" alt="Phone: chart with fills, alert and auto-buy levels" width="260">
</p>

How it reads in a real moment (illustration: an AI-generated scene with the real Blick screen on the lens; the landing page has the whole day):

![Walking the dog, buying by voice](docs/img/scene-buy-by-voice.webp)

Demo video: https://www.youtube.com/watch?v=jMYGWLLB1gg

> **Demo trading only.** Every private request carries OKX's `x-simulated-trading: 1` header, hard-coded. There is no live mode.

## What it does

| On the lens | How |
|---|---|
| Portfolio: total, change today, each coin with value and PnL | `GET /api/v5/account/balance` (OKX returns spot PnL: `spotUpl`, `openAvgPx`) + live prices |
| "Buy 50 dollars of bitcoin" → preview → **tap to confirm** | Local grammar (EN/PT/ES/FR/IT/DE), market order in USD (`tgtCcy=quote_ccy`), `banAmend=true` |
| Alerts: price crosses a level (once or every time), or moves x% up/down within 15 min, 1 h or 24 h. Edit, pause, delete on the phone; coin picker = your watchlist, then every OKX coin | Alert engine on the server (`server/alerts.mjs`), fed by the OKX price WebSocket, saved to disk |
| **Auto-buy**: "buy $100 of BTC when it reaches 60,000", by voice (confirmed on the lens like an order) or on the phone with a review step | An **OKX trigger order** (`POST /api/v5/trade/order-algo`, `ordType=trigger`, market, in USDT): it waits on OKX, so it runs with this app and the glasses off, and shows in the OKX app. Trigger orders made in the OKX app show here too; the lens tells you when one filled. Checked first: balance (minus what other auto-buys set aside), minimum, your limit per trade. |
| **All coins by catalog**: Top 100 by market cap, then Layer 1, Layer 2, Meme, AI, DeFi, RWA, Gaming, DePIN, Privacy, Exchange tokens, then everything | Prices from OKX; market cap and categories from [CoinGecko](https://www.coingecko.com)'s public API (OKX's API has neither), matched by coin, not just ticker; cached on disk |
| OKX news and sentiment about the coins you hold and watch | OKX news search and coin sentiment (`/api/v5/orbit/...`), filtered by coin; without a key, OKX announcements (`GET /api/v5/support/announcements`) |
| **Voice**: hold the touchpad (or ring), speak, release. Orders, auto-buys, alerts ("tell me if bitcoin goes above 70k", "if ETH drops 5% in an hour"), list/delete alerts, watchlist, navigation, "what can I say". No coin said = the coin on screen | G2 mic (PCM 16 kHz) → backend → Whisper with a vocabulary prompt (large-v3-turbo on Cloudflare Workers AI when `CF_AI_*` is set, else in-process via transformers.js; the local model is also the fallback) → the same command grammar |
| **Languages**: English, Português, Español, 中文, Français, Italiano, Deutsch, Türkçe, Русский, Tiếng Việt, Bahasa Indonesia (Settings). Voice: its own words in en/pt/es/fr/it/de; the others are translated to English by Whisper first | One dictionary per language (`src/i18n/`), applied at two points (lens drawing, phone page), so server messages translate too. The G2 font is Latin-1: Turkish and Vietnamese are drawn without the letters it lacks, Chinese and Russian keep the lens in English |
| **Display currency**: USD, BRL, EUR, CNY, TRY, AUD, AED, PLN, from OKX itself (USDT-BRL... pairs, USDC-PLN, OKX's USD/CNY rate) | Prices, balances and charts in that currency; what you type and confirm stays in US dollars (OKX trades in USDT) |
| **Chart reading**: support/resistance zones, trend line, structure, double top/bottom, range | Plain code over OKX candles (`server/analysis.mjs`), fixed descriptive sentences, never advice |

**No AI on the money path, no agent.** Voice is speech-to-text plus a grammar (`server/grammar/`): one engine and one vocabulary file per language (`lang/pt.mjs`, `en.mjs`, `es.mjs`, `fr.mjs`, `it.mjs`, `de.mjs`; a new language is a new file). It reads numbers as people say them ("setenta mil e quinhentos", "70.5k", "zero point five"), knows every coin OKX trades by ticker and by name (Top 100 names from the catalog), repairs typical mis-hearings ("Tolkien" → token, "AKB" → OKB, "árbitro um" → Arbitrum) and never takes a command word for a coin. A level said without a direction ("when bitcoin hits 70k") is read against the current price, and "70" said for bitcoin means 70 thousand. Whisper repeats its vocabulary prompt on silence or noise; that transcript is dropped. `node tools/voice-bench.mjs <folder>` runs recordings through speech-to-text and the grammar (22 synthesized pt commands + silence/noise: 29/29). The chart reading is deterministic: the same chart gives the same reading, and its sentences only describe (where price reacted, how many times); a test checks none of them reads as advice.

Design rules: one thing on screen, a few words. Nothing vague becomes an order ("buy some bitcoin" asks "how much?"). A preview expires in 15 s and can be confirmed once. Settings has an optional limit per trade (in US dollars) that every order, trade and auto-buy is checked against.

## Architecture

```
G2 glasses ⇄ BLE ⇄ Even app (WebView: this app, src/) ⇄ HTTP + SSE ⇄ backend (server/) ⇄ OKX API v5 (demo)
```

- **`server/`** (Node 22, no dependencies besides transformers.js for local speech-to-text): accounts (email + password, `auth.mjs`), one space per account with its own OKX key, alerts, auto-buys, settings and watchlist (`space.mjs`), the OKX keys sealed with AES-256-GCM (`vault.mjs`), speech-to-text (Whisper on Cloudflare Workers AI, with an in-process Whisper as fallback and for setups without it), and one prices socket shared by every account (max 1 price/s per coin to each app).
- **`src/`** (TypeScript + Vite + Even Hub SDK): two surfaces in the same WebView.
  - **Glasses** (`main.ts`, `screens.ts`): one thing per screen, columns as separate boxes (the G2 font is proportional), only glyphs the firmware font has (`lensSafe()` drops the rest, also in the preview), works with the ring alone.
  - **Phone** (`phone.ts`): portfolio, candlestick chart with volume, your fills and alert levels ([TradingView Lightweight Charts](https://www.tradingview.com/lightweight-charts/), Apache-2.0), alerts, and a live mirror of the lens.
- Note: with a demo key, prices and candles come from OKX's **demo market**, which tracks the real one closely but is its own market; orders fill there. Where the demo market can't price a coin, `server/market.mjs` says so instead of showing $0:
  - a pair it lists but where nothing ever traded (CC, SYRUP...) is priced and charted from the real market, and can't be ordered (it would fill on demo, at a different price);
  - a fiat balance (the demo account starts with BRL) is priced as 1 / USDT-BRL;
  - a pair with a price but no trade in 24 h is shown as **frozen** (its price is stale, often far from the real one);
  - a pair with no data anywhere is left out of the lists.

## Setup

Requires Node.js 22+.

```bash
npm install
cp .env.example .env      # optional locally; see the comments inside
npm run server            # backend on 127.0.0.1:8796
npm run dev               # app on 127.0.0.1:5174 (proxies /api to the backend)
```

Open http://127.0.0.1:5174 in a browser, or in the Even Hub simulator:

```bash
npm install -g @evenrealities/evenhub-simulator
evenhub-simulator http://127.0.0.1:5174
```

**Accounts.** The first screen signs in or creates an account (email + password). "Forgot password?" emails a 6-digit code (with `RESEND_API_KEY` + `MAIL_FROM`; without them, in development, the code is printed in the server log).

**Connecting OKX.** A new account sees a step-by-step guide on the phone (and "Connect your OKX account" on the lens) until it has an OKX **demo trading** key: okx.com → Trade → Demo trading → profile → Demo Trading API → Create, with **Read + Trade, never Withdraw**. Paste it in Settings > Account > Connect OKX, or scan the QR code OKX shows with the new key. The server checks the key with OKX and refuses live-trading keys and keys that can withdraw. Without a key, nothing can be ordered.

**Publishing.** The app (`src/`, built into an `.ehpk`) runs in the Even app; the backend runs on a server of its own:
1. Backend on a host with HTTPS in front (e.g. Caddy). Set `APP_SECRET` (seals the OKX keys), `HOST=127.0.0.1`, `PORT`, `RESEND_API_KEY`, `MAIL_FROM`. Voice: `CF_AI_ACCOUNT` + `CF_AI_TOKEN` (a Cloudflare token with Workers AI only) gives ~2 s per command on any server; the local model still loads at startup as the fallback, so keep RAM for it (whisper-small ~2 GB, `STT_MODEL=onnx-community/whisper-base` ~300 MB). Optional `DEMO_EMAIL`: an existing account with a demo key that "Try the demo" opens without a password.
2. `npm install -g @evenrealities/evenhub-cli`, then `VITE_API_BASE=https://your-backend npm run build`, put that URL in `app.json` → `permissions.network.whitelist`, then `evenhub pack app.json dist -o okx-g2.ehpk`.

**On a real G2 during development:** `HOST=<your LAN or Tailscale IP> npm run dev`, whitelist that URL in `app.json`, and open it from the Even app (developer mode); `evenhub qr` makes the QR code.

**Controls:** tap = go in / confirm · double tap = back one level / cancel · scroll = list selection or chart timeframe · **hold = talk**. In the browser: Enter, Esc, ↑, ↓, or the on-page buttons.

**Voice model:** with `CF_AI_ACCOUNT` + `CF_AI_TOKEN`, speech goes to Whisper large-v3-turbo on Cloudflare Workers AI (8 s timeout, then the local model). The local model: the first start downloads Whisper small (~250 MB) to `~/.cache/okx-g2/models`. Options in `.env`: `STT_MODEL` (e.g. `onnx-community/whisper-base`, faster, less accurate), `STT_LANG` (used only by the tools, e.g. `voice-bench`; the app uses each account's voice language). Measured on a laptop CPU: ~2 s per short command with small, ~1 s with base.

## Tests

```bash
npm test          # voice grammar (pt/en/es), request signing, order preview/confirm rules, alerts, announcement filter
npm run typecheck
```

## Security

- Each account's OKX key is sealed on the backend (AES-256-GCM, master secret outside the data folder). It never reaches the app, the glasses or the log. Keys that can withdraw, or live-trading keys, are refused.
- Passwords: scrypt; sessions: random bearer tokens, only their hash stored, 30 days; 5 wrong tries per email then a doubling wait; sign-in and forgot-password say when an email has no account (a deliberate choice for usability), with the same per-email and per-address limits.
- Demo environment only, enforced in code (`server/okx.mjs`).
- Hosting: the public instance (blick.h0rizonlabs.xyz) runs on a cloud VM behind a Cloudflare Tunnel (no open port). Voice audio goes to Cloudflare Workers AI for speech-to-text only; it is not stored by Blick.
- Orders need a preview the user saw + a tap, within 15 s, once. `clOrdId` makes a duplicate confirm a no-op at OKX too.
- No financial advice: the app never suggests what to buy.

## Prior work (before Nov 23, 2026)

The rules ask what existed before the build week. We started on Nov 18, the day registration opened, so most of the core predates Nov 23. Commit dates are kept as they were.

**Before Nov 23 (Nov 18 to 21):**
- Research and a public-data simulation of the OKX API.
- The core app: OKX demo backend, voice grammar (pt/en/es) with Whisper speech-to-text, lens screens and ring navigation, phone dashboard with charts, alerts, auto-buy as OKX trigger orders, the coin catalog, accounts with sealed keys, 11 interface languages and 8 display currencies, OKX news, trade history, and Telegram alert code.
- The lens screen layer is adapted from the author's earlier personal G2 project (queue + timeout around the Even bridge, empty full-screen box for gestures).

**During the build week (Nov 23 to 29):**
- Step-by-step guide to connect OKX, with a QR reader for the new API key (live camera, then photo).
- Every text in all 11 languages, light/dark mode, language flag on the sign-in pages.
- The Blick for OKX name, the new public address blick.h0rizonlabs.xyz (a first public backend went up on Nov 19), the Even Hub package and the CoinGecko credit.
- The landing page at `/` (the app moved to `/app`), the shared "Try the demo" account, speech-to-text on Cloudflare Workers AI and the move to an always-on cloud VM (Nov 28 to 29).
- Prices and charts for coins the demo market can't price, and "frozen" flags for stale demo prices.
- A pre-submission audit of the server, the app and the voice grammar.

## License

MIT
