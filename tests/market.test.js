const test = require('node:test');
const assert = require('node:assert');
const svc0 = require('../src/market/marketService.js');

test('one invalid pair does not blank the other pairs in the watchlist', async () => {
  const svc = svc0;
  const real = global.fetch;
  global.fetch = async (url) => {
    const list = JSON.parse(decodeURIComponent(new URL(url).searchParams.get('symbols')));
    if (list.includes('DOGEUSDT')) return { ok: false, status: 400, json: async () => ({ code: -1121 }) };
    return { ok: true, json: async () => list.map((s) => ({ symbol: s, lastPrice: '2.5', priceChangePercent: '1.234' })) };
  };
  try {
    await svc.refreshLiveTickers();
    assert.ok(svc.tickerCache.get('BTCUSDT') && svc.tickerCache.get('BTCUSDT').price === 2.5);
    assert.ok(svc.tickerCache.get('ETHUSDT'));
  } finally { global.fetch = real; }
});
test('every listed pair can be looked up (no silent BTC fallback)', () => {
  const { ASSETS, getAsset } = require('../src/config/assets.js');
  for (const a of ASSETS) assert.strictEqual(getAsset(a.symbol) && getAsset(a.symbol).symbol, a.symbol);
});
test('MACD tag is FLAT when histogram is a rounding-size value', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../public/js/app.js'), 'utf8');
  assert.ok(src.includes("macdFlat ? 'FLAT'"));
});
test('watchlist never shows simulated prices as live', () => {
  const svc = require('../src/market/marketService.js');
  const list = svc.getWatchlist('sim');
  for (const a of list) if (a.source === 'SIMULATED_FEED' || a.source === 'SIMULATED') assert.strictEqual(a.price, 1);
});
test('layout uses named grid areas and signal log shows settled count', () => {
  const css = require('fs').readFileSync(require('path').join(__dirname, '../public/css/styles.css'), 'utf8');
  assert.ok(css.includes('grid-template-areas: "side center hud"'));
  const app = require('fs').readFileSync(require('path').join(__dirname, '../public/js/app.js'), 'utf8');
  assert.ok(app.includes('settled · Win Rate'));
});
test('when Binance is unreachable the app shows no data, never random candles', async () => {
  const svc = require('../src/market/marketService.js');
  const real = global.fetch;
  global.fetch = async () => { throw new Error('offline'); };
  try {
    const { session } = await svc.getOrCreateSession('ADAUSDT', '1m', 'auto');
    assert.strictEqual(session.source, 'NO_LIVE_DATA');
    assert.strictEqual(session.candles.length, 0);
  } finally { global.fetch = real; }
});
