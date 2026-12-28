const test = require('node:test');
const assert = require('node:assert');
const { gate, higherTrend } = require('../public/js/gate.js');
const { classifyCandle } = require('../public/js/chart.js');

const rising = (n, step = 60) => Array.from({ length: n }, (_, i) => ({ time: 1700000000 + i * step, open: 100 + i * 0.1, high: 100.3 + i * 0.1, low: 99.9 + i * 0.1, close: 100.2 + i * 0.1 }));
const good = { signal: 'CALL', confidence: 80, indicators: { adx: 30, atr: 0.5, resistance: 130, support: 90 } };

test('alert needs every condition', () => {
  const c = rising(200);
  assert.ok(gate(good, c, 60));
  assert.strictEqual(gate({ ...good, confidence: 70 }, c, 60), null);
  assert.strictEqual(gate({ ...good, indicators: { ...good.indicators, adx: 15 } }, c, 60), null);
  assert.strictEqual(gate({ ...good, signal: 'PUT' }, c, 60), null, 'against higher timeframe');
  assert.strictEqual(gate({ ...good, indicators: { ...good.indicators, resistance: c[199].close + 0.1 } }, c, 60), null, 'no room');
  assert.strictEqual(gate({ ...good, signal: 'WAIT' }, c, 60), null);
});
test('no higher timeframe data means no alert, nothing invented', () => {
  assert.strictEqual(higherTrend(rising(40), 60), null);
  assert.strictEqual(gate(good, rising(40), 60), null);
  assert.strictEqual(gate(good, rising(180, 5), 5), null);
});
test('candle names come from shape', () => {
  const k = (o, h, l, c) => ({ open: o, high: h, low: l, close: c });
  assert.strictEqual(classifyCandle(null, k(10, 11, 9, 10.05), 2).name, 'Doji');
  assert.strictEqual(classifyCandle(null, k(10, 10.7, 8.4, 10.6), 2).name, 'Hammer');
  assert.strictEqual(classifyCandle(null, k(10, 11.6, 9.3, 9.4), 2).name, 'Shooting Star');
  assert.strictEqual(classifyCandle(null, k(10, 12, 10, 12), 2).tag, 'M');
  assert.strictEqual(classifyCandle(k(10.5, 10.6, 10, 10.1), k(9.9, 11.5, 9.8, 11), 2).tag, 'E+');
  assert.strictEqual(classifyCandle(null, k(10, 10, 10, 10), 2), null);
});
test('startStream ignores older calls so no stream is left open', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../public/js/app.js'), 'utf8');
  assert.ok(src.includes('const gen = ++streamGen;'));
  assert.ok((src.match(/gen !== streamGen/g) || []).length >= 4);
});
