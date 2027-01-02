// Runs strategy backtests off the main thread so the OTC Lab page stays responsive.
const { runBacktest } = require('../src/engine/backtester');
const { STRATEGIES } = require('../src/config/assets');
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
