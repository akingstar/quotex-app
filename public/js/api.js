'use strict';

/**
 * Frontend REST & Server-Sent Events (SSE) Client
 */
const QuotexApi = {
  async getAssets(mode) {
    const qs = mode ? `?mode=${encodeURIComponent(mode)}` : '';
    const res = await fetch(`/api/assets${qs}`);
    if (!res.ok) throw new Error('Failed to fetch assets');
    return res.json();
  },

  async getMarket(symbol, tf, strategy, mode) {
    const params = new URLSearchParams({ symbol, tf, strategy });
    if (mode) params.set('mode', mode);
    const res = await fetch(`/api/market?${params.toString()}`);
    if (!res.ok) throw new Error('Failed to fetch market snapshot');
    return res.json();
  },

  async runBacktest(payload) {
    const res = await fetch('/api/backtest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Backtest failed');
    return data;
  },

  async predictCustom(payload) {
    const res = await fetch('/api/predict-custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Custom prediction failed');
    return data;
  },

  async recordSignal(entry) {
    const res = await fetch('/api/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry)
    });
    return res.json();
  },

  async settleSignal(id, status, exitPrice, pnl) {
    const res = await fetch(`/api/history/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, exitPrice, pnl })
    });
    return res.json();
  },

  connectStream({ symbol, tf, strategy, mode, onTick, onError }) {
    const params = new URLSearchParams({ symbol, tf, strategy });
    if (mode) params.set('mode', mode);
    const es = new EventSource(`/api/stream?${params.toString()}`);
    es.addEventListener('tick', (e) => {
      try {
        const payload = JSON.parse(e.data);
        onTick(payload);
      } catch {
        // Ignore malformed frame
      }
    });
    es.onerror = () => {
      if (onError) onError();
    };
    return es;
  }
};

window.QuotexApi = QuotexApi;
