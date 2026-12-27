'use strict';
const { computeAllIndicators } = require('./indicators');
const { videoSignal } = require('./videoStrategy');

const at = (a, o = 0) => a[a.length - 1 - o];
const pick = (up, down) => (up ? 'CALL' : down ? 'PUT' : 'WAIT');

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
  video: ['Video Price Action', (c) => videoSignal(c).signal]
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
