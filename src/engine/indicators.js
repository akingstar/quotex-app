'use strict';

/**
 * Pure JavaScript Quantitative Technical Analysis Library
 * All functions are strictly causal (only use data up to index i)
 * so both live predictions and walk-forward backtests have zero look-ahead bias.
 */

function sma(values, period) {
  const out = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function ema(values, period) {
  const out = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;
  const k = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i];
  let prev = seed / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/**
 * Wilder's Smoothed RSI (0 - 100)
 */
function rsi(values, period = 14) {
  const out = new Array(values.length).fill(null);
  if (values.length <= period) return out;

  let avgGain = 0;
  let avgLoss = 0;

  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= period;
  avgLoss /= period;

  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

/**
 * MACD (12, 26, 9)
 */
function macd(values, fastPeriod = 12, slowPeriod = 26, signalPeriod = 9) {
  const fastEma = ema(values, fastPeriod);
  const slowEma = ema(values, slowPeriod);
  const macdLine = values.map((_, i) =>
    fastEma[i] !== null && slowEma[i] !== null ? fastEma[i] - slowEma[i] : null
  );

  const validStart = macdLine.findIndex((v) => v !== null);
  const signalLine = new Array(values.length).fill(null);
  const histogram = new Array(values.length).fill(null);

  if (validStart !== -1) {
    const compact = macdLine.slice(validStart);
    const sigCompact = ema(compact, signalPeriod);
    for (let i = 0; i < sigCompact.length; i++) {
      const idx = validStart + i;
      signalLine[idx] = sigCompact[i];
      if (sigCompact[i] !== null) {
        histogram[idx] = macdLine[idx] - sigCompact[i];
      }
    }
  }

  return { macdLine, signalLine, histogram };
}

/**
 * Bollinger Bands (period=20, stdDev=2)
 */
function bollingerBands(values, period = 20, stdDevMult = 2) {
  const middle = sma(values, period);
  const upper = new Array(values.length).fill(null);
  const lower = new Array(values.length).fill(null);
  const percentB = new Array(values.length).fill(null);
  const bandwidth = new Array(values.length).fill(null);

  for (let i = period - 1; i < values.length; i++) {
    const mean = middle[i];
    let sumSq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = values[j] - mean;
      sumSq += d * d;
    }
    const sd = Math.sqrt(sumSq / period);
    upper[i] = mean + stdDevMult * sd;
    lower[i] = mean - stdDevMult * sd;
    const width = upper[i] - lower[i];
    percentB[i] = width === 0 ? 0.5 : (values[i] - lower[i]) / width;
    bandwidth[i] = mean === 0 ? 0 : width / mean;
  }

  return { upper, middle, lower, percentB, bandwidth };
}

/**
 * Stochastic Oscillator (%K, %D)
 */
function stochastic(candles, kPeriod = 14, dPeriod = 3) {
  const k = new Array(candles.length).fill(null);
  const d = new Array(candles.length).fill(null);

  for (let i = kPeriod - 1; i < candles.length; i++) {
    let highest = -Infinity;
    let lowest = Infinity;
    for (let j = i - kPeriod + 1; j <= i; j++) {
      if (candles[j].high > highest) highest = candles[j].high;
      if (candles[j].low < lowest) lowest = candles[j].low;
    }
    const range = highest - lowest;
    k[i] = range === 0 ? 50 : ((candles[i].close - lowest) / range) * 100;
  }

  for (let i = kPeriod - 1 + dPeriod - 1; i < candles.length; i++) {
    let sum = 0;
    let count = 0;
    for (let j = i - dPeriod + 1; j <= i; j++) {
      if (k[j] !== null) {
        sum += k[j];
        count++;
      }
    }
    if (count === dPeriod) d[i] = sum / count;
  }

  return { k, d };
}

/**
 * Average True Range (ATR) using Wilder's smoothing
 */
function atr(candles, period = 14) {
  const out = new Array(candles.length).fill(null);
  if (candles.length <= period) return out;

  const tr = new Array(candles.length).fill(0);
  tr[0] = candles[0].high - candles[0].low;

  for (let i = 1; i < candles.length; i++) {
    const hl = candles[i].high - candles[i].low;
    const hc = Math.abs(candles[i].high - candles[i - 1].close);
    const lc = Math.abs(candles[i].low - candles[i - 1].close);
    tr[i] = Math.max(hl, hc, lc);
  }

  let sum = 0;
  for (let i = 0; i < period; i++) sum += tr[i];
  let prev = sum / period;
  out[period - 1] = prev;

  for (let i = period; i < candles.length; i++) {
    prev = (prev * (period - 1) + tr[i]) / period;
    out[i] = prev;
  }
  return out;
}

/**
 * Average Directional Index (ADX 14) for Trend Strength (0-100)
 */
function adx(candles, period = 14) {
  const len = candles.length;
  const adxOut = new Array(len).fill(null);
  const plusDI = new Array(len).fill(null);
  const minusDI = new Array(len).fill(null);
  if (len < period * 2 + 1) return { adx: adxOut, plusDI, minusDI };

  const tr = new Array(len).fill(0);
  const plusDM = new Array(len).fill(0);
  const minusDM = new Array(len).fill(0);

  for (let i = 1; i < len; i++) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;
    plusDM[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDM[i] = downMove > upMove && downMove > 0 ? downMove : 0;

    const hl = candles[i].high - candles[i].low;
    const hc = Math.abs(candles[i].high - candles[i - 1].close);
    const lc = Math.abs(candles[i].low - candles[i - 1].close);
    tr[i] = Math.max(hl, hc, lc);
  }

  let smTR = 0;
  let smPlus = 0;
  let smMinus = 0;
  for (let i = 1; i <= period; i++) {
    smTR += tr[i];
    smPlus += plusDM[i];
    smMinus += minusDM[i];
  }

  const dx = new Array(len).fill(null);
  for (let i = period; i < len; i++) {
    if (i > period) {
      smTR = smTR - smTR / period + tr[i];
      smPlus = smPlus - smPlus / period + plusDM[i];
      smMinus = smMinus - smMinus / period + minusDM[i];
    }
    const pDI = smTR === 0 ? 0 : (100 * smPlus) / smTR;
    const mDI = smTR === 0 ? 0 : (100 * smMinus) / smTR;
    plusDI[i] = pDI;
    minusDI[i] = mDI;
    const sumDI = pDI + mDI;
    dx[i] = sumDI === 0 ? 0 : (100 * Math.abs(pDI - mDI)) / sumDI;
  }

  const startIdx = period * 2 - 1;
  let dxSum = 0;
  for (let i = period; i <= startIdx; i++) dxSum += dx[i];
  let prevAdx = dxSum / period;
  adxOut[startIdx] = prevAdx;

  for (let i = startIdx + 1; i < len; i++) {
    prevAdx = (prevAdx * (period - 1) + dx[i]) / period;
    adxOut[i] = prevAdx;
  }

  return { adx: adxOut, plusDI, minusDI };
}

/**
 * Rolling VWAP over a recent window (default 20 bars)
 */
function rollingVWAP(candles, period = 20) {
  const out = new Array(candles.length).fill(null);
  for (let i = period - 1; i < candles.length; i++) {
    let pv = 0;
    let vol = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const typical = (candles[j].high + candles[j].low + candles[j].close) / 3;
      const v = candles[j].volume || 1;
      pv += typical * v;
      vol += v;
    }
    out[i] = vol === 0 ? candles[i].close : pv / vol;
  }
  return out;
}

/**
 * Detect nearest Support and Resistance levels from swing highs/lows
 */
function supportResistance(candles, lookback = 60) {
  const slice = candles.slice(-lookback);
  if (slice.length < 7) {
    const p = candles[candles.length - 1]?.close || 0;
    return { support: p * 0.995, resistance: p * 1.005, distanceToSupportPct: 0.5, distanceToResistancePct: 0.5 };
  }

  const swingLows = [];
  const swingHighs = [];
  const radius = 2;

  for (let i = radius; i < slice.length - radius; i++) {
    let isLow = true;
    let isHigh = true;
    for (let k = i - radius; k <= i + radius; k++) {
      if (k === i) continue;
      if (slice[k].low <= slice[i].low) isLow = false;
      if (slice[k].high >= slice[i].high) isHigh = false;
    }
    if (isLow) swingLows.push(slice[i].low);
    if (isHigh) swingHighs.push(slice[i].high);
  }

  const current = slice[slice.length - 1].close;
  const supports = swingLows.filter((v) => v <= current).sort((a, b) => b - a);
  const resistances = swingHighs.filter((v) => v >= current).sort((a, b) => a - b);

  const lowest = Math.min(...slice.map((c) => c.low));
  const highest = Math.max(...slice.map((c) => c.high));

  const support = supports.length > 0 ? supports[0] : lowest;
  const resistance = resistances.length > 0 ? resistances[0] : highest;

  const distanceToSupportPct = current === 0 ? 0 : ((current - support) / current) * 100;
  const distanceToResistancePct = current === 0 ? 0 : ((resistance - current) / current) * 100;

  return {
    support,
    resistance,
    distanceToSupportPct: Number(distanceToSupportPct.toFixed(4)),
    distanceToResistancePct: Number(distanceToResistancePct.toFixed(4))
  };
}

/**
 * Compute full indicator suite in a single pass
 */
function computeAllIndicators(candles) {
  const closes = candles.map((c) => c.close);
  const ema9 = ema(closes, 9);
  const ema21 = ema(closes, 21);
  const ema50 = ema(closes, 50);
  const rsi14 = rsi(closes, 14);
  const macd12269 = macd(closes, 12, 26, 9);
  const bb = bollingerBands(closes, 20, 2);
  const stoch = stochastic(candles, 14, 3);
  const atr14 = atr(candles, 14);
  const adx14 = adx(candles, 14);
  const vwap20 = rollingVWAP(candles, 20);
  const sr = supportResistance(candles, 60);

  return {
    ema9,
    ema21,
    ema50,
    rsi: rsi14,
    macd: macd12269,
    bollinger: bb,
    stochastic: stoch,
    atr: atr14,
    adx: adx14,
    vwap: vwap20,
    supportResistance: sr
  };
}

module.exports = {
  sma,
  ema,
  rsi,
  macd,
  bollingerBands,
  stochastic,
  atr,
  adx,
  rollingVWAP,
  supportResistance,
  computeAllIndicators
};
