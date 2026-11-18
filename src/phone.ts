// Phone surface: a small trading dashboard (Portfolio, Chart, Alerts, Glasses).
// Charts use TradingView Lightweight Charts (Apache-2.0); the attribution logo stays on, as its license asks.
import {
  CandlestickSeries, HistogramSeries, LineSeries, LineStyle, createChart, createSeriesMarkers,
  type IChartApi, type IPriceLine, type ISeriesApi, type ISeriesMarkersPluginApi, type Time, type UTCTimestamp,
} from 'lightweight-charts';
import { api, bus, type Portfolio, type Row } from './bus';

type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
type Fill = { time: number; side: 'buy' | 'sell'; px: number; qty: number };
type Alert = { id: string; kind: 'price' | 'move'; coin: string; direction?: string; price?: number; pct?: number; windowMs?: number };
type Tab = 'portfolio' | 'chart' | 'markets' | 'alerts' | 'glasses';

const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const h = (tag: string, attrs: Record<string, string> = {}, ...kids: (Node | string)[]) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k === 'class' ? (el.className = v) : el.setAttribute(k, v);
  el.append(...kids);
  return el;
};
const money = (n: number, d = 2) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
// tiny prices (PEPE ~0.0000037) keep 3 significant digits
const px = (n: number) => { const d = n >= 1000 ? 1 : n >= 1 ? 2 : n > 0 ? Math.min(12, 2 - Math.floor(Math.log10(n))) : 2; return '$' + n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); };
const pct = (r: number) => `${r >= 0 ? '+' : '−'}${(Math.abs(r) * 100).toFixed(2)}%`;
const tone = (r: number) => (Math.abs(r) < 0.00005 ? 'flat' : r > 0 ? 'up' : 'down');
const qty = (n: number) => String(Number(n.toPrecision(5)));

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
const chgOf = (r: Row) => { const l = live.get(`${r.ccy}-USDT`); return l ? l.last / l.open24h - 1 : r.chg24h; };

// ---------- shell

function setTab(t: Tab) {
  tab = t;
  document.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.tab === t)));
  document.querySelectorAll<HTMLElement>('[data-view]').forEach((v) => (v.hidden = v.dataset.view !== t));
  if (t === 'chart') void loadChart();
  if (t === 'alerts') void renderAlerts();
  if (t === 'markets') void renderMarkets();
}

function toast(text: string) {
  const el = h('div', { class: 'toast', role: 'status' }, text);
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 6000);
}

// ---------- portfolio

function renderPortfolio() {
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
    const seg = h('span', { title: `${r.ccy} ${((valueOf(r) / total) * 100).toFixed(1)}%` });
    seg.style.flexGrow = String(valueOf(r));
    seg.style.background = `var(--c${i % 5})`;
    return seg;
  }));
  $('#alloc-legend').replaceChildren(...portfolio.rows.map((r, i) =>
    h('span', {}, h('i', { style: `background:var(--c${i % 5})` }), `${r.ccy} ${((valueOf(r) / total) * 100).toFixed(0)}%`)));

  const tbody = $('#holdings');
  tbody.replaceChildren(...portfolio.rows.map((r) => {
    const tr = h('tr', { tabindex: '0', 'data-coin': r.ccy },
      h('td', {}, h('div', { class: 'coin' }, h('span', { class: 'cav' }, r.ccy.slice(0, 3)), h('div', {}, h('b', {}, r.ccy), h('small', { class: 'mut num' }, `${qty(r.qty)}`)))),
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

async function loadChart() {
  ensureChart();
  renderCoinPicker();
  const coin = chartCoin;
  const [rows, fills, alerts] = await Promise.all([
    api<Candle[]>(`/api/candles?coin=${coin}&bar=${bar}&limit=300`).catch(() => []),
    api<Fill[]>(`/api/fills?coin=${coin}`).catch(() => []),
    api<Alert[]>('/api/alerts').catch(() => []),
  ]);
  if (coin !== chartCoin || !candles || !volume) return;
  const ref = rows.at(-1)?.close ?? 1;
  const precision = ref >= 1000 ? 1 : ref >= 1 ? 2 : 6;
  candles.applyOptions({ priceFormat: { type: 'price', precision, minMove: 1 / 10 ** precision } });
  // axis like "64,000" rather than "64000.0"
  chart?.applyOptions({ localization: { priceFormatter: (p: number) => p.toLocaleString('en-US', { maximumFractionDigits: precision }) } });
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
  for (const a of alerts.filter((x) => x.kind === 'price' && x.coin === coin)) {
    priceLines.push(candles.createPriceLine({ price: a.price!, color: css('--warn'), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `alert ${a.direction}` }));
  }
  chart?.timeScale().setVisibleLogicalRange({ from: Math.max(0, bars.length - 120), to: bars.length + 10 }); // a little room on the right
  void applyReading();
  renderChartHeader();
  renderPosition();
}

/** Chart reading (same engine as the glasses): zones as dashed levels, trend line, plain sentences. */
async function applyReading() {
  if (!candles || !chart) return;
  for (const l of readingLines) candles.removePriceLine(l);
  readingLines = [];
  trendSeries?.setData([]);
  $('#reading-card').hidden = !readingOn;
  $('#reading-toggle').setAttribute('aria-pressed', String(readingOn));
  if (!readingOn) return;
  const key = `${chartCoin}:${bar}`;
  const r = await api<Reading>(`/api/analysis?coin=${chartCoin}&bar=${bar}`).catch(() => null);
  if (!r || key !== `${chartCoin}:${bar}` || !readingOn) return;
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

function renderCoinPicker() {
  const coins = [...new Set([...(portfolio?.rows.map((r) => r.ccy) ?? []), ...watchSet])].filter((c) => c !== 'USDT');
  $('#coin-picker').replaceChildren(...coins.map((c) => {
    const b = h('button', { class: 'seg', 'aria-pressed': String(c === chartCoin) }, c);
    b.addEventListener('click', () => { chartCoin = c; bus.actions?.focusCoin(c); void loadChart(); });
    return b;
  }));
  document.querySelectorAll<HTMLElement>('[data-bar]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.bar === bar)));
}

function renderChartHeader() {
  const l = live.get(`${chartCoin}-USDT`);
  const last = l?.last ?? lastCandle?.close;
  $('#chart-coin').textContent = `${chartCoin} / USDT`;
  $('#chart-price').textContent = last ? px(last) : '…';
  const chip = $('#chart-chg');
  if (l) { const c = l.last / l.open24h - 1; chip.textContent = `${pct(c)} 24h`; chip.className = `chip ${tone(c)}`; }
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
  if (!lastCandle || !candles) return;
  lastCandle = { ...lastCandle, close: last, high: Math.max(lastCandle.high, last), low: Math.min(lastCandle.low, last) };
  bars[bars.length - 1] = lastCandle;
  candles.update({ time: lastCandle.time as UTCTimestamp, open: lastCandle.open, high: lastCandle.high, low: lastCandle.low, close: lastCandle.close });
}

// ---------- markets: your watchlist + every coin on OKX (search, ☆ to follow)

type CoinRow = { coin: string; last: number; chg24h: number; fav?: boolean };
let watchSet = new Set<string>(['BTC', 'ETH', 'SOL']);
let coinsShown = 40;
let searchTerm = '';

function coinLi(c: CoinRow) {
  const fav = watchSet.has(c.coin);
  const star = h('button', { class: `star${fav ? ' on' : ''}`, 'aria-label': fav ? `Remove ${c.coin} from watchlist` : `Add ${c.coin} to watchlist` }, fav ? '★' : '☆');
  star.addEventListener('click', (e) => { e.stopPropagation(); void toggleFav(c.coin); });
  const li = h('li', {}, star, h('b', {}, c.coin), h('span', { class: 'num r' }, px(c.last)), h('span', { class: `num r ${tone(c.chg24h)}` }, pct(c.chg24h)));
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

async function renderMarkets() {
  const term = searchTerm;
  const [watch, all] = await Promise.all([
    api<CoinRow[]>('/api/watchlist').catch(() => []),
    api<{ total: number; rows: CoinRow[] }>(`/api/coins?q=${encodeURIComponent(term)}&limit=${coinsShown}`).catch(() => ({ total: 0, rows: [] })),
  ]);
  if (term !== searchTerm) return;
  watchSet = new Set(watch.map((r) => r.coin));
  $('#watch-list').replaceChildren(...(watch.length ? watch.map(coinLi) : [h('li', { class: 'mut' }, 'Nothing saved yet. Tap ☆ on any coin below.')]));
  $('#all-coins').replaceChildren(...(all.rows.length ? all.rows.map(coinLi) : [h('li', { class: 'mut' }, 'No coin matches.')]));
  $('#more-coins').hidden = all.total <= coinsShown;
}

// ---------- alerts

async function renderAlerts() {
  const alerts = await api<Alert[]>('/api/alerts').catch(() => []);
  $('#alert-list').replaceChildren(...(alerts.length ? alerts.map((a) => {
    const rm = h('button', { class: 'icon-btn', 'aria-label': 'Remove alert' }, '×');
    rm.addEventListener('click', async () => { await api('/api/alerts/remove', { id: a.id }); void renderAlerts(); });
    const label = a.kind === 'price' ? `${a.coin} ${a.direction} ${px(a.price!)}` : `${a.coin} moves ${(a.pct! * 100).toFixed(0)}% in ${Math.round(a.windowMs! / 60000)} min`;
    return h('li', {}, h('span', { class: 'dot' }), h('span', { class: 'grow' }, label), h('small', { class: 'mut' }, a.kind === 'price' ? 'once' : 'repeats'), rm);
  }) : [h('li', { class: 'mut' }, 'No alerts yet.')]));
}

// ---------- confirm sheet (mirrors the glasses confirmation)

function showSheet(p: NonNullable<import('./bus').Events['preview']>) {
  const s = p.summary;
  $('#sheet-title').textContent = s.byUsd ? `${s.side === 'buy' ? 'Buy' : 'Sell'} ${money(s.usd)} of ${s.coin}` : `${s.side === 'buy' ? 'Buy' : 'Sell'} ${qty(s.qty)} ${s.coin}`;
  $('#sheet-detail').textContent = `${s.byUsd ? `~${qty(s.qty)} ${s.coin}` : `~${money(s.usd)}`} at ${px(s.price)} · fee ~${money(s.fee, 3)}`;
  $('#sheet').hidden = false;
  const tick = () => {
    const left = Math.max(0, p.until - Date.now());
    $('#sheet-bar').style.width = `${(left / p.total) * 100}%`;
    $('#sheet-left').textContent = `${Math.ceil(left / 1000)}s`;
  };
  tick(); clearInterval(sheetTimer); sheetTimer = setInterval(tick, 250);
}
function hideSheet() { $('#sheet').hidden = true; clearInterval(sheetTimer); }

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
    ? `~${qty(coinQty)} ${a.coin} · you have ${money(a.cash)}`
    : `~${qty(coinQty)} ${a.coin} · ~${money(usd)} · you hold ${qty(a.holdQty)}`;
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
  if (k === 'del') typed = typed.slice(0, -1);
  else if (k === '.') { if (padState.mode === 'pct' || typed.includes('.')) return; typed = (typed || '0') + '.'; }
  else { if (typed === '0') typed = ''; if (/\.\d\d$/.test(typed)) return; typed += k; }
  bus.actions?.setAmount(Number(typed || '0'));
}

// ---------- init

export function initPhone() {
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
  $('#alert-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target as HTMLFormElement;
    const data = Object.fromEntries(new FormData(f)) as Record<string, string>;
    try { await api('/api/alerts/add', { coin: data.coin, direction: data.direction, price: Number(data.price) }); f.reset(); void renderAlerts(); toast('Alert set'); }
    catch (err: any) { toast(err.message); }
  });

  bus.on('portfolio', (p) => {
    portfolio = p;
    renderPortfolio();
    const sel = $<HTMLSelectElement>('#alert-coin');
    const coins = [...new Set([...p.rows.map((r) => r.ccy), 'BTC', 'ETH', 'SOL'])].filter((c) => c !== 'USDT');
    sel.replaceChildren(...coins.map((c) => h('option', { value: c }, c)));
    if (tab === 'chart') renderPosition();
  });
  let lastPaint = 0;
  bus.on('tick', (t) => {
    live.set(t.instId, t);
    if (t.instId === `${chartCoin}-USDT`) { liveCandle(t.last); renderChartHeader(); }
    if (Date.now() - lastPaint > 1000) { lastPaint = Date.now(); renderPortfolio(); }
  });
  bus.on('alert', (a) => { toast(`Alert · ${a.text}`); if (tab === 'alerts') void renderAlerts(); });
  bus.on('preview', (p) => (p ? showSheet(p) : hideSheet()));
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
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  $('#coin-search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { searchTerm = (e.target as HTMLInputElement).value.trim(); coinsShown = 40; void renderMarkets(); }, 250);
  });
  $('#more-coins').addEventListener('click', () => { coinsShown += 40; void renderMarkets(); });
  bus.on('watchlist', (list) => { watchSet = new Set(list); if (tab === 'markets') void renderMarkets(); });
  bus.on('order', (o) => { if (tab === 'chart' && o.coin === chartCoin) void loadChart(); });
  bus.on('log', (s) => {
    const li = h('li', {}, `${new Date().toTimeString().slice(0, 8)}  ${s}`);
    $('#log').prepend(li);
  });
  setTab('portfolio');
}
