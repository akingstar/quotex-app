// Pure rules for live paper records (also used by tests).
const recKey = (x) => `${x.s}|${x.dur}|${x.bar}`;
// trades: Binance aggTrades. Last real trade at or before `at`, at most maxAge ms old.
function priceAt(trades, at, maxAge) {
  let best = null;
  for (const t of trades) if (t.T <= at && (!best || t.T >= best.T)) best = t;
  return best && at - best.T <= maxAge ? { p: +best.p, T: best.T } : null;
}
const maxAge = (dur) => Math.min(3000, dur * 100);
const isStale = (tick, now) => !tick || now - tick.T > 3000;
const isLate = (now, barStart, dur) => now - barStart > Math.max(1500, dur * 150);
const result = (sig, entry, exit) =>
  entry == null || exit == null ? 'UNVERIFIED' : exit === entry ? 'DRAW' : (exit > entry) === (sig === 'CALL') ? 'WIN' : 'LOSS';
const done = (x) => x.res === 'WIN' || x.res === 'LOSS';
// Calibrated probability = live win rate of earlier signals with a similar raw score.
function calibrate(list, raw) {
  const near = list.filter((x) => x.kind === 'live' && done(x) && Math.abs(x.raw - raw) <= 5);
  if (near.length < 30) return null;
  return (near.filter((x) => x.res === 'WIN').length + 1) / (near.length + 2);
}
function brier(list, field) {
  const d = list.filter((x) => done(x) && x[field] != null);
  return d.length ? d.reduce((a, x) => a + (x[field] / 100 - (x.res === 'WIN' ? 1 : 0)) ** 2, 0) / d.length : null;
}
function stats(list, pay) {
  let w = 0, l = 0, eq = 0, peak = 0, dd = 0;
  for (const x of [...list].sort((a, b) => a.bar - b.bar)) {
    if (!done(x)) continue;
    if (x.res === 'WIN') { w++; eq += pay / 100; } else { l++; eq -= 1; }
    peak = Math.max(peak, eq);
    dd = Math.max(dd, peak - eq);
  }
  return { w, l, n: w + l, rate: w + l ? (100 * w) / (w + l) : null, exp: w + l ? eq / (w + l) : 0, dd };
}
// Lower bound with a high z, because many rules and pairs are compared at once.
function strictLow(w, n, z = 2.9) {
  if (!n) return 0;
  const p = w / n;
  return (100 * (p + (z * z) / 2 / n - z * Math.sqrt((p * (1 - p)) / n + (z * z) / 4 / n / n))) / (1 + (z * z) / n);
}
// A rule is switched off (per expiry and market regime) only when even the hopeful
// estimate of its live record is below break-even.
function lessons(list, be) {
  const g = {};
  for (const x of list) {
    if (x.kind !== 'live' || !done(x) || !x.regime) continue;
    const v = (g[`${x.rule}|${x.dur}|${x.regime}`] ??= { rule: x.rule, dur: x.dur, regime: x.regime, w: 0, n: 0 });
    v.w += x.res === 'WIN';
    v.n++;
  }
  return Object.values(g).filter((v) => v.n >= 20 && 100 - strictLow(v.n - v.w, v.n, 1.64) < be);
}
const isOff = (off, rule, dur, regime) => off.some((o) => o.rule === rule && o.dur === dur && o.regime === regime);
function curve(list) {
  const g = {};
  for (const x of list) {
    if (x.kind !== 'live' || !done(x)) continue;
    const from = Math.floor(x.raw / 10) * 10;
    const v = (g[from] ??= { from, w: 0, n: 0 });
    v.w += x.res === 'WIN';
    v.n++;
  }
  return Object.values(g).filter((v) => v.n >= 30).map((v) => ({ ...v, actual: (100 * v.w) / v.n }));
}
// Best pair+rule by the app's OWN settled record. Needs minN results, or it is not shown.
function verifiedRank(list, minN = 20, be = 54.05) {
  const g = {};
  for (const x of list) {
    if (x.kind !== 'live' || !done(x)) continue;
    const k = `${x.s}|${x.rule}|${x.dur}`;
    const v = (g[k] ??= { s: x.s, rule: x.rule, dur: x.dur, w: 0, n: 0 });
    v.w += x.res === 'WIN';
    v.n++;
  }
  return Object.values(g)
    .filter((v) => v.n >= minN)
    .map((v) => ({ ...v, rate: (100 * v.w) / v.n, low: strictLow(v.w, v.n) }))
    .sort((a, b) => b.low - a.low)
    .slice(0, 3);
}
function groupStats(list, key, pay) {
  const g = {};
  for (const x of list) (g[x[key] ?? '-'] ??= []).push(x);
  return Object.entries(g).map(([name, v]) => ({ name, ...stats(v, pay) })).filter((v) => v.n > 0).sort((a, b) => b.n - a.n);
}
// Is the live win rate better in the later half than the earlier half? Needs >= 100 settled.
function trend(list) {
  const d = list.filter(done).sort((a, b) => (a.at || a.bar) - (b.at || b.bar));
  if (d.length < 100) return { ok: false, n: d.length };
  const h = Math.floor(d.length / 2), a = d.slice(0, h), b = d.slice(h);
  const rate = (v) => (100 * v.filter((x) => x.res === 'WIN').length) / v.length;
  const lo = (v) => strictLow(v.filter((x) => x.res === 'WIN').length, v.length, 1.96);
  const hi = (v) => 100 - strictLow(v.filter((x) => x.res === 'LOSS').length, v.length, 1.96);
  const r1 = rate(a), r2 = rate(b);
  return { ok: true, n: d.length, first: r1, second: r2, clear: lo(b) > hi(a) || hi(b) < lo(a) };
}
if (typeof module !== 'undefined') module.exports = { recKey, priceAt, maxAge, isStale, isLate, result, calibrate, brier, stats, strictLow, lessons, isOff, curve, verifiedRank, groupStats, trend };
