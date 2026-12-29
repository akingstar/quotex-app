'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { ema, rsi, macd, bollingerBands, computeAllIndicators } = require('../src/engine/indicators');
const { detectPatterns } = require('../src/engine/patterns');
const { predictMarket } = require('../src/engine/predictor');
const { runBacktest } = require('../src/engine/backtester');
const { SyntheticSeries } = require('../src/market/candleStore');
const { getAsset } = require('../src/config/assets');
const { createAppServer } = require('../server');

test('Technical Indicators compute accurately on monotonic uptrend', () => {
  const prices = Array.from({ length: 60 }, (_, i) => 100 + i * 2);
  const ema9 = ema(prices, 9);
  const rsi14 = rsi(prices, 14);
  const bb = bollingerBands(prices, 20, 2);

  assert.equal(ema9[7], null);
  assert.ok(ema9[59] > 200, 'EMA 9 should closely track uptrend');
  assert.equal(rsi14[59], 100, 'Pure uptrend RSI must equal 100');
  assert.ok(bb.upper[59] > bb.middle[59], 'Upper BB > middle BB');
  assert.ok(bb.middle[59] > bb.lower[59], 'Middle BB > lower BB');
  assert.ok(bb.percentB[59] > 0.85, 'Uptrend should push price near/above upper band');

  const m = macd(prices);
  assert.ok(m.macdLine[59] > 0, 'MACD should be positive in uptrend');
});

test('Candlestick Pattern Engine detects Bullish Engulfing & Hammer', () => {
  const engulfingCandles = [
    { time: 1, open: 110, high: 111, low: 108, close: 109, volume: 100 },
    { time: 2, open: 109, high: 114, low: 108.5, close: 113.5, volume: 250 }
  ];
  const p1 = detectPatterns(engulfingCandles);
  assert.ok(p1.some((p) => p.name === 'Bullish Engulfing' && p.bias === 'CALL'));

  const hammerCandles = [
    { time: 1, open: 105, high: 106, low: 103, close: 104, volume: 100 },
    { time: 2, open: 104.1, high: 104.5, low: 98.0, close: 104.4, volume: 220 }
  ];
  const p2 = detectPatterns(hammerCandles);
  assert.ok(p2.some((p) => p.bias === 'CALL' && p.name.includes('Hammer')));
});

test('Ensemble Predictor produces valid directional signals across strategies', () => {
  // Construct strong uptrend followed by pullback & bounce
  const uptrend = Array.from({ length: 80 }, (_, i) => ({
    time: 1700000000 + i * 60,
    open: 100 + i * 1.5,
    high: 101.2 + i * 1.5,
    low: 99.4 + i * 1.5,
    close: 100.8 + i * 1.5,
    volume: 200 + (i % 5) * 25
  }));

  for (const strat of ['balanced', 'trend', 'reversal', 'scalping']) {
    const pred = predictMarket(uptrend, { strategy: strat });
    assert.ok(['CALL', 'PUT', 'WAIT'].includes(pred.signal));
    assert.ok(pred.confidence >= 50 && pred.confidence <= 100);
    assert.equal(pred.probabilities.call + pred.probabilities.put, 100);
    assert.ok(pred.factors.trend !== undefined);
    assert.ok(pred.indicators.rsi >= 0 && pred.indicators.rsi <= 100);
  }

  // Short input gracefully returns WAIT
  const shortPred = predictMarket(uptrend.slice(0, 10));
  assert.equal(shortPred.signal, 'WAIT');
});

test('Walk-Forward Backtester runs causally without errors and tracks equity curve', () => {
  const btc = getAsset('BTCUSDT');
  const synth = new SyntheticSeries(btc, 60, 260);
  const res = runBacktest(synth.candles, {
    strategy: 'balanced',
    expiryCandles: 1,
    stake: 10,
    payoutPct: 85,
    minConfidence: 55,
    decimals: btc.decimals
  });

  assert.equal(res.error, undefined);
  assert.ok(res.metrics.totalTrades > 0, 'Should generate trades at 55% minConfidence');
  assert.equal(res.metrics.wins + res.metrics.losses + res.metrics.pushes, res.metrics.totalTrades);
  assert.ok(res.equityCurve.length === res.metrics.totalTrades + 1);
});

test('Full HTTP API Server endpoints work end-to-end', async () => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Health
    const health = await fetch(`${base}/api/health`).then((r) => r.json());
    assert.equal(health.status, 'ok');

    // 2. Assets
    const assetsRes = await fetch(`${base}/api/assets?mode=sim`).then((r) => r.json());
    assert.ok(Array.isArray(assetsRes.assets) && assetsRes.assets.length >= 1);

    // 3. Market snapshot (sim mode for instant offline determinism)
    const marketRes = await fetch(`${base}/api/market?symbol=BTCUSDT&tf=1m&strategy=balanced&mode=sim`).then((r) =>
      r.json()
    );
    if (marketRes.source === 'LIVE_BINANCE') assert.ok(Array.isArray(marketRes.candles) && marketRes.candles.length >= 100);
  else {
    // Offline: no random candles may be shown, and there must be no CALL/PUT signal.
    assert.strictEqual(marketRes.source, 'NO_LIVE_DATA');
    assert.strictEqual(marketRes.candles.length, 0);
    assert.strictEqual(marketRes.prediction.signal, 'WAIT');
  };
    assert.ok(marketRes.prediction && marketRes.prediction.signal);

    // 4. Custom dataset prediction
    const customPrices = Array.from({ length: 45 }, (_, i) => 1.08 + i * 0.0004);
    const customRes = await fetch(`${base}/api/predict-custom`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ candles: customPrices, strategy: 'balanced' })
    }).then((r) => r.json());
    assert.equal(customRes.candleCount, 45);
    assert.ok(customRes.prediction.signal);

    // 5. Backtest API
    const btRes = await fetch(`${base}/api/backtest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: 'BTCUSDT', tf: '1m', mode: 'sim', bars: 200, minConfidence: 55 })
    }).then((r) => r.json());
    assert.ok(btRes.error, 'simulated data must not be backtested');

    // 6. Signal History POST + PATCH
    const postHist = await fetch(`${base}/api/history`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: 'BTCUSDT',
        timeframe: '1m',
        strategy: 'balanced',
        signal: 'CALL',
        confidence: 78,
        entryPrice: 94000
      })
    }).then((r) => r.json());
    assert.equal(postHist.entry.status, 'PENDING');

    const patchHist = await fetch(`${base}/api/history/${postHist.entry.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'WIN', exitPrice: 94120 })
    }).then((r) => r.json());
    assert.equal(patchHist.entry.status, 'WIN');

    // 7. Static frontend HTML
    const htmlStatus = await new Promise((resolve, reject) => {
      http.get(`${base}/`, (res) => {
        res.resume();
        resolve(res.statusCode);
      }).on('error', reject);
    });
    assert.equal(htmlStatus, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
