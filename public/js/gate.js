// Alert gate: only a strong technical setup raises a popup. Pure functions, tested in Node.
(function (root) {
  const ema = (v, n) => v.reduce((e, x, i) => (i ? e + (x - e) * (2 / (n + 1)) : x), v[0]);
  // Trend of a slower timeframe built from the candles already on screen (never invented).
  function higherTrend(candles, tfSec) {
    if (!candles || candles.length < 60) return null;
    const size = Math.max(300, tfSec * 5), blocks = [];
    let key = null;
    for (const c of candles) {
      const k = Math.floor(c.time / size);
      if (k !== key) { blocks.push(c.close); key = k; } else blocks[blocks.length - 1] = c.close;
    }
    blocks.pop(); // last block is still forming
    if (blocks.length < 25) return null;
    const a = ema(blocks, 9), b = ema(blocks, 21);
    return a > b ? 'up' : a < b ? 'down' : null;
  }
  // Returns the list of reasons if every condition holds, otherwise null.
  function gate(pred, candles, tfSec) {
    const sig = pred && pred.signal;
    if (sig !== 'CALL' && sig !== 'PUT') return null;
    const ind = pred.indicators || {}, up = sig === 'CALL', price = candles && candles.length ? candles[candles.length - 1].close : null;
    if ((pred.confidence || 0) < 75) return null;
    if (!(ind.adx >= 25)) return null;
    const htf = higherTrend(candles, tfSec);
    if (htf !== (up ? 'up' : 'down')) return null;
    if (price != null && ind.atr > 0) {
      const room = up ? ind.resistance - price : price - ind.support;
      if (Number.isFinite(room) && room < 0.5 * ind.atr) return null;
    }
    return [
      `Indicator score ${pred.confidence} (probability nahi)`,
      `ADX ${Number(ind.adx).toFixed(0)}: market trend mein hai`,
      `Bade timeframe ka trend bhi ${up ? 'upar' : 'neeche'} ki taraf`,
      'Aage ka S/R level door hai'
    ];
  }
  const api = { gate, higherTrend };
  if (typeof module !== 'undefined') module.exports = api; else root.TechGate = api;
})(typeof window !== 'undefined' ? window : globalThis);
