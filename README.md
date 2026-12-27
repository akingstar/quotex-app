# Q-Predict Pro — Quotex Market Signal & Prediction Terminal

A complete, zero-dependency, full-stack **Quotex-style Market Signal & Candlestick Prediction Web Application** featuring a real-time interactive HTML5 Canvas trading chart, multi-factor quantitative prediction ensemble, candlestick pattern recognition, strictly causal walk-forward backtesting, custom CSV/OHLCV analysis, and a virtual $10,000 paper-trading simulator.

---

## Features

- **Multi-Factor Quantitative Ensemble (`src/engine/predictor.js`)**
  - **Trend Structure**: EMA 9 / 21 / 50 ribbon alignment & golden/death crossovers, MACD trend bias, ADX(14) strength filter, Rolling VWAP(20).
  - **Momentum Oscillators**: Wilder's RSI(14), Stochastic Oscillator (%K / %D), MACD histogram acceleration & signal crossovers.
  - **Volatility & Mean Reversion**: Bollinger Bands (20, 2σ) %B extremes, Bollinger Squeeze breakout detection, ATR(14) volatility regime.
  - **Price Action & Market Structure**: 12 candlestick patterns (Engulfing, Hammer, Shooting Star, Pin Bars, Doji variants, Morning/Evening Star, Three Soldiers/Crows, Piercing Line, Dark Cloud Cover, Marubozu), Swing Support/Resistance zones, and Volume surge confirmation.
- **4 Selectable Strategy Profiles**
  - `Balanced Ensemble` · `Trend Following` · `Mean Reversion` · `Fast Scalping`
- **Dual Market Feed Engine (`src/market/marketService.js`)**
  - **Auto Mode**: Connects automatically to public live market feeds (Binance Crypto klines + Frankfurter FX reference rates) with instant graceful fallback to a 24/7 regime-switching **OTC Synthetic Market Simulator**.
  - **OTC Simulator Mode**: Runs 100% locally/offline with realistic volatility clustering and regime shifts across Crypto, Forex, and OTC pairs (`EUR/USD OTC`, `GBP/JPY OTC`, `GOLD OTC`, `NASDAQ 100 OTC`, `BTC/USD OTC`, etc.).
- **Interactive High-DPI HTML5 Canvas Candlestick Chart (`public/js/chart.js`)**
  - Wheel zoom, click-drag pan, hover crosshair with OHLCV tooltip, toggleable EMA / Bollinger Bands / Support & Resistance / Signal Markers, Volume bars, and live bar-close countdown timer.
- **Walk-Forward Causal Backtester (`src/engine/backtester.js`)**
  - Evaluates predictions bar-by-bar with **zero look-ahead bias**, computing Win Rate, Net Profit, ROI %, Profit Factor, Max Drawdown, Equity Curve canvas visualization, and trade-by-trade logs.
- **Custom Candle / CSV Analyzer**
  - Paste custom close prices or `open,high,low,close,volume` CSV data to get instant offline predictions from the exact same ensemble engine.
- **Virtual $10,000 Paper Trading & Risk Calculator**
  - Practice CALL / PUT entries synced to candle close plus Position Sizing, Break-Even Win Rate, and Daily Stop-Loss risk tools.
- **Automated Test Suite (`node --test`)**
  - Zero external packages required — runs immediately on Node.js 18+.

---

## Quick Start

### Prerequisites
- **Node.js 18.0+** (tested on Node 18, 20, and 22)

### Run Locally
```bash
# 1. Extract the project zip and enter the folder
cd quotex-prediction-app

# 2. (Optional) Configure environment variables
cp .env.example .env

# 3. Start the server (zero npm install needed — pure Node.js built-ins!)
npm start
```

Open your browser at:
```
http://localhost:3000
```

### Run Automated Tests
```bash
npm test
```

---

## Project Architecture

```text
quotex-prediction-app/
├── server.js                    # HTTP + Static + SSE Server (binds 0.0.0.0:3000)
├── package.json                 # Scripts: start, dev, test (zero external dependencies)
├── .env.example                 # Environment variable template
├── README.md                    # Documentation
├── LICENSE                      # MIT License
├── src/
│   ├── config/
│   │   └── assets.js            # Crypto, Forex, OTC pairs, Timeframes, Strategy configs
│   ├── engine/
│   │   ├── indicators.js        # SMA, EMA, RSI, MACD, Bollinger, Stochastic, ATR, ADX, VWAP, S/R
│   │   ├── patterns.js          # 12 Candlestick Pattern Detectors
│   │   ├── predictor.js         # Multi-Factor Quantitative Signal Ensemble
│   │   └── backtester.js        # Strictly Causal Walk-Forward Backtester
│   ├── market/
│   │   ├── candleStore.js       # Realistic Regime-Switching Synthetic OHLCV Engine
│   │   └── marketService.js     # Live Feed Adapter + OTC Fallback + Signal History Store
│   └── routes/
│       └── api.js               # REST API & Real-time Server-Sent Events (SSE) endpoints
├── public/
│   ├── index.html               # Responsive dark trading terminal UI
│   ├── css/styles.css           # Obsidian/Emerald/Rose Trading UI styling
│   └── js/
│       ├── chart.js             # High-DPI Canvas Candlestick & Equity Curve Charts
│       ├── api.js               # Frontend REST + SSE Client
│       └── app.js               # Main Terminal Controller & Paper Trading Engine
└── tests/
    └── engine.test.js           # Unit & HTTP Integration Tests (node --test)
```

---

## REST & Streaming API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Server health, uptime, and active market mode |
| `GET` | `/api/assets?mode=auto` | Supported assets with live/cached prices, timeframes & strategies |
| `GET` | `/api/market?symbol=BTCUSDT&tf=1m&strategy=balanced` | OHLCV candles, chart overlays, and current prediction |
| `GET` | `/api/stream?symbol=BTCUSDT&tf=1m&strategy=balanced` | Real-time Server-Sent Events (SSE) live tick & prediction stream |
| `POST` | `/api/predict-custom` | Analyze user-supplied OHLCV JSON, close price array, or CSV text |
| `POST` | `/api/backtest` | Run strictly causal walk-forward strategy backtest |
| `GET` / `POST` | `/api/history` | Retrieve or log emitted trading signals |
| `PATCH` | `/api/history/:id` | Settle a pending signal outcome (`WIN` / `LOSS` / `PUSH`) |

---

## Configuration (`.env`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP server port |
| `HOST` | `0.0.0.0` | Bind address (`0.0.0.0` exposes on LAN/containers) |
| `MARKET_MODE` | `auto` | `auto` (live + fallback), `live`, or `sim` (100% offline OTC) |
| `LIVE_POLL_MS` | `5000` | Live crypto watchlist ticker refresh interval (ms) |

---

## Disclaimer

This application is built for **educational, technical analysis research, and paper-trading simulation purposes only**. It does not connect to, automate, or place real-money trades on Quotex or any broker, and does not constitute financial advice. Trading binary options, forex, and cryptocurrencies involves substantial risk of loss. No indicator or prediction algorithm can guarantee profits.
