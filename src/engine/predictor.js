'use strict';

const { computeAllIndicators } = require('./indicators');
const { detectPatterns } = require('./patterns');
const { RULES, ruleSignal } = require('./strategies');

/**
 * Multi-Factor Quantitative Signal & Prediction Engine
 * Combines 4 orthogonal alpha groups:
 *   1. Trend Structure (EMA 9/21/50 stack, MACD trend, ADX strength, VWAP)
 *   2. Momentum Oscillators (RSI 14, Stochastic %K/%D, MACD Histogram slope)
 *   3. Volatility & Mean Reversion (Bollinger %B, Bandwidth Squeeze, ATR regime)
 *   4. Price Action & Structure (Candlestick patterns, Support/Resistance proximity, Volume surge)
 */

const STRATEGY_WEIGHTS = {
  balanced: { trend: 0.32, momentum: 0.28, volatility: 0.18, priceAction: 0.22 },
  trend: { trend: 0.5, momentum: 0.2, volatility: 0.1, priceAction: 0.2 },
  reversal: { trend: 0.12, momentum: 0.34, volatility: 0.32, priceAction: 0.22 },
  scalping: { trend: 0.22, momentum: 0.33, volatility: 0.15, priceAction: 0.3 }
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lastVal(arr, offset = 0) {
  if (!arr || arr.length === 0) return null;
  const idx = arr.length - 1 - offset;
  return idx >= 0 ? arr[idx] : null;
}

function tanhClamp(x) {
  return Math.tanh(x);
}

/**
 * Generate a trading prediction for the next candle / expiry window.
 * @param {Array} candles - OHLCV array [{ time, open, high, low, close, volume }]
 * @param {Object} options - { strategy: 'balanced'|'trend'|'reversal'|'scalping', decimals: number }
 */
function predictMarket(candles, options = {}) {
  if (Object.hasOwn(RULES, options.strategy) && Array.isArray(candles) && candles.length >= 30) {
    const base = predictMarket(candles, { ...options, strategy: 'balanced' });
    const { signal, why } = ruleSignal(options.strategy, candles);
    // 65 is a fixed rule-match score, not a measured win probability.
    const score = signal === 'WAIT' ? 50 : 65;
    const call = signal === 'CALL' ? score : 100 - score;
    return {
      ...base,
      strategy: options.strategy,
      signal,
      direction: signal === 'CALL' ? 'BULLISH' : signal === 'PUT' ? 'BEARISH' : 'NEUTRAL',
      confidence: score,
      probabilities: { call, put: 100 - call },
      compositeScore: signal === 'CALL' ? 30 : signal === 'PUT' ? -30 : 0,
      recommendedExpiry: '1m',
      summary: why,
      reasons: [why]
    };
  }
  if (!Array.isArray(candles) || candles.length < 30) {
    return {
      signal: 'WAIT',
      direction: 'NEUTRAL',
      confidence: 50,
      probabilities: { call: 50, put: 50 },
      compositeScore: 0,
      riskLevel: 'HIGH',
      recommendedExpiry: '1m',
      summary: 'Insufficient candle history (minimum 30 candles required).',
      factors: {},
      indicators: {},
      patterns: [],
      reasons: ['Provide at least 30 OHLCV candles to run technical ensemble analysis.']
    };
  }

  const strategyKey = STRATEGY_WEIGHTS[options.strategy] ? options.strategy : 'balanced';
  const weights = STRATEGY_WEIGHTS[strategyKey];
  const ind = computeAllIndicators(candles);
  const patterns = detectPatterns(candles);

  const i = candles.length - 1;
  const price = candles[i].close;
  const prevPrice = candles[i - 1].close;

  const ema9Now = lastVal(ind.ema9, 0);
  const ema21Now = lastVal(ind.ema21, 0);
  const ema50Now = lastVal(ind.ema50, 0);
  const ema9Prev = lastVal(ind.ema9, 1);
  const ema21Prev = lastVal(ind.ema21, 1);

  const rsiNow = lastVal(ind.rsi, 0) ?? 50;
  const rsiPrev = lastVal(ind.rsi, 1) ?? 50;

  const macdNow = lastVal(ind.macd.macdLine, 0) ?? 0;
  const macdSigNow = lastVal(ind.macd.signalLine, 0) ?? 0;
  const macdHistNow = lastVal(ind.macd.histogram, 0) ?? 0;
  const macdHistPrev = lastVal(ind.macd.histogram, 1) ?? 0;

  const bbPercentB = lastVal(ind.bollinger.percentB, 0) ?? 0.5;
  const bbWidthNow = lastVal(ind.bollinger.bandwidth, 0) ?? 0.01;
  const bbWidthPrev = lastVal(ind.bollinger.bandwidth, 5) ?? bbWidthNow;

  const stochK = lastVal(ind.stochastic.k, 0) ?? 50;
  const stochD = lastVal(ind.stochastic.d, 0) ?? 50;

  const adxNow = lastVal(ind.adx.adx, 0) ?? 20;
  const plusDI = lastVal(ind.adx.plusDI, 0) ?? 20;
  const minusDI = lastVal(ind.adx.minusDI, 0) ?? 20;

  const atrNow = lastVal(ind.atr, 0) ?? price * 0.001;
  const atrPct = price === 0 ? 0 : (atrNow / price) * 100;
  const vwapNow = lastVal(ind.vwap, 0) ?? price;

  const reasons = [];

  // =========================================================
  // 1. TREND FACTOR (-100 to +100)
  // =========================================================
  let trendScore = 0;

  if (ema9Now !== null && ema21Now !== null && ema50Now !== null) {
    const spread921 = ((ema9Now - ema21Now) / (atrNow || 1));
    const bullStack = ema9Now > ema21Now && ema21Now > ema50Now;
    const bearStack = ema9Now < ema21Now && ema21Now < ema50Now;

    trendScore += clamp(spread921 * 28, -45, 45);
    if (bullStack) trendScore += 20;
    if (bearStack) trendScore -= 20;

    // Fresh EMA 9/21 crossover bonus
    if (ema9Prev !== null && ema21Prev !== null) {
      if (ema9Prev <= ema21Prev && ema9Now > ema21Now) {
        trendScore += 25;
        reasons.push('Bullish EMA 9/21 golden crossover detected.');
      } else if (ema9Prev >= ema21Prev && ema9Now < ema21Now) {
        trendScore -= 25;
        reasons.push('Bearish EMA 9/21 death crossover detected.');
      }
    }
  }

  // MACD directional bias
  const atrNorm = atrNow > 0 ? atrNow : price * 0.001;
  trendScore += clamp((macdHistNow / atrNorm) * 35, -25, 25);

  // ADX + DI directional strength
  const adxBoost = adxNow >= 25 ? 1.15 : adxNow < 18 ? 0.65 : 0.9;
  if (adxNow >= 22) {
    trendScore += plusDI > minusDI ? 12 : -12;
  }

  // VWAP institutional bias
  if (price > vwapNow) trendScore += 10;
  else if (price < vwapNow) trendScore -= 10;

  trendScore = clamp(trendScore * adxBoost, -100, 100);

  // =========================================================
  // 2. MOMENTUM FACTOR (-100 to +100)
  // =========================================================
  let momentumScore = 0;

  // RSI directional interpretation adapts to strategy:
  // In reversal mode, extreme oversold (<30) predicts bounce UP;
  // In trend/balanced mode, RSI 55-68 supports bullish continuation while >78 warns exhaustion.
  if (strategyKey === 'reversal') {
    if (rsiNow <= 30) {
      momentumScore += clamp((35 - rsiNow) * 4.5, 15, 70);
      reasons.push(`RSI oversold (${rsiNow.toFixed(1)}) signals upward mean reversion.`);
    } else if (rsiNow >= 70) {
      momentumScore -= clamp((rsiNow - 65) * 4.5, 15, 70);
      reasons.push(`RSI overbought (${rsiNow.toFixed(1)}) signals downward mean reversion.`);
    } else {
      momentumScore += (rsiNow - 50) * 0.6;
    }
  } else {
    if (rsiNow > 52 && rsiNow < 74) {
      momentumScore += clamp((rsiNow - 50) * 1.4, 0, 35);
    } else if (rsiNow < 48 && rsiNow > 26) {
      momentumScore -= clamp((50 - rsiNow) * 1.4, 0, 35);
    } else if (rsiNow <= 26) {
      momentumScore += 22; // extreme bounce potential
      reasons.push(`Deeply oversold RSI (${rsiNow.toFixed(1)}) hints at relief bounce.`);
    } else if (rsiNow >= 74) {
      momentumScore -= 22; // extreme pullback risk
      reasons.push(`Extreme overbought RSI (${rsiNow.toFixed(1)}) warns of pullback.`);
    }
  }

  // RSI slope
  const rsiDelta = rsiNow - rsiPrev;
  momentumScore += clamp(rsiDelta * 3.5, -18, 18);

  // Stochastic crossover & zone
  if (stochK < 20 && stochD < 20 && stochK > stochD) {
    momentumScore += 28;
    reasons.push('Stochastic bullish crossover inside oversold zone.');
  } else if (stochK > 80 && stochD > 80 && stochK < stochD) {
    momentumScore -= 28;
    reasons.push('Stochastic bearish crossover inside overbought zone.');
  } else {
    momentumScore += clamp((stochK - stochD) * 1.2, -16, 16);
  }

  // MACD histogram acceleration
  if (macdHistNow > 0 && macdHistNow > macdHistPrev) {
    momentumScore += 18;
  } else if (macdHistNow < 0 && macdHistNow < macdHistPrev) {
    momentumScore -= 18;
  } else if (macdHistNow < 0 && macdHistNow > macdHistPrev) {
    momentumScore += 10; // bearish momentum fading
  } else if (macdHistNow > 0 && macdHistNow < macdHistPrev) {
    momentumScore -= 10; // bullish momentum fading
  }

  // Fresh MACD signal line cross
  const macdPrev = lastVal(ind.macd.macdLine, 1) ?? 0;
  const macdSigPrev = lastVal(ind.macd.signalLine, 1) ?? 0;
  if (macdPrev <= macdSigPrev && macdNow > macdSigNow) {
    momentumScore += 24;
    reasons.push('MACD bullish signal-line crossover.');
  } else if (macdPrev >= macdSigPrev && macdNow < macdSigNow) {
    momentumScore -= 24;
    reasons.push('MACD bearish signal-line crossover.');
  }

  momentumScore = clamp(momentumScore, -100, 100);

  // =========================================================
  // 3. VOLATILITY & MEAN REVERSION FACTOR (-100 to +100)
  // =========================================================
  let volatilityScore = 0;

  // Bollinger Band extremes
  if (bbPercentB <= 0.08) {
    volatilityScore += strategyKey === 'trend' ? -25 : 65;
    reasons.push(`Price piercing lower Bollinger Band (%B=${(bbPercentB * 100).toFixed(0)}%).`);
  } else if (bbPercentB >= 0.92) {
    volatilityScore += strategyKey === 'trend' ? 25 : -65;
    reasons.push(`Price piercing upper Bollinger Band (%B=${(bbPercentB * 100).toFixed(0)}%).`);
  } else if (bbPercentB < 0.35) {
    volatilityScore += strategyKey === 'trend' ? -18 : 26;
  } else if (bbPercentB > 0.65) {
    volatilityScore += strategyKey === 'trend' ? 18 : -26;
  }

  // Bollinger squeeze breakout cue
  const squeezeRatio = bbWidthPrev > 0 ? bbWidthNow / bbWidthPrev : 1;
  if (squeezeRatio < 0.78 && Math.abs(bbPercentB - 0.5) > 0.25) {
    const breakoutBias = bbPercentB > 0.5 ? 30 : -30;
    volatilityScore += breakoutBias;
    reasons.push('Bollinger Squeeze breakout expansion underway.');
  }

  // Short-term Z-score stretch
  const bbMid = lastVal(ind.bollinger.middle, 0) ?? price;
  const bbUpper = lastVal(ind.bollinger.upper, 0) ?? price;
  const bbHalfWidth = Math.max((bbUpper - bbMid), 1e-12);
  const stretch = (price - bbMid) / bbHalfWidth;
  if (strategyKey === 'reversal' && Math.abs(stretch) > 1.3) {
    volatilityScore -= Math.sign(stretch) * 20;
  }

  volatilityScore = clamp(volatilityScore, -100, 100);

  // =========================================================
  // 4. PRICE ACTION, PATTERNS & S/R FACTOR (-100 to +100)
  // =========================================================
  let priceActionScore = 0;

  if (patterns.length > 0) {
    let weightedPatternSum = 0;
    for (const p of patterns) {
      if (p.bias === 'CALL') weightedPatternSum += p.strength * 68;
      else if (p.bias === 'PUT') weightedPatternSum -= p.strength * 68;
      reasons.push(`Pattern: ${p.name} (${p.bias}).`);
    }
    priceActionScore += clamp(weightedPatternSum, -80, 80);
  }

  // Support / Resistance proximity bounce
  const sr = ind.supportResistance;
  if (sr.distanceToSupportPct <= atrPct * 0.65) {
    priceActionScore += 28;
    reasons.push('Price testing key support zone (bounce potential).');
  }
  if (sr.distanceToResistancePct <= atrPct * 0.65) {
    priceActionScore -= 28;
    reasons.push('Price approaching key resistance ceiling (rejection risk).');
  }

  // Volume confirmation & candle body pressure
  const recentVols = candles.slice(-21, -1).map((c) => c.volume || 1);
  const avgVol = recentVols.reduce((a, b) => a + b, 0) / Math.max(recentVols.length, 1);
  const curVol = candles[i].volume || 1;
  const volRatio = avgVol > 0 ? curVol / avgVol : 1;
  const bodyDir = price > candles[i].open ? 1 : price < candles[i].open ? -1 : 0;
  if (volRatio >= 1.35 && bodyDir !== 0) {
    priceActionScore += bodyDir * 22;
    reasons.push(`Volume surge (${volRatio.toFixed(1)}x avg) confirms ${bodyDir > 0 ? 'buying' : 'selling'} pressure.`);
  }

  // Micro-price tick velocity (last 3 closes)
  const momentum3 = (price - candles[i - 3].close) / atrNorm;
  priceActionScore += clamp(momentum3 * 12, -20, 20);

  priceActionScore = clamp(priceActionScore, -100, 100);

  // =========================================================
  // ENSEMBLE AGGREGATION
  // =========================================================
  const compositeScore = clamp(
    trendScore * weights.trend +
      momentumScore * weights.momentum +
      volatilityScore * weights.volatility +
      priceActionScore * weights.priceAction,
    -100,
    100
  );

  // Confluence multiplier: agreement across all 4 factors raises confidence
  const signs = [trendScore, momentumScore, volatilityScore, priceActionScore].map((s) =>
    Math.abs(s) < 8 ? 0 : Math.sign(s)
  );
  const nonZeroSigns = signs.filter((s) => s !== 0);
  const dominantSign = Math.sign(compositeScore);
  const agreementCount = nonZeroSigns.filter((s) => s === dominantSign).length;

  // Probability calibration via smooth logistic mapping
  const rawMargin = tanhClamp(Math.abs(compositeScore) / 48) * 32;
  const confluenceBonus = agreementCount >= 3 ? 8 : agreementCount === 4 ? 12 : 0;
  const adxQualityBonus = adxNow >= 25 && strategyKey === 'trend' ? 4 : 0;

  const dominantProbability = clamp(50 + rawMargin + confluenceBonus + adxQualityBonus, 50, 96);
  const callProb = Math.round(compositeScore >= 0 ? dominantProbability : 100 - dominantProbability);
  const putProb = 100 - callProb;

  // Determine final signal (WAIT if weak edge or severe factor conflict)
  const minThreshold = strategyKey === 'scalping' ? 12 : 16;
  const severeConflict =
    nonZeroSigns.length >= 3 &&
    nonZeroSigns.filter((s) => s === -dominantSign).length >= 2 &&
    Math.abs(compositeScore) < 24;

  let signal = 'WAIT';
  let direction = 'NEUTRAL';
  if (!severeConflict && Math.abs(compositeScore) >= minThreshold) {
    signal = compositeScore > 0 ? 'CALL' : 'PUT';
    direction = compositeScore > 0 ? 'UP' : 'DOWN';
  }

  const confidence =
    signal === 'WAIT'
      ? Math.round(clamp(dominantProbability - 4, 50, 64))
      : Math.round(dominantProbability);

  // Risk classification based on volatility & agreement
  let riskLevel = 'MEDIUM';
  if (confidence >= 76 && agreementCount >= 3 && atrPct < 0.35) {
    riskLevel = 'LOW';
  } else if (confidence < 62 || severeConflict || atrPct > 0.65) {
    riskLevel = 'HIGH';
  }

  // Recommended expiry based on timeframe/volatility regime
  const recommendedExpiry =
    strategyKey === 'scalping'
      ? '15s – 1m'
      : adxNow > 28
      ? '1m – 3m'
      : strategyKey === 'reversal'
      ? '1m – 5m'
      : '1m – 2m';

  if (reasons.length === 0) {
    reasons.push(
      signal === 'WAIT'
        ? 'Indicators are mixed with no dominant directional edge; best to wait.'
        : `Composite ${signal} edge led by ${strategyKey} factor confluence.`
    );
  }

  const summary =
    signal === 'WAIT'
      ? `No clear edge (${confidence}% confidence). Market factors are mixed — waiting for stronger confluence.`
      : `${signal} (${direction}) signal at ${confidence}% confidence via ${strategyKey} ensemble (${agreementCount}/4 factors aligned).`;

  return {
    signal,
    direction,
    confidence,
    probabilities: {
      call: callProb,
      put: putProb
    },
    compositeScore: Number(compositeScore.toFixed(2)),
    agreementCount,
    riskLevel,
    recommendedExpiry,
    strategy: strategyKey,
    summary,
    price,
    priceChange: Number((price - prevPrice).toFixed(8)),
    factors: {
      trend: Number(trendScore.toFixed(1)),
      momentum: Number(momentumScore.toFixed(1)),
      volatility: Number(volatilityScore.toFixed(1)),
      priceAction: Number(priceActionScore.toFixed(1))
    },
    indicators: {
      rsi: Number(rsiNow.toFixed(2)),
      ema9: ema9Now !== null ? Number(ema9Now.toFixed(8)) : null,
      ema21: ema21Now !== null ? Number(ema21Now.toFixed(8)) : null,
      ema50: ema50Now !== null ? Number(ema50Now.toFixed(8)) : null,
      macd: Number(macdNow.toFixed(8)),
      macdSignal: Number(macdSigNow.toFixed(8)),
      macdHistogram: Number(macdHistNow.toFixed(8)),
      bollingerPercentB: Number((bbPercentB * 100).toFixed(1)),
      bollingerUpper: lastVal(ind.bollinger.upper, 0),
      bollingerMiddle: bbMid,
      bollingerLower: lastVal(ind.bollinger.lower, 0),
      stochasticK: Number(stochK.toFixed(1)),
      stochasticD: Number(stochD.toFixed(1)),
      adx: Number(adxNow.toFixed(1)),
      plusDI: Number(plusDI.toFixed(1)),
      minusDI: Number(minusDI.toFixed(1)),
      atr: Number(atrNow.toFixed(8)),
      atrPct: Number(atrPct.toFixed(4)),
      vwap: Number(vwapNow.toFixed(8)),
      support: sr.support,
      resistance: sr.resistance,
      supportDistPct: sr.distanceToSupportPct,
      resistanceDistPct: sr.distanceToResistancePct,
      volumeRatio: Number(volRatio.toFixed(2))
    },
    patterns,
    reasons: reasons.slice(0, 6)
  };
}

module.exports = {
  predictMarket,
  STRATEGY_WEIGHTS
};
