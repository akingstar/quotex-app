'use strict';

/**
 * Deterministic-friendly & realistic stochastic market microstructure generator
 * Uses Box-Muller normal draws + regime-switching drift + volatility clustering
 * so simulated OTC candles exhibit realistic trends, pullbacks, wicks, and volume surges.
 */

function gaussianRandom() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

class SyntheticSeries {
  constructor(asset, tfSeconds, initialCount = 240) {
    this.asset = asset;
    this.tfSeconds = tfSeconds;
    this.drift = 0;
    this.volMultiplier = 1.0;
    this.candles = [];
    this.seedHistory(initialCount);
  }

  stepRegime() {
    // Occasionally shift market regime: bullish trend, bearish trend, or range-bound
    if (Math.random() < 0.08) {
      const regimes = [-1.2, -0.6, -0.2, 0, 0.2, 0.6, 1.2];
      const pick = regimes[Math.floor(Math.random() * regimes.length)];
      this.drift = pick * this.asset.volatility * 0.28;
    }
    // Volatility clustering (GARCH-like mean reversion)
    const shock = 0.7 + Math.abs(gaussianRandom()) * 0.45;
    this.volMultiplier = Math.max(0.55, Math.min(2.3, this.volMultiplier * 0.85 + shock * 0.15));
  }

  seedHistory(count) {
    const nowSec = Math.floor(Date.now() / 1000);
    const currentBucket = nowSec - (nowSec % this.tfSeconds);
    let price = this.asset.basePrice * (0.992 + Math.random() * 0.016);

    for (let i = count - 1; i >= 0; i--) {
      const bucket = currentBucket - i * this.tfSeconds;
      this.stepRegime();

      const sigma = this.asset.volatility * this.volMultiplier;
      const open = price;
      const ret = this.drift + gaussianRandom() * sigma;
      const close = Math.max(this.asset.pipSize * 10, open * (1 + ret));

      const bodyMax = Math.max(open, close);
      const bodyMin = Math.min(open, close);
      const upperWick = Math.abs(gaussianRandom()) * open * sigma * 0.62;
      const lowerWick = Math.abs(gaussianRandom()) * open * sigma * 0.62;
      const high = bodyMax + upperWick;
      const low = Math.max(this.asset.pipSize * 5, bodyMin - lowerWick);

      const baseVol = this.asset.feedType === 'crypto' ? 145 : 420;
      const volume = Math.round(baseVol * (0.55 + Math.abs(ret / (sigma || 1e-9)) * 0.9 + Math.random() * 0.7));

      this.candles.push({
        time: bucket,
        open: Number(open.toFixed(this.asset.decimals)),
        high: Number(high.toFixed(this.asset.decimals)),
        low: Number(low.toFixed(this.asset.decimals)),
        close: Number(close.toFixed(this.asset.decimals)),
        volume
      });

      price = close;
    }
  }

  /**
   * Apply a real-time tick inside the active candle bucket.
   * Rolls into a new candle when the timeframe boundary crosses.
   */
  tick(nowMs = Date.now()) {
    const nowSec = Math.floor(nowMs / 1000);
    const bucket = nowSec - (nowSec % this.tfSeconds);
    const last = this.candles[this.candles.length - 1];

    this.stepRegime();
    const sigma = this.asset.volatility * this.volMultiplier;
    // Intra-candle tick volatility scaled by timeframe
    const tickScale = this.tfSeconds <= 15 ? 0.18 : 0.11;
    const tickRet = this.drift * 0.2 + gaussianRandom() * sigma * tickScale;

    if (!last || bucket > last.time) {
      const open = last ? last.close : this.asset.basePrice;
      const close = Number(Math.max(this.asset.pipSize * 10, open * (1 + tickRet)).toFixed(this.asset.decimals));
      const newCandle = {
        time: bucket,
        open,
        high: Math.max(open, close),
        low: Math.min(open, close),
        close,
        volume: Math.round(20 + Math.random() * 35)
      };
      this.candles.push(newCandle);
      if (this.candles.length > 500) this.candles.shift();
      return { candle: newCandle, isNewBar: true };
    }

    const close = Number(Math.max(this.asset.pipSize * 10, last.close * (1 + tickRet)).toFixed(this.asset.decimals));
    last.close = close;
    if (close > last.high) last.high = close;
    if (close < last.low) last.low = close;
    last.volume += Math.round(3 + Math.random() * 14);
    return { candle: last, isNewBar: false };
  }

  /**
   * Anchor latest simulated candle gently toward an external live spot price
   * (used when live FX daily reference rate arrives so demo ticks orbit realistic spot).
   */
  reanchorSpot(spotPrice) {
    const last = this.candles[this.candles.length - 1];
    if (!last || !spotPrice || spotPrice <= 0) return;
    const driftRatio = spotPrice / last.close;
    if (Math.abs(driftRatio - 1) > 0.0005) {
      for (const c of this.candles) {
        c.open = Number((c.open * driftRatio).toFixed(this.asset.decimals));
        c.high = Number((c.high * driftRatio).toFixed(this.asset.decimals));
        c.low = Number((c.low * driftRatio).toFixed(this.asset.decimals));
        c.close = Number((c.close * driftRatio).toFixed(this.asset.decimals));
      }
    }
  }
}

module.exports = { SyntheticSeries, gaussianRandom };
