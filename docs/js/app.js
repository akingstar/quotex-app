'use strict';

(() => {
  const RING_CIRCUMFERENCE = 2 * Math.PI * 58; // ~364.42

  const state = {
    assets: [],
    selectedAsset: 'BTCUSDT',
    timeframe: '1m',
    strategy: 'balanced',
    feedMode: 'auto',
    categoryFilter: 'All',
    searchQuery: '',
    chart: null,
    eventSource: null,
    countdownSec: 60,
    activeBarSec: 60,
    latestCandle: null,
    lastPrediction: null,
    soundEnabled: false,
    loggedCandleSignals: new Set(),
    signalLog: [],
    demoBalance: 10000,
    paperTrades: [],
    paperWins: 0,
    paperLosses: 0
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function fmtPrice(val, decimals = 2) {
    if (val === null || val === undefined || Number.isNaN(Number(val))) return '--';
    return Number(val).toFixed(decimals);
  }

  function fmtTime(ts) {
    return new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  function playAlertTone(signal) {
    if (!state.soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(signal === 'CALL' ? 740 : 440, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(signal === 'CALL' ? 980 : 320, ctx.currentTime + 0.16);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.23);
    } catch {
      // Ignore audio policy blocks
    }
  }

  // =========================================================
  // Watchlist Rendering
  // =========================================================
  async function loadWatchlist() {
    try {
      const data = await window.QuotexApi.getAssets(state.feedMode);
      state.assets = data.assets || [];
      renderWatchlist();
      syncActiveAssetHeader();
    } catch {
      // Retry quietly on next interval
    }
  }

  function renderWatchlist() {
    const container = $('watchlist');
    if (!container) return;
    const q = state.searchQuery.trim().toLowerCase();

    const filtered = state.assets.filter((a) => {
      const matchCat =
        state.categoryFilter === 'All' ||
        (state.categoryFilter === 'Quotex' ? window.QuotexList?.kind(a.symbol) === 'regular' : a.category === state.categoryFilter);
      const matchQ = !q || a.name.toLowerCase().includes(q) || a.symbol.toLowerCase().includes(q);
      return matchCat && matchQ;
    });

    if (filtered.length === 0) {
      container.innerHTML = '<div class="empty-state">No matching pairs.</div>';
      state.watchKey = '';
      return;
    }

    // Same pairs in the same order: only update the price text, so nothing flickers.
    const key = filtered.map((a) => a.symbol).join(',') + '|' + state.selectedAsset + '|q' + (window.QuotexList?.version || 0);
    if (key === state.watchKey && container.children.length === filtered.length) {
      filtered.forEach((a, i) => {
        const el = container.children[i];
        const pr = el.querySelector('.watch-price');
        const txt = a.price === 1 ? '…' : fmtPrice(a.price, a.decimals);
        if (pr && pr.textContent !== txt) pr.textContent = txt;
        const ch = el.querySelector('.watch-chg');
        if (ch) {
          const c = Number(a.changePct || 0);
          const ctxt = `${c > 0 ? '+' : ''}${c.toFixed(2)}%`;
          if (ch.textContent !== ctxt) ch.textContent = ctxt;
          ch.className = 'watch-chg ' + (c > 0 ? 'up' : c < 0 ? 'down' : '');
        }
      });
      return;
    }
    state.watchKey = key;

    container.innerHTML = filtered
      .map((a) => {
        const isActive = a.symbol === state.selectedAsset;
        const chg = Number(a.changePct || 0);
        const chgClass = chg > 0 ? 'up' : chg < 0 ? 'down' : '';
        const sign = chg > 0 ? '+' : '';
        return `
          <div class="watch-item ${isActive ? 'active' : ''}" data-symbol="${a.symbol}" role="option" aria-selected="${isActive}">
            <div>
              <div class="watch-name">${a.name}</div>
              <div class="watch-sub">${a.category} · ${a.payout}% payout${{ regular: ' · <b class="qx">Quotex ✓</b>', otc: ' · Quotex OTC (price alag)' }[window.QuotexList?.kind(a.symbol)] || ''}</div>
            </div>
            <div class="watch-right">
              <div class="watch-price">${a.price === 1 ? '…' : fmtPrice(a.price, a.decimals)}</div>
              <div class="watch-chg ${chgClass}">${sign}${chg.toFixed(2)}%</div>
            </div>
          </div>
        `;
      })
      .join('');

    container.querySelectorAll('.watch-item').forEach((el) => {
      el.addEventListener('click', () => {
        const sym = el.getAttribute('data-symbol');
        if (sym && sym !== state.selectedAsset) {
          state.selectedAsset = sym;
          if (state.chart) state.chart.clearMarkers();
          renderWatchlist();
          syncActiveAssetHeader();
          startStream();
        }
      });
    });
  }

  function getActiveAssetObj() {
    return state.assets.find((a) => a.symbol === state.selectedAsset) || {
      symbol: state.selectedAsset,
      name: state.selectedAsset,
      category: 'Crypto',
      payout: 88,
      decimals: 2
    };
  }

  function syncActiveAssetHeader() {
    const asset = getActiveAssetObj();
    $('activeAssetName').textContent = asset.name;
    $('activeCategoryTag').textContent = asset.category;
    $('activePayout').textContent = `${asset.payout}%`;
    const btPayout = $('btPayout');
    if (btPayout) btPayout.value = asset.payout;
    const rmPayout = $('rmPayout');
    if (rmPayout) {
      rmPayout.value = asset.payout;
      updateRiskCalc();
    }
  }

  // =========================================================
  // Live Market Stream & Prediction Rendering
  // =========================================================
  // Every call gets a number. If the user switches again before an older call finishes,
  // the older call stops: no leftover stream, no old pair painted over the new one.
  let streamGen = 0;
  async function startStream() {
    const gen = ++streamGen;
    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
    }

    const connBadge = $('connectionBadge');
    const connText = $('connectionText');
    connBadge.className = 'conn-badge connecting';
    connText.textContent = 'Streaming...';

    // Immediate REST snapshot for zero-latency chart paint
    try {
      const snap = await window.QuotexApi.getMarket(
        state.selectedAsset,
        state.timeframe,
        state.strategy,
        state.feedMode
      );
      if (gen !== streamGen) return;
      applyTickPayload(snap, true);
    } catch {
      if (gen !== streamGen) return; // SSE will still populate
    }
    if (gen !== streamGen) return;

    if (state.eventSource) state.eventSource.close();
    const symbolNow = state.selectedAsset;
    state.eventSource = window.QuotexApi.connectStream({
      symbol: state.selectedAsset,
      tf: state.timeframe,
      strategy: state.strategy,
      mode: state.feedMode,
      onTick: (payload) => {
        if (gen !== streamGen || state.selectedAsset !== symbolNow) return;
        if (payload.asset?.symbol && payload.asset.symbol !== symbolNow) return;
        connBadge.className = 'conn-badge connected';
        connText.textContent = 'Live Stream';
        applyTickPayload(payload, false);
      },
      onError: () => {
        if (gen !== streamGen) return;
        connBadge.className = 'conn-badge error';
        connText.textContent = 'Reconnecting...';
      }
    });
  }

  function applyTickPayload(payload, isInitial) {
    const asset = getActiveAssetObj();
    const decimals = payload.asset?.decimals ?? asset.decimals ?? 2;

    state.latestCandle = payload.latestCandle || payload.candles?.[payload.candles.length - 1];
    if (payload.candles) state.candles = payload.candles;
    state.lastPrediction = payload.prediction || null;
    state.activeBarSec = payload.activeBarSec || 60;
    state.countdownSec = payload.secondsRemaining || state.activeBarSec;

    // Update live price & feed badge
    if (state.latestCandle) {
      $('livePrice').textContent = fmtPrice(state.latestCandle.close, decimals);
      const chgEl = $('priceChange');
      const diff = state.latestCandle.close - state.latestCandle.open;
      const pct = state.latestCandle.open ? (diff / state.latestCandle.open) * 100 : 0;
      chgEl.textContent = `${pct >= 0 ? '+' : ''}${pct.toFixed(3)}%`;
      chgEl.className = `price-change ${pct > 0 ? 'up' : pct < 0 ? 'down' : 'neutral'}`;

      // Keep sidebar quote fresh too
      const wItem = state.assets.find((a) => a.symbol === payload.asset?.symbol);
      if (wItem) {
        wItem.price = state.latestCandle.close;
        const watchEl = document.querySelector(`.watch-item[data-symbol="${wItem.symbol}"] .watch-price`);
        if (watchEl) watchEl.textContent = fmtPrice(wItem.price, wItem.decimals);
      }
    }

    const srcTag = $('feedSourceTag');
    srcTag.textContent = (payload.source || 'SIMULATED').replace(/_/g, ' ');
    srcTag.className =
      payload.source === 'LIVE_BINANCE'
        ? 'pill pill-green'
        : payload.source === 'LIVE_FX_ANCHORED'
        ? 'pill pill-info'
        : 'pill pill-amber';

    // Update Chart
    if (state.chart) {
      state.chart.setData(payload.candles, payload.overlays, decimals);
    }

    // Update Prediction HUD & Indicators
    if (payload.prediction) {
      renderSignalHud(payload.prediction, payload.latestCandle?.time);
      renderIndicatorCards(payload.prediction, decimals);
    }

    // Settle open paper trades and pending signal logs when a candle finishes
    if (!isInitial) {
      settlePaperTrades();
      settlePendingSignals();
    }
  }

  function renderSignalHud(pred, candleTime) {
    const hero = $('signalHeroCard');
    const ring = $('ringProgress');
    const dirEl = $('signalDirectionLabel');
    const confEl = $('signalConfidencePct');
    const subEl = $('signalSubDir');

    $('hudStrategyTag').textContent = (pred.strategy || state.strategy).toUpperCase();

    const isCall = pred.signal === 'CALL';
    const isPut = pred.signal === 'PUT';
    const strokeColor = isCall ? '#10b981' : isPut ? '#f43f5e' : '#f59e0b';

    hero.className = `hud-card signal-hero ${isCall ? 'state-call' : isPut ? 'state-put' : ''}`;
    ring.style.stroke = strokeColor;
    const offset = RING_CIRCUMFERENCE * (1 - (pred.confidence || 50) / 100);
    ring.style.strokeDashoffset = `${offset.toFixed(2)}`;

    dirEl.textContent = pred.signal;
    dirEl.className = `signal-dir ${isCall ? 'call' : isPut ? 'put' : 'neutral'}`;
    confEl.textContent = `${pred.confidence}%`;
    subEl.textContent = isCall ? '▲ BUY / UP' : isPut ? '▼ SELL / DOWN' : 'HOLD / WAIT';

    // Probability split
    const callP = pred.probabilities?.call ?? 50;
    const putP = pred.probabilities?.put ?? 50;
    $('probCallVal').textContent = `${callP}%`;
    $('probPutVal').textContent = `${putP}%`;
    $('probCallBar').style.width = `${callP}%`;

    // Meta strip
    const riskEl = $('hudRisk');
    riskEl.textContent = pred.riskLevel || 'MEDIUM';
    riskEl.className = `meta-v ${
      pred.riskLevel === 'LOW' ? 'text-green' : pred.riskLevel === 'HIGH' ? 'text-red' : 'text-amber'
    }`;
    $('hudExpiry').textContent = pred.recommendedExpiry || '1m – 2m';
    $('hudConfluence').textContent = `${pred.agreementCount || 0}/4`;

    // Factor Confluence Bars (-100 to +100)
    const factors = [
      { label: 'Trend Structure', value: pred.factors?.trend ?? 0 },
      { label: 'Momentum Osc.', value: pred.factors?.momentum ?? 0 },
      { label: 'Volatility / BB', value: pred.factors?.volatility ?? 0 },
      { label: 'Price Action', value: pred.factors?.priceAction ?? 0 }
    ];

    $('factorList').innerHTML = factors
      .map((f) => {
        const pct = Math.min(50, (Math.abs(f.value) / 100) * 50);
        const left = f.value >= 0 ? 50 : 50 - pct;
        const color = f.value > 10 ? '#10b981' : f.value < -10 ? '#f43f5e' : '#f59e0b';
        const sign = f.value > 0 ? '+' : '';
        return `
          <div>
            <div class="factor-item-head">
              <span>${f.label}</span>
              <span style="color:${color}; font-family:var(--font-mono); font-weight:700;">${sign}${f.value.toFixed(1)}</span>
            </div>
            <div class="factor-track">
              <div class="factor-mid"></div>
              <div class="factor-bar" style="left:${left}%; width:${pct}%; background:${color};"></div>
            </div>
          </div>
        `;
      })
      .join('');

    // Candlestick Patterns
    const patternsBox = $('patternsBox');
    if (pred.patterns && pred.patterns.length > 0) {
      patternsBox.innerHTML = pred.patterns
        .map((p) => {
          const cls = p.bias === 'CALL' ? 'call' : p.bias === 'PUT' ? 'put' : 'neutral';
          return `<span class="pattern-pill ${cls}" title="${p.description || ''}">${p.name} (${p.bias})</span>`;
        })
        .join('');
    } else {
      patternsBox.innerHTML = '<span class="muted-note">No major reversal/engulfing pattern on current bar.</span>';
    }

    // Reasoning bullets
    $('reasonsList').innerHTML = (pred.reasons || [])
      .map((r) => `<li>${r}</li>`)
      .join('');

    // Auto-record strong actionable signals once per candle
    if ((isCall || isPut) && pred.confidence >= 65 && candleTime && state.latestCandle) {
      const dedupKey = `${state.selectedAsset}:${state.timeframe}:${state.strategy}:${candleTime}`;
      if (!state.loggedCandleSignals.has(dedupKey)) {
        state.loggedCandleSignals.add(dedupKey);
        if (state.chart) state.chart.addSignalMarker(candleTime, pred.signal, pred.confidence);
        const tfSecs = { '5s': 5, '10s': 10, '15s': 15, '30s': 30, '1m': 60, '2m': 120, '5m': 300, '10m': 600, '15m': 900 }[state.timeframe] || 60;
        const strong = window.TechGate?.gate(pred, state.candles, tfSecs);
        if (strong) playAlertTone(pred.signal);
        if (strong) window.SignalAlert?.show({
          signal: pred.signal,
          symbol: state.selectedAsset,
          expiry: state.timeframe,
          entry: state.latestCandle.close,
          rule: state.strategy,
          why: [...strong, ...(pred.reasons || []).slice(0, 1)],
          note: 'Mazboot technical setup, par jeetne ki guarantee nahi.'
        });

        window.QuotexApi.recordSignal({
          candleTime,
          symbol: state.selectedAsset,
          timeframe: state.timeframe,
          strategy: state.strategy,
          signal: pred.signal,
          confidence: pred.confidence,
          entryPrice: state.latestCandle.close
        })
          .then((res) => {
            if (res?.history) {
              state.signalLog = res.history;
              renderSignalLog();
            }
          })
          .catch(() => {});
      }
    }
  }

  function renderIndicatorCards(pred, decimals) {
    const ind = pred.indicators || {};
    const rsi = ind.rsi ?? 50;
    const rsiCls = rsi < 32 ? 'bull' : rsi > 68 ? 'bear' : 'neut';
    const rsiTag = rsi < 30 ? 'OVERSOLD' : rsi > 70 ? 'OVERBOUGHT' : 'NEUTRAL';

    const macdH = ind.macdHistogram ?? 0;
    // Tiny values round to 0.00000 on screen, so treat anything under 0.01% of price as flat.
    const macdFlat = Math.abs(macdH) < Math.max(1e-12, Math.abs(pred.price ?? 0) * 1e-4);
    const macdCls = macdFlat ? 'neut' : macdH > 0 ? 'bull' : 'bear';
    const macdTag = macdFlat ? 'FLAT' : macdH > 0 ? 'BULLISH HIST' : 'BEARISH HIST';

    const bbB = ind.bollingerPercentB ?? 50;
    const bbCls = bbB < 20 ? 'bull' : bbB > 80 ? 'bear' : 'neut';
    const bbTag = bbB < 20 ? 'LOWER BAND' : bbB > 80 ? 'UPPER BAND' : 'IN CHANNEL';

    const stochK = ind.stochasticK ?? 50;
    const stochCls = stochK < 20 ? 'bull' : stochK > 80 ? 'bear' : 'neut';
    const stochTag = stochK < 20 ? 'OVERSOLD' : stochK > 80 ? 'OVERBOUGHT' : 'BALANCED';

    const adx = ind.adx ?? 20;
    const adxCls = adx >= 25 ? 'bull' : 'neut';
    const adxTag = adx >= 25 ? 'STRONG TREND' : 'RANGING';

    const price = pred.price ?? 0;
    const sig = (v) => (v == null || !isFinite(v) ? '-' : Math.abs(v) >= 1 ? v.toFixed(4) : Number(v.toPrecision(3)).toString());
    const vwapCls = price >= (ind.vwap ?? price) ? 'bull' : 'bear';
    const vwapTag = price >= (ind.vwap ?? price) ? 'ABOVE VWAP' : 'BELOW VWAP';

    const cards = [
      { label: 'RSI (14)', val: rsi.toFixed(1), cls: rsiCls, tag: rsiTag },
      { label: 'MACD Hist', val: sig(macdH), cls: macdCls, tag: macdTag },
      { label: 'Bollinger %B', val: `${bbB.toFixed(1)}%`, cls: bbCls, tag: bbTag },
      { label: 'Stochastic %K', val: `${stochK.toFixed(1)} / ${(ind.stochasticD ?? 50).toFixed(1)}`, cls: stochCls, tag: stochTag },
      { label: 'ADX (14)', val: adx.toFixed(1), cls: adxCls, tag: adxTag },
      { label: 'VWAP (20)', val: fmtPrice(ind.vwap, decimals), cls: vwapCls, tag: vwapTag },
      {
        label: 'Support',
        val: fmtPrice(ind.support, decimals),
        cls: 'bull',
        tag: ind.supportDistPct !== undefined ? `-${ind.supportDistPct.toFixed(2)}% BELOW` : 'FLOOR'
      },
      {
        label: 'Resistance',
        val: fmtPrice(ind.resistance, decimals),
        cls: 'bear',
        tag: ind.resistanceDistPct !== undefined ? `+${ind.resistanceDistPct.toFixed(2)}% ABOVE` : 'CEILING'
      }
    ];

    $('indicatorCards').innerHTML = cards
      .map(
        (c) => `
      <div class="ind-card">
        <div class="ind-label">${c.label}</div>
        <div class="ind-val">${c.val}</div>
        <div class="ind-tag ${c.cls}">${c.tag}</div>
      </div>
    `
      )
      .join('');
  }

  function renderSignalLog() {
    const tbody = $('signalLogBody');
    const settled = state.signalLog.filter((s) => s.status === 'WIN' || s.status === 'LOSS');
    const wins = settled.filter((s) => s.status === 'WIN').length;
    const wr = settled.length > 0 ? ((wins / settled.length) * 100).toFixed(1) : '--';
    $('signalLogStats').textContent = `${state.signalLog.length} tracked · ${settled.length} settled · Win Rate: ${wr}%${settled.length < 30 ? ' (kam data, bharosa mat karo)' : ''}`;

    if (state.signalLog.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty-cell">Waiting for high-confluence CALL or PUT signals (≥65% confidence)...</td></tr>';
      return;
    }

    const assetDecimals = getActiveAssetObj().decimals;
    tbody.innerHTML = state.signalLog
      .slice(0, 20)
      .map((s) => {
        const sigCls = s.signal === 'CALL' ? 'pill-green' : 'pill-red';
        const statusCls =
          s.status === 'WIN'
            ? 'text-green'
            : s.status === 'LOSS'
            ? 'text-red'
            : 'text-amber';
        return `
          <tr>
            <td>${fmtTime(s.timestamp)}</td>
            <td>${s.symbol}</td>
            <td>${s.timeframe}</td>
            <td>${s.strategy}</td>
            <td><span class="pill ${sigCls}">${s.signal === 'CALL' ? '▲ CALL' : '▼ PUT'}</span></td>
            <td>${s.confidence}%</td>
            <td>${fmtPrice(s.entryPrice, assetDecimals)}</td>
            <td class="${statusCls}" style="font-weight:700">${s.status}</td>
          </tr>
        `;
      })
      .join('');
  }

  // Settles every pending signal, whatever pair or timeframe is on screen now.
  let settling = false;
  async function settlePendingSignals() {
    if (settling) return;
    settling = true;
    const secs = { '5s': 5, '10s': 10, '15s': 15, '30s': 30, '1m': 60, '2m': 120, '5m': 300, '15m': 900 };
    const pending = state.signalLog.filter(
      (s) => s.status === 'PENDING' && secs[s.timeframe] && Date.now() > (s.candleTime + secs[s.timeframe]) * 1000 + 2000
    );
    for (const s of pending) {
      const end = (s.candleTime + secs[s.timeframe]) * 1000 - 1;
      let exitPrice = null;
      try {
        for (const span of [1000, 5000]) {
          const r = await fetch(`https://data-api.binance.vision/api/v3/aggTrades?symbol=${s.symbol}&startTime=${end - span}&endTime=${end}&limit=1000`).then((x) => x.json());
          if (Array.isArray(r) && r.length && r.length < 1000) { exitPrice = Number(r[r.length - 1].p); break; }
          if (Array.isArray(r) && r.length === 1000) {
            // very busy second: look at the last 100 ms
            const q = await fetch(`https://data-api.binance.vision/api/v3/aggTrades?symbol=${s.symbol}&startTime=${end - 100}&endTime=${end}&limit=1000`).then((x) => x.json());
            if (Array.isArray(q) && q.length && q.length < 1000) { exitPrice = Number(q[q.length - 1].p); break; }
          }
        }
      } catch {
        continue; // network problem: try again later
      }
      const won = (s.signal === 'CALL' && exitPrice > s.entryPrice) || (s.signal === 'PUT' && exitPrice < s.entryPrice);
      const status = exitPrice === null ? 'UNVERIFIED' : exitPrice === s.entryPrice ? 'PUSH' : won ? 'WIN' : 'LOSS';
      s.status = status;
      s.exitPrice = exitPrice;
      window.QuotexApi.settleSignal(s.id, status, exitPrice, null).catch(() => {});
    }
    settling = false;
    if (pending.length > 0) renderSignalLog();
  }

  // =========================================================
  // Walk-Forward Backtester Tab
  // =========================================================
  async function executeBacktest() {
    const btn = $('runBacktestBtn');
    btn.disabled = true;
    btn.textContent = 'Running Causal Backtest...';

    try {
      const payload = {
        symbol: state.selectedAsset,
        tf: state.timeframe,
        strategy: state.strategy,
        mode: state.feedMode,
        bars: Number($('btBars').value) || 360,
        expiryCandles: Number($('btExpiry').value) || 1,
        payoutPct: Number($('btPayout').value) || 85,
        minConfidence: Number($('btMinConf').value) || 62,
        stake: Number($('btStake').value) || 10
      };

      const res = await window.QuotexApi.runBacktest(payload);
      $('backtestPlaceholder').classList.add('hidden');
      $('backtestResults').classList.remove('hidden');

      const m = res.metrics;
      const pnlCls = m.netProfit >= 0 ? 'text-green' : 'text-red';
      const wrCls = m.winRate >= 55 ? 'text-green' : m.winRate >= 48 ? 'text-amber' : 'text-red';

      $('btKpiGrid').innerHTML = `
        <div class="bt-kpi"><div class="bt-kpi-k">Win Rate</div><div class="bt-kpi-v ${wrCls}">${m.winRate}%</div></div>
        <div class="bt-kpi"><div class="bt-kpi-k">Net Profit</div><div class="bt-kpi-v ${pnlCls}">${m.netProfit >= 0 ? '+' : ''}$${m.netProfit.toFixed(2)}</div></div>
        <div class="bt-kpi"><div class="bt-kpi-k">ROI</div><div class="bt-kpi-v ${pnlCls}">${m.roiPct >= 0 ? '+' : ''}${m.roiPct}%</div></div>
        <div class="bt-kpi"><div class="bt-kpi-k">Trades (W/L)</div><div class="bt-kpi-v">${m.totalTrades} (${m.wins}/${m.losses})</div></div>
        <div class="bt-kpi"><div class="bt-kpi-k">Profit Factor</div><div class="bt-kpi-v">${m.profitFactor}</div></div>
        <div class="bt-kpi"><div class="bt-kpi-k">Max Drawdown</div><div class="bt-kpi-v text-red">-$${m.maxDrawdown.toFixed(2)} (${m.maxDrawdownPct}%)</div></div>
      `;

      window.drawEquityCurve($('equityChart'), res.equityCurve || []);

      $('btTradesBody').innerHTML =
        (res.trades || []).length === 0
          ? '<tr><td colspan="7" class="empty-cell">No trades met the confidence threshold. Try lowering Min Confidence (e.g. 55%).</td></tr>'
          : res.trades
              .map((t) => {
                const sigCls = t.signal === 'CALL' ? 'pill-green' : 'pill-red';
                const outCls = t.outcome === 'WIN' ? 'text-green' : t.outcome === 'LOSS' ? 'text-red' : 'text-amber';
                return `
                  <tr>
                    <td>#${t.id}</td>
                    <td><span class="pill ${sigCls}">${t.signal}</span></td>
                    <td>${t.confidence}%</td>
                    <td>${t.entryPrice}</td>
                    <td>${t.exitPrice}</td>
                    <td class="${outCls}" style="font-weight:700">${t.outcome}</td>
                    <td class="${outCls}">${t.pnl >= 0 ? '+' : ''}$${t.pnl.toFixed(2)}</td>
                  </tr>
                `;
              })
              .join('');
    } catch (err) {
      alert(`Backtest error: ${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Run Walk-Forward Backtest';
    }
  }

  // =========================================================
  // Custom Candle / CSV Analyzer Tab
  // =========================================================
  function generateSampleDataset() {
    const rows = ['open,high,low,close,volume'];
    let p = 1.0845;
    for (let i = 0; i < 42; i++) {
      const wave = Math.sin(i / 4) * 0.00045;
      const step = wave + (Math.random() - 0.47) * 0.0005;
      const open = p;
      const close = Number((open + step).toFixed(5));
      const high = Number((Math.max(open, close) + Math.random() * 0.00035).toFixed(5));
      const low = Number((Math.min(open, close) - Math.random() * 0.00035).toFixed(5));
      const vol = Math.round(150 + Math.random() * 300);
      rows.push(`${open.toFixed(5)},${high.toFixed(5)},${low.toFixed(5)},${close.toFixed(5)},${vol}`);
      p = close;
    }
    return rows.join('\n');
  }

  async function analyzeCustomDataset() {
    const raw = $('customDataInput').value.trim();
    const out = $('customOutput');
    if (!raw) {
      out.innerHTML = '<div class="empty-state text-amber">Please paste at least 30 prices or OHLCV CSV rows first.</div>';
      return;
    }

    try {
      const data = await window.QuotexApi.predictCustom({
        csv: raw,
        strategy: state.strategy
      });

      const p = data.prediction;
      const sigCls = p.signal === 'CALL' ? 'text-green' : p.signal === 'PUT' ? 'text-red' : 'text-amber';

      out.innerHTML = `
        <div class="paper-card">
          <div class="hud-top-row">
            <span class="hud-title">CUSTOM DATA PREDICTION (${data.candleCount} BARS)</span>
            <span class="pill pill-info">${p.strategy.toUpperCase()}</span>
          </div>
          <div style="display:flex; align-items:baseline; gap:12px; margin:8px 0;">
            <span style="font-size:24px; font-weight:800;" class="${sigCls}">${p.signal}</span>
            <span style="font-size:18px; font-family:var(--font-mono); font-weight:700;">${p.confidence}% Conf.</span>
            <span style="font-size:12px; color:var(--text-secondary);">CALL ${p.probabilities.call}% / PUT ${p.probabilities.put}%</span>
          </div>
          <p style="font-size:12px; color:var(--text-secondary); margin-bottom:10px;">${p.summary}</p>
          <div class="meta-strip">
            <div class="meta-item"><span class="meta-k">RSI (14)</span><span class="meta-v">${p.indicators.rsi}</span></div>
            <div class="meta-item"><span class="meta-k">ADX (14)</span><span class="meta-v">${p.indicators.adx}</span></div>
            <div class="meta-item"><span class="meta-k">Risk</span><span class="meta-v">${p.riskLevel}</span></div>
          </div>
          <ul class="reasons-list">
            ${(p.reasons || []).map((r) => `<li>${r}</li>`).join('')}
          </ul>
        </div>
      `;
    } catch (err) {
      out.innerHTML = `<div class="empty-state text-red">${err.message}</div>`;
    }
  }

  // =========================================================
  // Paper Trading & Risk Calculator
  // =========================================================
  function placePaperTrade(direction) {
    if (!state.latestCandle) return;
    const stake = Math.max(1, Math.min(state.demoBalance, Number($('paperStake').value) || 50));
    if (state.demoBalance < stake) {
      alert('Insufficient demo balance! Click Reset $10k.');
      return;
    }

    const asset = getActiveAssetObj();
    const expBars = Number($('paperExpiryBars').value) || 1;
    state.demoBalance = Number((state.demoBalance - stake).toFixed(2));
    updateWalletDisplay();

    const trade = {
      id: `pt_${Date.now()}`,
      symbol: asset.name,
      assetSymbol: state.selectedAsset,
      direction,
      stake,
      payoutPct: asset.payout || 85,
      entryPrice: state.latestCandle.close,
      targetCandleTime: state.latestCandle.time + expBars * state.activeBarSec,
      status: 'OPEN',
      pnl: 0,
      decimals: asset.decimals
    };

    state.paperTrades.unshift(trade);
    renderPaperTrades();
  }

  function settlePaperTrades() {
    if (!state.latestCandle) return;
    let changed = false;
    for (const t of state.paperTrades) {
      if (t.status !== 'OPEN') continue;
      if (t.assetSymbol === state.selectedAsset && state.latestCandle.time >= t.targetCandleTime) {
        const exitPrice = state.latestCandle.close;
        const won =
          (t.direction === 'CALL' && exitPrice > t.entryPrice) ||
          (t.direction === 'PUT' && exitPrice < t.entryPrice);
        if (exitPrice === t.entryPrice) {
          t.status = 'PUSH';
          state.demoBalance = Number((state.demoBalance + t.stake).toFixed(2));
        } else if (won) {
          const profit = Number(((t.stake * t.payoutPct) / 100).toFixed(2));
          t.status = 'WIN';
          t.pnl = profit;
          state.demoBalance = Number((state.demoBalance + t.stake + profit).toFixed(2));
          state.paperWins++;
        } else {
          t.status = 'LOSS';
          t.pnl = -t.stake;
          state.paperLosses++;
        }
        changed = true;
      }
    }
    if (changed) {
      updateWalletDisplay();
      renderPaperTrades();
    }
  }

  function renderPaperTrades() {
    $('paperWinRate').textContent = `${state.paperWins}W / ${state.paperLosses}L`;
    const tbody = $('paperTradesBody');
    if (state.paperTrades.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">No paper trades placed yet.</td></tr>';
      return;
    }

    tbody.innerHTML = state.paperTrades
      .slice(0, 12)
      .map((t) => {
        const dirCls = t.direction === 'CALL' ? 'pill-green' : 'pill-red';
        const resText =
          t.status === 'OPEN'
            ? 'OPEN...'
            : t.status === 'WIN'
            ? `WIN +$${t.pnl.toFixed(2)}`
            : t.status === 'LOSS'
            ? `LOSS -$${t.stake.toFixed(2)}`
            : 'PUSH';
        const resCls = t.status === 'WIN' ? 'text-green' : t.status === 'LOSS' ? 'text-red' : 'text-amber';
        return `
          <tr>
            <td>${t.symbol}</td>
            <td><span class="pill ${dirCls}">${t.direction}</span></td>
            <td>$${t.stake}</td>
            <td>${fmtPrice(t.entryPrice, t.decimals)}</td>
            <td class="${resCls}" style="font-weight:700">${resText}</td>
          </tr>
        `;
      })
      .join('');
  }

  function updateWalletDisplay() {
    $('demoBalanceTop').textContent = `$${state.demoBalance.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  }

  function updateRiskCalc() {
    const bal = Math.max(10, Number($('rmBalance').value) || 1000);
    const riskPct = Math.max(0.5, Math.min(25, Number($('rmRiskPct').value) || 2));
    const payout = Math.max(50, Math.min(99, Number($('rmPayout').value) || 85));

    const recStake = (bal * riskPct) / 100;
    const breakevenWr = (100 / (100 + payout)) * 100;
    const maxDailyLoss = bal * (riskPct * 3) / 100;
    const martingaleStep2 = recStake * (100 / payout);

    $('rmSummary').innerHTML = `
      <div class="rm-row"><span>Recommended Stake (${riskPct}%)</span><strong class="text-green">$${recStake.toFixed(2)}</strong></div>
      <div class="rm-row"><span>Break-Even Win Rate (at ${payout}% payout)</span><strong class="text-amber">${breakevenWr.toFixed(1)}%</strong></div>
      <div class="rm-row"><span>Daily Stop-Loss Cap (3x Risk)</span><strong class="text-red">$${maxDailyLoss.toFixed(2)}</strong></div>
      <div class="rm-row"><span>Recovery Step Size (Caution)</span><strong>$${martingaleStep2.toFixed(2)}</strong></div>
    `;
  }

  // =========================================================
  // Initialization & Event Wiring
  // =========================================================
  function bindControls() {
    // Search & Category Filter
    $('assetSearch').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderWatchlist();
    });

    document.querySelectorAll('.cat-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.cat-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.categoryFilter = btn.getAttribute('data-cat') || 'All';
        renderWatchlist();
      });
    });

    // Topbar Controls
    $('feedModeSelect').addEventListener('change', (e) => {
      state.feedMode = e.target.value;
      loadWatchlist();
      startStream();
    });

    $('strategySelect').addEventListener('change', (e) => {
      state.strategy = e.target.value;
      startStream();
    });

    $('soundToggleBtn').addEventListener('click', (e) => {
      state.soundEnabled = !state.soundEnabled;
      const btn = e.currentTarget;
      btn.classList.toggle('active', state.soundEnabled);
      btn.setAttribute('aria-pressed', String(state.soundEnabled));
      $('soundIcon').textContent = state.soundEnabled ? '🔊' : '🔇';
      if (state.soundEnabled) playAlertTone('CALL');
    });

    // Timeframe buttons
    document.querySelectorAll('.tf-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tf-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.timeframe = btn.getAttribute('data-tf') || '1m';
        if (state.chart) state.chart.clearMarkers();
        startStream();
      });
    });

    // Chart overlay toggles
    $('toggleEma').addEventListener('change', (e) => state.chart?.setOverlay('showEma', e.target.checked));
    $('toggleBB').addEventListener('change', (e) => state.chart?.setOverlay('showBB', e.target.checked));
    $('toggleSR').addEventListener('change', (e) => state.chart?.setOverlay('showSR', e.target.checked));
    $('togglePatterns')?.addEventListener('change', (e) => state.chart?.setOverlay('showPatterns', e.target.checked));
    $('toggleMarkers').addEventListener('change', (e) => state.chart?.setOverlay('showMarkers', e.target.checked));
    $('resetZoomBtn').addEventListener('click', () => state.chart?.resetView());
    $('zoomInBtn')?.addEventListener('click', () => { const c = state.chart; if (c) { c.visibleCount = Math.max(24, c.visibleCount - 12); c.render(); } });
    $('zoomOutBtn')?.addEventListener('click', () => { const c = state.chart; if (c) { c.visibleCount = Math.min(160, c.visibleCount + 12); c.render(); } });

    // Bottom workspace tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab');
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        $(`tab-${target}`)?.classList.add('active');
      });
    });

    // HUD Refresh button
    $('analyzeNowBtn').addEventListener('click', () => startStream());

    // Backtester
    $('runBacktestBtn').addEventListener('click', executeBacktest);

    // Custom dataset analyzer
    $('loadSampleBtn').addEventListener('click', () => {
      $('customDataInput').value = generateSampleDataset();
    });
    $('analyzeCustomBtn').addEventListener('click', analyzeCustomDataset);

    // Paper Trading & Risk Calc
    $('paperCallBtn').addEventListener('click', () => placePaperTrade('CALL'));
    $('paperPutBtn').addEventListener('click', () => placePaperTrade('PUT'));
    $('resetDemoBtn').addEventListener('click', () => {
      state.demoBalance = 10000;
      state.paperTrades = [];
      state.paperWins = 0;
      state.paperLosses = 0;
      updateWalletDisplay();
      renderPaperTrades();
    });

    ['rmBalance', 'rmRiskPct', 'rmPayout'].forEach((id) => {
      $(id).addEventListener('input', updateRiskCalc);
    });
  }

  function startCountdownLoop() {
    setInterval(() => {
      if (state.countdownSec > 1) {
        state.countdownSec--;
      } else {
        state.countdownSec = state.activeBarSec;
      }
      const mins = Math.floor(state.countdownSec / 60);
      const secs = state.countdownSec % 60;
      $('barCountdown').textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }, 1000);
  }

  // Saved choices are applied BEFORE the first load, so a reload does not start on BTC/1m and then jump.
  function restoreSavedChoices() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('ui:' + location.pathname)) || {}; } catch {}
    if (/^[A-Z0-9]{2,12}USDT$/.test(saved.pair || '')) state.selectedAsset = saved.pair;
    if (saved.tf && document.querySelector(`.tf-btn[data-tf="${saved.tf}"]`)) {
      state.timeframe = saved.tf;
      document.querySelectorAll('.tf-btn').forEach((b) => b.classList.toggle('active', b.getAttribute('data-tf') === saved.tf));
    }
    const v = saved.v || {};
    for (const [id, key] of [['strategySelect', 'strategy'], ['feedModeSelect', 'feedMode']]) {
      const el = $(id);
      if (el && v[id] && [...el.options].some((o) => o.value === v[id])) { el.value = v[id]; state[key] = v[id]; }
    }
  }

  function init() {
    restoreSavedChoices();
    state.chart = new window.CandlestickChart($('priceChart'), $('chartTooltip'));
    state.chart.onInfo = ({ candle, info, bodyPct, up, hover }) => {
      const el = $('candleInfo');
      if (!el) return;
      const f7 = (v) => Number(Number(v).toPrecision(7)).toString();
      const t = new Date(candle.time * 1000).toLocaleTimeString();
      const kind = info ? `<b class="${info.bias}">${info.name}</b>: ${info.text}` : 'Koi khaas naam wali shape nahi.';
      const txt = `${hover ? 'Chuni hui' : 'Aakhri'} candle ${t} · ${up ? 'Hari' : 'Laal'}, body ${bodyPct.toFixed(0)}% · O ${f7(candle.open)} H ${f7(candle.high)} L ${f7(candle.low)} C ${f7(candle.close)}<br>${kind}`;
      if (el.dataset.t !== txt) { el.dataset.t = txt; el.innerHTML = txt; }
    };
    bindControls();
    updateRiskCalc();
    updateWalletDisplay();
    startCountdownLoop();
    window.QuotexList?.load().then(() => {
      const t = $('quotexText');
      if (t) t.value = window.QuotexList.raw();
      state.watchKey = '';
      renderWatchlist();
    });
    $('quotexSave')?.addEventListener('click', () => {
      window.QuotexList.save($('quotexText').value);
      state.watchKey = '';
      renderWatchlist();
      const n = window.QuotexList.count();
      $('quotexMsg').textContent = n ? `${n} pair aapki list se Quotex ke mile.` : 'Koi pair match nahi hua. Naam jaise BTC/USD ya Bitcoin likho.';
    });
    loadWatchlist();
    setInterval(loadWatchlist, 8000);
    startStream();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
