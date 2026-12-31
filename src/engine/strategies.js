'use strict';
const { computeAllIndicators } = require('./indicators');
const { videoSignal } = require('./videoStrategy');

const at = (a, o = 0) => a[a.length - 1 - o];
const pick = (up, down) => (up ? 'CALL' : down ? 'PUT' : 'WAIT');

// Zone rejection: a horizontal level touched at least twice, a rejection wick that closes back
// on the right side of it, and filters that skip choppy markets and back-to-back signals.
function zoneAt(c, i, end) {
  const n = end, atr = i.atr[end - 1];
  if (n < 60 || !(atr > 0)) return 'WAIT';
  const tol = 0.25 * atr, k = c[n - 1], body = Math.abs(k.close - k.open);
  const recent = c.slice(n - 6, n);
  if (Math.max(...recent.map((x) => x.high)) - Math.min(...recent.map((x) => x.low)) < 1.2 * atr) return 'WAIT'; // choppy
  if (recent.filter((x) => Math.abs(x.close - x.open) < 0.3 * (x.high - x.low || 1e-12)).length >= 4) return 'WAIT'; // dojis
  const lo = [], hi = [];
  for (let j = Math.max(3, n - 120); j < n - 5; j++) {
    const w = c.slice(j - 3, j + 4);
    if (c[j].low === Math.min(...w.map((x) => x.low))) lo.push(c[j].low);
    if (c[j].high === Math.max(...w.map((x) => x.high))) hi.push(c[j].high);
  }
  const zone = (levels, near) => { const m = levels.filter((l) => Math.abs(l - near) <= tol); return m.length >= 2 ? m.reduce((s, x) => s + x, 0) / m.length : null; };
  const sup = zone(lo, k.low), res = zone(hi, k.high);
  if (sup !== null && Math.abs(k.low - sup) <= tol && k.close > sup && Math.min(k.open, k.close) - k.low >= body) return 'CALL';
  if (res !== null && Math.abs(k.high - res) <= tol && k.close < res && k.high - Math.max(k.open, k.close) >= body) return 'PUT';
  return 'WAIT';
}
function zoneSignal(c, i) {
  const now = zoneAt(c, i, c.length);
  // not twice in a row: if the previous candle already gave the same signal, skip
  return now !== 'WAIT' && zoneAt(c, i, c.length - 1) === now ? 'WAIT' : now;
}

const RULES = {
  ema: ['EMA 9/21 Cross', (c, i) => pick(
    at(i.ema9, 1) <= at(i.ema21, 1) && at(i.ema9) > at(i.ema21),
    at(i.ema9, 1) >= at(i.ema21, 1) && at(i.ema9) < at(i.ema21))],
  rsi: ['RSI 30/70 Reversal', (c, i) => pick(
    at(i.rsi, 1) < 30 && at(i.rsi) >= 30, at(i.rsi, 1) > 70 && at(i.rsi) <= 70)],
  bollinger: ['Bollinger Bounce', (c, i) => pick(
    at(c, 1).close < at(i.bollinger.lower, 1) && at(c).close > at(i.bollinger.lower),
    at(c, 1).close > at(i.bollinger.upper, 1) && at(c).close < at(i.bollinger.upper))],
  stoch: ['Stochastic Cross', (c, i) => {
    const k = i.stochastic.k, d = i.stochastic.d;
    return pick(at(k) < 25 && at(k, 1) <= at(d, 1) && at(k) > at(d),
      at(k) > 75 && at(k, 1) >= at(d, 1) && at(k) < at(d));
  }],
  macd: ['MACD Flip', (c, i) => {
    const h = i.macd.histogram;
    return pick(at(h, 1) <= 0 && at(h) > 0, at(h, 1) >= 0 && at(h) < 0);
  }],
  engulfing: ['Engulfing Candle', (c) => {
    const a = at(c, 1), b = at(c);
    return pick(a.close < a.open && b.close > a.open && b.open <= a.close,
      a.close > a.open && b.close < a.open && b.open >= a.close);
  }],
  video: ['Video Price Action', (c) => videoSignal(c).signal],
  zone: ['Zone Rejection (2+ touches)', (c, i) => zoneSignal(c, i)]
};

RULES.consensus = ['Consensus (2+ agree)', (c, i) => {
  const votes = Object.keys(RULES).filter((k) => k !== 'consensus').map((k) => RULES[k][1](c, i));
  const up = votes.filter((v) => v === 'CALL').length;
  const down = votes.filter((v) => v === 'PUT').length;
  return pick(up >= 2 && !down, down >= 2 && !up);
}];

// Signal from closed candles only, so it does not repaint.
function ruleSignal(key, all) {
  const last = at(all);
  const step = last.time - at(all, 1).time;
  const now = last.time > 1e12 ? Date.now() : Date.now() / 1000;
  const c = last.time + step > now ? all.slice(0, -1) : all;
  const signal = RULES[key][1](c, computeAllIndicators(c));
  const name = RULES[key][0];
  return { signal, why: signal === 'WAIT' ? `${name}: setup nahi bana.` : `${name}: ${signal}, next 1 candle.` };
}

module.exports = { RULES, ruleSignal };
