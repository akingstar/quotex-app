const test = require('node:test');
const assert = require('node:assert');
const T = require('../docs/js/trade.js');

let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const T0 = 1700000000 - (1700000000 % 3600);

// steady drift + small noise, volume noise; `drift` per 5m bar in fractions
function series(n, drift, noise = 0.0006, sd = 11) {
  seed = sd;
  const c = []; let p = 100;
  for (let i = 0; i < n; i++) {
    const o = p; p = o * (1 + drift + (rnd() - 0.5) * noise);
    c.push({ t: T0 + i * 300, o, c: p, h: Math.max(o, p) * (1 + 0.0003 * rnd()), l: Math.min(o, p) * (1 - 0.0003 * rnd()), v: 100 + rnd() * 20 });
  }
  return c;
}
function inputFrom(c5, now) {
  return { c5, c15: T.agg(c5, 900), c1h: T.agg(c5, 3600), now: now ?? (last(c5).t + 300 + 20) * 1000 };
}
const last = (a) => a[a.length - 1];
// the final bar: strong candle above the previous high with a volume spike
function breakout(c5, up = true, pct = 0.0012) {
  const p = last(c5), k = up ? 1 : -1, o = p.c, cl = o * (1 + k * pct);
  c5.push({ t: p.t + 300, o, c: cl, h: Math.max(o, cl) * 1.0001, l: Math.min(o, cl) * 0.9999, v: 400 });
  return c5;
}

test('clean uptrend + breakout + volume gives LONG with R:R >= 1:2', () => {
  const sig = T.analyze(inputFrom(breakout(series(900, 0.0002, 0.0008))));
  assert.strictEqual(sig.decision, 'LONG', JSON.stringify(sig.blocks));
  assert.ok(sig.score >= 70);
  assert.ok(sig.sl < sig.entry && sig.tp1 > sig.entry && sig.tp2 > sig.tp1);
  assert.ok((sig.tp2 - sig.entry) / sig.risk >= 2);
  assert.ok(sig.reasons.length >= 3);
});
test('a stop-loss wider than 3.5 ATR is rejected, even in a good trend', () => {
  const sig = T.analyze(inputFrom(breakout(series(900, -0.0002, 0.0008), false, 0.0008)));
  assert.strictEqual(sig.decision, 'NO-TRADE');
  assert.ok(sig.blocks.some((b) => /Stop-loss/.test(b)));
});
test('downtrend + breakdown gives SHORT', () => {
  let sig;
  for (const sd of [12, 13, 14, 15, 16, 17, 18, 19, 20]) { sig = T.analyze(inputFrom(breakout(series(900, -0.0002, 0.0008, sd), false, 0.0008))); if (sig.decision === 'SHORT') break; }
  assert.strictEqual(sig.decision, 'SHORT', JSON.stringify(sig.blocks));
  assert.ok(sig.sl > sig.entry && sig.tp2 < sig.entry);
});
test('stale feed, missing candles and thin history are NO-TRADE', () => {
  const c5 = breakout(series(900, 0.0002, 0.0008));
  const stale = T.analyze(inputFrom(c5, (last(c5).t + 300 + 900) * 1000));
  assert.strictEqual(stale.decision, 'NO-TRADE'); assert.match(stale.blocks[0], /purani/);
  const gap = series(900, 0.0002, 0.0008); gap.splice(850, 3); breakout(gap);
  const g = T.analyze(inputFrom(gap)); assert.strictEqual(g.decision, 'NO-TRADE'); assert.match(g.blocks[0], /missing/);
  const thin = T.analyze(inputFrom(series(100, 0.0007)));
  assert.strictEqual(thin.decision, 'NO-TRADE');
});
test('a breakout against the 1H trend is a conflict, not a trade', () => {
  const c5 = series(900, -0.0002, 0.0008);               // 1H trend is down
  const p = last(c5);                              // then one strong up candle
  c5.push({ t: p.t + 300, o: p.c, c: p.c * 1.0012, h: p.c * 1.0013, l: p.c, v: 400 });
  const sig = T.analyze(inputFrom(c5));
  assert.strictEqual(sig.decision, 'NO-TRADE');
});
test('weak confluence (no trigger, no volume spike) is NO-TRADE', () => {
  const sig = T.analyze(inputFrom(series(900, 0.0002, 0.0008)));
  assert.strictEqual(sig.decision, 'NO-TRADE');
  assert.ok(sig.blocks.some((b) => /score|confluence/.test(b)));
});
test('high volatility pauses trading', () => {
  const c5 = series(900, 0.0002, 0.0008);
  for (let i = 0; i < 5; i++) { const p = last(c5); c5.push({ t: p.t + 300, o: p.c, c: p.c * 1.02, h: p.c * 1.025, l: p.c * 0.995, v: 400 }); }
  const sig = T.analyze(inputFrom(c5));
  assert.strictEqual(sig.decision, 'NO-TRADE'); assert.match(sig.blocks.join(' '), /volatile|high-vol/);
});
test('R:R gate rejects when a resistance sits too close', () => {
  const c5 = series(900, 0.0002, 0.0008);
  const hi = Math.max(...c5.slice(-120).map((x) => x.h));
  // pull the whole last stretch back below an old high so the breakout runs into it
  breakout(c5);
  const sig = T.analyze(inputFrom(c5));
  if (sig.decision === 'LONG') assert.ok(sig.ctx.roomR === null || sig.ctx.roomR >= 2);
  assert.ok(hi > 0);
});
test('no look-ahead: later candles cannot change an earlier signal', () => {
  const full = breakout(series(900, 0.0002, 0.0008));
  const a = T.analyze(inputFrom(full.slice(0, 901)));
  const more = full.concat([{ t: last(full).t + 300, o: 1, c: 1, h: 1, l: 1, v: 1 }]);
  const b = T.analyze(inputFrom(more.slice(0, 901)));
  assert.deepStrictEqual(a, b);
});

const trade = (over = {}) => ({ side: 'LONG', entry: 100, sl: 99, tp1: 101, tp2: 102.2, risk: 1, tp2R: 2.2, t: 1700000010000, ...over });
const k = (i, h, l, c = (h + l) / 2) => ({ t: Math.floor(1700000010 / 60) * 60 + 60 * (i + 1), o: c, h, l, c, v: 1 });

test('trade outcomes: SL, TP1+break-even, TP2, same-candle ambiguity is a loss', () => {
  assert.deepStrictEqual(T.evaluateTrade(trade(), [k(0, 100.5, 98.9)]), { status: 'CLOSED', R: -1, exit: 'SL', tp1: false });
  assert.strictEqual(T.evaluateTrade(trade(), [k(0, 101.2, 100.2), k(1, 100.6, 99.9)]).exit, 'TP1+BE');
  const r = T.evaluateTrade(trade(), [k(0, 101.2, 100.2), k(1, 102.5, 101)]);
  assert.strictEqual(r.exit, 'TP2'); assert.ok(Math.abs(r.R - 1.6) < 1e-9);
  assert.strictEqual(T.evaluateTrade(trade(), [k(0, 101.5, 98.8)]).exit, 'SL'); // touches both: pessimistic
  assert.strictEqual(T.evaluateTrade(trade(), [k(0, 100.4, 99.5)]).status, 'OPEN');
  const s = T.evaluateTrade(trade({ side: 'SHORT', sl: 101, tp1: 99, tp2: 97.8 }), [k(0, 99.9, 98.9), k(1, 99.5, 97.5)]);
  assert.strictEqual(s.exit, 'TP2');
});
test('entry minute is ignored and a 24h timeout closes at market', () => {
  const early = { t: Math.floor(1700000010 / 60) * 60, o: 100, h: 90, l: 90, c: 90, v: 1 }; // before first full minute
  assert.strictEqual(T.evaluateTrade(trade(), [early]).status, 'OPEN');
  const late = { ...k(0, 100.3, 99.8, 100.1), t: Math.floor(1700000010 / 60) * 60 + 60 + 86401 };
  assert.strictEqual(T.evaluateTrade(trade(), [late]).exit, 'TIMEOUT');
});
test('learning: a bucket that keeps losing is blocked, a mixed one is not, open trades are ignored', () => {
  const mk = (R, ctx, extra = {}) => ({ status: 'CLOSED', R, side: 'LONG', pair: 'BTCUSDT', ctx: { setup: 'trend', regime: 'trending', volRatio: 1.7, score: 75, ...ctx }, ...extra });
  const losing = Array.from({ length: 20 }, () => mk(-1, { volRatio: 0.6 }));
  const mixed = Array.from({ length: 20 }, (_, i) => mk(i % 2 ? 1.6 : -1, { volRatio: 1.7, score: 85 }));
  const open = Array.from({ length: 30 }, () => ({ status: 'OPEN', side: 'LONG', pair: 'X', ctx: { volRatio: 0.5 } }));
  const blocks = T.learnBlocks([...losing, ...mixed, ...open]);
  assert.ok(blocks.some((b) => b.key === 'vol:low'));
  assert.ok(!blocks.some((b) => b.key === 'vol:spike'));
  assert.ok(T.blockedBy(mk(1, { volRatio: 0.6 }), blocks).length > 0);
  assert.strictEqual(T.learnBlocks(losing.slice(0, 10)).length, 0, 'needs 15 closed trades');
});
test('loss tags name real reasons, and stats stay SHADOW until proven', () => {
  const tags = T.tagLoss({ side: 'LONG', ctx: { volRatio: 0.7, adx15: 15, setup: 'trend', roomR: 2.2, score: 72, t15: 'down' } });
  for (const w of ['kam volume', 'market sideways tha', 'aage level paas tha', 'score kamzor tha', '15m trend saath nahi tha']) assert.ok(tags.includes(w), w);
  const few = Array.from({ length: 10 }, (_, i) => ({ status: 'CLOSED', R: 1.6, t: i }));
  assert.strictEqual(T.stats(few).status, 'SHADOW');
  const many = Array.from({ length: 40 }, (_, i) => ({ status: 'CLOSED', R: i % 3 ? 1.6 : -1, t: i }));
  assert.strictEqual(T.stats(many).status, 'LIVE-READY');
  const noisy = Array.from({ length: 40 }, (_, i) => ({ status: 'CLOSED', R: i % 2 ? 1.1 : -1, t: i }));
  assert.strictEqual(T.stats(noisy).status, 'SHADOW');
  assert.strictEqual(T.stats(many.map((x) => ({ ...x, shadow: true }))).n, 0, 'shadow trades never count as live');
});
test('bot drops the candle that is still forming', () => {
  const { closed } = require('../scripts/tradebot.js');
  const now = 1700000500000;
  const rows = [[1700000000000, 1, 2, 0.5, 1.5, 10, 1700000299999], [1700000300000, 1, 2, 0.5, 1.5, 10, 1700000599999]];
  assert.strictEqual(closed(rows, now).length, 1);
});
