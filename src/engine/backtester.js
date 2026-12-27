'use strict';

const { predictMarket } = require('./predictor');

/**
 * Strictly Causal Walk-Forward Strategy Backtester
 * For each candle index i in [warmup .. N - expiryCandles - 1]:
 *   1. Evaluates predictMarket(candles[0 .. i]) with ZERO future leakage.
 *   2. If signal is CALL or PUT and confidence >= minConfidence:
 *      - Entry price = candles[i].close
 *      - Expiry price = candles[i + expiryCandles].close
 *      - CALL wins if expiryPrice > entryPrice
 *      - PUT wins if expiryPrice < entryPrice
 *      - Tie (exact equality) = PUSH (stake returned)
 */
function runBacktest(candles, options = {}) {
  const {
    strategy = 'balanced',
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

  let equity = 1000; // Starting bankroll $1,000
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
    // Strictly causal slice: only past & current candles
    const history = candles.slice(0, i + 1);
    const pred = predictMarket(history, { strategy, decimals });

    if (pred.signal !== 'CALL' && pred.signal !== 'PUT') continue;
    if (pred.confidence < safeMinConf) continue;

    const entryCandle = candles[i];
    const exitCandle = candles[i + exp];
    const entryPrice = entryCandle.close;
    const exitPrice = exitCandle.close;

    let outcome = 'PUSH';
    let pnl = 0;

    if (exitPrice === entryPrice) {
      pushes++;
      outcome = 'PUSH';
    } else if (
      (pred.signal === 'CALL' && exitPrice > entryPrice) ||
      (pred.signal === 'PUT' && exitPrice < entryPrice)
    ) {
      wins++;
      outcome = 'WIN';
      pnl = Number(((safeStake * safePayout) / 100).toFixed(2));
      grossProfit += pnl;
      equity += pnl;
      streak = streak >= 0 ? streak + 1 : 1;
      if (streak > bestStreak) bestStreak = streak;
    } else {
      losses++;
      outcome = 'LOSS';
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
  const winRate = decisiveTrades > 0 ? Number(((wins / decisiveTrades) * 100).toFixed(1)) : 0;
  const netProfit = Number((equity - 1000).toFixed(2));
  const roiPct = Number(((netProfit / 1000) * 100).toFixed(2));
  const profitFactor =
    grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 9.99 : 0;
  const expectancy = totalTrades > 0 ? Number((netProfit / totalTrades).toFixed(2)) : 0;
  const maxDrawdownPct = peakEquity > 0 ? Number(((maxDrawdown / peakEquity) * 100).toFixed(2)) : 0;
  const signalFrequencyPct =
    scannedCandles > 0 ? Number(((totalTrades / scannedCandles) * 100).toFixed(1)) : 0;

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
      startingEquity: 1000,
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
    trades: trades.slice(-60).reverse() // latest 60 trades for fast UI rendering
  };
}

module.exports = { runBacktest };
