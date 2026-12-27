'use strict';
// Price-action rules interpreted from the video transcript (1m candles).

function videoSignal(all) {
  const step = all[all.length - 1].time - all[all.length - 2].time;
  const ms = all[0].time > 1e12;
  const now = ms ? Date.now() : Date.now() / 1000;
  // Use closed candles only, so a signal does not repaint.
  const c = all[all.length - 1].time + step > now ? all.slice(0, -1) : all;
  const n = c.length;
  const wait = (why) => ({ signal: 'WAIT', why });
  if (n < 40) return wait('Kam candles.');

  const dir = (k) => Math.sign(k.close - k.open);
  const atr = c.slice(-14).reduce((s, k) => s + (k.high - k.low), 0) / 14;
  const strong = (k) =>
    Math.abs(k.close - k.open) >= 0.6 * (k.high - k.low) &&
    Math.abs(k.close - k.open) >= 0.8 * atr;
  const tol = 0.15 * atr;
  const a = c[n - 2];
  const b = c[n - 1];

  let run = 1;
  while (run < n && dir(c[n - 1 - run]) === dir(b)) run++;
  if (run >= 10) return wait('10+ candles ek taraf: trend thak sakta hai.');

  // Support/resistance = swing points older than the last 8 candles.
  const levels = [];
  for (let i = Math.max(3, n - 100); i < n - 8; i++) {
    const w = c.slice(i - 3, i + 4);
    if (c[i].high === Math.max(...w.map((k) => k.high))) levels.push(c[i].high);
    if (c[i].low === Math.min(...w.map((k) => k.low))) levels.push(c[i].low);
  }

  // Higher timeframe: last completed 15m block.
  const size = ms ? 900000 : 900;
  const block = Math.floor(b.time / size) - 1;
  const h = c.filter((k) => Math.floor(k.time / size) === block);
  const htf = h.length
    ? Math.sign(h[h.length - 1].close - h[0].open)
    : 0;

  for (const L of levels.reverse()) {
    for (const d of [1, -1]) {
      const beyond = (p) => (p - L) * d > 0;
      // Setup 1: strong breakout, then one opposite "extra" candle that holds.
      let broke = false;
      for (let i = n - 8; i < n - 1; i++) {
        if (dir(c[i]) === d && strong(c[i]) && !beyond(c[i - 1].close) && beyond(c[i].close)) broke = true;
      }
      const retest = broke && dir(b) === -d && beyond(b.close) && !strong(b);
      // Setup 2: wick rejection at the level, then an extra candle that holds.
      const wick = d === 1 ? a.low : a.high;
      const reject =
        Math.abs(wick - L) <= tol && dir(a) === d && beyond(a.close) &&
        dir(b) === -d && beyond(b.close);
      if (!retest && !reject) continue;
      if (htf === -d) continue;
      // Room to the next opposing level (minimum target).
      if (levels.some((x) => (x - b.close) * d > 0 && Math.abs(x - b.close) < 0.5 * atr)) continue;
      return {
        signal: d === 1 ? 'CALL' : 'PUT',
        why: `${retest ? 'Breakout + extra candle' : 'Zone rejection + extra candle'} at ${L}. Expiry: next 1 candle. Ek move mein max 2-3 trade.`
      };
    }
  }
  return wait('Setup nahi bana: level aur extra candle ka wait karein.');
}

module.exports = { videoSignal };
