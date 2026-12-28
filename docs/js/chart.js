'use strict';

/**
 * High-DPI Interactive HTML5 Canvas Candlestick Chart + Backtest Equity Curve Renderer
 * Zero external dependencies. Supports wheel zoom, drag pan, hover crosshair,
 * EMA 9/21/50, Bollinger Bands, Support/Resistance zones, Volume bars & Signal markers.
 */
// Names a candle from its shape only. Colors: green = bullish, red = bearish, grey = indecision.
function classifyCandle(prev, c, avg) {
  const range = c.high - c.low;
  if (!(range > 0)) return null;
  const body = Math.abs(c.close - c.open), top = Math.max(c.open, c.close), bot = Math.min(c.open, c.close);
  const upper = c.high - top, lower = bot - c.low, bull = c.close >= c.open;
  if (prev) {
    const pb = Math.abs(prev.close - prev.open), pTop = Math.max(prev.open, prev.close), pBot = Math.min(prev.open, prev.close);
    if (pb > 0 && body > pb && bot <= pBot && top >= pTop && (prev.close >= prev.open) !== bull)
      return { tag: bull ? 'E+' : 'E-', name: bull ? 'Bullish Engulfing' : 'Bearish Engulfing', bias: bull ? 'up' : 'down', text: 'Pichli candle ko poora dhak liya: ulte palatne ka ishara.' };
  }
  if (body >= 0.9 * range && range >= 0.8 * avg)
    return { tag: 'M', name: bull ? 'Bullish Marubozu' : 'Bearish Marubozu', bias: bull ? 'up' : 'down', text: 'Bina wick ki mazboot candle: ek taraf ka zor.' };
  if (body > 0.1 * range && lower >= 2 * body && upper <= 0.3 * range)
    return { tag: 'H', name: 'Hammer', bias: 'up', text: 'Neeche se kharidaar aaye: neeche rukne ka ishara (support par zyada kaam ka).' };
  if (body > 0.1 * range && upper >= 2 * body && lower <= 0.3 * range)
    return { tag: 'S', name: 'Shooting Star', bias: 'down', text: 'Upar se bechne wale aaye: upar rukne ka ishara (resistance par zyada kaam ka).' };
  if (body <= 0.1 * range)
    return { tag: 'D', name: 'Doji', bias: 'flat', text: 'Dono taraf ka zor barabar: faisla nahi hua, intezaar.' };
  return null;
}

class CandlestickChart {
  constructor(canvas, tooltipEl) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tooltipEl = tooltipEl;

    this.candles = [];
    this.overlays = null;
    this.decimals = 2;
    this.signalMarkers = new Map(); // candleTime -> { signal: 'CALL'|'PUT', confidence }

    this.options = {
      showEma: true,
      showBB: true,
      showSR: true,
      showMarkers: true,
      showPatterns: true
    };

    this.onInfo = null; // called with a plain-language description of the hovered / last candle
    this.visibleCount = 72;
    this.offsetFromEnd = 0; // 0 = pinned to latest bar
    this.hoverIndex = null;
    this.hoverY = null;
    this.isDragging = false;
    this.dragStartX = 0;
    this.dragStartOffset = 0;

    this._bindEvents();
    this.resize();
    let lastW = 0;
    window.addEventListener('resize', () => {
      const w = this.canvas.parentElement.getBoundingClientRect().width;
      if (Math.abs(w - lastW) > 1) { lastW = w; this.resize(); }
    });
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.width = Math.max(320, Math.floor(rect.width));
    this.height = Math.max(240, Math.floor(rect.height));
    this.canvas.width = this.width * dpr;
    this.canvas.height = this.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.render();
  }

  setData(candles, overlays, decimals = 2) {
    this.candles = Array.isArray(candles) ? candles : [];
    this.overlays = overlays || null;
    this.decimals = decimals;
    this.render();
  }

  addSignalMarker(candleTime, signal, confidence) {
    if (!candleTime || (signal !== 'CALL' && signal !== 'PUT')) return;
    this.signalMarkers.set(candleTime, { signal, confidence });
    this.render();
  }

  clearMarkers() {
    this.signalMarkers.clear();
    this.render();
  }

  setOverlay(key, value) {
    this.options[key] = Boolean(value);
    this.render();
  }

  resetView() {
    this.visibleCount = 72;
    this.offsetFromEnd = 0;
    this.render();
  }

  _bindTouch() {
    // Phones: one finger drags, two fingers pinch to zoom.
    const c = this.canvas;
    c.style.touchAction = 'none';
    let pinch = null, drag = null;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    c.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        pinch = { d: dist(e.touches), v: this.visibleCount };
        drag = null;
      } else if (e.touches.length === 1) {
        drag = { x: e.touches[0].clientX, o: this.offsetFromEnd };
      }
    }, { passive: true });
    c.addEventListener('touchmove', (e) => {
      e.preventDefault();
      if (pinch && e.touches.length === 2) {
        const ratio = pinch.d / Math.max(1, dist(e.touches));
        this.visibleCount = Math.round(Math.max(24, Math.min(160, pinch.v * ratio)));
        this.render();
      } else if (drag && e.touches.length === 1 && this.candles.length) {
        const plotW = this.width - 74;
        const step = plotW / Math.max(this.visibleCount, 1);
        const moved = Math.round((e.touches[0].clientX - drag.x) / step);
        const maxOffset = Math.max(0, this.candles.length - this.visibleCount);
        this.offsetFromEnd = Math.max(0, Math.min(maxOffset, drag.o + moved));
        this.render();
      }
    }, { passive: false });
    c.addEventListener('touchend', (e) => {
      if (e.touches.length < 2) pinch = null;
      if (e.touches.length === 0) drag = null;
    });
  }

  _bindEvents() {
    this._bindTouch();
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 8 : -8;
      this.visibleCount = Math.max(24, Math.min(160, this.visibleCount + delta));
      this.render();
    }, { passive: false });

    this.canvas.addEventListener('mousedown', (e) => {
      this.isDragging = true;
      this.dragStartX = e.clientX;
      this.dragStartOffset = this.offsetFromEnd;
    });

    window.addEventListener('mouseup', () => {
      this.isDragging = false;
    });

    this.canvas.addEventListener('mousemove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;

      if (this.isDragging && this.candles.length > 0) {
        const plotW = this.width - 74;
        const step = plotW / Math.max(this.visibleCount, 1);
        const movedBars = Math.round((e.clientX - this.dragStartX) / step);
        const maxOffset = Math.max(0, this.candles.length - this.visibleCount);
        this.offsetFromEnd = Math.max(0, Math.min(maxOffset, this.dragStartOffset + movedBars));
        this.render();
        return;
      }

      const slice = this._visibleSlice();
      const plotW = this.width - 74;
      if (slice.length === 0 || x < 8 || x > plotW) {
        this.hoverIndex = null;
        this.hoverY = null;
        if (this.tooltipEl) this.tooltipEl.classList.add('hidden');
        this.render();
        return;
      }

      const step = plotW / slice.length;
      const idx = Math.floor((x - 8) / step);
      this.hoverIndex = Math.max(0, Math.min(slice.length - 1, idx));
      this.hoverY = y;
      this._updateTooltip(slice[this.hoverIndex]);
      this.render();
    });

    this.canvas.addEventListener('mouseleave', () => {
      this.hoverIndex = null;
      this.hoverY = null;
      if (this.tooltipEl) this.tooltipEl.classList.add('hidden');
      this.render();
    });
  }

  _visibleSlice() {
    const end = Math.max(0, this.candles.length - this.offsetFromEnd);
    const start = Math.max(0, end - this.visibleCount);
    return this.candles.slice(start, end);
  }

  _updateTooltip(c) {
    if (!this.tooltipEl || !c) return;
    const dt = new Date(c.time * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const d = this.decimals;
    const isUp = c.close >= c.open;
    const cls = isUp ? 'text-green' : 'text-red';
    this.tooltipEl.innerHTML = `
      <span>${dt}</span>
      <span>O <strong>${c.open.toFixed(d)}</strong></span>
      <span>H <strong>${c.high.toFixed(d)}</strong></span>
      <span>L <strong>${c.low.toFixed(d)}</strong></span>
      <span class="${cls}">C <strong>${c.close.toFixed(d)}</strong></span>
      <span>Vol <strong>${c.volume || 0}</strong></span>
    `;
    this.tooltipEl.classList.remove('hidden');
  }

  render() {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    ctx.clearRect(0, 0, W, H);

    // Background subtle gradient
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#1a1036');
    bgGrad.addColorStop(1, '#0f0a24');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const slice = this._visibleSlice();
    if (slice.length === 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = '13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Loading candlestick market feed...', W / 2, H / 2);
      return;
    }

    const padLeft = 10;
    const padRight = 68;
    const padTop = 18;
    const padBottom = 26;
    const plotW = W - padLeft - padRight;
    const plotH = H - padTop - padBottom;
    const priceH = Math.floor(plotH * 0.82);
    const volTop = padTop + priceH + 6;
    const volH = plotH - priceH - 6;

    // Map visible slice back to full indices for overlays
    const endGlobal = Math.max(0, this.candles.length - this.offsetFromEnd);
    const startGlobal = Math.max(0, endGlobal - this.visibleCount);

    // Determine Y price range (including BB if shown)
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    let maxVol = 1;

    for (let i = 0; i < slice.length; i++) {
      const gi = startGlobal + i;
      minPrice = Math.min(minPrice, slice[i].low);
      maxPrice = Math.max(maxPrice, slice[i].high);
      maxVol = Math.max(maxVol, slice[i].volume || 1);

      if (this.options.showBB && this.overlays) {
        const bu = this.overlays.bbUpper?.[gi];
        const bl = this.overlays.bbLower?.[gi];
        if (bu != null) maxPrice = Math.max(maxPrice, bu);
        if (bl != null) minPrice = Math.min(minPrice, bl);
      }
    }

    if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice) || maxPrice === minPrice) {
      minPrice = (minPrice || 1) * 0.995;
      maxPrice = (maxPrice || 1) * 1.005;
    }

    const margin = (maxPrice - minPrice) * 0.09;
    minPrice -= margin;
    maxPrice += margin;

    const priceToY = (p) => padTop + ((maxPrice - p) / (maxPrice - minPrice)) * priceH;

    // Grid lines & price axis labels
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    ctx.font = '10.5px ui-monospace, monospace';
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'left';

    const gridSteps = 5;
    for (let g = 0; g <= gridSteps; g++) {
      const y = padTop + (priceH / gridSteps) * g;
      const val = maxPrice - ((maxPrice - minPrice) / gridSteps) * g;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(W - padRight, y);
      ctx.stroke();
      ctx.fillText(val.toFixed(this.decimals), W - padRight + 6, y + 3);
    }

    const stepX = plotW / slice.length;
    const bodyW = Math.max(2.5, Math.min(13, stepX * 0.64));
    const xAt = (i) => padLeft + i * stepX + stepX / 2;

    // 1. Bollinger Bands shaded channel
    if (this.options.showBB && this.overlays) {
      const upperPts = [];
      const lowerPts = [];
      for (let i = 0; i < slice.length; i++) {
        const gi = startGlobal + i;
        const bu = this.overlays.bbUpper?.[gi];
        const bl = this.overlays.bbLower?.[gi];
        if (bu != null && bl != null) {
          upperPts.push([xAt(i), priceToY(bu)]);
          lowerPts.push([xAt(i), priceToY(bl)]);
        }
      }
      if (upperPts.length > 1) {
        ctx.beginPath();
        upperPts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        for (let k = lowerPts.length - 1; k >= 0; k--) {
          ctx.lineTo(lowerPts[k][0], lowerPts[k][1]);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.06)';
        ctx.fill();

        this._drawLine(upperPts, 'rgba(56, 189, 248, 0.35)', 1);
        this._drawLine(lowerPts, 'rgba(56, 189, 248, 0.35)', 1);
      }
    }

    // 2. Support & Resistance lines
    if (this.options.showSR && this.overlays) {
      const sup = this.overlays.support;
      const res = this.overlays.resistance;
      if (sup && sup >= minPrice && sup <= maxPrice) {
        this._drawDashedLevel(priceToY(sup), '#22d3a6', `SUP ${sup.toFixed(this.decimals)}`, W - padRight);
      }
      if (res && res >= minPrice && res <= maxPrice) {
        this._drawDashedLevel(priceToY(res), '#ff5c7a', `RES ${res.toFixed(this.decimals)}`, W - padRight);
      }
    }

    // 3. Volume histogram bars
    for (let i = 0; i < slice.length; i++) {
      const c = slice[i];
      const x = xAt(i);
      const h = ((c.volume || 1) / maxVol) * volH;
      ctx.fillStyle = c.close >= c.open ? 'rgba(16, 185, 129, 0.25)' : 'rgba(244, 63, 94, 0.25)';
      ctx.fillRect(x - bodyW / 2, volTop + volH - h, bodyW, h);
    }

    // 4. Candlesticks
    this._avgRange = slice.reduce((a, k) => a + (k.high - k.low), 0) / Math.max(1, slice.length);
    for (let i = 0; i < slice.length; i++) {
      const c = slice[i];
      const x = xAt(i);
      const isUp = c.close >= c.open;
      const color = isUp ? '#22d3a6' : '#ff5c7a';

      const yHigh = priceToY(c.high);
      const yLow = priceToY(c.low);
      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);

      // Wick
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(x, yHigh);
      ctx.lineTo(x, yLow);
      ctx.stroke();

      // Body
      const top = Math.min(yOpen, yClose);
      const bh = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(x - bodyW / 2, top, bodyW, bh);

      // Candle name tag (D, H, S, M, E+, E-)
      if (this.options.showPatterns) {
        const info = classifyCandle(slice[i - 1], c, this._avgRange || 0);
        if (info) {
          ctx.save();
          ctx.font = 'bold 9px ui-monospace, monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = info.bias === 'up' ? '#22d3a6' : info.bias === 'down' ? '#ff5c7a' : '#94a3b8';
          const below = info.bias === 'up';
          ctx.fillText(info.tag, x, below ? yLow + 21 : yHigh - 20);
          ctx.restore();
        }
      }

      // Signal Marker overlay
      if (this.options.showMarkers) {
        const marker = this.signalMarkers.get(c.time);
        if (marker) {
          ctx.save();
          const isCall = marker.signal === 'CALL';
          const my = isCall ? yLow + 11 : yHigh - 11;
          ctx.fillStyle = isCall ? '#22d3a6' : '#ff5c7a';
          ctx.beginPath();
          if (isCall) {
            ctx.moveTo(x, my - 6);
            ctx.lineTo(x - 5, my + 3);
            ctx.lineTo(x + 5, my + 3);
          } else {
            ctx.moveTo(x, my + 6);
            ctx.lineTo(x - 5, my - 3);
            ctx.lineTo(x + 5, my - 3);
          }
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // 5. EMA 9 / 21 / 50 lines
    if (this.options.showEma && this.overlays) {
      const collectPts = (arr) => {
        const pts = [];
        for (let i = 0; i < slice.length; i++) {
          const v = arr?.[startGlobal + i];
          if (v != null) pts.push([xAt(i), priceToY(v)]);
        }
        return pts;
      };
      this._drawLine(collectPts(this.overlays.ema9), '#38bdf8', 1.5);
      this._drawLine(collectPts(this.overlays.ema21), '#f59e0b', 1.5);
      this._drawLine(collectPts(this.overlays.ema50), '#a855f7', 1.3);
    }

    // 6. Current Live Price Horizontal Dashed Line & Pill
    const latest = this.candles[this.candles.length - 1];
    if (latest) {
      const ly = Math.max(padTop, Math.min(padTop + priceH, priceToY(latest.close)));
      const liveColor = latest.close >= latest.open ? '#22d3a6' : '#ff5c7a';
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = liveColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, ly);
      ctx.lineTo(W - padRight, ly);
      ctx.stroke();
      ctx.setLineDash([]);

      // Price tag on Y axis
      ctx.fillStyle = liveColor;
      ctx.fillRect(W - padRight + 2, ly - 9, padRight - 4, 18);
      ctx.fillStyle = '#04121d';
      ctx.font = 'bold 10.5px ui-monospace, monospace';
      ctx.fillText(latest.close.toFixed(this.decimals), W - padRight + 6, ly + 3.5);
      ctx.restore();
    }

    // 7. Time axis labels along bottom
    ctx.fillStyle = '#64748b';
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    const labelEvery = Math.max(1, Math.floor(slice.length / (W < 500 ? 3 : 6)));
    for (let i = 0; i < slice.length; i += labelEvery) {
      const x = xAt(i);
      const t = new Date(slice[i].time * 1000);
      const lbl = t.toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', ...(t.getSeconds() ? { second: '2-digit' } : {}) });
      ctx.fillText(lbl, x, H - 8);
    }

    // Plain-language description of the hovered (or latest) candle
    if (this.onInfo && slice.length) {
      const k = this.hoverIndex !== null && slice[this.hoverIndex] ? this.hoverIndex : slice.length - 1, c = slice[k];
      const range = c.high - c.low, body = Math.abs(c.close - c.open);
      this.onInfo({
        candle: c,
        info: classifyCandle(slice[k - 1], c, this._avgRange || 0),
        bodyPct: range > 0 ? (100 * body) / range : 0,
        up: c.close >= c.open,
        hover: this.hoverIndex !== null
      });
    }

    // 8. Interactive Crosshair
    if (this.hoverIndex !== null && slice[this.hoverIndex]) {
      const cx = xAt(this.hoverIndex);
      const cy = this.hoverY !== null ? this.hoverY : priceToY(slice[this.hoverIndex].close);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, padTop);
      ctx.lineTo(cx, H - padBottom);
      ctx.moveTo(padLeft, cy);
      ctx.lineTo(W - padRight, cy);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawLine(pts, color, width) {
    if (!pts || pts.length < 2) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
    ctx.restore();
  }

  _drawDashedLevel(y, color, text, maxX) {
    const ctx = this.ctx;
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(10, y);
    ctx.lineTo(maxX, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.font = 'bold 10px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(text, 14, y - 4);
    ctx.restore();
  }
}

/**
 * Render Backtest Equity Curve onto a dedicated HTML5 Canvas
 */
function drawEquityCurve(canvas, points) {
  if (!canvas || !Array.isArray(points) || points.length < 2) return;
  const ctx = canvas.getContext('2d');
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const W = Math.max(280, Math.floor(rect.width - 20));
  const H = 140;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  canvas.style.width = `${W}px`;
  canvas.style.height = `${H}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.clearRect(0, 0, W, H);

  const vals = points.map((p) => p.equity);
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  if (min === max) {
    min -= 50;
    max += 50;
  }
  const pad = (max - min) * 0.12;
  min -= pad;
  max += pad;

  const padX = 10;
  const padY = 14;
  const plotW = W - padX * 2;
  const plotH = H - padY * 2;

  const toX = (i) => padX + (i / (points.length - 1)) * plotW;
  const toY = (v) => padY + ((max - v) / (max - min)) * plotH;

  // Baseline $1000 dashed reference
  const baseY = toY(1000);
  if (baseY >= padY && baseY <= H - padY) {
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.beginPath();
    ctx.moveTo(padX, baseY);
    ctx.lineTo(W - padX, baseY);
    ctx.stroke();
    ctx.restore();
  }

  const ending = vals[vals.length - 1];
  const strokeColor = ending >= 1000 ? '#22d3a6' : '#ff5c7a';

  // Area fill
  ctx.beginPath();
  points.forEach((p, i) => {
    const x = toX(i);
    const y = toY(p.equity);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.lineTo(toX(points.length - 1), H - padY);
  ctx.lineTo(toX(0), H - padY);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, padY, 0, H - padY);
  grad.addColorStop(0, ending >= 1000 ? 'rgba(16, 185, 129, 0.28)' : 'rgba(244, 63, 94, 0.28)');
  grad.addColorStop(1, 'rgba(16, 185, 129, 0.0)');
  ctx.fillStyle = grad;
  ctx.fill();

  // Line stroke
  ctx.beginPath();
  points.forEach((p, i) => {
    const x = toX(i);
    const y = toY(p.equity);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Labels
  ctx.fillStyle = '#94a3b8';
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillText(`$${max.toFixed(0)}`, padX + 2, 11);
  ctx.fillText(`$${min.toFixed(0)}`, padX + 2, H - 3);
  ctx.textAlign = 'right';
  ctx.fillStyle = strokeColor;
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.fillText(`Final: $${ending.toFixed(2)}`, W - padX - 2, 12);
}

if (typeof window !== 'undefined') {
  window.CandlestickChart = CandlestickChart;
  window.drawEquityCurve = drawEquityCurve;
}
if (typeof module !== 'undefined') module.exports = { classifyCandle };
