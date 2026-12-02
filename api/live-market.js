/**
 * BrightSignal — POST/GET /api/live-market
 *   /api/live-market                      -> all 24 pairs + candles + stats
 *   /api/live-market?symbol=EURUSD        -> one pair
 *   /api/live-market?health=1             -> tiny health probe
 * Data: Yahoo Finance (15m candles) + Swissquote (live bid/ask for FX & metals).
 */
const PAIRS_SRC = [
  ["XAUUSD", "GC=F", "XAU/USD", 0.1, 2], ["EURUSD", "EURUSD=X", "EUR/USD", 0.0001, 5],
  ["GBPUSD", "GBPUSD=X", "GBP/USD", 0.0001, 5], ["USDJPY", "JPY=X", "USD/JPY", 0.01, 3],
  ["BTCUSD", "BTC-USD", null, 1, 2], ["ETHUSD", "ETH-USD", null, 0.1, 2],
  ["XAGUSD", "SI=F", "XAG/USD", 0.01, 3], ["AUDUSD", "AUDUSD=X", "AUD/USD", 0.0001, 5],
  ["USDCAD", "CAD=X", "USD/CAD", 0.0001, 5], ["USDCHF", "CHF=X", "USD/CHF", 0.0001, 5],
  ["NZDUSD", "NZDUSD=X", "NZD/USD", 0.0001, 5], ["GBPJPY", "GBPJPY=X", "GBP/JPY", 0.01, 3],
  ["EURJPY", "EURJPY=X", "EUR/JPY", 0.01, 3], ["EURGBP", "EURGBP=X", "EUR/GBP", 0.0001, 5],
  ["AUDJPY", "AUDJPY=X", "AUD/JPY", 0.01, 3], ["EURAUD", "EURAUD=X", "EUR/AUD", 0.0001, 5],
  ["GBPAUD", "GBPAUD=X", "GBP/AUD", 0.0001, 5], ["SOLUSD", "SOL-USD", null, 0.1, 2],
  ["XRPUSD", "XRP-USD", null, 0.001, 4], ["US30", "^DJI", null, 0.1, 2],
  ["NAS100", "^NDX", null, 0.1, 2], ["US500", "^GSPC", null, 0.1, 2],
  ["AAPL", "AAPL", null, 0.01, 2], ["TSLA", "TSLA", null, 0.01, 2],
  // energy: crude oil & natural gas futures
  ["USOIL", "CL=F", null, 0.01, 2], ["UKOIL", "BZ=F", null, 0.01, 2],
  ["NATGAS", "NG=F", null, 0.001, 3], ["GASOLINE", "RB=F", null, 0.0001, 4],
];
const PAIRS = PAIRS_SRC.map((p) => ({ sym: p[0], yf: p[1], sq: p[2], pip: p[3] }));
// Real volume source (Yahoo's 15m feed often returns no volume)
const BN = { BTCUSD: "BTCUSDT", ETHUSD: "ETHUSDT", SOLUSD: "SOLUSDT", XRPUSD: "XRPUSDT", XAUUSD: "PAXGUSDT" };

async function binanceVolumes(sym) {
  const s = BN[sym];
  if (!s) return null;
  try {
    const k = await getJSON("https://data-api.binance.vision/api/v3/klines?symbol=" + s + "&interval=15m&limit=210", 6000);
    if (!Array.isArray(k) || k.length < 30) return null;
    return k.map((x) => Math.round(Number(x[5]) || 0));
  } catch (e) {
    return null;
  }
}

function json(res, code, body, cache) {
  res.statusCode = code;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", cache || "no-store");
  res.end(JSON.stringify(body));
}

async function getJSON(u, t) {
  const c = new AbortController();
  const id = setTimeout(() => c.abort(), t || 8000);
  try {
    const r = await fetch(u, { signal: c.signal, headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return await r.json();
  } finally {
    clearTimeout(id);
  }
}

async function candles(p) {
  const d = await getJSON("https://query1.finance.yahoo.com/v8/finance/chart/" + encodeURIComponent(p.yf) + "?interval=15m&range=5d");
  const q = d.chart.result[0].indicators.quote[0];
  const v = q.volume || [];
  const o = [];
  for (let i = 0; i < q.close.length; i++) {
    const a = q.open[i], b = q.high[i], c = q.low[i], e = q.close[i];
    if (a == null || b == null || c == null || e == null) continue;
    o.push([+a.toFixed(5), +b.toFixed(5), +c.toFixed(5), +e.toFixed(5), Math.round(v[i] || 100)]);
  }
  return o.slice(-210);
}

async function quote(p) {
  if (!p.sq) return null;
  const d = await getJSON("https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/" + p.sq, 5000);
  const s = d && d[0] && d[0].spreadProfilePrices && d[0].spreadProfilePrices[0];
  if (!s) return null;
  const bid = +s.bid, ask = +s.ask;
  if (!isFinite(bid) || !isFinite(ask)) return null;
  return { bid: bid, ask: ask, spread: Math.round(((ask - bid) / p.pip) * 10) / 10 };
}

async function pair(p, keep) {
  const r = await Promise.allSettled([candles(p), quote(p)]);
  const c = r[0].status === "fulfilled" ? r[0].value : [];
  const q = r[1].status === "fulfilled" ? r[1].value : null;
  let bid = q ? q.bid : null;
  if (c.length) {
    if (bid == null) bid = c[c.length - 1][3];
    else {
      const l = c[c.length - 1];
      l[3] = bid;
      if (bid > l[1]) l[1] = bid;
      if (bid < l[2]) l[2] = bid;
    }
  }
  if (bid == null && !c.length) return null;
  const out = c.slice(-(keep || 210));
  const vols = await binanceVolumes(p.sym);
  if (vols) {
    const off = Math.max(0, vols.length - out.length);
    for (let i = 0; i < out.length; i++) {
      const v = vols[off + i];
      if (v) out[i][4] = v;
    }
  }
  return { sym: p.sym, bid: bid, ask: q ? q.ask : null, spread: q ? q.spread : null, candles: out, ts: Math.floor(Date.now() / 1000) };
}

async function many(ps, keep) {
  const s = await Promise.allSettled(ps.map((p) => pair(p, keep)));
  const out = {};
  for (const r of s) if (r.status === "fulfilled" && r.value) out[r.value.sym] = r.value;
  return out;
}

function ema(v, n) {
  const k = 2 / (n + 1);
  let e = v[0];
  const o = [e];
  for (let i = 1; i < v.length; i++) {
    e = v[i] * k + e * (1 - k);
    o.push(e);
  }
  return o;
}

function rsi(v, n) {
  let g = 0, l = 0;
  for (let i = 1; i <= n && i < v.length; i++) {
    const d = v[i] - v[i - 1];
    if (d >= 0) g += d; else l -= d;
  }
  let rs = l === 0 ? 100 : g / l;
  const out = [100 - 100 / (1 + rs)];
  for (let i = n + 1; i < v.length; i++) {
    const d = v[i] - v[i - 1];
    g = (g * (n - 1) + (d > 0 ? d : 0)) / n;
    l = (l * (n - 1) + (d < 0 ? -d : 0)) / n;
    rs = l === 0 ? 100 : g / l;
    out.push(100 - 100 / (1 + rs));
  }
  return out;
}

/* Wilder ADX(14) — normalised 0..100 */
function adx(c, n) {
  if (!c || c.length < n * 2 + 2) return 0;
  const tr = [], pdm = [], ndm = [];
  for (let i = 1; i < c.length; i++) {
    const h = c[i][1], l = c[i][2], ph = c[i - 1][1], pl = c[i - 1][2], pc = c[i - 1][3];
    tr.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
    const up = h - ph, dn = pl - l;
    pdm.push(up > dn && up > 0 ? up : 0);
    ndm.push(dn > up && dn > 0 ? dn : 0);
  }
  // Wilder smoothing (running sum), then DI+ / DI- in percent
  const smooth = (a) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += a[i];
    const out = [[s, a.slice(0, n)]];
    for (let i = n; i < a.length; i++) {
      s = s - s / n + a[i];
      out.push([s, null]);
    }
    return out;
  };
  const t = smooth(tr), p = smooth(pdm), m = smooth(ndm);
  const dx = [];
  for (let i = 0; i < t.length; i++) {
    const tv = t[i][0];
    const dip = tv ? (100 * p[i][0]) / tv : 0;
    const dim = tv ? (100 * m[i][0]) / tv : 0;
    const s = dip + dim;
    dx.push(s > 0 ? (100 * Math.abs(dip - dim)) / s : 0);
  }
  if (dx.length < n) return 0;
  // Wilder average of DX -> ADX
  let a = 0;
  for (let i = 0; i < n; i++) a += dx[i];
  a = a / n;
  for (let i = n; i < dx.length; i++) a = (a * (n - 1) + dx[i]) / n;
  return Math.round(a * 10) / 10;
}

function stats(c) {
  if (!c || c.length < 25) return null;
  const cl = c.map((k) => k[3]);
  const last = cl[cl.length - 1];
  const L = (a) => a[a.length - 1];
  const f = (x) => Math.round(x * 1e5) / 1e5;
  const e200 = ema(cl, Math.min(200, cl.length)), e50 = ema(cl, 50), e21 = ema(cl, 21), e9 = ema(cl, 9);
  const r = rsi(cl, 14);
  return {
    e200: f(L(e200)), e50: f(L(e50)), e21: f(L(e21)), e9: f(L(e9)),
    rsi: Math.round(L(r) * 10) / 10, adx: adx(c, 14), bars: c.length,
    trend: last > L(e200) ? "UP" : "DOWN", htf: last > L(e50) ? "UP" : "DOWN",
  };
}

async function handler(req, res) {
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,OPTIONS");
    return res.end();
  }
  const url = new URL(req.url, "http://localhost");
  const q = {};
  url.searchParams.forEach((v, k) => (q[k] = v));
  const sym = (q.symbol || "").toString().toUpperCase();
  const health = !!q.health;
  const now = Math.floor(Date.now() / 1000);
  try {
    let targets = PAIRS;
    if (sym) {
      targets = PAIRS.filter((p) => p.sym === sym);
      if (!targets.length) return json(res, 404, { status: "error", error: "unknown symbol" });
    }
    const data = await many(health ? targets.slice(0, 6) : targets, 210);
    const syms = Object.keys(data);
    const ready = syms.filter((s) => data[s].candles.length > 0).length;
    if (health) return json(res, 200, { status: ready >= 4 ? "ok" : ready ? "warming" : "down", pairs: syms.length, pairs_with_candles: ready, ts: now });
    const pairs = {};
    for (const k of syms) {
      const d = data[k];
      pairs[k] = { bid: d.bid, ask: d.ask, spread: d.spread, ts: d.ts, candles: d.candles, stats: stats(d.candles) };
    }
    return json(res, 200, { status: "ok", source: "yahoo+swissquote", ts: now, pairs: pairs },
      "public, s-maxage=8, stale-while-revalidate=30");
  } catch (e) {
    return json(res, 502, { status: "error", error: String((e && e.message) || e) });
  }
}

module.exports = handler;
