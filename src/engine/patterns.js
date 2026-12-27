'use strict';

/**
 * Candlestick Pattern Recognition Engine
 * Inspects the last 1–3 candles to detect high-signal reversal & continuation patterns.
 * Each detected pattern returns: { name, bias ('CALL'|'PUT'|'NEUTRAL'), strength (0.2–1.0), candleIndexOffset }
 */

function bodySize(c) {
  return Math.abs(c.close - c.open);
}

function totalRange(c) {
  return Math.max(c.high - c.low, 1e-12);
}

function upperWick(c) {
  return Math.max(0, c.high - Math.max(c.open, c.close));
}

function lowerWick(c) {
  return Math.max(0, Math.min(c.open, c.close) - c.low);
}

function isBullish(c) {
  return c.close > c.open;
}

function isBearish(c) {
  return c.close < c.open;
}

function detectPatterns(candles) {
  const n = candles.length;
  if (n < 2) return [];

  const detected = [];
  const c1 = candles[n - 1]; // latest candle
  const c2 = candles[n - 2]; // previous candle
  const c3 = n >= 3 ? candles[n - 3] : null;

  const r1 = totalRange(c1);
  const b1 = bodySize(c1);
  const u1 = upperWick(c1);
  const l1 = lowerWick(c1);

  const r2 = totalRange(c2);
  const b2 = bodySize(c2);

  const bodyRatio1 = b1 / r1;
  const upperRatio1 = u1 / r1;
  const lowerRatio1 = l1 / r1;

  // 1. Bullish Engulfing
  if (
    isBearish(c2) &&
    isBullish(c1) &&
    c1.open <= c2.close &&
    c1.close >= c2.open &&
    b1 > b2 * 1.05 &&
    bodyRatio1 > 0.45
  ) {
    detected.push({
      name: 'Bullish Engulfing',
      bias: 'CALL',
      strength: 0.85,
      description: 'Strong buyer absorption engulfing prior bearish body.'
    });
  }

  // 2. Bearish Engulfing
  if (
    isBullish(c2) &&
    isBearish(c1) &&
    c1.open >= c2.close &&
    c1.close <= c2.open &&
    b1 > b2 * 1.05 &&
    bodyRatio1 > 0.45
  ) {
    detected.push({
      name: 'Bearish Engulfing',
      bias: 'PUT',
      strength: 0.85,
      description: 'Strong seller rejection engulfing prior bullish body.'
    });
  }

  // 3. Hammer / Bullish Pin Bar
  if (lowerRatio1 >= 0.58 && bodyRatio1 <= 0.32 && upperRatio1 <= 0.18) {
    detected.push({
      name: isBullish(c1) ? 'Hammer Pin Bar' : 'Bullish Pin Bar',
      bias: 'CALL',
      strength: 0.78,
      description: 'Long lower rejection wick signals buyers defending lows.'
    });
  }

  // 4. Shooting Star / Bearish Pin Bar
  if (upperRatio1 >= 0.58 && bodyRatio1 <= 0.32 && lowerRatio1 <= 0.18) {
    detected.push({
      name: isBearish(c1) ? 'Shooting Star' : 'Bearish Pin Bar',
      bias: 'PUT',
      strength: 0.78,
      description: 'Long upper rejection wick signals sellers defending highs.'
    });
  }

  // 5. Doji (Indecision / Potential Inflection)
  if (bodyRatio1 <= 0.08 && r1 > 0) {
    let name = 'Doji Indecision';
    let bias = 'NEUTRAL';
    let strength = 0.45;
    if (lowerRatio1 > 0.5 && upperRatio1 < 0.15) {
      name = 'Dragonfly Doji';
      bias = 'CALL';
      strength = 0.65;
    } else if (upperRatio1 > 0.5 && lowerRatio1 < 0.15) {
      name = 'Gravestone Doji';
      bias = 'PUT';
      strength = 0.65;
    }
    detected.push({
      name,
      bias,
      strength,
      description: 'Open and close near equilibrium indicating imminent volatility.'
    });
  }

  // 6. Morning Star (3-candle bullish reversal)
  if (c3) {
    const b3 = bodySize(c3);
    const r3 = totalRange(c3);
    const smallMid = b2 / r2 < 0.35 && b2 < b3 * 0.5;
    const strongFirstBear = isBearish(c3) && b3 / r3 > 0.55;
    const strongThirdBull = isBullish(c1) && bodyRatio1 > 0.52 && c1.close > (c3.open + c3.close) / 2;

    if (strongFirstBear && smallMid && strongThirdBull) {
      detected.push({
        name: 'Morning Star',
        bias: 'CALL',
        strength: 0.9,
        description: 'Classic 3-bar bullish reversal from downside exhaustion.'
      });
    }

    // 7. Evening Star (3-candle bearish reversal)
    const strongFirstBull = isBullish(c3) && b3 / r3 > 0.55;
    const strongThirdBear = isBearish(c1) && bodyRatio1 > 0.52 && c1.close < (c3.open + c3.close) / 2;
    if (strongFirstBull && smallMid && strongThirdBear) {
      detected.push({
        name: 'Evening Star',
        bias: 'PUT',
        strength: 0.9,
        description: 'Classic 3-bar bearish reversal from upside exhaustion.'
      });
    }

    // 8. Three White Soldiers
    const b1Ratio = b1 / r1;
    if (
      isBullish(c3) &&
      isBullish(c2) &&
      isBullish(c1) &&
      c2.close > c3.close &&
      c1.close > c2.close &&
      b3 / r3 > 0.5 &&
      b2 / r2 > 0.5 &&
      b1Ratio > 0.5
    ) {
      detected.push({
        name: 'Three White Soldiers',
        bias: 'CALL',
        strength: 0.84,
        description: 'Three consecutive strong bullish impulse candles.'
      });
    }

    // 9. Three Black Crows
    if (
      isBearish(c3) &&
      isBearish(c2) &&
      isBearish(c1) &&
      c2.close < c3.close &&
      c1.close < c2.close &&
      b3 / r3 > 0.5 &&
      b2 / r2 > 0.5 &&
      b1Ratio > 0.5
    ) {
      detected.push({
        name: 'Three Black Crows',
        bias: 'PUT',
        strength: 0.84,
        description: 'Three consecutive strong bearish impulse candles.'
      });
    }

    // 10. Piercing Line
    if (
      isBearish(c2) &&
      isBullish(c1) &&
      c1.open < c2.low &&
      c1.close > (c2.open + c2.close) / 2 &&
      c1.close < c2.open
    ) {
      detected.push({
        name: 'Piercing Line',
        bias: 'CALL',
        strength: 0.72,
        description: 'Bullish recovery closing above midpoint of prior red candle.'
      });
    }

    // 11. Dark Cloud Cover
    if (
      isBullish(c2) &&
      isBearish(c1) &&
      c1.open > c2.high &&
      c1.close < (c2.open + c2.close) / 2 &&
      c1.close > c2.open
    ) {
      detected.push({
        name: 'Dark Cloud Cover',
        bias: 'PUT',
        strength: 0.72,
        description: 'Bearish reversal closing below midpoint of prior green candle.'
      });
    }
  }

  // 12. Strong Marubozu Momentum Candle
  if (detected.length === 0 && bodyRatio1 >= 0.82 && b1 > 0) {
    detected.push({
      name: isBullish(c1) ? 'Bullish Marubozu' : 'Bearish Marubozu',
      bias: isBullish(c1) ? 'CALL' : 'PUT',
      strength: 0.7,
      description: 'Full-bodied directional candle with minimal wicks.'
    });
  }

  return detected;
}

module.exports = { detectPatterns };
