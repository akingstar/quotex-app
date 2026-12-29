'use strict';

const { ASSETS, getAsset, getTimeframe } = require('../config/assets');
const { SyntheticSeries } = require('./candleStore');

const MARKET_MODE = (process.env.MARKET_MODE || 'auto').toLowerCase();

class MarketService {
  constructor() {
    // Map key: `${symbol}:${tf}:${mode}` -> { candles, source, lastLiveFetch, synthetic }
    this.sessions = new Map();
    this.tickerCache = new Map();
    this.signalHistory = [];
    this.maxHistory = 100;
  }

  getSessionKey(symbol, tf, mode = MARKET_MODE) {
    return `${symbol}:${tf}:${mode}`;
  }

  /**
   * Attempt to fetch live Binance klines with a tight timeout so offline runs never stall.
   */
  // 5s/10s/15s are built from real 1s klines, 2m from real 1m klines.
  async fetchBinanceCandles(binanceSymbol, interval = '1m', limit = 200) {
    const agg = { '5s': ['1s', 5, 1], '10s': ['1s', 10, 1], '15s': ['1s', 15, 1], '30s': ['1s', 30, 1], '2m': ['1m', 120, 60], '10m': ['1m', 600, 60] }[interval];
    if (!agg) return this.fetchKlines(binanceSymbol, interval, limit);
    const [base, size, step] = agg;
    const cache = ((this.baseCache ??= {})[binanceSymbol + base] ??= new Map());
    const need = Math.min(12000, (limit * size) / step);
    const latest = await this.fetchKlines(binanceSymbol, base, 1000);
    if (!latest) return null;
    if (cache.size && latest[0].time > Math.max(...cache.keys()) + step) cache.clear(); // gap: reload
    latest.forEach((k) => cache.set(k.time, k));
    // Older pages are fetched together instead of one by one.
    const missing = Math.ceil((need - cache.size) / 1000);
    if (missing > 0) {
      const first = Math.min(...cache.keys());
      const pages = await Promise.all(
        Array.from({ length: missing }, (_, i) =>
          this.fetchKlines(binanceSymbol, base, 1000, (first - i * 1000 * step) * 1000 - 1))
      );
      pages.forEach((page) => page && page.forEach((k) => cache.set(k.time, k)));
    }
    const keys = [...cache.keys()].sort((a, b) => a - b);
    keys.slice(0, Math.max(0, keys.length - 13000)).forEach((t) => cache.delete(t));
    const out = [];
    for (const t of keys) {
      const k = cache.get(t);
      if (!k) continue;
      const time = t - (t % size);
      const c = out[out.length - 1];
      if (!c || c.time !== time) out.push({ ...k, time });
      else {
        c.high = Math.max(c.high, k.high);
        c.low = Math.min(c.low, k.low);
        c.close = k.close;
        c.volume += k.volume;
      }
    }
    return out.slice(1).slice(-limit);
  }

  async fetchKlines(binanceSymbol, interval = '1m', limit = 200, endTime) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(
        binanceSymbol
      )}&interval=${encodeURIComponent(interval)}&limit=${limit}${endTime ? `&endTime=${endTime}` : ''}`;
      const res = await fetch(url, { signal: controller.signal }).catch(() =>
        fetch(url.replace('api.binance.com', 'data-api.binance.vision'), { signal: AbortSignal.timeout(5000) })
      );
      if (!res.ok) return null;
      const raw = await res.json();
      if (!Array.isArray(raw) || raw.length < 1) return null;

      return raw.map((k) => ({
        time: Math.floor(k[0] / 1000),
        open: Number(k[1]),
        high: Number(k[2]),
        low: Number(k[3]),
        close: Number(k[4]),
        volume: Number(k[5])
      }));
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Attempt to fetch recent daily FX reference rate from Frankfurter public API.
   */
  async fetchLiveFxSpot(base, quote) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const url = `https://api.frankfurter.app/latest?from=${encodeURIComponent(
        base
      )}&to=${encodeURIComponent(quote)}`;
      const res = await fetch(url, { signal: controller.signal }).catch(() =>
        fetch(url.replace('api.binance.com', 'data-api.binance.vision'), { signal: AbortSignal.timeout(5000) })
      );
      if (!res.ok) return null;
      const data = await res.json();
      const rate = data?.rates?.[quote];
      return typeof rate === 'number' && rate > 0 ? rate : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async getOrCreateSession(symbol, tfLabel = '1m', requestedMode) {
    const asset = getAsset(symbol) || ASSETS[0];
    const tf = getTimeframe(tfLabel);
    const mode = requestedMode || MARKET_MODE;
    const key = this.getSessionKey(asset.symbol, tf.label, mode);

    const existing = this.sessions.get(key);
    if (existing) {
      // Refresh live crypto candles periodically (every 15s) in live/auto mode
      if (
        asset.feedType === 'crypto' &&
        mode !== 'sim' &&
        Date.now() - existing.lastLiveFetch > (tf.seconds < 60 ? 1500 : 5000)
      ) {
        existing.lastLiveFetch = Date.now();
        const fresh = await this.fetchBinanceCandles(
          asset.binanceSymbol,
          tf.binanceInterval,
          220
        );
        if (fresh) {
          existing.candles = fresh;
          existing.source = 'LIVE_BINANCE';
          existing.lastLiveFetch = Date.now();
        } else {
          existing.lastLiveFetch = Date.now();
        }
      }
      return { session: existing, asset, tf };
    }

    let candles = null;
    let source = asset.feedType === 'otc' ? 'SIMULATED_OTC' : 'SIMULATED_FEED';

    if (mode !== 'sim') {
      if (asset.feedType === 'crypto') {
        candles = await this.fetchBinanceCandles(
          asset.binanceSymbol,
          tf.binanceInterval,
          220
        );
        if (candles) {
          source = 'LIVE_BINANCE';
        }
      } else if (asset.feedType === 'forex' && asset.fxBase && asset.fxQuote) {
        const spot = await this.fetchLiveFxSpot(asset.fxBase, asset.fxQuote);
        const synth = new SyntheticSeries(
          spot ? { ...asset, basePrice: spot } : asset,
          tf.seconds,
          220
        );
        candles = synth.candles;
        source = spot ? 'LIVE_FX_ANCHORED' : 'SIMULATED_FEED';
      }
    }

    if (!candles && asset.feedType === 'crypto') {
      // Binance did not answer: show "no live data" instead of inventing candles.
      // This empty session is not cached, so the next request tries Binance again.
      return {
        session: { symbol: asset.symbol, tf: tf.label, mode, candles: [], source: 'NO_LIVE_DATA', lastLiveFetch: Date.now() },
        asset,
        tf
      };
    }
    if (!candles) {
      const synth = new SyntheticSeries(asset, tf.seconds, 220);
      candles = synth.candles;
    }

    const session = {
      symbol: asset.symbol,
      tf: tf.label,
      mode,
      candles,
      source,
      lastLiveFetch: Date.now()
    };
    this.sessions.set(key, session);
    return { session, asset, tf };
  }

  /**
   * Advance live micro-ticks for the active session (or active live chart)
   * and update ticker overview for all assets.
   */
  tickSession(symbol, tfLabel = '1m', requestedMode) {
    const asset = getAsset(symbol) || ASSETS[0];
    const tf = getTimeframe(tfLabel);
    const mode = requestedMode || MARKET_MODE;
    const key = this.getSessionKey(asset.symbol, tf.label, mode);
    const session = this.sessions.get(key);
    if (!session) return null;

    // For live Binance crypto candles, keep the latest live close synced with ticker if newer
    if (session.source === 'LIVE_BINANCE') {
      const cachedTicker = this.tickerCache.get(asset.symbol);
      if (cachedTicker && cachedTicker.price && tf.seconds >= 60) {
        const last = session.candles[session.candles.length - 1];
        const nowSec = Math.floor(Date.now() / 1000);
        const intervalSec = tf.seconds;
        const bucket = nowSec - (nowSec % intervalSec);
        if (last && bucket > last.time) {
          session.candles.push({
            time: bucket,
            open: last.close,
            high: Math.max(last.close, cachedTicker.price),
            low: Math.min(last.close, cachedTicker.price),
            close: cachedTicker.price,
            volume: 0
          });
          if (session.candles.length > 500) session.candles.shift();
        } else if (last) {
          last.close = cachedTicker.price;
          if (cachedTicker.price > last.high) last.high = cachedTicker.price;
          if (cachedTicker.price < last.low) last.low = cachedTicker.price;
        }
      }
      return session;
    }

    // Otherwise advance the active synthetic candle gently
    if (!session.synthetic) {
      const effectiveAsset =
        asset.feedType === 'otc'
          ? { ...asset, volatility: asset.volatility * 0.75 }
          : { ...asset, volatility: asset.volatility * 0.65 };
      session.synthetic = new SyntheticSeries(effectiveAsset, tf.seconds, 0);
      session.synthetic.candles = session.candles;
    }

    session.synthetic.tick(Date.now());
    return session;
  }

  /**
   * Return snapshot of all assets for the watchlist sidebar
   */
  getWatchlist(mode = MARKET_MODE) {
    return ASSETS.map((asset) => {
      const cached = this.tickerCache.get(asset.symbol);
      if (cached) {
        return {
          ...asset,
          price: cached.price,
          changePct: cached.changePct,
          source: cached.source
        };
      }

      // Pull from existing session or deterministic starting quote
      const liveKey = this.getSessionKey(asset.symbol, '1m', mode);
      const fallbackKey = this.getSessionKey(asset.symbol, '1m', 'auto');
      const session = this.sessions.get(liveKey) || this.sessions.get(fallbackKey);
      if (session && session.candles.length > 1) {
        const last = session.candles[session.candles.length - 1];
        const prev = session.candles[Math.max(0, session.candles.length - 60)];
        const changePct = prev.close ? ((last.close - prev.close) / prev.close) * 100 : 0;
        // Only a real Binance price is shown. Simulated values are never shown as market prices.
        if (session.source !== 'LIVE_BINANCE') return { ...asset, price: 1, changePct: 0, source: 'NO_LIVE_PRICE' };
        return {
          ...asset,
          price: last.close,
          changePct: Number(changePct.toFixed(2)),
          source: session.source
        };
      }

      return {
        ...asset,
        price: asset.basePrice,
        changePct: 0,
        source: asset.feedType === 'otc' ? 'SIMULATED_OTC' : 'STANDBY'
      };
    });
  }

  /**
   * Refresh live crypto ticker prices from Binance 24hr endpoint (single batched HTTP request)
   */
  async refreshLiveTickers() {
    if (MARKET_MODE === 'sim') return;
    const symbols = ASSETS.filter((a) => a.feedType === 'crypto').map((a) => a.binanceSymbol);
    // Chunks of 8: one bad pair can no longer blank the whole watchlist.
    const chunks = [];
    for (let i = 0; i < symbols.length; i += 8) chunks.push(symbols.slice(i, i + 8));
    const lists = await Promise.all(chunks.map(async (c) => {
      try {
        return [await this.fetchTickerChunk(c)];
      } catch {
        // Retry each pair alone so only the bad pair is lost.
        return Promise.all(c.map((s) => this.fetchTickerChunk([s]).catch(() => null)));
      }
    }));
    this.applyTickers(lists.flat());
  }

  async fetchTickerChunk(symbols) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const q = encodeURIComponent(JSON.stringify(symbols));
      const url = `https://api.binance.com/api/v3/ticker/24hr?symbols=${q}`;
      const res = await fetch(url, { signal: controller.signal }).catch(() =>
        fetch(url.replace('api.binance.com', 'data-api.binance.vision'), { signal: AbortSignal.timeout(5000) })
      );
      if (!res.ok) throw new Error('ticker ' + res.status);
      const items = await res.json();
      if (!Array.isArray(items)) throw new Error('ticker shape');
      return items;
    } finally {
      clearTimeout(timer);
    }
  }

  applyTickers(lists) {
    for (const items of lists) {
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        const asset = getAsset(item.symbol);
        if (!asset || !(Number(item.lastPrice) > 0)) continue;
        this.tickerCache.set(asset.symbol, {
          price: Number(item.lastPrice),
          changePct: Number(Number(item.priceChangePercent).toFixed(2)),
          source: 'LIVE_BINANCE'
        });
      }
    }
  }

  recordSignal(entry) {
    // Avoid duplicate consecutive identical candle signal
    const last = this.signalHistory[0];
    if (
      last &&
      last.symbol === entry.symbol &&
      last.timeframe === entry.timeframe &&
      last.candleTime === entry.candleTime &&
      last.strategy === entry.strategy
    ) {
      return last;
    }
    this.signalHistory.unshift(entry);
    if (this.signalHistory.length > this.maxHistory) {
      this.signalHistory.pop();
    }
    return entry;
  }

  updateSignalOutcome(id, outcome, exitPrice, pnl) {
    const found = this.signalHistory.find((s) => s.id === id);
    if (found) {
      found.status = outcome;
      found.exitPrice = exitPrice;
      found.pnl = pnl;
    }
    return found || null;
  }

  getSignalHistory() {
    return this.signalHistory;
  }
}

module.exports = new MarketService();
