'use strict';

/**
 * Supported trading assets across Live Crypto (Binance public API),
 * Forex Reference Pairs, and Quotex-style OTC Synthetic Markets.
 */
const ASSETS = [
  // Live Crypto (auto-connects to Binance public klines when online, falls back seamlessly to realistic simulation)
  {
    symbol: 'BTCUSDT',
    name: 'BTC / USDT',
    category: 'Crypto',
    payout: 88,
    basePrice: 94250,
    volatility: 0.0014,
    decimals: 2,
    pipSize: 0.01,
    binanceSymbol: 'BTCUSDT',
    feedType: 'crypto'
  },
  {
    symbol: 'ETHUSDT',
    name: 'ETH / USDT',
    category: 'Crypto',
    payout: 86,
    basePrice: 3420,
    volatility: 0.0017,
    decimals: 2,
    pipSize: 0.01,
    binanceSymbol: 'ETHUSDT',
    feedType: 'crypto'
  },
  {
    symbol: 'SOLUSDT',
    name: 'SOL / USDT',
    category: 'Crypto',
    payout: 85,
    basePrice: 198.4,
    volatility: 0.0022,
    decimals: 3,
    pipSize: 0.001,
    binanceSymbol: 'SOLUSDT',
    feedType: 'crypto'
  },
  {
    symbol: 'BNBUSDT',
    name: 'BNB / USDT',
    category: 'Crypto',
    payout: 84,
    basePrice: 645.5,
    volatility: 0.0015,
    decimals: 2,
    pipSize: 0.01,
    binanceSymbol: 'BNBUSDT',
    feedType: 'crypto'
  },
  {
    symbol: 'XRPUSDT',
    name: 'XRP / USDT',
    category: 'Crypto',
    payout: 85,
    basePrice: 2.385,
    volatility: 0.0021,
    decimals: 4,
    pipSize: 0.0001,
    binanceSymbol: 'XRPUSDT',
    feedType: 'crypto'
  },

  // Forex Majors (live reference anchor + high-frequency microstructure ticks)
  {
    symbol: 'EURUSD',
    name: 'EUR / USD',
    category: 'Forex',
    payout: 87,
    basePrice: 1.0842,
    volatility: 0.00035,
    decimals: 5,
    pipSize: 0.00001,
    fxBase: 'EUR',
    fxQuote: 'USD',
    feedType: 'forex'
  },
  {
    symbol: 'GBPUSD',
    name: 'GBP / USD',
    category: 'Forex',
    payout: 86,
    basePrice: 1.2715,
    volatility: 0.00042,
    decimals: 5,
    pipSize: 0.00001,
    fxBase: 'GBP',
    fxQuote: 'USD',
    feedType: 'forex'
  },
  {
    symbol: 'USDJPY',
    name: 'USD / JPY',
    category: 'Forex',
    payout: 86,
    basePrice: 153.45,
    volatility: 0.00048,
    decimals: 3,
    pipSize: 0.001,
    fxBase: 'USD',
    fxQuote: 'JPY',
    feedType: 'forex'
  },
  {
    symbol: 'AUDUSD',
    name: 'AUD / USD',
    category: 'Forex',
    payout: 85,
    basePrice: 0.6542,
    volatility: 0.00045,
    decimals: 5,
    pipSize: 0.00001,
    fxBase: 'AUD',
    fxQuote: 'USD',
    feedType: 'forex'
  },

  // Quotex-style OTC Markets (24/7 synthetic regime-switching price feed)
  {
    symbol: 'EURUSD_OTC',
    name: 'EUR / USD (OTC)',
    category: 'OTC',
    payout: 91,
    basePrice: 1.0851,
    volatility: 0.00055,
    decimals: 5,
    pipSize: 0.00001,
    feedType: 'otc'
  },
  {
    symbol: 'GBPJPY_OTC',
    name: 'GBP / JPY (OTC)',
    category: 'OTC',
    payout: 90,
    basePrice: 195.12,
    volatility: 0.00072,
    decimals: 3,
    pipSize: 0.001,
    feedType: 'otc'
  },
  {
    symbol: 'USDCHF_OTC',
    name: 'USD / CHF (OTC)',
    category: 'OTC',
    payout: 89,
    basePrice: 0.8835,
    volatility: 0.00048,
    decimals: 5,
    pipSize: 0.00001,
    feedType: 'otc'
  },
  {
    symbol: 'GOLD_OTC',
    name: 'GOLD (OTC)',
    category: 'OTC',
    payout: 92,
    basePrice: 2668.4,
    volatility: 0.00095,
    decimals: 2,
    pipSize: 0.01,
    feedType: 'otc'
  },
  {
    symbol: 'US100_OTC',
    name: 'NASDAQ 100 (OTC)',
    category: 'OTC',
    payout: 90,
    basePrice: 21245.5,
    volatility: 0.0011,
    decimals: 2,
    pipSize: 0.01,
    feedType: 'otc'
  },
  {
    symbol: 'BTCUSD_OTC',
    name: 'BTC / USD (OTC)',
    category: 'OTC',
    payout: 91,
    basePrice: 94380,
    volatility: 0.0018,
    decimals: 2,
    pipSize: 0.01,
    feedType: 'otc'
  }
];


const TIMEFRAMES = Object.fromEntries(
  [['5s', 5], ['10s', 10], ['15s', 15], ['30s', 30], ['1m', 60], ['2m', 120], ['5m', 300], ['10m', 600], ['15m', 900]].map(([label, seconds]) =>
    [label, { label, seconds, binanceInterval: label }])
);

const STRATEGIES = {
  balanced: {
    id: 'balanced',
    name: 'Balanced Ensemble',
    description: 'Weighted confluence of Trend, Momentum, Volatility, and Candlestick Patterns.'
  },
  trend: {
    id: 'trend',
    name: 'Trend Following',
    description: 'Prioritizes EMA ribbon alignment, MACD trend continuation, and ADX strength.'
  },
  reversal: {
    id: 'reversal',
    name: 'Mean Reversion',
    description: 'Targets RSI/Stochastic exhaustion, Bollinger Band extremes, and reversal candlesticks.'
  },
  ema: { id: 'ema', name: 'EMA 9/21 Cross', description: 'EMA 9/21 Cross, 1 candle expiry.' },
  rsi: { id: 'rsi', name: 'RSI 30/70 Reversal', description: 'RSI 30/70 Reversal, 1 candle expiry.' },
  bollinger: { id: 'bollinger', name: 'Bollinger Bounce', description: 'Bollinger Bounce, 1 candle expiry.' },
  stoch: { id: 'stoch', name: 'Stochastic Cross', description: 'Stochastic Cross, 1 candle expiry.' },
  macd: { id: 'macd', name: 'MACD Flip', description: 'MACD Flip, 1 candle expiry.' },
  engulfing: { id: 'engulfing', name: 'Engulfing Candle', description: 'Engulfing Candle, 1 candle expiry.' },
  consensus: { id: 'consensus', name: 'Consensus (2+ agree)', description: 'Consensus (2+ agree), 1 candle expiry.' },
  zone: { id: 'zone', name: 'Zone Rejection (2+ touches)', description: 'Level with 2+ touches, rejection wick, no choppy / back-to-back signals.' },
  video: {
    id: 'video',
    name: 'Video Price Action',
    description: 'Levels, breakout or rejection, then wait for one extra candle. 1m.'
  },
  scalping: {
    id: 'scalping',
    name: 'Fast Scalping',
    description: 'Sensitive micro-momentum tuned for short expiries (5s–1m) with rapid pattern triggers.'
  }
};

function getAsset(symbol) {
  if (!symbol) return ASSETS[0];
  return ASSET_MAP.get(String(symbol).toUpperCase()) || null;
}

function getTimeframe(tf) {
  return TIMEFRAMES[tf] || TIMEFRAMES['1m'];
}

function getStrategy(id) {
  return STRATEGIES[id] || STRATEGIES.balanced;
}

// More real Binance pairs (prices come only from Binance).
for (const c of 'DOGE ADA TRX LINK AVAX DOT LTC BCH SHIB UNI ATOM XLM NEAR APT ARB OP FIL INJ SUI PEPE TON ETC AAVE HBAR ICP'.split(' ')) {
  const symbol = c + 'USDT';
  if (ASSETS.some((a) => a.symbol === symbol)) continue;
  const decimals = c === 'SHIB' || c === 'PEPE' ? 8 : 4;
  ASSETS.push({ symbol, name: c + ' / USDT', category: 'Crypto', payout: 85, basePrice: 1, volatility: 0.002, decimals, pipSize: 10 ** -decimals, binanceSymbol: symbol, feedType: 'crypto' });
}

// Only Binance crypto has a real feed here: drop simulated pairs and sub-minute frames.
for (let i = ASSETS.length - 1; i >= 0; i--) if (ASSETS[i].feedType !== 'crypto') ASSETS.splice(i, 1);

// Built after every asset is in the list, so no pair is missing from lookups.
const ASSET_MAP = new Map(ASSETS.map((a) => [a.symbol, a]));

module.exports = {
  ASSETS,
  TIMEFRAMES,
  STRATEGIES,
  getAsset,
  getTimeframe,
  getStrategy
};
