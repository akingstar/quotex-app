// Trade engine: data QA gate, regime, multi-timeframe, confluence, NO-TRADE rules, SL/TP,
// trade outcome and learning from losses. Pure functions: no network, no random, past data only.
(function (root) {
  const last = (a, k = 0) => a[a.length - 1 - k];
  const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  function ema(v, n) { const k = 2 / (n + 1); let e = v[0]; const o = [e]; for (let i = 1; i < v.length; i++) { e += (v[i] - e) * k; o.push(e); } return o; }
  function rsi(c, n = 14) { let g = 0, l = 0; for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g += (Math.max(d, 0) - g) / n; l += (Math.max(-d, 0) - l) / n; } return (100 * g) / (g + l || 1); }
  function atrAll(c, n = 14) { let a = 0; return c.map((x, i) => { const p = c[i - 1]; const tr = p ? Math.max(x.h - x.l, Math.abs(x.h - p.c), Math.abs(x.l - p.c)) : x.h - x.l; a = i ? a + (tr - a) / n : tr; return a; }); }
  const atr = (c, n) => last(atrAll(c, n));
  function adx(c, n = 14) {
    let tr = 0, pd = 0, md = 0, ax = 0;
    for (let i = 1; i < c.length; i++) {
      const up = c[i].h - c[i - 1].h, dn = c[i - 1].l - c[i].l;
      const t = Math.max(c[i].h - c[i].l, Math.abs(c[i].h - c[i - 1].c), Math.abs(c[i].l - c[i - 1].c));
      tr += (t - tr) / n; pd += ((up > dn && up > 0 ? up : 0) - pd) / n; md += ((dn > up && dn > 0 ? dn : 0) - md) / n;
      const p = (100 * pd) / (tr || 1), m = (100 * md) / (tr || 1);
      ax += ((100 * Math.abs(p - m)) / (p + m || 1) - ax) / n;
    }
    return ax;
  }
  function macdHist(cl) { const a = ema(cl, 12), b = ema(cl, 26), m = a.map((x, i) => x - b[i]), s = ema(m, 9); return last(m) - last(s); }
  function vwap(c, n = 100) { const w = c.slice(-n); let pv = 0, v = 0; for (const x of w) { pv += ((x.h + x.l + x.c) / 3) * x.v; v += x.v; } return pv / (v || 1); }
  function swings(c, left = 3, right = 3) {
    const hi = [], lo = [];
    for (let i = left; i < c.length - right; i++) {
      let H = true, L = true;
      for (let j = 1; j <= left; j++) { if (c[i - j].h >= c[i].h) H = false; if (c[i - j].l <= c[i].l) L = false; }
      for (let j = 1; j <= right; j++) { if (c[i + j].h > c[i].h) H = false; if (c[i + j].l < c[i].l) L = false; }
      if (H) hi.push(c[i].h);
      if (L) lo.push(c[i].l);
    }
    return { hi, lo };
  }
  function agg(c, size) { // only whole buckets
    const out = [], per = {};
    for (const x of c) { const b = Math.floor(x.t / size) * size; (per[b] ||= []).push(x); }
    const n = size / (c.length > 1 ? c[1].t - c[0].t : 300);
    for (const b of Object.keys(per).map(Number).sort((a, z) => a - z)) {
      const g = per[b]; if (g.length < n) continue;
      out.push({ t: b, o: g[0].o, h: Math.max(...g.map((x) => x.h)), l: Math.min(...g.map((x) => x.l)), c: last(g).c, v: g.reduce((s, x) => s + x.v, 0) });
    }
    return out;
  }
  const trendOf = (c) => { const cl = c.map((x) => x.c), a = last(ema(cl, 20)), b = last(ema(cl, 50)), p = last(cl); return a > b && p > b ? 'up' : a < b && p < b ? 'down' : 'flat'; };

  // ---- 1. Data QA gate -----------------------------------------------------
  function dataQA(c5, c15, c1h, now) {
    if (!c5 || c5.length < 150 || !c15 || c15.length < 60 || !c1h || c1h.length < 60) return { ok: false, why: 'history kam hai' };
    if (now / 1000 - (last(c5).t + 300) > 330) return { ok: false, why: 'live candle purani hai (feed ruka)' };
    for (let i = c5.length - 120; i < c5.length; i++) if (c5[i].t - c5[i - 1].t !== 300) return { ok: false, why: '5m candles missing hain' };
    for (const x of c5.slice(-120)) if (!(x.h >= x.l && x.h >= Math.max(x.o, x.c) && x.l <= Math.min(x.o, x.c))) return { ok: false, why: 'galat candle data' };
    return { ok: true };
  }

  // ---- 2-3. Regime, multi-timeframe, confluence, NO-TRADE ------------------
  function analyze(inp, opt = {}) {
    const { c5, c15, c1h, now } = inp, MIN = opt.minScore || 70;
    const out = { decision: 'NO-TRADE', score: 0, reasons: [], blocks: [] };
    const qa = dataQA(c5, c15, c1h, now);
    if (!qa.ok) { out.blocks.push('Data QA: ' + qa.why); return out; }
    const a5 = atr(c5), a15 = atr(c15), px = inp.price ?? last(c5).c;
    if (!(a5 > 0)) { out.blocks.push('Data QA: volatility zero'); return out; }
    if (Math.abs(px - last(c5).c) > 1.5 * a5) { out.blocks.push('Price candle band hone ke baad bahut hil gaya'); return out; }
    const adx15 = adx(c15), hv = a5 > 2.2 * median(atrAll(c5).slice(-100));
    const regime = hv ? 'high-vol' : adx15 >= 25 ? 'trending' : adx15 < 20 ? 'sideways' : 'mixed';
    if (hv) { out.blocks.push('Market bahut tez/volatile hai (high-vol): koi trade nahi'); return out; }
    const htf = trendOf(c1h), t15 = trendOf(c15), cl5 = c5.map((x) => x.c);
    const volRatio = last(c5).v / (mean(c5.slice(-21, -1).map((x) => x.v)) || 1);
    const r5 = rsi(cl5), mh = macdHist(cl5), vw = vwap(c5), sw = swings(c15.slice(-80));
    const lc = last(c5), pc = last(c5, 1), body = Math.abs(lc.c - lc.o), rng = lc.h - lc.l || 1e-12;
    const cands = [];
    for (const d of [1, -1]) {
      const side = d > 0 ? 'LONG' : 'SHORT', dirName = d > 0 ? 'up' : 'down', f = {};
      let setup, level = null;
      if (regime === 'sideways') {
        setup = 'range';
        const near = (d > 0 ? sw.lo : sw.hi).filter((l) => Math.abs(px - l) <= 0.5 * a15).sort((x, y) => Math.abs(px - x) - Math.abs(px - y));
        level = near[0] ?? null;
        f.level = [30, level !== null, 'Price 15m ' + (d > 0 ? 'support' : 'resistance') + ' par hai'];
        f.rsi = [20, d > 0 ? r5 <= 38 : r5 >= 62, `RSI ${r5.toFixed(0)} extreme`];
        const wick = d > 0 ? Math.min(lc.o, lc.c) - lc.l : lc.h - Math.max(lc.o, lc.c);
        f.rev = [20, (d > 0 ? lc.c > lc.o : lc.c < lc.o) && wick >= body, 'Palatne wali candle (wick)'];
        f.vol = [15, volRatio >= 1.2, `Volume ${volRatio.toFixed(1)}x`];
        f.htf = [15, htf !== (d > 0 ? 'down' : 'up'), 'Bada trend ulta nahi'];
      } else {
        setup = 'trend';
        if (htf !== dirName) { if (htf !== 'flat') out.blocks.push(`1H trend ${htf} hai, ${side} ke ulta (conflict)`); continue; }
        f.htf = [25, true, `1H trend ${dirName}`];
        f.t15 = [20, t15 === dirName, `15m trend ${t15}`];
        f.vol = [15, volRatio >= 1.5, `Volume ${volRatio.toFixed(1)}x`];
        f.mom = [20, d > 0 ? r5 > 50 && mh > 0 && px > vw : r5 < 50 && mh < 0 && px < vw, `RSI ${r5.toFixed(0)}, MACD ${mh > 0 ? '+' : '-'}, VWAP ${px > vw ? 'upar' : 'neeche'}`];
        f.trig = [20, body >= 0.6 * rng && (d > 0 ? lc.c > lc.o && lc.c > pc.h : lc.c < lc.o && lc.c < pc.l), '5m strong candle ne pichla level toda'];
      }
      const score = Object.values(f).reduce((s, [w, ok]) => s + (ok ? w : 0), 0);
      if (setup === 'range' && level === null) { continue; }
      if (score < MIN) { out.blocks.push(`${side} score ${score} < ${MIN}`); continue; }
      cands.push({ d, side, setup, score, f, level });
    }
    if (!cands.length) { out.blocks.push('Koi setup confluence tak nahi pahuncha'); return out; }
    const best = cands.sort((a, b) => b.score - a.score)[0], d = best.d;
    // ---- stop-loss, targets, risk:reward gate ----
    let dist;
    if (best.setup === 'trend') {
      const swingLow = d > 0 ? Math.min(...c5.slice(-5).map((x) => x.l)) : Math.max(...c5.slice(-5).map((x) => x.h));
      dist = Math.max(1.5 * a5, Math.abs(px - swingLow) + 0.2 * a5);
    } else dist = Math.max(a5, Math.abs(px - best.level) + 0.5 * a5);
    if (dist > 3.5 * a5) { out.blocks.push('Stop-loss bahut door (risk bada)'); return out; }
    const opp = d > 0 ? sw.hi.filter((l) => l > px) : sw.lo.filter((l) => l < px);
    const room = opp.length ? Math.abs((d > 0 ? Math.min(...opp) : Math.max(...opp)) - px) : Infinity;
    if (room < 2 * dist) { out.blocks.push('Risk:Reward 1:2 nahi bana, aage ' + (d > 0 ? 'resistance' : 'support') + ' paas hai'); return out; }
    return {
      decision: best.side, score: best.score, entry: px, sl: px - d * dist, tp1: px + d * dist, tp2: px + d * 2.2 * dist, risk: dist, tp2R: 2.2,
      reasons: Object.values(best.f).filter(([, ok]) => ok).map(([, , t]) => t), blocks: [],
      ctx: { setup: best.setup, regime, htf, t15, adx15: +adx15.toFixed(1), volRatio: +volRatio.toFixed(2), roomR: room === Infinity ? null : +(room / dist).toFixed(2), rsi5: +r5.toFixed(1), side: best.side, score: best.score }
    };
  }

  // ---- 4. Trade outcome (pessimistic when one candle touches both levels) ----
  function evaluateTrade(tr, c1) {
    const d = tr.side === 'LONG' ? 1 : -1, risk = tr.risk, tp2R = tr.tp2R || 2.2;
    const from = Math.floor(tr.t / 60000) * 60 + 60; // first full minute after entry
    let tp1 = false, sl = tr.sl;
    for (const k of c1.filter((x) => x.t >= from)) {
      const hitSL = d > 0 ? k.l <= sl : k.h >= sl, hit1 = d > 0 ? k.h >= tr.tp1 : k.l <= tr.tp1, hit2 = d > 0 ? k.h >= tr.tp2 : k.l <= tr.tp2;
      if (!tp1) {
        if (hitSL) return { status: 'CLOSED', R: -1, exit: 'SL', tp1: false };
        if (hit1) { tp1 = true; sl = tr.entry; const be = d > 0 ? k.l <= sl : k.h >= sl; if (be) return { status: 'CLOSED', R: 0.5, exit: 'TP1+BE', tp1 }; if (hit2) return { status: 'CLOSED', R: 0.5 + 0.5 * tp2R, exit: 'TP2', tp1 }; }
      } else {
        if (d > 0 ? k.l <= sl : k.h >= sl) return { status: 'CLOSED', R: 0.5, exit: 'TP1+BE', tp1 };
        if (hit2) return { status: 'CLOSED', R: 0.5 + 0.5 * tp2R, exit: 'TP2', tp1 };
      }
      if (k.t - from > 86400) { const r = ((k.c - tr.entry) * d) / risk; return { status: 'CLOSED', R: tp1 ? 0.5 + 0.5 * r : r, exit: 'TIMEOUT', tp1 }; }
    }
    return { status: 'OPEN' };
  }

  // ---- 5. Learning from losses --------------------------------------------
  function tagLoss(tr) {
    const c = tr.ctx || {}, t = [];
    if (c.volRatio < 1) t.push('kam volume');
    if (c.adx15 < 20 && c.setup === 'trend') t.push('market sideways tha');
    if (c.roomR !== null && c.roomR < 2.6) t.push('aage level paas tha');
    if (c.score < 75) t.push('score kamzor tha');
    if (c.t15 && c.t15 !== (tr.side === 'LONG' ? 'up' : 'down') && c.setup === 'trend') t.push('15m trend saath nahi tha');
    return t.length ? t : ['koi saaf wajah nahi (kismat/noise)'];
  }
  const keys = (x) => { const c = x.ctx || {}; return [`setup:${c.setup}`, `regime:${c.regime}`, `vol:${c.volRatio >= 1.5 ? 'spike' : c.volRatio >= 1 ? 'normal' : 'low'}`, `score:${c.score >= 90 ? '90+' : c.score >= 80 ? '80s' : '70s'}`, `side:${x.side}`, `pair:${x.pair}`]; };
  function meanSe(v) { const m = mean(v), s = Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, v.length - 1)); return { m, se: s / Math.sqrt(v.length) }; }
  // A bucket is switched off only when even its optimistic average is below zero.
  // Blocked trades are still tracked as shadow trades, so a block lifts by itself if the bucket recovers.
  function learnBlocks(journal, minN = 15, z = 2.0) {
    const g = {};
    for (const x of journal) if (x.status === 'CLOSED') for (const k of keys(x)) (g[k] ||= []).push(x.R);
    return Object.entries(g).filter(([, v]) => v.length >= minN).map(([k, v]) => ({ key: k, n: v.length, ...meanSe(v) })).filter((b) => b.m + z * b.se < 0);
  }
  const blockedBy = (sig, blocks) => { const ks = keys(sig); return blocks.filter((b) => ks.includes(b.key)); };
  function stats(journal) {
    const d = journal.filter((x) => x.status === 'CLOSED' && !x.shadow).sort((a, b) => a.t - b.t);
    const r = d.map((x) => x.R); let e = 0, peak = 0, dd = 0;
    for (const v of r) { e += v; peak = Math.max(peak, e); dd = Math.max(dd, peak - e); }
    const ms = r.length > 1 ? meanSe(r) : { m: r[0] || 0, se: 0 };
    const low = ms.m - 1.64 * ms.se;
    return { n: r.length, wins: r.filter((v) => v > 0).length, meanR: ms.m, low, total: e, dd, status: r.length >= 30 && low > 0 ? 'LIVE-READY' : 'SHADOW' };
  }
  const api = { analyze, dataQA, evaluateTrade, tagLoss, learnBlocks, blockedBy, stats, keys, agg, swings, trendOf, adx, atr, ema, rsi };
  if (typeof module !== 'undefined') module.exports = api; else root.TradeEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
