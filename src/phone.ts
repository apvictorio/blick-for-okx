// Phone surface: a small trading dashboard (Portfolio, Chart, Markets, Auto-buy, Alerts, Glasses).
// Charts use TradingView Lightweight Charts (Apache-2.0); the attribution logo stays on, as its license asks.
import { cash, cashUsd, priceDigits, fxRate, fxCode, fmt, fmtSig, locale, LANGS, LANG_NAMES } from './i18n';
import {
  CandlestickSeries, HistogramSeries, LineSeries, LineStyle, createChart, createSeriesMarkers,
  type IChartApi, type IPriceLine, type ISeriesApi, type ISeriesMarkersPluginApi, type Time, type UTCTimestamp,
} from 'lightweight-charts';
import { api, bus, quiet, loadQuiet, noteQuiet, chg24, type Portfolio, type Row } from './bus';
import { signOut, mountAccount } from './auth';
import { mountSetup } from './setup';
import { initTopbar } from './topbar';
import { url } from './config';

type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
type Fill = { time: number; side: 'buy' | 'sell'; px: number; qty: number };
/** One rule on the server (server/alerts.mjs): a price alert, a move alert or an auto-buy. */
type Rule = {
  id: string; kind: 'price' | 'move' | 'buy'; coin: string; direction: string; active: boolean;
  price?: number; repeat?: boolean; pct?: number; window?: '15m' | '1h' | '24h'; usd?: number;
  firedAt?: number; status?: 'waiting' | 'running' | 'done' | 'failed'; result?: { usd: number; qty: number; avgPx: number }; error?: string;
};
type Tab = 'setup' | 'portfolio' | 'chart' | 'trade' | 'markets' | 'auto' | 'alerts' | 'news' | 'settings';

const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const h = (tag: string, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === 'class' ? (el.className = v) : el.setAttribute(k, v);
  el.append(...kids);
  return el;
};

/** The coin's icon (OKX's own, served by our backend); the ticker in a circle when OKX has none. */
function coinIcon(ccy: string, size = 32): HTMLElement {
  const box = h('span', { class: 'cav', style: `width:${size}px;height:${size}px` }, ccy.slice(0, 3));
  const img = new Image(size, size);
  img.alt = ''; img.decoding = 'async'; // not lazy: a lazy image outside the page never loads
  img.onload = () => box.replaceChildren(img);
  img.src = url(`/api/icon/${encodeURIComponent(ccy)}`);
  return box;
}
// numbers and dollars the way the interface language writes them (i18n.ts)
const money = (n: number, d = 2) => cash(n, d);          // display currency
const moneyUsd = (n: number, d = 2) => cashUsd(n, d);    // what you type and confirm
// tiny prices (PEPE ~0.0000037) keep 3 significant digits
const px = (n: number) => cash(n, priceDigits(n * fxRate()));
const pxUsd = (n: number) => cashUsd(n, priceDigits(n));
const pct = (r: number) => `${r >= 0 ? '+' : '−'}${fmt(Math.abs(r) * 100, 2)}%`;
const tone = (r: number) => (Math.abs(r) < 0.00005 ? 'flat' : r > 0 ? 'up' : 'down');
const qty = (n: number) => fmtSig(n, 5);

let portfolio: Portfolio | null = null;
const live = new Map<string, { last: number; open24h: number }>();
let tab: Tab = 'portfolio';
let chartCoin = 'BTC';
let bar: '15m' | '1H' | '4H' | '1D' | '1W' = '1H';
let bars: Candle[] = [];            // what the chart holds, oldest first; grows to the left as you zoom out
let fillsCache: Fill[] = [];
let loadingOlder = false, noOlder = false;
let readingOn = false;
let readingLines: IPriceLine[] = [];
let trendSeries: ISeriesApi<'Line'> | null = null;
type Reading = { lines: string[]; zones: { lo: number; hi: number; name: string; touches: number; kind: string }[]; trend: { from: { time: number; price: number }; to: { time: number; price: number } } | null };
let chart: IChartApi | null = null;
let candles: ISeriesApi<'Candlestick'> | null = null;
let volume: ISeriesApi<'Histogram'> | null = null;
let markers: ISeriesMarkersPluginApi<Time> | null = null;
let lastCandle: Candle | null = null;
let priceLines: IPriceLine[] = [];
let sheetTimer: ReturnType<typeof setInterval> | undefined;

const valueOf = (r: Row) => { const l = live.get(`${r.ccy}-USDT`); return l ? r.qty * l.last : r.usd; };
const chgOf = (r: Row) => { const l = live.get(`${r.ccy}-USDT`); return l ? chg24(l) : r.chg24h; };

// ---------- shell

/** A quantity rounded DOWN to 6 significant digits: what you hold is never shown (or offered) as more than it is. */
const qtyDown = (n: number) => { if (!(n > 0)) return 0; const p = 10 ** (5 - Math.floor(Math.log10(n))); return Math.floor(n * p) / p; };

/** A swipe row fades on each side that has more items hidden behind it. */
function edgeFade(row: HTMLElement) {
  row.classList.toggle('fade-l', row.scrollLeft > 4);
  row.classList.toggle('fade-r', row.scrollLeft + row.clientWidth < row.scrollWidth - 4);
}

/**
 * No OKX key yet: the account sees only the setup guide and Settings, nothing to look at or try until it connects one.
 * Known from the first portfolio (its mode); until then the page shows no tab at all, so nothing flashes.
 */
let setupMode: boolean | null = null;
function applyMode(mode: Portfolio['mode']) {
  const on = mode === 'rehearsal';
  const first = setupMode === null;
  if (setupMode === on && !first) return;
  setupMode = on;
  document.body.classList.toggle('setup-mode', on);
  document.body.classList.remove('booting');
  if (on && first) mountSetup($('#setup'));
  if (on) setTab(tab === 'settings' ? 'settings' : 'setup');
  else if (tab === 'setup') setTab('portfolio');
}

function setTab(t: Tab) {
  if (setupMode && t !== 'setup' && t !== 'settings') t = 'setup';
  // the amount keypad belongs to the screen it was opened on: leaving it closes it (here and on the lens)
  if (padState) bus.actions?.closeAmount();
  tab = t;
  // Alerts and Auto-buy are one tab in the bar with two segments inside
  // two tabs live under one bar button each: Alerts | Auto-buy, and Markets | Chart
  const nav = t === 'auto' ? 'alerts' : t === 'chart' ? 'markets' : t;
  document.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.tab === (b.closest('.tabs2') ? t : nav))));
  document.querySelectorAll<HTMLElement>('[data-view]').forEach((v) => (v.hidden = v.dataset.view !== t));
  if (t === 'chart') void loadChart();
  // the coin list also brings current prices, which the hints and the "waiting" rows show
  if (t === 'alerts') { void renderAlerts(); void fillCoinSelect($('#alert-form [name=coin]')).then(() => { alertHint(); void renderAlerts(); }); }
  if (t === 'auto') { void renderAuto(); void fillCoinSelect($('#auto-form [name=coin]')).then(() => { autoHint(); void renderAuto(); }); }
  if (t === 'markets') void renderMarkets();
  if (t === 'trade') { void renderTrade(); void renderHistory(); }
  if (t === 'settings') renderSettings();
  if (t === 'news') void renderNews();
  window.scrollTo({ top: 0 });
}

function toast(text: string) {
  const el = h('div', { class: 'toast', role: 'status' }, text);
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 6000);
}

// ---------- portfolio

function renderPortfolio() {
  $('#total-label').textContent = `Total balance (${fxCode()})`; // the display currency (Settings)
  if (!portfolio) return;
  let total = 0, open = 0, upl = 0;
  for (const r of portfolio.rows) { const v = valueOf(r); total += v; open += v / (1 + chgOf(r)); upl += r.upl; }
  const chg = open ? total / open - 1 : 0;
  $('#total').textContent = money(total);
  const chip = $('#total-chg');
  chip.textContent = `${pct(chg)} 24h`; chip.className = `chip ${tone(chg)}`;
  $('#upl').textContent = `${upl >= 0 ? '+' : '−'}${money(Math.abs(upl))}`;
  $('#upl').className = `num ${tone(upl)}`;

  // allocation bar
  const alloc = $('#alloc');
  alloc.replaceChildren(...portfolio.rows.map((r, i) => {
    const seg = h('span', { title: `${r.ccy} ${fmt((valueOf(r) / total) * 100, 1)}%` });
    seg.style.flexGrow = String(valueOf(r));
    seg.style.background = `var(--c${i % 5})`;
    return seg;
  }));
  $('#alloc-legend').replaceChildren(...portfolio.rows.map((r, i) =>
    h('span', {}, h('i', { style: `background:var(--c${i % 5})` }), `${r.ccy} ${fmt((valueOf(r) / total) * 100, 0)}%`)));

  const tbody = $('#holdings');
  tbody.replaceChildren(...portfolio.rows.map((r) => {
    const tr = h('tr', { tabindex: '0', 'data-coin': r.ccy },
      h('td', {}, h('div', { class: 'coin' }, coinIcon(r.ccy), h('div', {}, h('b', {}, r.ccy), h('small', { class: 'mut num' }, `${qty(r.qty)}`)))),
      h('td', { class: 'num r' }, money(valueOf(r))),
      h('td', { class: `num r ${r.ccy === 'USDT' ? 'mut' : tone(chgOf(r))}` }, r.ccy === 'USDT' ? '—' : pct(chgOf(r))),
      h('td', { class: `num r hide-sm ${r.ccy === 'USDT' ? 'mut' : tone(r.upl)}` }, r.ccy === 'USDT' ? '—' : `${r.upl >= 0 ? '+' : '−'}${money(Math.abs(r.upl))}`),
    );
    const open = () => { if (r.ccy !== 'USDT') { chartCoin = r.ccy; bus.actions?.focusCoin(r.ccy); setTab('chart'); } };
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    return tr;
  }));
  $('#mode').textContent = portfolio.mode === 'demo' ? 'OKX demo account' : 'Rehearsal · sample portfolio';
  $('#mode').className = `pill ${portfolio.mode}`;
}

// ---------- chart

/** The chart takes its colours when it is made: a new screen mode gives them again and redraws what is on it. */
function recolorChart() {
  if (!chart || !candles) return;
  chart.applyOptions({
    layout: { textColor: css('--mut') },
    grid: { vertLines: { color: css('--grid') }, horzLines: { color: css('--grid') } },
    crosshair: { horzLine: { labelBackgroundColor: css('--container') }, vertLine: { labelBackgroundColor: css('--container') } },
  });
  candles.applyOptions({ upColor: css('--up'), downColor: css('--down'), wickUpColor: css('--up'), wickDownColor: css('--down') });
  trendSeries?.applyOptions({ color: css('--ink2') });
  if (tab === 'chart') void loadChart();
}

function ensureChart() {
  if (chart) return;
  const el = $('#chart');
  chart = createChart(el, {
    autoSize: true,
    layout: { background: { color: 'transparent' }, textColor: css('--mut'), fontFamily: 'Inter, system-ui, sans-serif', fontSize: 11, attributionLogo: true },
    grid: { vertLines: { color: css('--grid') }, horzLines: { color: css('--grid') } },
    rightPriceScale: { borderVisible: false },
    timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 10 },
    crosshair: { horzLine: { labelBackgroundColor: css('--container') }, vertLine: { labelBackgroundColor: css('--container') } },
  });
  candles = chart.addSeries(CandlestickSeries, {
    upColor: css('--up'), downColor: css('--down'), borderVisible: false,
    wickUpColor: css('--up'), wickDownColor: css('--down'),
  });
  volume = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: '', lastValueVisible: false, priceLineVisible: false });
  volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  candles.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.22 } });
  markers = createSeriesMarkers(candles, []);
  // TradingView-like: reaching the left edge (scroll or zoom out) loads older candles instead of showing nothing
  chart.timeScale().subscribeVisibleLogicalRangeChange((r) => {
    if (!r) return;
    if (r.from < 15) void loadOlder();
    // the last candle can move left (room on the right, like TradingView), but only up to a fifth of the view:
    // more than that is a half-empty chart (what zooming out used to do)
    const maxTo = bars.length - 1 + Math.max(6, (r.to - r.from) * 0.2);
    if (r.to > maxTo + 0.5) chart?.timeScale().setVisibleLogicalRange({ from: r.from - (r.to - maxTo), to: maxTo });
  });
}

/** Puts `bars` and the fills into the series. */
function paint() {
  if (!candles || !volume) return;
  const up = css('--up-a'), down = css('--down-a');
  // OKX's demo market reports odd volume on the forming candle; cap spikes so the history stays readable
  const vols = bars.map((c) => c.volume).sort((a, b) => a - b);
  const cap = (vols[Math.floor(vols.length / 2)] ?? 0) * 6 || Infinity;
  candles.setData(bars.map((c) => ({ time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close })));
  volume.setData(bars.map((c) => ({ time: c.time as UTCTimestamp, value: Math.min(c.volume, cap), color: c.close >= c.open ? up : down })));
  lastCandle = bars.at(-1) ?? null;
  // your executions, snapped to the candle they fell in
  const step = bars.length > 1 ? bars[1].time - bars[0].time : 3600;
  markers?.setMarkers(fillsCache
    .filter((f) => bars.length && f.time >= bars[0].time)
    .map((f) => ({
      time: (Math.floor(f.time / step) * step) as UTCTimestamp,
      position: f.side === 'buy' ? 'belowBar' : 'aboveBar',
      shape: f.side === 'buy' ? 'arrowUp' : 'arrowDown',
      color: f.side === 'buy' ? css('--up') : css('--down'),
      text: (f.side === 'buy' ? 'Buy $' : 'Sell $') + Math.round(f.qty * f.px),
    } as const))
    .sort((a, b) => (a.time as number) - (b.time as number)));
}

/** Older candles from OKX's history endpoint, prepended without moving what you are looking at. */
async function loadOlder() {
  if (loadingOlder || noOlder || !bars.length || !chart) return;
  loadingOlder = true;
  const key = `${chartCoin}:${bar}`;
  try {
    const older = await api<Candle[]>(`/api/candles?coin=${chartCoin}&bar=${bar}&limit=100&until=${bars[0].time * 1000}`).catch(() => []);
    if (key !== `${chartCoin}:${bar}`) return;
    const fresh = older.filter((c) => c.time < bars[0].time);
    if (!fresh.length) { noOlder = true; return; }
    const range = chart.timeScale().getVisibleLogicalRange();
    bars = [...fresh, ...bars];
    paint();
    if (range) chart.timeScale().setVisibleLogicalRange({ from: range.from + fresh.length, to: range.to + fresh.length });
    if (bars.length >= MAX_BARS) noOlder = true;
  } finally { loadingOlder = false; }
  // still empty on the left (a big zoom out)? keep filling, one page at a time
  const r = chart.timeScale().getVisibleLogicalRange();
  if (r && r.from < 15 && !noOlder) void loadOlder();
}
const MAX_BARS = 2000;

let chartSeq = 0, chartCoinShown = '';
async function loadChart() {
  void loadQuiet().then(() => renderChartHeader());
  ensureChart();
  renderCoinPicker();
  const coin = chartCoin, tf = bar, seq = ++chartSeq;
  if (lastCandle && chartCoinShown !== coin) lastCandle = null; // ticks of the new coin must not land on the old candle
  const [rows, fills, alerts] = await Promise.all([
    api<Candle[]>(`/api/candles?coin=${coin}&bar=${bar}&limit=300`).catch(() => []),
    api<Fill[]>(`/api/fills?coin=${coin}`).catch(() => []),
    Promise.all([api<Rule[]>('/api/alerts').catch(() => [] as Rule[]), triggers().then((r) => r.items).catch(() => [] as Trigger[])])
      .then(([al, tr]) => [...al.filter((a) => a.kind !== 'buy'), ...tr.filter((t) => t.status === 'waiting').map((t) => ({ kind: 'buy', active: true, coin: t.coin, price: t.price, usd: t.usd, direction: t.side } as Rule))]),
  ]);
  if (seq !== chartSeq || coin !== chartCoin || tf !== bar || !candles || !volume) return;
  chartCoinShown = coin;
  const ref = rows.at(-1)?.close ?? 1;
  const precision = ref >= 1000 ? 1 : ref >= 1 ? 2 : 6;
  candles.applyOptions({ priceFormat: { type: 'price', precision, minMove: 1 / 10 ** precision } });
  // axis like "64,000" rather than "64000.0"
  // candles are in USDT; the axis, the last-price tag and the crosshair read in the display currency
  chart?.applyOptions({ localization: { locale: locale(), priceFormatter: (p: number) => { const v = p * fxRate(); return fmt(v, 0, v >= 10_000 ? 0 : priceDigits(v)); } } });
  bars = rows; fillsCache = fills; noOlder = false;
  paint();

  // average cost and alert levels as horizontal lines
  for (const l of priceLines) candles.removePriceLine(l);
  priceLines = [];
  const pos = portfolio?.rows.find((r) => r.ccy === coin);
  if (pos && pos.qty > 0 && lastCandle) {
    const avg = lastCandle.close - pos.upl / pos.qty;
    if (avg > 0 && Number.isFinite(avg)) priceLines.push(candles.createPriceLine({ price: avg, color: css('--ink'), lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: 'avg cost' }));
  }
  for (const a of alerts.filter((x) => x.active && x.price && x.coin === coin)) {
    const buy = a.kind === 'buy';
    priceLines.push(candles.createPriceLine({ price: a.price!, color: css(buy ? '--lime' : '--warn'), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: buy ? `auto-buy $${a.usd}` : `alert ${a.direction}` }));
  }
  chart?.timeScale().setVisibleLogicalRange({ from: Math.max(0, bars.length - 120), to: bars.length + 10 }); // a little room on the right
  void applyReading();
  renderChartHeader();
  renderPosition();
}

/** Chart reading (same engine as the glasses): zones as dashed levels, trend line, plain sentences. */
let readingSeq = 0;
async function applyReading() {
  if (!candles || !chart) return;
  const seq = ++readingSeq; // a toggle or a new chart while this one loads: only the newest draws its levels
  for (const l of readingLines) candles.removePriceLine(l);
  readingLines = [];
  trendSeries?.setData([]);
  $('#reading-card').hidden = !readingOn;
  $('#reading-toggle').setAttribute('aria-pressed', String(readingOn));
  if (!readingOn) return;
  const key = `${chartCoin}:${bar}`;
  const r = await api<Reading>(`/api/analysis?coin=${chartCoin}&bar=${bar}`).catch(() => null);
  if (!r || seq !== readingSeq || key !== `${chartCoin}:${bar}` || !readingOn) return;
  for (const z of r.zones) {
    const color = z.kind === 'support' ? css('--up') : z.kind === 'resistance' ? css('--down') : css('--mut');
    readingLines.push(candles.createPriceLine({ price: z.hi, color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: `${z.name} ×${z.touches}` }));
    readingLines.push(candles.createPriceLine({ price: z.lo, color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: '' }));
  }
  if (r.trend && bars.length) {
    trendSeries ??= chart.addSeries(LineSeries, { color: css('--ink2'), lineWidth: 2, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
    const { from, to } = r.trend;
    const at = (t: number) => from.price + ((to.price - from.price) * (t - from.time)) / (to.time - from.time || 1);
    const end = bars.at(-1)!.time;
    trendSeries.setData([{ time: from.time as UTCTimestamp, value: from.price }, { time: end as UTCTimestamp, value: at(end) }]);
  }
  $('#reading-lines').replaceChildren(...r.lines.map((l) => h('li', {}, l)));
}

const NO_CHART = new Set(['USDT', 'USDC', 'BRL', 'EUR', 'USD', 'TRY', 'AUD', 'AED', 'PLN', 'GBP', 'JPY', 'CNY']);
function renderCoinPicker() {
  // cash has no chart: stablecoins and fiat balances (the OKX demo account starts with BRL)
  const coins = [...new Set([...(portfolio?.rows.map((r) => r.ccy) ?? []), ...watchSet])].filter((c) => !NO_CHART.has(c));
  $('#coin-picker').replaceChildren(...coins.map((c) => {
    const b = h('button', { class: 'seg', 'aria-pressed': String(c === chartCoin) }, c);
    b.addEventListener('click', () => { chartCoin = c; bus.actions?.focusCoin(c); void loadChart(); });
    return b;
  }));
  const row = $('#coin-picker');
  const fade = () => edgeFade(row);
  row.onscroll = fade;
  const on = row.querySelector<HTMLElement>('[aria-pressed="true"]');
  if (on) row.scrollTo({ left: Math.max(0, on.offsetLeft - row.offsetLeft - 24), behavior: 'smooth' });
  requestAnimationFrame(fade);
  document.querySelectorAll<HTMLElement>('[data-bar]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.bar === bar)));
}

function renderChartHeader() {
  const l = live.get(`${chartCoin}-USDT`);
  const last = l?.last ?? lastCandle?.close;
  if ($('#chart-coin').dataset.coin !== chartCoin) {
    $('#chart-coin').dataset.coin = chartCoin;
    $('#chart-coin').replaceChildren(coinIcon(chartCoin, 26), ` ${chartCoin} / USDT`);
  }
  $('#chart-price').textContent = last ? px(last) : '…';
  const chip = $('#chart-chg');
  const frozen = quiet.has(chartCoin);
  $('#chart-quiet').hidden = !frozen;
  if (frozen) { chip.textContent = 'frozen'; chip.className = 'chip warn'; }
  else if (l) { const c = chg24(l); chip.textContent = `${pct(c)} 24h`; chip.className = `chip ${tone(c)}`; }
  else if (chip.textContent === 'frozen') { chip.textContent = ''; chip.className = 'chip'; }
}

function renderPosition() {
  const r = portfolio?.rows.find((x) => x.ccy === chartCoin);
  $('#position').replaceChildren(r && r.qty > 0
    ? h('div', { class: 'kv' },
      h('div', {}, h('small', { class: 'mut' }, 'You hold'), h('b', { class: 'num' }, `${qty(r.qty)} ${r.ccy}`)),
      h('div', {}, h('small', { class: 'mut' }, 'Value'), h('b', { class: 'num' }, money(valueOf(r)))),
      h('div', {}, h('small', { class: 'mut' }, 'P&L'), h('b', { class: `num ${tone(r.upl)}` }, `${r.upl >= 0 ? '+' : '−'}${money(Math.abs(r.upl))} (${pct(r.uplRatio)})`)))
    : h('p', { class: 'mut' }, `You don't hold ${chartCoin} yet.`));
  const held = Boolean(r && r.qty > 0);
  // same amount screen as the glasses: the keypad opens here, the value shows on the lens
  const buy = h('button', { class: 'btn buy' }, `Buy ${chartCoin}`);
  buy.addEventListener('click', () => bus.actions?.amountFor('buy', chartCoin));
  const sell = h('button', { class: 'btn sell' }, `Sell ${chartCoin}`);
  sell.addEventListener('click', () => bus.actions?.amountFor('sell', chartCoin));
  $('#actions').replaceChildren(buy, ...(held ? [sell] : []));
}

function liveCandle(last: number) {
  if (chartCoinShown !== chartCoin) return;
  if (!lastCandle || !candles) return;
  lastCandle = { ...lastCandle, close: last, high: Math.max(lastCandle.high, last), low: Math.min(lastCandle.low, last) };
  bars[bars.length - 1] = lastCandle;
  candles.update({ time: lastCandle.time as UTCTimestamp, open: lastCandle.open, high: lastCandle.high, low: lastCandle.low, close: lastCandle.close });
}

// ---------- markets: your watchlist + every coin on OKX (search, ☆ to follow)

type CoinRow = { coin: string; last: number; chg24h: number; quiet?: boolean; fav?: boolean; rank?: number | null; mcap?: number | null };
const cap = (n: number) => n >= 1e12 ? `${cash(n / 1e12, 2)}T` : n >= 1e9 ? `${cash(n / 1e9, 1)}B` : `${cash(n / 1e6, 0)}M`;
let coinSection = 'top';
let sections: { id: string; name: string }[] = [];
let watchSet = new Set<string>(['BTC', 'ETH', 'SOL']);
let coinsShown = 40;
let searchTerm = '';

function coinLi(c: CoinRow) {
  const fav = watchSet.has(c.coin);
  const star = h('button', { class: `star${fav ? ' on' : ''}`, 'aria-label': fav ? `Remove ${c.coin} from watchlist` : `Add ${c.coin} to watchlist` }, fav ? '★' : '☆');
  star.addEventListener('click', (e) => { e.stopPropagation(); void toggleFav(c.coin); });
  const li = h('li', {}, star, h('span', { class: 'coin' }, coinIcon(c.coin, 28), h('span', {}, h('b', {}, c.coin), c.rank ? h('small', { class: 'mut' }, `#${c.rank}${c.mcap ? ` · ${cap(c.mcap)}` : ''}`) : '')), h('span', { class: 'num r' }, px(c.last)), c.quiet ? h('span', { class: 'num r mut', title: 'No trades on the OKX demo market in 24 h: this price is frozen' }, 'frozen') : h('span', { class: `num r ${tone(c.chg24h)}` }, pct(c.chg24h)));
  li.addEventListener('click', () => { chartCoin = c.coin; bus.actions?.focusCoin(c.coin); setTab('chart'); });
  return li;
}

async function toggleFav(coin: string) {
  const on = !watchSet.has(coin);
  try {
    const rows = await api<CoinRow[]>('/api/watchlist', { coin, on });
    watchSet = new Set(rows.map((r) => r.coin));
    toast(on ? `★ ${coin} added to your watchlist` : `${coin} removed from your watchlist`);
    void renderMarkets();
  } catch (e: any) { toast(e.message); }
}

/** Top 100, then categories, then everything. A search looks at every coin (the chips dim). */
function renderSections() {
  const bar = $('#coin-cats');
  bar.classList.toggle('dim', Boolean(searchTerm));
  bar.replaceChildren(...sections.map((c) => {
    const b = h('button', { class: 'chip-btn', 'aria-pressed': String(c.id === coinSection) }, c.name);
    b.addEventListener('click', () => { coinSection = c.id; coinsShown = 40; void renderMarkets(); });
    return b;
  }));
  const fade = () => edgeFade(bar);
  bar.onscroll = fade;
  // the chosen chip slides into view (smooth, only the row moves)
  const on = bar.querySelector<HTMLElement>('[aria-pressed="true"]');
  if (on) bar.scrollTo({ left: Math.max(0, on.offsetLeft - bar.offsetLeft - 24), behavior: 'smooth' });
  requestAnimationFrame(fade);
}

let marketsSeq = 0;
async function renderMarkets() {
  const term = searchTerm, seq = ++marketsSeq;
  const [watch, all] = await Promise.all([
    api<CoinRow[]>('/api/watchlist').catch(() => []),
    api<{ total: number; rows: CoinRow[] }>(`/api/coins?cat=${coinSection}&q=${encodeURIComponent(term)}&limit=${coinsShown}`)
      .catch((e) => { toast(e.message); return { total: 0, rows: [] as CoinRow[] }; }),
    sections.length ? null : api<{ sections: typeof sections }>('/api/catalog').then((r) => { sections = r.sections; }).catch(() => {}),
  ]);
  if (term !== searchTerm || seq !== marketsSeq) return; // a newer section, search or page is on its way
  renderSections();
  watchSet = new Set(watch.map((r) => r.coin));
  $('#watch-list').replaceChildren(...(watch.length ? watch.map(coinLi) : [h('li', { class: 'mut' }, 'Nothing saved yet. Tap ☆ on any coin below.')]));
  $('#all-coins').replaceChildren(...(all.rows.length ? all.rows.map(coinLi) : [h('li', { class: 'mut' }, 'No coin matches.')]));
  $('#more-coins').hidden = all.total <= coinsShown;
}

// Alerts and auto-buys are rules on the server (server/alerts.mjs). Each one can be switched off and on,
// edited and removed. The coin picker lists your watchlist first, then every other coin on OKX.

const WINDOW_LABEL: Record<string, string> = { '15m': '15 min', '1h': '1 hour', '24h': '24 hours' };
const when = (t: number) => new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const lastPx = new Map<string, number>();
const nowPx = (c: string) => live.get(`${c}-USDT`)?.last ?? lastPx.get(c);
/** "4.2% below now" */
const away = (level: number, now: number) => `${fmt(Math.abs((level / now - 1) * 100), 1)}% ${level >= now ? 'above' : 'below'} now`;
const field = <T extends HTMLElement = HTMLInputElement>(form: string, name: string) => $<T>(`${form} [name=${name}]`);

async function fillCoinSelect(sel: HTMLSelectElement) {
  const [watch, all] = await Promise.all([
    api<CoinRow[]>('/api/watchlist').catch(() => [] as CoinRow[]),
    api<{ rows: CoinRow[] }>('/api/coins?limit=500').catch(() => ({ rows: [] as CoinRow[] })),
  ]);
  for (const c of [...watch, ...all.rows]) lastPx.set(c.coin, c.last);
  const keep = sel.value || watch[0]?.coin || 'BTC';
  const fav = new Set(watch.map((c) => c.coin));
  const opt = (c: CoinRow) => h('option', { value: c.coin }, c.coin);
  sel.replaceChildren(
    h('optgroup', { label: 'Watchlist' }, ...watch.map(opt)),
    h('optgroup', { label: 'All coins' }, ...all.rows.filter((c) => !fav.has(c.coin)).map(opt)),
  );
  if (![...sel.options].some((o) => o.value === keep)) sel.append(h('option', { value: keep }, keep));
  sel.value = keep;
}

function ruleLabel(r: Rule) {
  const cross = (d: string) => (d === 'above' ? 'rises above' : 'falls below');
  if (r.kind === 'price') return `${r.coin} ${cross(r.direction)} ${pxUsd(r.price!)}`;
  if (r.kind === 'move') return `${r.coin} ${r.direction === 'up' ? 'rises' : r.direction === 'down' ? 'falls' : 'moves'} ${fmt(r.pct! * 100, 0, 2)}% in ${WINDOW_LABEL[r.window!]}`;
  return `Buy ${moneyUsd(r.usd!)} of ${r.coin} when it ${cross(r.direction)} ${pxUsd(r.price!)}`;
}

async function updateRule(id: string, fields: Partial<Rule>) {
  try { await api('/api/alerts/update', { id, ...fields }); }
  catch (e: any) { toast(e.message); }
  void renderAlerts(); void renderAuto();
}

function controls(r: Rule, onEdit: () => void) {
  const sw = h('button', { class: 'switch', role: 'switch', 'aria-checked': String(r.active), 'aria-label': r.active ? 'Turn off' : 'Turn on' });
  sw.addEventListener('click', () => void updateRule(r.id, { active: !r.active }));
  const edit = h('button', { class: 'icon-btn', 'aria-label': 'Edit', title: 'Edit' }, '✎');
  edit.addEventListener('click', onEdit);
  const rm = h('button', { class: 'icon-btn', 'aria-label': 'Remove', title: 'Remove' }, '×');
  rm.addEventListener('click', async () => {
    try { await api('/api/alerts/remove', { id: r.id }); } catch (e: any) { toast(e.message); }
    void renderAlerts(); void renderAuto();
  });
  return { sw, edit, rm };
}

// ---------- alerts

// ---------- coin picker: search by ticker or name, what you hold and your watchlist first (Trade, Alerts, Auto-buy)

type PickOpts = { title: string; current?: string; heldOnly?: boolean; exclude?: string[] };
let pickDone: ((c: string | null) => void) | null = null;

function pickCoin(o: PickOpts): Promise<string | null> {
  pickDone?.(null);
  const opener = document.activeElement as HTMLElement | null;
  $('#picker-title').textContent = o.title;
  const q = $('#picker-q') as HTMLInputElement;
  q.value = '';
  $('#picker').hidden = false;
  void fillPicker(o, '');
  let timer: ReturnType<typeof setTimeout> | undefined;
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(() => void fillPicker(o, q.value), 180); };
  q.onkeydown = async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    clearTimeout(timer);
    await fillPicker(o, q.value); // the list for what is typed now, not the one from before the last letters
    const want = q.value.trim().toUpperCase();
    const rows = [...$('#picker-list').querySelectorAll<HTMLButtonElement>('button')];
    (rows.find((b) => b.querySelector('b')?.textContent === want) ?? rows[0])?.click();
  };
  setTimeout(() => q.focus(), 50);
  return new Promise((done) => { pickDone = (c) => { pickDone = null; $('#picker').hidden = true; opener?.focus?.(); done(c); }; });
}

let pickSeq = 0;
async function fillPicker(o: PickOpts, raw: string) {
  const seq = ++pickSeq, term = raw.trim().toUpperCase();
  const held = (portfolio?.rows ?? []).filter((r) => r.qty > 0);
  const skip = new Set(o.exclude ?? []);
  const heldMatch = held.filter((r) => !skip.has(r.ccy) && (!term || r.ccy.includes(term)));
  const row = (coin: string, sub: string, price?: number) => {
    const b = h('button', { type: 'button', role: 'option', 'aria-selected': String(coin === o.current) },
      coinIcon(coin, 30), h('span', {}, h('b', {}, coin), sub ? h('small', {}, sub) : ''), h('span', { class: 'px' }, price ? px(price) : ''));
    b.addEventListener('click', () => pickDone?.(coin));
    return b;
  };
  const out: Node[] = [];
  if (heldMatch.length) out.push(h('div', { class: 'sec' }, 'You hold'), ...heldMatch.map((r) => row(r.ccy, `${qty(r.qty)} ${r.ccy}`, live.get(`${r.ccy}-USDT`)?.last)));
  if (!o.heldOnly) {
    const seen = new Set(heldMatch.map((r) => r.ccy));
    if (!term && [...watchSet].some((c) => !lastPx.has(c))) {
      for (const c of await api<CoinRow[]>('/api/watchlist').catch(() => [] as CoinRow[])) lastPx.set(c.coin, c.last);
      if (seq !== pickSeq) return;
    }
    const watch = [...watchSet].filter((c) => !seen.has(c) && !skip.has(c) && (!term || c.includes(term)));
    if (!term && watch.length) { out.push(h('div', { class: 'sec' }, 'Watchlist'), ...watch.map((c) => row(c, '', lastPx.get(c) ?? live.get(`${c}-USDT`)?.last))); watch.forEach((c) => seen.add(c)); }
    const r = await api<{ rows: CoinRow[] }>(`/api/coins?${term ? `q=${encodeURIComponent(term)}` : 'cat=top'}&limit=60`).catch(() => ({ rows: [] as CoinRow[] }));
    if (seq !== pickSeq) return;
    for (const c of r.rows) lastPx.set(c.coin, c.last);
    const more = [...(['USDT', 'USDC'].filter((c) => !term || c.includes(term)).map((c) => ({ coin: c, last: 1, rank: null }) as CoinRow)), ...r.rows]
      .filter((c) => !seen.has(c.coin) && !skip.has(c.coin));
    if (more.length) out.push(h('div', { class: 'sec' }, term ? 'All coins' : 'Top 100'), ...more.map((c) => row(c.coin, c.rank ? `#${c.rank}${c.mcap ? ` · ${cap(c.mcap)}` : ''}` : '', c.last)));
  }
  if (seq !== pickSeq) return;
  $('#picker-list').replaceChildren(...(out.length ? out : [h('p', { class: 'mut', style: 'padding:8px' }, 'No coin matches.')]));
}

const touch = () => matchMedia('(pointer: coarse)').matches;

/** Space above the on-screen keyboard: the visual viewport when the WebView reports it, else a typical keyboard. */
function roomAboveKeyboard() {
  const vv = window.visualViewport;
  const reported = vv && vv.height < window.innerHeight * 0.85 ? vv.height : 0;
  return Math.round(reported ? reported - 8 : window.innerHeight * 0.6); // l0ck's phone: keyboard from ~67% down
}

function initPicker() {
  const wrap = $('#picker'), q = $('#picker-q') as HTMLInputElement;
  const lift = () => { if (!touch()) return; wrap.style.setProperty('--kb-room', `${roomAboveKeyboard()}px`); wrap.classList.add('kb'); };
  // up when the search gets the keyboard; down only when the picker closes (moving it under a finger mid-tap
  // would land the tap on another coin)
  q.addEventListener('focus', lift);
  window.visualViewport?.addEventListener('resize', () => { if (wrap.classList.contains('kb')) lift(); });
  new MutationObserver(() => { if (wrap.hidden) wrap.classList.remove('kb'); }).observe(wrap, { attributes: true, attributeFilter: ['hidden'] });
  $('#picker-close').addEventListener('click', () => pickDone?.(null));
  $('#picker').addEventListener('pointerdown', (e) => { if (e.target === $('#picker')) pickDone?.(null); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pickDone) pickDone(null);
    // Tab stays inside the open picker
    if (e.key === 'Tab' && pickDone) {
      const f = [...$('#picker').querySelectorAll<HTMLElement>('button, input')].filter((x) => x.offsetParent);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1)!.focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });
}

/** What a coin button shows: icon, ticker, the price now, a chevron. */
function paintCoinBtn(btn: HTMLElement, coin: string, sub = true) {
  const now = nowPx(coin);
  btn.replaceChildren(coinIcon(coin, btn.classList.contains('compact') ? 30 : 32), h('span', {}, coin, sub && now ? h('small', {}, `  ${px(now)}`) : ''),
    Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'svg'), { innerHTML: '<path d="m6 9 6 6 6-6"/>' }));
  const svg = btn.lastElementChild as SVGElement;
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'chev'); svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '2.2');
}

/** A form's coin: a button that opens the picker, writing into the form's hidden select (the rest of the form reads it). */
function bindCoinField(form: string, btnId: string, title: string) {
  const btn = $(btnId);
  btn.addEventListener('click', async () => {
    const sel = field<HTMLSelectElement>(form, 'coin');
    const c = await pickCoin({ title, current: sel.value });
    if (!c) return;
    if (![...sel.options].some((o) => o.value === c)) sel.append(h('option', { value: c }, c));
    sel.value = c;
    $(form).dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const syncCoinBtn = (form: string, btnId: string) => paintCoinBtn($(btnId), field<HTMLSelectElement>(form, 'coin').value || 'BTC');

/** Segmented buttons standing in for a hidden select. */
function bindSeg(groupId: string, form: string, name: string, onPick: () => void) {
  document.querySelectorAll<HTMLElement>(`${groupId} [data-v]`).forEach((b) => b.addEventListener('click', () => {
    field<HTMLSelectElement>(form, name).value = b.dataset.v!;
    syncSeg(groupId, form, name);
    onPick();
  }));
}
const syncSeg = (groupId: string, form: string, name: string) => {
  const v = field<HTMLSelectElement>(form, name).value;
  document.querySelectorAll<HTMLElement>(`${groupId} [data-v]`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
};

let alertKind: 'price' | 'move' = 'price';
let editingAlert: string | null = null;
let alertDirTouched = false;

async function renderAlerts() {
  const rules = (await api<Rule[]>('/api/alerts').catch(() => [] as Rule[])).filter((r) => r.kind !== 'buy');
  $('#alert-list').replaceChildren(...(rules.length ? rules.map(alertLi) : [h('li', { class: 'mut' }, 'No alerts yet.')]));
}

function alertLi(r: Rule) {
  const { sw, edit, rm } = controls(r, () => editAlert(r));
  let sub: string;
  if (r.kind === 'price') sub = r.active ? (r.repeat ? 'Every time it crosses' : 'Once, then it turns off') : r.firedAt ? `Fired ${when(r.firedAt)} · off` : 'Off';
  else sub = r.active ? 'At most once per window' : 'Off';
  const last = r.kind !== 'price' && r.firedAt ? ` · last ${when(r.firedAt)}` : '';
  const kids: Node[] = [h('span', { class: 'dot' }), h('div', { class: 'grow' }, h('div', { class: 'what' }, ruleLabel(r)), h('small', { class: 'mut' }, sub, last))];
  if (r.kind === 'price') {
    const rep = h('button', { class: 'chip-btn', 'aria-pressed': String(Boolean(r.repeat)), title: 'Once or every time' }, r.repeat ? 'Repeats' : 'Once');
    rep.addEventListener('click', () => void updateRule(r.id, { repeat: !r.repeat }));
    kids.push(rep);
  }
  kids.push(sw, edit, rm);
  return h('li', { class: r.active ? '' : 'off' }, ...kids);
}

function setAlertKind(k: 'price' | 'move') {
  alertKind = k;
  document.querySelectorAll<HTMLElement>('#alert-kind .seg').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === k)));
  document.querySelectorAll<HTMLElement>('#alert-form [data-for]').forEach((el) => (el.hidden = el.dataset.for !== k));
  alertHint();
}

function editAlert(r: Rule) {
  editingAlert = r.id;
  setAlertKind(r.kind as 'price' | 'move');
  const sel = field<HTMLSelectElement>('#alert-form', 'coin');
  if (![...sel.options].some((o) => o.value === r.coin)) sel.append(h('option', { value: r.coin }, r.coin));
  sel.value = r.coin;
  if (r.kind === 'price') {
    field<HTMLSelectElement>('#alert-form', 'pdir').value = r.direction;
    field('#alert-form', 'price').value = String(r.price);
    field('#alert-form', 'repeat').checked = Boolean(r.repeat);
    alertDirTouched = true;
  } else {
    field<HTMLSelectElement>('#alert-form', 'mdir').value = r.direction;
    field('#alert-form', 'pct').value = String(+(r.pct! * 100).toFixed(4));
    field<HTMLSelectElement>('#alert-form', 'window').value = r.window!;
  }
  $('#alert-title').textContent = 'Edit alert';
  $('#alert-submit').textContent = 'Save';
  $('#alert-cancel').hidden = false;
  alertHint();
  $('#alert-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetAlertForm() {
  editingAlert = null; alertDirTouched = false;
  const coin = field<HTMLSelectElement>('#alert-form', 'coin').value;
  ($('#alert-form') as HTMLFormElement).reset();
  field<HTMLSelectElement>('#alert-form', 'coin').value = coin;
  $('#alert-title').textContent = 'New alert';
  $('#alert-submit').textContent = 'Add alert';
  $('#alert-cancel').hidden = true;
  alertHint();
}

function alertHint() {
  const coin = field<HTMLSelectElement>('#alert-form', 'coin').value;
  const now = nowPx(coin);
  const hint = $('#alert-hint');
  syncCoinBtn('#alert-form', '#alert-coin-btn');
  $('#alert-now').textContent = now ? `Now ${pxUsd(now)}` : '';
  hint.classList.remove('warn');
  const dir = field<HTMLSelectElement>('#alert-form', 'pdir');
  const level = Number(field('#alert-form', 'price').value);
  if (now && level > 0 && !alertDirTouched) dir.value = level >= now ? 'above' : 'below'; // follows the price you type, until you pick
  syncSeg('#alert-pdir', '#alert-form', 'pdir'); syncSeg('#alert-mdir', '#alert-form', 'mdir'); syncSeg('#alert-window', '#alert-form', 'window');
  if (!now || alertKind === 'move' || !(level > 0)) { hint.replaceChildren(); return; }
  const past = dir.value === 'above' ? now >= level : now <= level;
  hint.replaceChildren(h('span', {}, away(level, now)), ...(past ? [' ', h('span', {}, dir.value === 'above'
    ? 'It is already above that, so this fires the next time it crosses.' : 'It is already below that, so this fires the next time it crosses.')] : []));
  hint.classList.toggle('warn', past);
}

async function submitAlert() {
  const f = '#alert-form';
  const body: Record<string, unknown> = { kind: alertKind, coin: field<HTMLSelectElement>(f, 'coin').value, active: true };
  if (alertKind === 'price') Object.assign(body, { direction: field<HTMLSelectElement>(f, 'pdir').value, price: Number(field(f, 'price').value), repeat: field(f, 'repeat').checked });
  else Object.assign(body, { direction: field<HTMLSelectElement>(f, 'mdir').value, pct: Number(field(f, 'pct').value) / 100, window: field<HTMLSelectElement>(f, 'window').value });
  try {
    if (editingAlert) await api('/api/alerts/update', { id: editingAlert, ...body });
    else await api('/api/alerts/add', body);
    toast(editingAlert ? 'Alert saved' : 'Alert set');
    resetAlertForm();
    void renderAlerts();
  } catch (e: any) { toast(e.message); }
}

// ---------- auto-buy: OKX trigger orders (server/triggers.mjs). They live on OKX; this tab lists, creates, edits, cancels.

type Trigger = {
  id: string; coin: string; side: 'buy' | 'sell'; usd: number | null; qty: number | null; price: number;
  status: 'waiting' | 'done' | 'failed' | 'canceled'; created: number | null; firedAt: number | null;
  fill?: { qty: number; avgPx: number; usd: number } | null; error?: string; mine: boolean; native: boolean;
};
let editingAuto: Trigger | null = null;

async function triggers() { return api<{ native: boolean; items: Trigger[] }>('/api/triggers'); }

async function renderAuto() {
  let r: { native: boolean; items: Trigger[] };
  try { r = await triggers(); } catch (e: any) { toast(e.message); return; }
  $('#auto-mode').textContent = r.native ? 'Trigger orders on OKX' : 'Rehearsal · simulated here';
  if (!r.native) $('#auto-note').textContent = 'Rehearsal mode (no OKX key): auto-buys are simulated by this app and need it running. With a demo key in .env they become trigger orders on OKX, which run with the app and the glasses off.';
  const open = r.items.filter((i) => i.status === 'waiting');
  const past = r.items.filter((i) => i.status === 'done' || i.status === 'failed').sort((a, b) => (b.firedAt ?? 0) - (a.firedAt ?? 0));
  $('#auto-list').replaceChildren(...(open.length ? open.map(autoLi) : [h('li', { class: 'mut' }, 'Nothing waiting.')]));
  $('#auto-done').replaceChildren(...(past.length ? past.map(autoLi) : [h('li', { class: 'mut' }, 'Nothing yet.')]));
}

function triggerLabel(i: Trigger, now?: number) {
  const verb = i.side === 'buy' ? 'Buy' : 'Sell';
  const amount = i.usd != null ? moneyUsd(i.usd) + ' of ' + i.coin : `${qty(i.qty ?? 0)} ${i.coin}`;
  const way = now == null ? 'reaches' : i.price < now ? 'falls to' : 'rises to';
  return `${verb} ${amount} when it ${way} ${pxUsd(i.price)}`; // "Buy $150.00 of BTC when it falls to $62,000.0" (i18n has each way)
}

function autoLi(i: Trigger) {
  const now = nowPx(i.coin);
  let sub: string, cls = '';
  if (i.status === 'done') { sub = i.fill ? `Bought ${qty(i.fill.qty)} ${i.coin} at ${pxUsd(i.fill.avgPx)}` : 'Done'; cls = 'done'; }
  else if (i.status === 'failed') { sub = `Not bought: ${i.error ?? 'unknown error'}`; cls = 'failed'; }
  else sub = now ? `Waiting · ${i.coin} now ${pxUsd(now)}, ${fmt(Math.abs((i.price / now - 1) * 100), 1)}% to go` : 'Waiting';
  const extra: string[] = [];
  if (i.firedAt && i.status !== 'waiting') extra.push(` · ${when(i.firedAt)}`);
  if (i.native && !i.mine) extra.push(' · made in the OKX app');
  const kids: Node[] = [h('span', { class: 'dot' }), h('div', { class: 'grow' }, h('div', { class: 'what' }, triggerLabel(i, i.status === 'waiting' ? now : undefined)), h('small', { class: 'mut' }, sub, ...extra))];
  if (i.status === 'waiting') {
    if (i.side === 'buy' && i.usd != null) {
      const edit = h('button', { class: 'icon-btn', 'aria-label': 'Edit', title: 'Edit' }, '✎');
      edit.addEventListener('click', () => editAuto(i, true));
      kids.push(edit);
    }
    const cancel = h('button', { class: 'icon-btn', 'aria-label': 'Cancel order', title: 'Cancel order' }, '×');
    cancel.addEventListener('click', async () => {
      try { await api('/api/triggers/cancel', { id: i.id, coin: i.coin }); toast('Auto-buy canceled'); } catch (e: any) { toast(e.message); }
      void renderAuto();
    });
    kids.push(cancel);
  } else if (i.side === 'buy' && i.usd != null) {
    const again = h('button', { class: 'chip-btn' }, 'Set again');
    again.addEventListener('click', () => editAuto(i, false));
    kids.push(again);
  }
  return h('li', { class: cls }, ...kids);
}

/** edit = replace this waiting order; otherwise just prefill a new one from an old one. */
function editAuto(i: Trigger, replace: boolean) {
  editingAuto = replace ? i : null;
  const sel = field<HTMLSelectElement>('#auto-form', 'coin');
  if (![...sel.options].some((o) => o.value === i.coin)) sel.append(h('option', { value: i.coin }, i.coin));
  sel.value = i.coin;
  field('#auto-form', 'usd').value = String(i.usd);
  field('#auto-form', 'price').value = String(i.price);
  $('#auto-title').textContent = replace ? 'Edit auto-buy' : 'Set this auto-buy again';
  $('#auto-cancel').hidden = false;
  showAutoReview(false);
  autoHint();
  $('#auto-form').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetAutoForm() {
  editingAuto = null;
  const coin = field<HTMLSelectElement>('#auto-form', 'coin').value;
  ($('#auto-form') as HTMLFormElement).reset();
  field<HTMLSelectElement>('#auto-form', 'coin').value = coin;
  $('#auto-title').textContent = 'New auto-buy';
  $('#auto-cancel').hidden = true;
  showAutoReview(false);
  autoHint();
}

function autoHint() {
  const coin = field<HTMLSelectElement>('#auto-form', 'coin').value;
  const now = nowPx(coin);
  const level = Number(field('#auto-form', 'price').value);
  syncCoinBtn('#auto-form', '#auto-coin-btn');
  $('#auto-now').textContent = now ? `Now ${pxUsd(now)}` : '';
  const pct = now ? `${fmt(Math.abs((level / now - 1) * 100), 1)}%` : '';
  $('#auto-hint').textContent = !now || !(level > 0) ? ''
    : level < now ? `It buys if the price falls ${pct} to ${pxUsd(level)}` : `It buys if the price rises ${pct} to ${pxUsd(level)}`;
}

function autoBody() {
  const f = '#auto-form';
  return { coin: field<HTMLSelectElement>(f, 'coin').value, usd: Number(field(f, 'usd').value), price: Number(field(f, 'price').value) };
}

function showAutoReview(on: boolean) {
  $('#auto-review').hidden = !on;
  $('#auto-actions').hidden = on;
  document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('#auto-form input, #auto-form select, #auto-coin-btn, #auto-now').forEach((el) => (el.disabled = on));
}

/** First press: a plain sentence of what will happen. Only "Confirm auto-buy" sends it. */
function reviewAuto() {
  const b = autoBody();
  if (!(b.usd >= 1)) return toast('Type how many dollars to buy');
  if (!(b.price > 0)) return toast('Type a price');
  if (settings.maxOrderUsd && b.usd > settings.maxOrderUsd) return toast(`Above your limit of ${moneyUsd(settings.maxOrderUsd)} per trade. Change it in Settings`);
  const now = nowPx(b.coin);
  const way = now == null ? 'reaches' : b.price < now ? 'falls to' : 'rises to';
  // sentence by sentence, so each one translates on its own
  $('#auto-summary').replaceChildren(h('span', {}, way === 'falls to' ? `When ${b.coin} falls to ${pxUsd(b.price)}, buy ${moneyUsd(b.usd)} of ${b.coin} at market, once.`
    : way === 'rises to' ? `When ${b.coin} rises to ${pxUsd(b.price)}, buy ${moneyUsd(b.usd)} of ${b.coin} at market, once.` : `When ${b.coin} reaches ${pxUsd(b.price)}, buy ${moneyUsd(b.usd)} of ${b.coin} at market, once.`),
  ...(now ? [' ', h('span', {}, `Now ${pxUsd(now)}.`)] : []), ...(editingAuto ? [' ', h('span', {}, 'This replaces the order you are editing.')] : []));
  void confirmAuto(); // straight to the server's preview: one confirm, on the sheet here or on the glasses
}

let autoBusy = false;
async function confirmAuto() {
  const b = autoBody();
  if (autoBusy) return;
  autoBusy = true;
  try {
    const r = await api('/api/triggers/preview', { ...b, ...(editingAuto ? { replace: editingAuto.id, coin0: editingAuto.coin } : {}) });
    resetAutoForm();
    await bus.actions?.showPreview(r); // confirm on the glasses or on the sheet here
  } catch (e: any) { toast(e.message); showAutoReview(false); }
  finally { autoBusy = false; }
}

function wireRules() {
  initPicker();
  bindCoinField('#alert-form', '#alert-coin-btn', 'Alert on which coin?');
  bindCoinField('#auto-form', '#auto-coin-btn', 'Auto-buy which coin?');
  bindSeg('#alert-pdir', '#alert-form', 'pdir', () => { alertDirTouched = true; alertHint(); });
  bindSeg('#alert-mdir', '#alert-form', 'mdir', alertHint);
  bindSeg('#alert-window', '#alert-form', 'window', alertHint);
  // "Now $62,679" fills the price, the usual starting point
  $('#alert-now').addEventListener('click', () => { const n = nowPx(field<HTMLSelectElement>('#alert-form', 'coin').value); if (n) { field('#alert-form', 'price').value = String(n); alertHint(); } });
  $('#auto-now').addEventListener('click', () => { const n = nowPx(field<HTMLSelectElement>('#auto-form', 'coin').value); if (n) { field('#auto-form', 'price').value = String(n); autoHint(); } });
  document.querySelectorAll<HTMLButtonElement>('#alert-kind .seg').forEach((b) => b.addEventListener('click', () => setAlertKind(b.dataset.kind as 'price' | 'move')));
  $('#alert-form').addEventListener('submit', (e) => { e.preventDefault(); void submitAlert(); });
  $('#alert-cancel').addEventListener('click', resetAlertForm);
  $('#alert-form').addEventListener('input', alertHint);

  $('#auto-form').addEventListener('submit', (e) => { e.preventDefault(); reviewAuto(); });
  $('#auto-yes').addEventListener('click', () => void confirmAuto());
  $('#auto-back').addEventListener('click', () => showAutoReview(false));
  $('#auto-cancel').addEventListener('click', resetAutoForm);
  $('#auto-form').addEventListener('input', autoHint);
}

// ---------- trade: one coin for another (OKX Convert, or two orders via USDT); confirmed on the glasses or here

const trade = { from: '', to: 'USDT', fraction: 0 as number, seq: 0 };

async function renderTrade() {
  if (!portfolio) { $('#t-note').textContent = 'Loading your portfolio...'; return; } // drawn again when it arrives
  const rows = portfolio.rows.filter((r) => r.qty > 0);
  if (!rows.length) { $('#t-note').textContent = 'Nothing to trade yet: your portfolio is empty.'; return; }
  if (!trade.from || !rows.some((r) => r.ccy === trade.from)) {
    // the biggest coin you hold (not a stablecoin) goes first
    trade.from = [...rows].filter((r) => !['USDT', 'USDC'].includes(r.ccy)).sort((a, b) => b.usd - a.usd)[0]?.ccy ?? rows[0].ccy;
  }
  if (trade.to === trade.from) trade.to = trade.from === 'USDT' ? 'BTC' : 'USDT';
  paintCoinBtn($('#t-from'), trade.from, false);
  paintCoinBtn($('#t-to'), trade.to, false);
  const have = rows.find((r) => r.ccy === trade.from)?.qty ?? 0;
  $('#t-have').textContent = `Balance ${fmtSig(qtyDown(have), 6)} ${trade.from}`;
  $('#trade-route').textContent = portfolio?.mode === 'rehearsal' ? 'Rehearsal · simulated' : 'OKX Convert';
  $('#t-note').textContent = 'You confirm on the glasses or here. OKX Convert when available, otherwise two orders through USDT.';
  void estimateTrade();
}

function tradeAmount(): { qty?: number; fraction?: number } {
  if (trade.fraction) return { fraction: trade.fraction };
  const v = parseFloat(($('#t-amt') as HTMLInputElement).value.replace(',', '.'));
  return v > 0 ? { qty: v } : {};
}

async function estimateTrade() {
  const seq = ++trade.seq, amt = tradeAmount();
  const go = $('#t-go') as HTMLButtonElement;
  if (!amt.qty && !amt.fraction) { $('#t-get').textContent = '0'; $('#t-usd').textContent = ''; $('#t-rate').textContent = ''; go.disabled = true; return; }
  const q = new URLSearchParams({ from: trade.from, to: trade.to, ...(amt.qty ? { qty: String(amt.qty) } : { fraction: String(amt.fraction) }) });
  try {
    const e = await api<{ qty: number; usd: number; get: number; rate: number }>(`/api/swap/estimate?${q}`);
    if (seq !== trade.seq) return;
    $('#t-get').textContent = qty(e.get);
    $('#t-usd').textContent = `~${money(e.usd)}`;
    $('#t-rate').textContent = `1 ${trade.from} ≈ ${qty(e.rate)} ${trade.to}`;
    if (trade.fraction) ($('#t-amt') as HTMLInputElement).value = String(qtyDown(e.qty)); // a plain number: the field reads it back
    go.disabled = false;
    $('#t-note').textContent = 'You confirm on the glasses or here. OKX Convert when available, otherwise two orders through USDT.';
  } catch (err: any) {
    if (seq !== trade.seq) return;
    $('#t-get').textContent = '0'; $('#t-rate').textContent = ''; go.disabled = true;
    $('#t-note').textContent = err.message;
  }
}

function initTrade() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => void estimateTrade(), 300); };
  const pcts = () => document.querySelectorAll<HTMLElement>('#t-pcts [data-pct]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.pct) / 100 === trade.fraction)));
  $('#t-amt').addEventListener('input', () => { trade.fraction = 0; pcts(); later(); });
  document.querySelectorAll<HTMLElement>('#t-pcts [data-pct]').forEach((b) => b.addEventListener('click', () => { trade.fraction = Number(b.dataset.pct) / 100; pcts(); void estimateTrade(); }));
  $('#t-have').addEventListener('click', () => { trade.fraction = 1; pcts(); void estimateTrade(); });
  // you give only what you hold; you get any coin, searched by ticker or name
  $('#t-from').addEventListener('click', async () => {
    const c = await pickCoin({ title: 'Coin you give', current: trade.from, heldOnly: true });
    if (!c || c === trade.from) return;
    if (c === trade.to) trade.to = trade.from;
    trade.from = c; trade.fraction = 0; ($('#t-amt') as HTMLInputElement).value = ''; pcts(); void renderTrade();
  });
  $('#t-to').addEventListener('click', async () => {
    const c = await pickCoin({ title: 'Coin you get', current: trade.to, exclude: [trade.from] });
    if (c) { trade.to = c; void renderTrade(); }
  });
  $('#t-flip').addEventListener('click', () => {
    // you can only give what you hold: flipping to a coin you don't have keeps the sides
    if (!(portfolio?.rows ?? []).some((r) => r.ccy === trade.to && r.qty > 0)) { toast(`You don't hold ${trade.to}`); return; }
    [trade.from, trade.to] = [trade.to, trade.from];
    trade.fraction = 0; ($('#t-amt') as HTMLInputElement).value = ''; pcts();
    void renderTrade();
  });
  $('#t-go').addEventListener('click', async () => {
    const go = $('#t-go') as HTMLButtonElement;
    go.disabled = true; go.textContent = 'Getting a quote...';
    try { await bus.actions?.showPreview(await api('/api/swap/preview', { from: trade.from, to: trade.to, ...tradeAmount() })); }
    catch (e: any) { toast(e.message); }
    finally { go.textContent = 'Review trade'; void estimateTrade(); } // enabled again only by a valid estimate
  });
  bus.on('portfolio', (p) => { portfolio = p; if (tab === 'trade') void renderTrade(); });
  bus.on('order', () => {
    if (tab !== 'trade') return;
    trade.fraction = 0; ($('#t-amt') as HTMLInputElement).value = ''; void renderTrade();
    setTimeout(() => void renderHistory(), 1500); // OKX lists a fill a moment after it happens
  });
  $('#hist-more').addEventListener('click', () => void renderHistory(true));
}

// ---------- history: what was bought, sold and traded, read from OKX (3 months), newest first; tap a row for details

type HistRow = {
  id: string; cursor: string; kind: 'buy' | 'sell' | 'swap'; time: number; origin: 'app' | 'autobuy' | 'okx-trigger' | 'okx';
  coin?: string; quote?: string; qty: number; avgPx?: number; usd: number | null; value?: number; fee?: number; feeCcy?: string; feeUsd: number | null;
  from?: string; to?: string; getQty?: number; rate?: number; legs?: HistRow[];
};
const ORIGIN: Record<HistRow['origin'], string> = { app: 'Blick', autobuy: 'Auto-buy', 'okx-trigger': 'OKX trigger order', okx: 'OKX app' };
/** Day and time in the app's language (the list); made here, not elsewhere, are marked by where they came from. */
const histWhen = (t: number) => new Date(t).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
let histRows: HistRow[] = [], histMore = false, histSeq = 0, histOpen = '';

async function renderHistory(older = false) {
  const seq = ++histSeq, list = $('#hist-list');
  if (!older && !histRows.length) list.replaceChildren(h('li', { class: 'mut' }, 'Loading your trades...'));
  const after = older ? histRows.at(-1)?.cursor : undefined;
  const r = await api<{ rows: HistRow[]; more: boolean }>(`/api/history?limit=30${after ? `&after=${encodeURIComponent(after)}` : ''}`).catch((e) => e as Error);
  if (seq !== histSeq) return;
  if (r instanceof Error) { if (!histRows.length) list.replaceChildren(h('li', { class: 'mut' }, `Could not read your trades: ${r.message}`)); return; }
  histRows = older ? [...histRows, ...r.rows.filter((x) => !histRows.some((y) => y.id === x.id))] : r.rows;
  histMore = r.more && r.rows.length > 0;
  list.replaceChildren(...(histRows.length ? histRows.map(histLi) : [h('li', { class: 'mut' }, 'No trades yet. What you buy, sell or trade shows here.')]));
  $('#hist-more').hidden = !histMore;
}

function histLi(r: HistRow) {
  const isSwap = r.kind === 'swap';
  const icons = isSwap ? h('span', { class: 'pair' }, coinIcon(r.from!, 22), coinIcon(r.to!, 22)) : coinIcon(r.coin!, 32);
  // words and values in their own text nodes: the page translator sees "Bought", not "Bought BTC"
  const title = isSwap ? h('div', { class: 'what' }, `${r.from} → ${r.to}`) : h('div', { class: 'what' }, r.kind === 'buy' ? 'Bought' : 'Sold', ` ${r.coin}`);
  const right = isSwap
    ? h('div', { class: 'amt-r num' }, h('div', {}, `+${qty(r.getQty!)} ${r.to}`), h('small', { class: 'mut' }, `−${qty(r.qty)} ${r.from}`))
    : h('div', { class: 'amt-r num' }, h('div', {}, `${r.kind === 'buy' ? '+' : '−'}${qty(r.qty)} ${r.coin}`), h('small', { class: 'mut' }, r.usd !== null ? moneyUsd(r.usd) : `${qty(r.value!)} ${r.quote}`));
  const li = h('li', { role: 'button', tabindex: '0', 'aria-expanded': String(histOpen === r.id) },
    icons, h('div', { class: 'grow' }, title, h('small', { class: 'mut' }, histWhen(r.time), ...(r.origin === 'app' ? [] : [' · ', ORIGIN[r.origin] ?? r.origin]))), right);
  const details = () => {
    const rows: [string, string][] = isSwap
      ? [['You gave', `${qty(r.qty)} ${r.from}`], ['You got', `${qty(r.getQty!)} ${r.to}`], ['Rate', `1 ${r.from} = ${qty(r.rate!)} ${r.to}`],
        ...(r.usd !== null ? [['Worth', moneyUsd(r.usd)] as [string, string]] : []),
        ['Fees', r.feeUsd !== null ? moneyUsd(r.feeUsd) : '—'], ['Route', r.legs!.length > 1 ? 'Two orders through USDT' : 'One order']]
      : [['Price', r.quote === 'USDT' || r.quote === 'USDC' ? pxUsd(r.avgPx!) : `${fmtSig(r.avgPx!, 6)} ${r.quote}`], ['Amount', `${qty(r.qty)} ${r.coin}`],
        ['Total', r.usd !== null ? moneyUsd(r.usd) : `${qty(r.value!)} ${r.quote}`],
        ['Fee', r.fee ? `${fmtSig(r.fee, 4)} ${r.feeCcy}${r.feeUsd !== null && r.feeCcy !== 'USDT' ? ` (${moneyUsd(r.feeUsd)})` : ''}` : '—']];
    rows.push(['Date', new Date(r.time).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'medium' })], ['OKX order', (r.legs ?? [r]).map((l) => l.id).join(', ')]);
    return h('dl', { class: 'more' }, ...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', { class: 'num' }, v)]));
  };
  if (histOpen === r.id) li.append(details());
  const toggle = () => { histOpen = histOpen === r.id ? '' : r.id; li.replaceWith(histLi(r)); };
  li.addEventListener('click', toggle);
  li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
  return li;
}

// ---------- settings: interface language and the language you speak to the glasses

let settings: import('./bus').Settings = { lang: 'en', voice: 'app', currency: 'USD' };

/** Voice: read as spoken (its own words) or translated to English by speech-to-text first (one grammar for the rest). */
const VOICE_NATIVE = new Set(['en', 'pt', 'es', 'fr', 'it', 'de']);

function renderSettings() {
  const langSel = $('#set-lang') as HTMLSelectElement, curSel = $('#set-cur') as HTMLSelectElement, voiceSel = $('#set-voice') as HTMLSelectElement;
  if (!langSel.options.length) langSel.replaceChildren(...LANGS.map((l) => h('option', { value: l }, LANG_NAMES[l])));
  langSel.value = settings.lang;
  // currency names in the interface language ("Real brasileiro", "Euro"); the code too, it is what people know
  const names = (() => { try { return new Intl.DisplayNames([locale()], { type: 'currency' }); } catch { return null; } })();
  curSel.replaceChildren(...currencies.map((c) => h('option', { value: c }, `${c} · ${names?.of(c) ?? c}`)));
  curSel.value = settings.currency ?? 'USD';
  voiceSel.replaceChildren(h('option', { value: 'app' }, 'Same as the app'), ...LANGS.map((l) => h('option', { value: l }, LANG_NAMES[l])));
  voiceSel.value = settings.voice;
  const lim = $('#set-limit') as HTMLInputElement;
  if (document.activeElement !== lim) lim.value = settings.maxOrderUsd ? String(settings.maxOrderUsd) : '';
  const v = settings.voice === 'app' ? settings.lang : settings.voice;
  $('#set-voice-note').textContent = VOICE_NATIVE.has(v)
    ? 'Commands in English, Portuguese and Spanish are understood too; this one is heard best.'
    : 'Speech is translated to English first, then read: say it simply ("buy 50 dollars of bitcoin").';
}
let currencies: string[] = ['USD'];

function initSettings() {
  const save = async (patch: Partial<import('./bus').Settings>) => {
    // applied from the answer too (the shared demo account answers without pushing the change to everyone)
    try { settings = await api<import('./bus').Settings>('/api/settings', patch); bus.emit('settings', settings); renderSettings(); }
    catch (e: any) { toast(e.message); }
  };
  $('#set-lang').addEventListener('change', (e) => void save({ lang: (e.target as HTMLSelectElement).value }));
  $('#set-cur').addEventListener('change', (e) => void save({ currency: (e.target as HTMLSelectElement).value }));
  $('#set-voice').addEventListener('change', (e) => void save({ voice: (e.target as HTMLSelectElement).value }));
  $('#set-limit').addEventListener('change', async (e) => {
    const v = (e.target as HTMLInputElement).value.trim();
    await save({ maxOrderUsd: v ? Number(v) : null });
    toast(settings.maxOrderUsd ? `Limit per trade: ${moneyUsd(settings.maxOrderUsd)}` : 'No limit per trade');
  });
  void api<string[]>('/api/currencies').then((c) => { currencies = c; renderSettings(); }).catch(() => {});
  // left of the gear: screen mode and the language flag (the same language setting as here)
  const top = initTopbar({ lang: () => settings?.lang ?? document.documentElement.lang ?? 'en', setLang: (lang) => void save({ lang }), onTheme: recolorChart });
  // the display currency changed: every number on screen again
  bus.on('fx', () => { renderPortfolio(); if (tab === 'chart') { void loadChart(); } if (tab === 'markets') void renderMarkets(); if (tab === 'trade') void renderTrade(); alertHint(); autoHint(); });
  bus.on('settings', (s) => {
    settings = s; renderSettings(); top.drawFlag();
    // numbers already on screen were written in the old language: draw the open forms and tab again
    setTimeout(() => { alertHint(); autoHint(); if (tab === 'trade') void renderTrade(); if (tab === 'markets') void renderMarkets(); if (tab === 'chart') { renderChartHeader(); renderPosition(); } }, 0);
  });
}

// ---------- confirm sheet (mirrors the glasses confirmation)

function showSheet(p: NonNullable<import('./bus').Events['preview']>) {
  const s = p.summary;
  if (s.kind === 'swap') {
    $('#sheet-title').textContent = `Trade ${qty(s.qty)} ${s.from} for ~${qty(s.get ?? 0)} ${s.to}`;
    $('#sheet-detail').textContent = `~${moneyUsd(s.usd)} · 1 ${s.from} = ${qty(s.rate ?? 0)} ${s.to} · ${s.route === 'convert' ? 'OKX Convert, price locked' : s.route === 'order' ? 'one market order' : 'two orders through USDT'}`;
  } else if (s.trigger) {
    $('#sheet-title').textContent = `Auto-buy ${moneyUsd(s.usd)} of ${s.coin}`;
    $('#sheet-detail').textContent = `when the price ${s.direction === 'above' ? 'rises' : 'falls'} to ${pxUsd(s.trigger)} · OKX trigger order`;
  } else {
    $('#sheet-title').textContent = s.byUsd ? `${s.side === 'buy' ? 'Buy' : 'Sell'} ${moneyUsd(s.usd)} of ${s.coin}` : `${s.side === 'buy' ? 'Buy' : 'Sell'} ${qty(s.qty)} ${s.coin}`;
    $('#sheet-detail').textContent = `${s.byUsd ? `~${qty(s.qty)} ${s.coin}` : `~${moneyUsd(s.usd)}`} at ${pxUsd(s.price)} · fee ~${moneyUsd(s.fee, 3)}`;
  }
  if ($('#sheet').hidden) { sheetOpener = document.activeElement as HTMLElement | null; $('#sheet').hidden = false; if (!matchMedia('(pointer: coarse)').matches) ($('#sheet-ok') as HTMLElement).focus(); }
  const tick = () => {
    const left = Math.max(0, p.until - Date.now());
    $('#sheet-bar').style.width = `${(left / p.total) * 100}%`;
    $('#sheet-left').textContent = `${Math.ceil(left / 1000)}s`;
  };
  tick(); clearInterval(sheetTimer); sheetTimer = setInterval(tick, 250);
}
let sheetOpener: HTMLElement | null = null;
function hideSheet() {
  $('#sheet').hidden = true; clearInterval(sheetTimer);
  if (sheetOpener && document.activeElement && $('#sheet').contains(document.activeElement)) sheetOpener.focus?.();
  sheetOpener = null;
}

// ---------- amount keypad (mirrors the glasses: what you type shows on the lens as you type)

let typed = '';
let padState: import('./bus').Amount | null = null;

function renderPad(a: import('./bus').Amount) {
  const usd = a.mode === 'usd' ? a.value : (a.value / 100) * a.holdQty * a.price;
  const coinQty = a.price ? usd / a.price : 0;
  $('#pad').hidden = false;
  $('#pad-title').textContent = `${a.side === 'buy' ? 'Buy' : 'Sell'} ${a.coin}`;
  $('#pad-mode').hidden = a.side !== 'sell';
  document.querySelectorAll<HTMLElement>('#pad-mode [data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === a.mode)));
  const shown = typed !== '' && Number(typed) === a.value ? typed : String(a.value);
  $('#pad-value').textContent = a.mode === 'pct' ? shown + '%' : '$' + shown;
  $('#pad-sub').textContent = a.side === 'buy'
    ? `~${qty(coinQty)} ${a.coin} · you have ${moneyUsd(a.cash)}`
    : `~${qty(coinQty)} ${a.coin} · ~${moneyUsd(usd)} · you hold ${qty(a.holdQty)}`;
  const allUsd = Math.floor(a.holdQty * a.price * 100) / 100;
  const chips: [string, number][] = a.mode === 'pct'
    ? [['25%', 25], ['50%', 50], ['75%', 75], ['All', 100]]
    : a.side === 'buy'
      ? [['$10', 10], ['$50', 50], ['$100', 100], ['Max', a.max]]
      : [['$10', 10], ['$50', 50], ['$100', 100], ['All', allUsd]];
  $('#pad-chips').replaceChildren(...chips.map(([label, v]) => {
    const b = h('button', { class: 'btn' }, label);
    b.addEventListener('click', () => { typed = String(v); bus.actions?.setAmount(v); });
    return b;
  }));
  ($('#pad-go') as HTMLButtonElement).disabled = !(a.value > 0);
}

function key(k: string) {
  if (!padState) return;
  if (typed && Number(typed) !== padState.value) typed = ''; // the amount moved elsewhere: start from what is shown
  if (k === 'del') typed = typed.slice(0, -1);
  else if (k === '.') { if (padState.mode === 'pct' || typed.includes('.')) return; typed = (typed || '0') + '.'; }
  else { if (typed === '0') typed = ''; if (/\.\d\d$/.test(typed)) return; typed += k; }
  bus.actions?.setAmount(Number(typed || '0'));
}

// ---------- init

/** Fields in forms: the keyboard would cover them (the page doesn't shrink), so the page gets room and the field
 * scrolls to the upper part of the screen. */
function liftFields() {
  document.addEventListener('focusin', (e) => {
    const el = e.target as HTMLElement;
    if (!touch() || !el.matches('main input, main textarea')) return;
    document.body.classList.add('typing');
    setTimeout(() => el.scrollIntoView({ block: 'start', behavior: 'smooth' }), 250);
  });
  document.addEventListener('focusout', (e) => {
    if ((e.target as HTMLElement).matches('main input, main textarea')) setTimeout(() => {
      if (!(document.activeElement as HTMLElement | null)?.matches('main input, main textarea')) document.body.classList.remove('typing');
    }, 300);
  });
}

// ---------- news: OKX's news and sentiment on your coins (or all), as OKX writes them

type NewsItem = { id: string; time: number; title: string; summary: string; url: string; importance: 'high' | 'normal'; coins: { ccy: string; sentiment: string }[]; source: string };
let newsScope: 'mine' | 'all' = 'mine';
let newsSeq = 0;
function ago(ms: number): string {
  const m = Math.max(1, Math.round((Date.now() - ms) / 60_000));
  if (m < 60) return '{n} min ago'.replace('{n}', String(m));
  const h = Math.round(m / 60);
  return h < 48 ? '{n} h ago'.replace('{n}', String(h)) : '{n} days ago'.replace('{n}', String(Math.round(h / 24)));
}
async function renderNews() {
  const seq = ++newsSeq;
  const list = $('#news-list');
  document.querySelectorAll<HTMLElement>('#news-scope [data-scope]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.scope === newsScope)));
  if (!list.children.length || list.dataset.scope !== newsScope) list.replaceChildren(h('li', { class: 'mut' }, 'Loading news...'));
  const items = await api<NewsItem[]>(`/api/news?scope=${newsScope}`).catch((e) => e as Error);
  if (seq !== newsSeq) return; // a newer render (scope changed) owns the list
  list.dataset.scope = newsScope;
  if (items instanceof Error) { list.replaceChildren(h('li', { class: 'mut' }, `Couldn't load the news: ${items.message}`)); return; }
  $('#news-source').textContent = items[0]?.source === 'okx-announcements' ? 'OKX announcements' : 'OKX news';
  if (!items.length) { list.replaceChildren(h('li', { class: 'mut' }, newsScope === 'mine' ? 'No recent news on your coins. See All.' : 'No news right now.')); return; }
  list.replaceChildren(...items.slice(0, 30).map((n) => {
    const meta = h('div', { class: 'meta' }, ago(n.time));
    if (n.importance === 'high') meta.append(h('span', { class: 'hot' }, 'Important'));
    for (const c of n.coins.slice(0, 4)) meta.append(h('span', { class: `tag ${c.sentiment}`, title: c.sentiment }, `${c.ccy}${c.sentiment === 'bullish' ? ' ▲' : c.sentiment === 'bearish' ? ' ▼' : ''}`));
    const li = h('li', {}, meta, h('h3', {}, n.title));
    if (n.summary && n.summary !== n.title) li.append(h('p', {}, n.summary));
    if (n.url) { let host = ''; try { host = new URL(n.url).hostname.replace(/^www\./, ''); } catch { /* shown without it */ }
      li.append(h('a', { href: n.url, target: '_blank', rel: 'noopener noreferrer' }, host ? `Source · ${host}` : 'Source')); }
    return li;
  }));
}

/**
 * Links that leave the app. Inside the Even app's WebView a link replaces this page with the site and there is no
 * way back (no back button, no new window); the only exit was closing the app. So there, a link out copies the
 * address instead (open it in a browser). In a normal browser links work as usual.
 */
function guardLinksOut() {
  if (!(window as any).flutter_inappwebview) return;
  document.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a) return;
    let u: URL;
    try { u = new URL(a.href, location.href); } catch { return; }
    if (u.origin === location.origin) return;
    e.preventDefault();
    e.stopPropagation();
    void copyText(u.href).then((ok) => toast(ok ? 'Link copied. Open it in your browser' : u.href));
  }, true);
}
async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* older WebViews: the textarea way */ }
  const t = document.createElement('textarea');
  t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;opacity:0;top:0';
  document.body.append(t); t.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* not allowed */ }
  t.remove();
  return ok;
}

export function initPhone() {
  guardLinksOut();
  $('#sign-out').onclick = () => void signOut();
  document.querySelectorAll<HTMLElement>('#news-scope [data-scope]').forEach((b) => (b.onclick = () => { newsScope = b.dataset.scope as 'mine' | 'all'; void renderNews(); }));
  void mountAccount($('#acct'));
  liftFields();
  initTrade();
  initSettings();
  document.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab as Tab)));
  document.querySelectorAll<HTMLElement>('[data-bar]').forEach((b) => b.addEventListener('click', () => { bar = b.dataset.bar as typeof bar; void loadChart(); }));
  $('#reading-toggle').addEventListener('click', () => { readingOn = !readingOn; void applyReading(); });
  // phone microphone through the Even SDK: press and hold to talk
  const mic = $('#mic');
  if (bus.actions?.hasMic()) mic.hidden = false;
  const down = (e: Event) => { e.preventDefault(); mic.classList.add('on'); mic.textContent = 'Listening... release to send'; bus.actions?.listen(true); };
  const up = () => { if (!mic.classList.contains('on')) return; mic.classList.remove('on'); mic.textContent = 'Hold to talk'; bus.actions?.listen(false); };
  mic.addEventListener('pointerdown', down);
  mic.addEventListener('pointerup', up); mic.addEventListener('pointerleave', up); mic.addEventListener('pointercancel', up);
  $('#form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $<HTMLInputElement>('#cmd');
    if (input.value.trim()) void bus.actions?.command(input.value.trim());
    input.value = '';
  });
  document.querySelectorAll<HTMLButtonElement>('[data-gesture]').forEach((b) => b.addEventListener('click', () => bus.actions?.gesture(b.dataset.gesture as any)));
  $('#menu').addEventListener('click', (e) => { const id = (e.target as HTMLElement).dataset.menu; if (id) void bus.actions?.menuItem(Number(id)); });
  $('#sheet-ok').addEventListener('click', () => void bus.actions?.confirm());
  $('#sheet-no').addEventListener('click', () => void bus.actions?.cancel());
  wireRules();

  bus.on('portfolio', (p) => {
    portfolio = p;
    applyMode(p.mode);
    renderPortfolio();
    if (tab === 'chart') renderPosition();
  });
  let lastPaint = 0;
  bus.on('tick', (t) => {
    live.set(t.instId, t);
    if (t.instId === `${chartCoin}-USDT`) { liveCandle(t.last); renderChartHeader(); }
    if (tab === 'portfolio' && Date.now() - lastPaint > 1000) { lastPaint = Date.now(); renderPortfolio(); }
  });
  bus.on('alert', (a) => toast(a.text.startsWith('Auto-buy') ? a.text : `Alert · ${a.text}`));
  bus.on('rules', () => { if (tab === 'alerts') void renderAlerts(); if (tab === 'auto') void renderAuto(); });
  bus.on('preview', (p) => { if (p) { pickDone?.(null); showSheet(p); } else hideSheet(); });
  bus.on('amount', (a) => {
    if (!a) { padState = null; typed = ''; $('#pad').hidden = true; return; }
    if (!padState || padState.side !== a.side || padState.coin !== a.coin || padState.mode !== a.mode) typed = '';
    padState = a;
    renderPad(a);
  });
  document.querySelectorAll<HTMLElement>('[data-key]').forEach((b) => b.addEventListener('click', () => key(b.dataset.key!)));
  document.querySelectorAll<HTMLElement>('#pad-mode [data-mode]').forEach((b) => b.addEventListener('click', () => {
    typed = '';
    const m = b.dataset.mode as 'usd' | 'pct';
    bus.actions?.setAmount(m === 'pct' ? 25 : 10, m);
  }));
  $('#pad-go').addEventListener('click', () => bus.actions?.submitAmount());
  $('#pad-close').addEventListener('click', () => bus.actions?.closeAmount());
  // a tap anywhere outside the keypad closes it (the button that opened it opens it again on its own click)
  document.addEventListener('pointerdown', (e) => {
    if (!padState || $('#pad').hidden) return;
    if (!(e.target as HTMLElement).closest('#pad')) bus.actions?.closeAmount();
  }, true);
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  $('#coin-search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { searchTerm = (e.target as HTMLInputElement).value.trim(); coinsShown = 40; void renderMarkets(); }, 250);
  });
  $('#more-coins').addEventListener('click', () => { coinsShown += 40; void renderMarkets(); });
  bus.on('watchlist', (list) => { watchSet = new Set(list); if (tab === 'markets') void renderMarkets(); if (tab === 'chart') renderCoinPicker(); });
  bus.on('order', (o) => { if (tab === 'chart' && o.coin === chartCoin) void loadChart(); });
  bus.on('log', (s) => {
    const li = h('li', {}, `${new Date().toTimeString().slice(0, 8)}  ${s}`);
    $('#log').prepend(li);
  });
  // the server never answered: show what there is rather than a blank page
  setTimeout(() => document.body.classList.remove('booting'), 10_000);
  // ?tab=markets opens a tab directly (handy for checks and links)
  const first = new URLSearchParams(location.search).get('tab') as Tab | null;
  setTab(first && document.querySelector(`[data-tab="${first}"]`) ? first : 'portfolio');
}
