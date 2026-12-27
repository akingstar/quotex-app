'use strict';

const { URL } = require('node:url');
const { ASSETS, TIMEFRAMES, STRATEGIES, getAsset, getTimeframe, getStrategy } = require('../config/assets');
const marketService = require('../market/marketService');
const { predictMarket } = require('../engine/predictor');

// CALL/PUT only on real market candles. Simulated feeds are random data.
function gateByData(prediction, source) {
  if (source === 'LIVE_BINANCE') return prediction;
  const why = 'Simulated data (not real market / Quotex OTC prices), so no signal.';
  return {
    ...prediction,
    signal: 'WAIT',
    direction: 'NEUTRAL',
    confidence: 50,
    probabilities: { call: 50, put: 50 },
    compositeScore: 0,
    summary: why,
    reasons: [why]
  };
}
const { runBacktest } = require('../engine/backtester');
const { computeAllIndicators } = require('../engine/indicators');

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      raw += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * Parse custom candle input from array of OHLCV objects, array of numbers, or CSV text.
 */
function parseCustomCandles(body) {
  if (Array.isArray(body.candles) && body.candles.length > 0) {
    if (typeof body.candles[0] === 'number') {
      const baseTime = Math.floor(Date.now() / 1000) - body.candles.length * 60;
      return body.candles
        .filter((n) => Number.isFinite(Number(n)))
        .map((n, idx) => ({
          time: baseTime + idx * 60,
          open: idx === 0 ? Number(n) : Number(body.candles[idx - 1]),
          high: Math.max(idx === 0 ? Number(n) : Number(body.candles[idx - 1]), Number(n)),
          low: Math.min(idx === 0 ? Number(n) : Number(body.candles[idx - 1]), Number(n)),
          close: Number(n),
          volume: 100
        }));
    }

    return body.candles
      .map((c, idx) => {
        const close = Number(c.close ?? c.c ?? c.price);
        const open = Number(c.open ?? c.o ?? (idx > 0 ? c.close : close));
        const high = Number(c.high ?? c.h ?? Math.max(open, close));
        const low = Number(c.low ?? c.l ?? Math.min(open, close));
        const volume = Number(c.volume ?? c.v ?? 100);
        const time = Number(c.time ?? Math.floor(Date.now() / 1000) - (body.candles.length - idx) * 60);
        if (!Number.isFinite(close) || !Number.isFinite(open)) return null;
        return {
          time,
          open,
          high: Math.max(open, close, Number.isFinite(high) ? high : close),
          low: Math.min(open, close, Number.isFinite(low) ? low : close),
          close,
          volume: Number.isFinite(volume) ? volume : 100
        };
      })
      .filter(Boolean);
  }

  if (typeof body.csv === 'string' && body.csv.trim()) {
    const lines = body.csv
      .trim()
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));

    const parsed = [];
    let baseTime = Math.floor(Date.now() / 1000) - lines.length * 60;

    for (let i = 0; i < lines.length; i++) {
      const parts = lines[i].split(/[,\t;]+/).map((p) => p.trim());
      // Skip header row
      if (i === 0 && parts.some((p) => /[a-zA-Z]/.test(p))) continue;

      if (parts.length === 1 && Number.isFinite(Number(parts[0]))) {
        const close = Number(parts[0]);
        const open = parsed.length > 0 ? parsed[parsed.length - 1].close : close;
        parsed.push({
          time: baseTime + parsed.length * 60,
          open,
          high: Math.max(open, close),
          low: Math.min(open, close),
          close,
          volume: 100
        });
      } else if (parts.length >= 5) {
        // timestamp, open, high, low, close [, volume] OR open, high, low, close, volume
        let idxOffset = 0;
        if (Number.isNaN(Number(parts[0])) || String(parts[0]).includes('-') || String(parts[0]).includes(':')) {
          idxOffset = 1;
        } else if (Number(parts[0]) > 1e9) {
          idxOffset = 1;
        }
        const open = Number(parts[idxOffset]);
        const high = Number(parts[idxOffset + 1]);
        const low = Number(parts[idxOffset + 2]);
        const close = Number(parts[idxOffset + 3]);
        const volume = parts[idxOffset + 4] !== undefined ? Number(parts[idxOffset + 4]) : 100;
        if ([open, high, low, close].every(Number.isFinite)) {
          parsed.push({
            time: baseTime + parsed.length * 60,
            open,
            high: Math.max(open, high, low, close),
            low: Math.min(open, high, low, close),
            close,
            volume: Number.isFinite(volume) ? volume : 100
          });
        }
      } else if (parts.length === 4) {
        const open = Number(parts[0]);
        const high = Number(parts[1]);
        const low = Number(parts[2]);
        const close = Number(parts[3]);
        if ([open, high, low, close].every(Number.isFinite)) {
          parsed.push({
            time: baseTime + parsed.length * 60,
            open,
            high: Math.max(open, high, low, close),
            low: Math.min(open, high, low, close),
            close,
            volume: 100
          });
        }
      }
    }
    return parsed;
  }

  return [];
}

async function handleApiRequest(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end();
    return true;
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;

  // Health check
  if (req.method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, {
      status: 'ok',
      app: 'quotex-prediction-app',
      version: '1.0.0',
      uptimeSec: Math.round(process.uptime()),
      marketMode: (process.env.MARKET_MODE || 'auto').toLowerCase(),
      timestamp: Date.now()
    });
    return true;
  }

  // Assets + Timeframes + Strategies metadata
  if (req.method === 'GET' && pathname === '/api/assets') {
    const mode = parsedUrl.searchParams.get('mode') || undefined;
    sendJson(res, 200, {
      assets: marketService.getWatchlist(mode),
      timeframes: Object.values(TIMEFRAMES),
      strategies: Object.values(STRATEGIES)
    });
    return true;
  }

  // Market Candles + Indicators + Prediction snapshot
  if (req.method === 'GET' && (pathname === '/api/market' || pathname === '/api/predict')) {
    const symbol = parsedUrl.searchParams.get('symbol') || 'BTCUSDT';
    const tfLabel = parsedUrl.searchParams.get('tf') || '1m';
    const strategyId = parsedUrl.searchParams.get('strategy') || 'balanced';
    const mode = parsedUrl.searchParams.get('mode') || undefined;
    const limit = Math.min(500, Math.max(40, Number(parsedUrl.searchParams.get('limit')) || 180));

    const { session, asset, tf } = await marketService.getOrCreateSession(symbol, tfLabel, mode);
    const candles = session.candles.slice(-limit);
    const indicators = computeAllIndicators(candles);
    const prediction = gateByData(predictMarket(candles, { strategy: strategyId, decimals: asset.decimals }), session.source);

    const nowSec = Math.floor(Date.now() / 1000);
    const activeBarSec =
      session.source === 'LIVE_BINANCE'
        ? tf.binanceInterval === '15m'
          ? 900
          : tf.binanceInterval === '5m'
          ? 300
          : 60
        : tf.seconds;
    const secondsRemaining = Math.max(1, activeBarSec - (nowSec % activeBarSec));

    sendJson(res, 200, {
      asset,
      timeframe: tf,
      source: session.source,
      serverTime: nowSec,
      secondsRemaining,
      activeBarSec,
      candles,
      overlays: {
        ema9: indicators.ema9,
        ema21: indicators.ema21,
        ema50: indicators.ema50,
        bbUpper: indicators.bollinger.upper,
        bbMiddle: indicators.bollinger.middle,
        bbLower: indicators.bollinger.lower,
        vwap: indicators.vwap,
        support: indicators.supportResistance.support,
        resistance: indicators.supportResistance.resistance
      },
      prediction
    });
    return true;
  }

  // Custom User OHLCV / Price Series Prediction
  if (req.method === 'POST' && pathname === '/api/predict-custom') {
    try {
      const body = await readJsonBody(req);
      const strategy = getStrategy(body.strategy).id;
      const candles = parseCustomCandles(body);
      if (candles.length < 30) {
        sendJson(res, 400, {
          error: `Parsed ${candles.length} valid candles. Please provide at least 30 candles (or 30 close prices) for accurate ensemble prediction.`
        });
        return true;
      }

      const indicators = computeAllIndicators(candles);
      const prediction = predictMarket(candles, { strategy });
      sendJson(res, 200, {
        candleCount: candles.length,
        strategy,
        prediction,
        latestCandle: candles[candles.length - 1],
        recentCloses: candles.slice(-40).map((c) => c.close),
        overlays: {
          ema9: indicators.ema9.slice(-40),
          ema21: indicators.ema21.slice(-40),
          bbUpper: indicators.bollinger.upper.slice(-40),
          bbLower: indicators.bollinger.lower.slice(-40)
        }
      });
      return true;
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return true;
    }
  }

  // Walk-forward Strategy Backtester
  if (req.method === 'POST' && pathname === '/api/backtest') {
    try {
      const body = await readJsonBody(req);
      const symbol = body.symbol || 'BTCUSDT';
      const tfLabel = body.tf || '1m';
      const mode = body.mode || undefined;
      const strategy = getStrategy(body.strategy).id;
      const barCount = Math.min(800, Math.max(120, Number(body.bars) || 360));

      const { session, asset } = await marketService.getOrCreateSession(symbol, tfLabel, mode);
      // Backtest only on real Binance candles, never on generated data.
      const real =
        session.source === 'LIVE_BINANCE' &&
        (await marketService.fetchBinanceCandles(asset.binanceSymbol, getTimeframe(tfLabel).binanceInterval, Math.max(barCount, 120)));
      if (!real) {
        sendJson(res, 400, { error: 'Real market data nahi mila, isliye backtest nahi chalaya.' });
        return true;
      }
      const candles = real.slice(0, -1); // drop the unfinished candle

      const result = runBacktest(candles, {
        strategy,
        expiryCandles: Number(body.expiryCandles) || 1,
        stake: Number(body.stake) || 10,
        payoutPct: Number(body.payoutPct) || asset.payout,
        minConfidence: Number(body.minConfidence) || 60,
        decimals: asset.decimals
      });

      if (result.error) {
        sendJson(res, 400, result);
        return true;
      }

      sendJson(res, 200, {
        asset,
        timeframe: tfLabel,
        source: session.source,
        ...result
      });
      return true;
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return true;
    }
  }

  // Signal History log
  if (req.method === 'GET' && pathname === '/api/history') {
    sendJson(res, 200, { history: marketService.getSignalHistory() });
    return true;
  }

  if (req.method === 'POST' && pathname === '/api/history') {
    try {
      const body = await readJsonBody(req);
      const entry = {
        id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        candleTime: body.candleTime || Math.floor(Date.now() / 1000),
        symbol: body.symbol || 'BTCUSDT',
        timeframe: body.timeframe || '1m',
        strategy: body.strategy || 'balanced',
        signal: body.signal || 'WAIT',
        confidence: Number(body.confidence) || 50,
        entryPrice: Number(body.entryPrice) || 0,
        status: 'PENDING',
        exitPrice: null,
        pnl: null
      };
      const saved = marketService.recordSignal(entry);
      sendJson(res, 201, { entry: saved, history: marketService.getSignalHistory() });
      return true;
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return true;
    }
  }

  const patchMatch = pathname.match(/^\/api\/history\/([a-zA-Z0-9_-]+)$/);
  if (req.method === 'PATCH' && patchMatch) {
    try {
      const body = await readJsonBody(req);
      const updated = marketService.updateSignalOutcome(
        patchMatch[1],
        body.status || 'CLOSED',
        body.exitPrice ?? null,
        body.pnl ?? null
      );
      if (!updated) {
        sendJson(res, 404, { error: 'Signal not found' });
        return true;
      }
      sendJson(res, 200, { entry: updated, history: marketService.getSignalHistory() });
      return true;
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return true;
    }
  }

  // Server-Sent Events (SSE) live price, chart & signal stream
  if (req.method === 'GET' && pathname === '/api/stream') {
    const symbol = parsedUrl.searchParams.get('symbol') || 'BTCUSDT';
    const tfLabel = parsedUrl.searchParams.get('tf') || '1m';
    const strategyId = parsedUrl.searchParams.get('strategy') || 'balanced';
    const mode = parsedUrl.searchParams.get('mode') || undefined;

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'X-Accel-Buffering': 'no'
    });

    let closed = false;
    const sendEvent = (event, data) => {
      if (closed) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const pushTick = async () => {
      if (closed) return;
      try {
        marketService.tickSession(symbol, tfLabel, mode);
        const { session, asset, tf } = await marketService.getOrCreateSession(symbol, tfLabel, mode);
        const candles = session.candles.slice(-160);
        const indicators = computeAllIndicators(candles);
        const prediction = gateByData(predictMarket(candles, { strategy: strategyId, decimals: asset.decimals }), session.source);

        const nowSec = Math.floor(Date.now() / 1000);
        const activeBarSec =
          session.source === 'LIVE_BINANCE'
            ? tf.binanceInterval === '15m'
              ? 900
              : tf.binanceInterval === '5m'
              ? 300
              : 60
            : tf.seconds;
        const secondsRemaining = Math.max(1, activeBarSec - (nowSec % activeBarSec));

        sendEvent('tick', {
          symbol: asset.symbol,
          timeframe: tf.label,
          source: session.source,
          serverTime: nowSec,
          secondsRemaining,
          activeBarSec,
          latestCandle: candles[candles.length - 1],
          candles,
          overlays: {
            ema9: indicators.ema9,
            ema21: indicators.ema21,
            ema50: indicators.ema50,
            bbUpper: indicators.bollinger.upper,
            bbMiddle: indicators.bollinger.middle,
            bbLower: indicators.bollinger.lower,
            vwap: indicators.vwap,
            support: indicators.supportResistance.support,
            resistance: indicators.supportResistance.resistance
          },
          prediction
        });
      } catch {
        // Keep stream resilient across transient hiccups
      }
    };

    // Send initial snapshot immediately, then tick every 1.2s
    pushTick();
    const interval = setInterval(pushTick, 1200);
    const heartbeat = setInterval(() => {
      if (!closed) res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      closed = true;
      clearInterval(interval);
      clearInterval(heartbeat);
    });

    return true;
  }

  return false;
}

module.exports = { handleApiRequest, parseCustomCandles };
