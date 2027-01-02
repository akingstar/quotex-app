(() => {
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __commonJS = (cb, mod) => function __require() {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  };

  // src/engine/indicators.js
  var require_indicators = __commonJS({
    "src/engine/indicators.js"(exports, module) {
      "use strict";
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
      function macd(values, fastPeriod = 12, slowPeriod = 26, signalPeriod = 9) {
        const fastEma = ema(values, fastPeriod);
        const slowEma = ema(values, slowPeriod);
        const macdLine = values.map(
          (_, i) => fastEma[i] !== null && slowEma[i] !== null ? fastEma[i] - slowEma[i] : null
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
          k[i] = range === 0 ? 50 : (candles[i].close - lowest) / range * 100;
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
          const pDI = smTR === 0 ? 0 : 100 * smPlus / smTR;
          const mDI = smTR === 0 ? 0 : 100 * smMinus / smTR;
          plusDI[i] = pDI;
          minusDI[i] = mDI;
          const sumDI = pDI + mDI;
          dx[i] = sumDI === 0 ? 0 : 100 * Math.abs(pDI - mDI) / sumDI;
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
        const distanceToSupportPct = current === 0 ? 0 : (current - support) / current * 100;
        const distanceToResistancePct = current === 0 ? 0 : (resistance - current) / current * 100;
        return {
          support,
          resistance,
          distanceToSupportPct: Number(distanceToSupportPct.toFixed(4)),
          distanceToResistancePct: Number(distanceToResistancePct.toFixed(4))
        };
      }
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
    }
  });

  // src/engine/patterns.js
  var require_patterns = __commonJS({
    "src/engine/patterns.js"(exports, module) {
      "use strict";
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
        const c1 = candles[n - 1];
        const c2 = candles[n - 2];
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
        if (isBearish(c2) && isBullish(c1) && c1.open <= c2.close && c1.close >= c2.open && b1 > b2 * 1.05 && bodyRatio1 > 0.45) {
          detected.push({
            name: "Bullish Engulfing",
            bias: "CALL",
            strength: 0.85,
            description: "Strong buyer absorption engulfing prior bearish body."
          });
        }
        if (isBullish(c2) && isBearish(c1) && c1.open >= c2.close && c1.close <= c2.open && b1 > b2 * 1.05 && bodyRatio1 > 0.45) {
          detected.push({
            name: "Bearish Engulfing",
            bias: "PUT",
            strength: 0.85,
            description: "Strong seller rejection engulfing prior bullish body."
          });
        }
        if (lowerRatio1 >= 0.58 && bodyRatio1 <= 0.32 && upperRatio1 <= 0.18) {
          detected.push({
            name: isBullish(c1) ? "Hammer Pin Bar" : "Bullish Pin Bar",
            bias: "CALL",
            strength: 0.78,
            description: "Long lower rejection wick signals buyers defending lows."
          });
        }
        if (upperRatio1 >= 0.58 && bodyRatio1 <= 0.32 && lowerRatio1 <= 0.18) {
          detected.push({
            name: isBearish(c1) ? "Shooting Star" : "Bearish Pin Bar",
            bias: "PUT",
            strength: 0.78,
            description: "Long upper rejection wick signals sellers defending highs."
          });
        }
        if (bodyRatio1 <= 0.08 && r1 > 0) {
          let name = "Doji Indecision";
          let bias = "NEUTRAL";
          let strength = 0.45;
          if (lowerRatio1 > 0.5 && upperRatio1 < 0.15) {
            name = "Dragonfly Doji";
            bias = "CALL";
            strength = 0.65;
          } else if (upperRatio1 > 0.5 && lowerRatio1 < 0.15) {
            name = "Gravestone Doji";
            bias = "PUT";
            strength = 0.65;
          }
          detected.push({
            name,
            bias,
            strength,
            description: "Open and close near equilibrium indicating imminent volatility."
          });
        }
        if (c3) {
          const b3 = bodySize(c3);
          const r3 = totalRange(c3);
          const smallMid = b2 / r2 < 0.35 && b2 < b3 * 0.5;
          const strongFirstBear = isBearish(c3) && b3 / r3 > 0.55;
          const strongThirdBull = isBullish(c1) && bodyRatio1 > 0.52 && c1.close > (c3.open + c3.close) / 2;
          if (strongFirstBear && smallMid && strongThirdBull) {
            detected.push({
              name: "Morning Star",
              bias: "CALL",
              strength: 0.9,
              description: "Classic 3-bar bullish reversal from downside exhaustion."
            });
          }
          const strongFirstBull = isBullish(c3) && b3 / r3 > 0.55;
          const strongThirdBear = isBearish(c1) && bodyRatio1 > 0.52 && c1.close < (c3.open + c3.close) / 2;
          if (strongFirstBull && smallMid && strongThirdBear) {
            detected.push({
              name: "Evening Star",
              bias: "PUT",
              strength: 0.9,
              description: "Classic 3-bar bearish reversal from upside exhaustion."
            });
          }
          const b1Ratio = b1 / r1;
          if (isBullish(c3) && isBullish(c2) && isBullish(c1) && c2.close > c3.close && c1.close > c2.close && b3 / r3 > 0.5 && b2 / r2 > 0.5 && b1Ratio > 0.5) {
            detected.push({
              name: "Three White Soldiers",
              bias: "CALL",
              strength: 0.84,
              description: "Three consecutive strong bullish impulse candles."
            });
          }
          if (isBearish(c3) && isBearish(c2) && isBearish(c1) && c2.close < c3.close && c1.close < c2.close && b3 / r3 > 0.5 && b2 / r2 > 0.5 && b1Ratio > 0.5) {
            detected.push({
              name: "Three Black Crows",
              bias: "PUT",
              strength: 0.84,
              description: "Three consecutive strong bearish impulse candles."
            });
          }
          if (isBearish(c2) && isBullish(c1) && c1.open < c2.low && c1.close > (c2.open + c2.close) / 2 && c1.close < c2.open) {
            detected.push({
              name: "Piercing Line",
              bias: "CALL",
              strength: 0.72,
              description: "Bullish recovery closing above midpoint of prior red candle."
            });
          }
          if (isBullish(c2) && isBearish(c1) && c1.open > c2.high && c1.close < (c2.open + c2.close) / 2 && c1.close > c2.open) {
            detected.push({
              name: "Dark Cloud Cover",
              bias: "PUT",
              strength: 0.72,
              description: "Bearish reversal closing below midpoint of prior green candle."
            });
          }
        }
        if (detected.length === 0 && bodyRatio1 >= 0.82 && b1 > 0) {
          detected.push({
            name: isBullish(c1) ? "Bullish Marubozu" : "Bearish Marubozu",
            bias: isBullish(c1) ? "CALL" : "PUT",
            strength: 0.7,
            description: "Full-bodied directional candle with minimal wicks."
          });
        }
        return detected;
      }
      module.exports = { detectPatterns };
    }
  });

  // src/engine/videoStrategy.js
  var require_videoStrategy = __commonJS({
    "src/engine/videoStrategy.js"(exports, module) {
      "use strict";
      function videoSignal(all) {
        const step = all[all.length - 1].time - all[all.length - 2].time;
        const ms = all[0].time > 1e12;
        const now = ms ? Date.now() : Date.now() / 1e3;
        const c = all[all.length - 1].time + step > now ? all.slice(0, -1) : all;
        const n = c.length;
        const wait = (why) => ({ signal: "WAIT", why });
        if (n < 40) return wait("Kam candles.");
        const dir = (k) => Math.sign(k.close - k.open);
        const atr = c.slice(-14).reduce((s, k) => s + (k.high - k.low), 0) / 14;
        const strong = (k) => Math.abs(k.close - k.open) >= 0.6 * (k.high - k.low) && Math.abs(k.close - k.open) >= 0.8 * atr;
        const tol = 0.15 * atr;
        const a = c[n - 2];
        const b = c[n - 1];
        let run = 1;
        while (run < n && dir(c[n - 1 - run]) === dir(b)) run++;
        if (run >= 10) return wait("10+ candles ek taraf: trend thak sakta hai.");
        const levels = [];
        for (let i = Math.max(3, n - 100); i < n - 8; i++) {
          const w = c.slice(i - 3, i + 4);
          if (c[i].high === Math.max(...w.map((k) => k.high))) levels.push(c[i].high);
          if (c[i].low === Math.min(...w.map((k) => k.low))) levels.push(c[i].low);
        }
        const size = ms ? 9e5 : 900;
        const block = Math.floor(b.time / size) - 1;
        const h = c.filter((k) => Math.floor(k.time / size) === block);
        const htf = h.length ? Math.sign(h[h.length - 1].close - h[0].open) : 0;
        for (const L of levels.reverse()) {
          for (const d of [1, -1]) {
            const beyond = (p) => (p - L) * d > 0;
            let broke = false;
            for (let i = n - 8; i < n - 1; i++) {
              if (dir(c[i]) === d && strong(c[i]) && !beyond(c[i - 1].close) && beyond(c[i].close)) broke = true;
            }
            const retest = broke && dir(b) === -d && beyond(b.close) && !strong(b);
            const wick = d === 1 ? a.low : a.high;
            const reject = Math.abs(wick - L) <= tol && dir(a) === d && beyond(a.close) && dir(b) === -d && beyond(b.close);
            if (!retest && !reject) continue;
            if (htf === -d) continue;
            if (levels.some((x) => (x - b.close) * d > 0 && Math.abs(x - b.close) < 0.5 * atr)) continue;
            return {
              signal: d === 1 ? "CALL" : "PUT",
              why: `${retest ? "Breakout + extra candle" : "Zone rejection + extra candle"} at ${L}. Expiry: next 1 candle. Ek move mein max 2-3 trade.`
            };
          }
        }
        return wait("Setup nahi bana: level aur extra candle ka wait karein.");
      }
      module.exports = { videoSignal };
    }
  });

  // src/engine/strategies.js
  var require_strategies = __commonJS({
    "src/engine/strategies.js"(exports, module) {
      "use strict";
      var { computeAllIndicators } = require_indicators();
      var { videoSignal } = require_videoStrategy();
      var at = (a, o = 0) => a[a.length - 1 - o];
      var pick = (up, down) => up ? "CALL" : down ? "PUT" : "WAIT";
      function zoneAt(c, i, end) {
        const n = end, atr = i.atr[end - 1];
        if (n < 60 || !(atr > 0)) return "WAIT";
        const tol = 0.25 * atr, k = c[n - 1], body = Math.abs(k.close - k.open);
        const recent = c.slice(n - 6, n);
        if (Math.max(...recent.map((x) => x.high)) - Math.min(...recent.map((x) => x.low)) < 1.2 * atr) return "WAIT";
        if (recent.filter((x) => Math.abs(x.close - x.open) < 0.3 * (x.high - x.low || 1e-12)).length >= 4) return "WAIT";
        const lo = [], hi = [];
        for (let j = Math.max(3, n - 120); j < n - 5; j++) {
          const w = c.slice(j - 3, j + 4);
          if (c[j].low === Math.min(...w.map((x) => x.low))) lo.push(c[j].low);
          if (c[j].high === Math.max(...w.map((x) => x.high))) hi.push(c[j].high);
        }
        const zone = (levels, near) => {
          const m = levels.filter((l) => Math.abs(l - near) <= tol);
          return m.length >= 2 ? m.reduce((s, x) => s + x, 0) / m.length : null;
        };
        const sup = zone(lo, k.low), res = zone(hi, k.high);
        if (sup !== null && Math.abs(k.low - sup) <= tol && k.close > sup && Math.min(k.open, k.close) - k.low >= body) return "CALL";
        if (res !== null && Math.abs(k.high - res) <= tol && k.close < res && k.high - Math.max(k.open, k.close) >= body) return "PUT";
        return "WAIT";
      }
      function zoneSignal(c, i) {
        const now = zoneAt(c, i, c.length);
        return now !== "WAIT" && zoneAt(c, i, c.length - 1) === now ? "WAIT" : now;
      }
      var RULES = {
        ema: ["EMA 9/21 Cross", (c, i) => pick(
          at(i.ema9, 1) <= at(i.ema21, 1) && at(i.ema9) > at(i.ema21),
          at(i.ema9, 1) >= at(i.ema21, 1) && at(i.ema9) < at(i.ema21)
        )],
        rsi: ["RSI 30/70 Reversal", (c, i) => pick(
          at(i.rsi, 1) < 30 && at(i.rsi) >= 30,
          at(i.rsi, 1) > 70 && at(i.rsi) <= 70
        )],
        bollinger: ["Bollinger Bounce", (c, i) => pick(
          at(c, 1).close < at(i.bollinger.lower, 1) && at(c).close > at(i.bollinger.lower),
          at(c, 1).close > at(i.bollinger.upper, 1) && at(c).close < at(i.bollinger.upper)
        )],
        stoch: ["Stochastic Cross", (c, i) => {
          const k = i.stochastic.k, d = i.stochastic.d;
          return pick(
            at(k) < 25 && at(k, 1) <= at(d, 1) && at(k) > at(d),
            at(k) > 75 && at(k, 1) >= at(d, 1) && at(k) < at(d)
          );
        }],
        macd: ["MACD Flip", (c, i) => {
          const h = i.macd.histogram;
          return pick(at(h, 1) <= 0 && at(h) > 0, at(h, 1) >= 0 && at(h) < 0);
        }],
        engulfing: ["Engulfing Candle", (c) => {
          const a = at(c, 1), b = at(c);
          return pick(
            a.close < a.open && b.close > a.open && b.open <= a.close,
            a.close > a.open && b.close < a.open && b.open >= a.close
          );
        }],
        video: ["Video Price Action", (c) => videoSignal(c).signal],
        zone: ["Zone Rejection (2+ touches)", (c, i) => zoneSignal(c, i)]
      };
      RULES.consensus = ["Consensus (2+ agree)", (c, i) => {
        const votes = Object.keys(RULES).filter((k) => k !== "consensus").map((k) => RULES[k][1](c, i));
        const up = votes.filter((v) => v === "CALL").length;
        const down = votes.filter((v) => v === "PUT").length;
        return pick(up >= 2 && !down, down >= 2 && !up);
      }];
      function ruleSignal(key, all) {
        const last = at(all);
        const step = last.time - at(all, 1).time;
        const now = last.time > 1e12 ? Date.now() : Date.now() / 1e3;
        const c = last.time + step > now ? all.slice(0, -1) : all;
        const signal = RULES[key][1](c, computeAllIndicators(c));
        const name = RULES[key][0];
        return { signal, why: signal === "WAIT" ? `${name}: setup nahi bana.` : `${name}: ${signal}, next 1 candle.` };
      }
      module.exports = { RULES, ruleSignal };
    }
  });

  // src/engine/predictor.js
  var require_predictor = __commonJS({
    "src/engine/predictor.js"(exports, module) {
      "use strict";
      var { computeAllIndicators } = require_indicators();
      var { detectPatterns } = require_patterns();
      var { RULES, ruleSignal } = require_strategies();
      var STRATEGY_WEIGHTS = {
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
      function predictMarket(candles, options = {}) {
        if (Object.hasOwn(RULES, options.strategy) && Array.isArray(candles) && candles.length >= 30) {
          const base = predictMarket(candles, { ...options, strategy: "balanced" });
          const { signal: signal2, why } = ruleSignal(options.strategy, candles);
          const score = signal2 === "WAIT" ? 50 : 65;
          const call = signal2 === "CALL" ? score : 100 - score;
          return {
            ...base,
            strategy: options.strategy,
            signal: signal2,
            direction: signal2 === "CALL" ? "BULLISH" : signal2 === "PUT" ? "BEARISH" : "NEUTRAL",
            confidence: score,
            probabilities: { call, put: 100 - call },
            compositeScore: signal2 === "CALL" ? 30 : signal2 === "PUT" ? -30 : 0,
            recommendedExpiry: "1m",
            summary: why,
            reasons: [why]
          };
        }
        if (!Array.isArray(candles) || candles.length < 30) {
          return {
            signal: "WAIT",
            direction: "NEUTRAL",
            confidence: 50,
            probabilities: { call: 50, put: 50 },
            compositeScore: 0,
            riskLevel: "HIGH",
            recommendedExpiry: "1m",
            summary: "Insufficient candle history (minimum 30 candles required).",
            factors: {},
            indicators: {},
            patterns: [],
            reasons: ["Provide at least 30 OHLCV candles to run technical ensemble analysis."]
          };
        }
        const strategyKey = STRATEGY_WEIGHTS[options.strategy] ? options.strategy : "balanced";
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
        const atrNow = lastVal(ind.atr, 0) ?? price * 1e-3;
        const atrPct = price === 0 ? 0 : atrNow / price * 100;
        const vwapNow = lastVal(ind.vwap, 0) ?? price;
        const reasons = [];
        let trendScore = 0;
        if (ema9Now !== null && ema21Now !== null && ema50Now !== null) {
          const spread921 = (ema9Now - ema21Now) / (atrNow || 1);
          const bullStack = ema9Now > ema21Now && ema21Now > ema50Now;
          const bearStack = ema9Now < ema21Now && ema21Now < ema50Now;
          trendScore += clamp(spread921 * 28, -45, 45);
          if (bullStack) trendScore += 20;
          if (bearStack) trendScore -= 20;
          if (ema9Prev !== null && ema21Prev !== null) {
            if (ema9Prev <= ema21Prev && ema9Now > ema21Now) {
              trendScore += 25;
              reasons.push("Bullish EMA 9/21 golden crossover detected.");
            } else if (ema9Prev >= ema21Prev && ema9Now < ema21Now) {
              trendScore -= 25;
              reasons.push("Bearish EMA 9/21 death crossover detected.");
            }
          }
        }
        const atrNorm = atrNow > 0 ? atrNow : price * 1e-3;
        trendScore += clamp(macdHistNow / atrNorm * 35, -25, 25);
        const adxBoost = adxNow >= 25 ? 1.15 : adxNow < 18 ? 0.65 : 0.9;
        if (adxNow >= 22) {
          trendScore += plusDI > minusDI ? 12 : -12;
        }
        if (price > vwapNow) trendScore += 10;
        else if (price < vwapNow) trendScore -= 10;
        trendScore = clamp(trendScore * adxBoost, -100, 100);
        let momentumScore = 0;
        if (strategyKey === "reversal") {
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
            momentumScore += 22;
            reasons.push(`Deeply oversold RSI (${rsiNow.toFixed(1)}) hints at relief bounce.`);
          } else if (rsiNow >= 74) {
            momentumScore -= 22;
            reasons.push(`Extreme overbought RSI (${rsiNow.toFixed(1)}) warns of pullback.`);
          }
        }
        const rsiDelta = rsiNow - rsiPrev;
        momentumScore += clamp(rsiDelta * 3.5, -18, 18);
        if (stochK < 20 && stochD < 20 && stochK > stochD) {
          momentumScore += 28;
          reasons.push("Stochastic bullish crossover inside oversold zone.");
        } else if (stochK > 80 && stochD > 80 && stochK < stochD) {
          momentumScore -= 28;
          reasons.push("Stochastic bearish crossover inside overbought zone.");
        } else {
          momentumScore += clamp((stochK - stochD) * 1.2, -16, 16);
        }
        if (macdHistNow > 0 && macdHistNow > macdHistPrev) {
          momentumScore += 18;
        } else if (macdHistNow < 0 && macdHistNow < macdHistPrev) {
          momentumScore -= 18;
        } else if (macdHistNow < 0 && macdHistNow > macdHistPrev) {
          momentumScore += 10;
        } else if (macdHistNow > 0 && macdHistNow < macdHistPrev) {
          momentumScore -= 10;
        }
        const macdPrev = lastVal(ind.macd.macdLine, 1) ?? 0;
        const macdSigPrev = lastVal(ind.macd.signalLine, 1) ?? 0;
        if (macdPrev <= macdSigPrev && macdNow > macdSigNow) {
          momentumScore += 24;
          reasons.push("MACD bullish signal-line crossover.");
        } else if (macdPrev >= macdSigPrev && macdNow < macdSigNow) {
          momentumScore -= 24;
          reasons.push("MACD bearish signal-line crossover.");
        }
        momentumScore = clamp(momentumScore, -100, 100);
        let volatilityScore = 0;
        if (bbPercentB <= 0.08) {
          volatilityScore += strategyKey === "trend" ? -25 : 65;
          reasons.push(`Price piercing lower Bollinger Band (%B=${(bbPercentB * 100).toFixed(0)}%).`);
        } else if (bbPercentB >= 0.92) {
          volatilityScore += strategyKey === "trend" ? 25 : -65;
          reasons.push(`Price piercing upper Bollinger Band (%B=${(bbPercentB * 100).toFixed(0)}%).`);
        } else if (bbPercentB < 0.35) {
          volatilityScore += strategyKey === "trend" ? -18 : 26;
        } else if (bbPercentB > 0.65) {
          volatilityScore += strategyKey === "trend" ? 18 : -26;
        }
        const squeezeRatio = bbWidthPrev > 0 ? bbWidthNow / bbWidthPrev : 1;
        if (squeezeRatio < 0.78 && Math.abs(bbPercentB - 0.5) > 0.25) {
          const breakoutBias = bbPercentB > 0.5 ? 30 : -30;
          volatilityScore += breakoutBias;
          reasons.push("Bollinger Squeeze breakout expansion underway.");
        }
        const bbMid = lastVal(ind.bollinger.middle, 0) ?? price;
        const bbUpper = lastVal(ind.bollinger.upper, 0) ?? price;
        const bbHalfWidth = Math.max(bbUpper - bbMid, 1e-12);
        const stretch = (price - bbMid) / bbHalfWidth;
        if (strategyKey === "reversal" && Math.abs(stretch) > 1.3) {
          volatilityScore -= Math.sign(stretch) * 20;
        }
        volatilityScore = clamp(volatilityScore, -100, 100);
        let priceActionScore = 0;
        if (patterns.length > 0) {
          let weightedPatternSum = 0;
          for (const p of patterns) {
            if (p.bias === "CALL") weightedPatternSum += p.strength * 68;
            else if (p.bias === "PUT") weightedPatternSum -= p.strength * 68;
            reasons.push(`Pattern: ${p.name} (${p.bias}).`);
          }
          priceActionScore += clamp(weightedPatternSum, -80, 80);
        }
        const sr = ind.supportResistance;
        if (sr.distanceToSupportPct <= atrPct * 0.65) {
          priceActionScore += 28;
          reasons.push("Price testing key support zone (bounce potential).");
        }
        if (sr.distanceToResistancePct <= atrPct * 0.65) {
          priceActionScore -= 28;
          reasons.push("Price approaching key resistance ceiling (rejection risk).");
        }
        const recentVols = candles.slice(-21, -1).map((c) => c.volume || 1);
        const avgVol = recentVols.reduce((a, b) => a + b, 0) / Math.max(recentVols.length, 1);
        const curVol = candles[i].volume || 1;
        const volRatio = avgVol > 0 ? curVol / avgVol : 1;
        const bodyDir = price > candles[i].open ? 1 : price < candles[i].open ? -1 : 0;
        if (volRatio >= 1.35 && bodyDir !== 0) {
          priceActionScore += bodyDir * 22;
          reasons.push(`Volume surge (${volRatio.toFixed(1)}x avg) confirms ${bodyDir > 0 ? "buying" : "selling"} pressure.`);
        }
        const momentum3 = (price - candles[i - 3].close) / atrNorm;
        priceActionScore += clamp(momentum3 * 12, -20, 20);
        priceActionScore = clamp(priceActionScore, -100, 100);
        const compositeScore = clamp(
          trendScore * weights.trend + momentumScore * weights.momentum + volatilityScore * weights.volatility + priceActionScore * weights.priceAction,
          -100,
          100
        );
        const signs = [trendScore, momentumScore, volatilityScore, priceActionScore].map(
          (s) => Math.abs(s) < 8 ? 0 : Math.sign(s)
        );
        const nonZeroSigns = signs.filter((s) => s !== 0);
        const dominantSign = Math.sign(compositeScore);
        const agreementCount = nonZeroSigns.filter((s) => s === dominantSign).length;
        const rawMargin = tanhClamp(Math.abs(compositeScore) / 48) * 32;
        const confluenceBonus = agreementCount >= 3 ? 8 : agreementCount === 4 ? 12 : 0;
        const adxQualityBonus = adxNow >= 25 && strategyKey === "trend" ? 4 : 0;
        const dominantProbability = clamp(50 + rawMargin + confluenceBonus + adxQualityBonus, 50, 96);
        const callProb = Math.round(compositeScore >= 0 ? dominantProbability : 100 - dominantProbability);
        const putProb = 100 - callProb;
        const minThreshold = strategyKey === "scalping" ? 12 : 16;
        const severeConflict = nonZeroSigns.length >= 3 && nonZeroSigns.filter((s) => s === -dominantSign).length >= 2 && Math.abs(compositeScore) < 24;
        let signal = "WAIT";
        let direction = "NEUTRAL";
        if (!severeConflict && Math.abs(compositeScore) >= minThreshold) {
          signal = compositeScore > 0 ? "CALL" : "PUT";
          direction = compositeScore > 0 ? "UP" : "DOWN";
        }
        const confidence = signal === "WAIT" ? Math.round(clamp(dominantProbability - 4, 50, 64)) : Math.round(dominantProbability);
        let riskLevel = "MEDIUM";
        if (confidence >= 76 && agreementCount >= 3 && atrPct < 0.35) {
          riskLevel = "LOW";
        } else if (confidence < 62 || severeConflict || atrPct > 0.65) {
          riskLevel = "HIGH";
        }
        const recommendedExpiry = strategyKey === "scalping" ? "15s \u2013 1m" : adxNow > 28 ? "1m \u2013 3m" : strategyKey === "reversal" ? "1m \u2013 5m" : "1m \u2013 2m";
        if (reasons.length === 0) {
          reasons.push(
            signal === "WAIT" ? "Indicators are mixed with no dominant directional edge; best to wait." : `Composite ${signal} edge led by ${strategyKey} factor confluence.`
          );
        }
        const summary = signal === "WAIT" ? `No clear edge (${confidence}% confidence). Market factors are mixed \u2014 waiting for stronger confluence.` : `${signal} (${direction}) signal at ${confidence}% confidence via ${strategyKey} ensemble (${agreementCount}/4 factors aligned).`;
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
    }
  });

  // src/engine/backtester.js
  var require_backtester = __commonJS({
    "src/engine/backtester.js"(exports, module) {
      "use strict";
      var { predictMarket } = require_predictor();
      function runBacktest2(candles, options = {}) {
        const {
          strategy = "balanced",
          expiryCandles = 1,
          stake = 10,
          payoutPct = 85,
          minConfidence = 60,
          decimals = 2
        } = options;
        const exp = Math.max(1, Math.min(10, Number(expiryCandles) || 1));
        const safeStake = Math.max(1, Number(stake) || 10);
        const safePayout = Math.max(10, Math.min(500, Number(payoutPct) || 85));
        const safeMinConf = Math.max(50, Math.min(95, Number(minConfidence) || 60));
        const warmup = 40;
        if (!Array.isArray(candles) || candles.length < warmup + exp + 5) {
          return {
            error: `Need at least ${warmup + exp + 5} candles for walk-forward backtesting.`
          };
        }
        let equity = 1e3;
        let peakEquity = equity;
        let maxDrawdown = 0;
        let wins = 0;
        let losses = 0;
        let pushes = 0;
        let grossProfit = 0;
        let grossLoss = 0;
        let streak = 0;
        let bestStreak = 0;
        let worstStreak = 0;
        const trades = [];
        const equityCurve = [
          {
            time: candles[warmup].time,
            equity: Number(equity.toFixed(2)),
            tradeIndex: 0
          }
        ];
        let scannedCandles = 0;
        for (let i = warmup; i < candles.length - exp; i++) {
          scannedCandles++;
          const history = candles.slice(0, i + 1);
          const pred = predictMarket(history, { strategy, decimals });
          if (pred.signal !== "CALL" && pred.signal !== "PUT") continue;
          if (pred.confidence < safeMinConf) continue;
          const entryCandle = candles[i];
          const exitCandle = candles[i + exp];
          const entryPrice = entryCandle.close;
          const exitPrice = exitCandle.close;
          let outcome = "PUSH";
          let pnl = 0;
          if (exitPrice === entryPrice) {
            pushes++;
            outcome = "PUSH";
          } else if (pred.signal === "CALL" && exitPrice > entryPrice || pred.signal === "PUT" && exitPrice < entryPrice) {
            wins++;
            outcome = "WIN";
            pnl = Number((safeStake * safePayout / 100).toFixed(2));
            grossProfit += pnl;
            equity += pnl;
            streak = streak >= 0 ? streak + 1 : 1;
            if (streak > bestStreak) bestStreak = streak;
          } else {
            losses++;
            outcome = "LOSS";
            pnl = -safeStake;
            grossLoss += safeStake;
            equity += pnl;
            streak = streak <= 0 ? streak - 1 : -1;
            if (streak < worstStreak) worstStreak = streak;
          }
          if (equity > peakEquity) peakEquity = equity;
          const drawdown = peakEquity - equity;
          if (drawdown > maxDrawdown) maxDrawdown = drawdown;
          trades.push({
            id: trades.length + 1,
            entryTime: entryCandle.time,
            exitTime: exitCandle.time,
            signal: pred.signal,
            confidence: pred.confidence,
            entryPrice: Number(entryPrice.toFixed(decimals)),
            exitPrice: Number(exitPrice.toFixed(decimals)),
            outcome,
            pnl: Number(pnl.toFixed(2)),
            equity: Number(equity.toFixed(2))
          });
          equityCurve.push({
            time: exitCandle.time,
            equity: Number(equity.toFixed(2)),
            tradeIndex: trades.length
          });
        }
        const totalTrades = wins + losses + pushes;
        const decisiveTrades = wins + losses;
        const winRate = decisiveTrades > 0 ? Number((wins / decisiveTrades * 100).toFixed(1)) : 0;
        const netProfit = Number((equity - 1e3).toFixed(2));
        const roiPct = Number((netProfit / 1e3 * 100).toFixed(2));
        const profitFactor = grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 9.99 : 0;
        const expectancy = totalTrades > 0 ? Number((netProfit / totalTrades).toFixed(2)) : 0;
        const maxDrawdownPct = peakEquity > 0 ? Number((maxDrawdown / peakEquity * 100).toFixed(2)) : 0;
        const signalFrequencyPct = scannedCandles > 0 ? Number((totalTrades / scannedCandles * 100).toFixed(1)) : 0;
        return {
          config: {
            strategy,
            expiryCandles: exp,
            stake: safeStake,
            payoutPct: safePayout,
            minConfidence: safeMinConf,
            scannedCandles
          },
          metrics: {
            startingEquity: 1e3,
            endingEquity: Number(equity.toFixed(2)),
            netProfit,
            roiPct,
            totalTrades,
            wins,
            losses,
            pushes,
            winRate,
            profitFactor,
            expectancy,
            maxDrawdown: Number(maxDrawdown.toFixed(2)),
            maxDrawdownPct,
            bestStreak,
            worstStreak,
            signalFrequencyPct
          },
          equityCurve,
          trades: trades.slice(-60).reverse()
          // latest 60 trades for fast UI rendering
        };
      }
      module.exports = { runBacktest: runBacktest2 };
    }
  });

  // src/config/assets.js
  var require_assets = __commonJS({
    "src/config/assets.js"(exports, module) {
      "use strict";
      var ASSETS = [
        // Live Crypto (auto-connects to Binance public klines when online, falls back seamlessly to realistic simulation)
        {
          symbol: "BTCUSDT",
          name: "BTC / USDT",
          category: "Crypto",
          payout: 88,
          basePrice: 94250,
          volatility: 14e-4,
          decimals: 2,
          pipSize: 0.01,
          binanceSymbol: "BTCUSDT",
          feedType: "crypto"
        },
        {
          symbol: "ETHUSDT",
          name: "ETH / USDT",
          category: "Crypto",
          payout: 86,
          basePrice: 3420,
          volatility: 17e-4,
          decimals: 2,
          pipSize: 0.01,
          binanceSymbol: "ETHUSDT",
          feedType: "crypto"
        },
        {
          symbol: "SOLUSDT",
          name: "SOL / USDT",
          category: "Crypto",
          payout: 85,
          basePrice: 198.4,
          volatility: 22e-4,
          decimals: 3,
          pipSize: 1e-3,
          binanceSymbol: "SOLUSDT",
          feedType: "crypto"
        },
        {
          symbol: "BNBUSDT",
          name: "BNB / USDT",
          category: "Crypto",
          payout: 84,
          basePrice: 645.5,
          volatility: 15e-4,
          decimals: 2,
          pipSize: 0.01,
          binanceSymbol: "BNBUSDT",
          feedType: "crypto"
        },
        {
          symbol: "XRPUSDT",
          name: "XRP / USDT",
          category: "Crypto",
          payout: 85,
          basePrice: 2.385,
          volatility: 21e-4,
          decimals: 4,
          pipSize: 1e-4,
          binanceSymbol: "XRPUSDT",
          feedType: "crypto"
        },
        // Forex Majors (live reference anchor + high-frequency microstructure ticks)
        {
          symbol: "EURUSD",
          name: "EUR / USD",
          category: "Forex",
          payout: 87,
          basePrice: 1.0842,
          volatility: 35e-5,
          decimals: 5,
          pipSize: 1e-5,
          fxBase: "EUR",
          fxQuote: "USD",
          feedType: "forex"
        },
        {
          symbol: "GBPUSD",
          name: "GBP / USD",
          category: "Forex",
          payout: 86,
          basePrice: 1.2715,
          volatility: 42e-5,
          decimals: 5,
          pipSize: 1e-5,
          fxBase: "GBP",
          fxQuote: "USD",
          feedType: "forex"
        },
        {
          symbol: "USDJPY",
          name: "USD / JPY",
          category: "Forex",
          payout: 86,
          basePrice: 153.45,
          volatility: 48e-5,
          decimals: 3,
          pipSize: 1e-3,
          fxBase: "USD",
          fxQuote: "JPY",
          feedType: "forex"
        },
        {
          symbol: "AUDUSD",
          name: "AUD / USD",
          category: "Forex",
          payout: 85,
          basePrice: 0.6542,
          volatility: 45e-5,
          decimals: 5,
          pipSize: 1e-5,
          fxBase: "AUD",
          fxQuote: "USD",
          feedType: "forex"
        },
        // Quotex-style OTC Markets (24/7 synthetic regime-switching price feed)
        {
          symbol: "EURUSD_OTC",
          name: "EUR / USD (OTC)",
          category: "OTC",
          payout: 91,
          basePrice: 1.0851,
          volatility: 55e-5,
          decimals: 5,
          pipSize: 1e-5,
          feedType: "otc"
        },
        {
          symbol: "GBPJPY_OTC",
          name: "GBP / JPY (OTC)",
          category: "OTC",
          payout: 90,
          basePrice: 195.12,
          volatility: 72e-5,
          decimals: 3,
          pipSize: 1e-3,
          feedType: "otc"
        },
        {
          symbol: "USDCHF_OTC",
          name: "USD / CHF (OTC)",
          category: "OTC",
          payout: 89,
          basePrice: 0.8835,
          volatility: 48e-5,
          decimals: 5,
          pipSize: 1e-5,
          feedType: "otc"
        },
        {
          symbol: "GOLD_OTC",
          name: "GOLD (OTC)",
          category: "OTC",
          payout: 92,
          basePrice: 2668.4,
          volatility: 95e-5,
          decimals: 2,
          pipSize: 0.01,
          feedType: "otc"
        },
        {
          symbol: "US100_OTC",
          name: "NASDAQ 100 (OTC)",
          category: "OTC",
          payout: 90,
          basePrice: 21245.5,
          volatility: 11e-4,
          decimals: 2,
          pipSize: 0.01,
          feedType: "otc"
        },
        {
          symbol: "BTCUSD_OTC",
          name: "BTC / USD (OTC)",
          category: "OTC",
          payout: 91,
          basePrice: 94380,
          volatility: 18e-4,
          decimals: 2,
          pipSize: 0.01,
          feedType: "otc"
        }
      ];
      var TIMEFRAMES = Object.fromEntries(
        [["5s", 5], ["10s", 10], ["15s", 15], ["30s", 30], ["1m", 60], ["2m", 120], ["5m", 300], ["10m", 600], ["15m", 900]].map(([label, seconds]) => [label, { label, seconds, binanceInterval: label }])
      );
      var STRATEGIES2 = {
        balanced: {
          id: "balanced",
          name: "Balanced Ensemble",
          description: "Weighted confluence of Trend, Momentum, Volatility, and Candlestick Patterns."
        },
        trend: {
          id: "trend",
          name: "Trend Following",
          description: "Prioritizes EMA ribbon alignment, MACD trend continuation, and ADX strength."
        },
        reversal: {
          id: "reversal",
          name: "Mean Reversion",
          description: "Targets RSI/Stochastic exhaustion, Bollinger Band extremes, and reversal candlesticks."
        },
        ema: { id: "ema", name: "EMA 9/21 Cross", description: "EMA 9/21 Cross, 1 candle expiry." },
        rsi: { id: "rsi", name: "RSI 30/70 Reversal", description: "RSI 30/70 Reversal, 1 candle expiry." },
        bollinger: { id: "bollinger", name: "Bollinger Bounce", description: "Bollinger Bounce, 1 candle expiry." },
        stoch: { id: "stoch", name: "Stochastic Cross", description: "Stochastic Cross, 1 candle expiry." },
        macd: { id: "macd", name: "MACD Flip", description: "MACD Flip, 1 candle expiry." },
        engulfing: { id: "engulfing", name: "Engulfing Candle", description: "Engulfing Candle, 1 candle expiry." },
        consensus: { id: "consensus", name: "Consensus (2+ agree)", description: "Consensus (2+ agree), 1 candle expiry." },
        zone: { id: "zone", name: "Zone Rejection (2+ touches)", description: "Level with 2+ touches, rejection wick, no choppy / back-to-back signals." },
        video: {
          id: "video",
          name: "Video Price Action",
          description: "Levels, breakout or rejection, then wait for one extra candle. 1m."
        },
        scalping: {
          id: "scalping",
          name: "Fast Scalping",
          description: "Sensitive micro-momentum tuned for short expiries (5s\u20131m) with rapid pattern triggers."
        }
      };
      function getAsset(symbol) {
        if (!symbol) return ASSETS[0];
        return ASSET_MAP.get(String(symbol).toUpperCase()) || null;
      }
      function getTimeframe(tf) {
        return TIMEFRAMES[tf] || TIMEFRAMES["1m"];
      }
      function getStrategy(id) {
        return STRATEGIES2[id] || STRATEGIES2.balanced;
      }
      for (const c of "DOGE ADA TRX LINK AVAX DOT LTC BCH SHIB UNI ATOM XLM NEAR APT ARB OP FIL INJ SUI PEPE TON ETC AAVE HBAR ICP".split(" ")) {
        const symbol = c + "USDT";
        if (ASSETS.some((a) => a.symbol === symbol)) continue;
        const decimals = c === "SHIB" || c === "PEPE" ? 8 : 4;
        ASSETS.push({ symbol, name: c + " / USDT", category: "Crypto", payout: 85, basePrice: 1, volatility: 2e-3, decimals, pipSize: 10 ** -decimals, binanceSymbol: symbol, feedType: "crypto" });
      }
      for (let i = ASSETS.length - 1; i >= 0; i--) if (ASSETS[i].feedType !== "crypto") ASSETS.splice(i, 1);
      var ASSET_MAP = new Map(ASSETS.map((a) => [a.symbol, a]));
      module.exports = {
        ASSETS,
        TIMEFRAMES,
        STRATEGIES: STRATEGIES2,
        getAsset,
        getTimeframe,
        getStrategy
      };
    }
  });

  // web/otcworker.js
  var { runBacktest } = require_backtester();
  var { STRATEGIES } = require_assets();
  self.onmessage = (e) => {
    const { id, candles, strategy } = e.data;
    try {
      const m = runBacktest(candles, { strategy, decimals: 5 }).metrics;
      self.postMessage({ id, strategy, trades: m.totalTrades, wins: m.wins, losses: m.losses, winRate: m.winRate, expectancy: m.expectancy });
    } catch (err) {
      self.postMessage({ id, strategy, error: String(err && err.message || err) });
    }
  };
  self.postMessage({ ready: true, strategies: Object.entries(STRATEGIES).map(([k, v]) => [k, v.name]) });
})();
