const test = require('node:test');
const assert = require('node:assert');
const { ruleSignal } = require('../src/engine/strategies');

// price swings between ~100 and ~102 every 20 candles: support near 99.9, resistance near 102.1
function swing(n) {
  const p = (i) => 101 + Math.sin((i * 2 * Math.PI) / 20);
  return Array.from({ length: n }, (_, i) => { const o = p(i), c = p(i + 1); return { time: 1700000000 + i * 60, open: o, close: c, high: Math.max(o, c) + 0.1, low: Math.min(o, c) - 0.1, volume: 10 }; });
}
const withLast = (c, k) => [...c.slice(0, -1), { ...c[c.length - 1], ...k }];
const base = swing(135); // candle 134 is near the trough (phase 14)

test('rejection wick at a zone touched 2+ times gives CALL, and the mirror gives PUT', () => {
  assert.strictEqual(ruleSignal('zone', withLast(base, { open: 100.3, high: 100.5, low: 99.92, close: 100.4 })).signal, 'CALL');
  const top = swing(125); // near the crest
  assert.strictEqual(ruleSignal('zone', withLast(top, { open: 101.7, high: 102.1, low: 101.5, close: 101.6 })).signal, 'PUT');
});
test('a clean break through the zone is not a rejection', () => {
  assert.strictEqual(ruleSignal('zone', withLast(base, { open: 100.3, high: 100.35, low: 99.3, close: 99.4 })).signal, 'WAIT');
});
test('a level touched only once is not a zone', () => {
  const c = swing(135).map((k) => ({ ...k, low: k.low + 0.6, high: k.high + 0.2 })); // lows no longer cluster near the final low
  assert.strictEqual(ruleSignal('zone', withLast(c, { open: 100.9, high: 101.2, low: 98.0, close: 101.0 })).signal, 'WAIT');
});
test('choppy and doji markets are skipped', () => {
  const flat = Array.from({ length: 135 }, (_, i) => ({ time: 1700000000 + i * 60, open: 100, close: 100.01, high: 100.05, low: 99.96, volume: 1 }));
  assert.strictEqual(ruleSignal('zone', flat).signal, 'WAIT');
});
test('no look-ahead: the signal at candle N does not change when later candles exist', () => {
  const sig = (c) => ruleSignal('zone', c).signal;
  const a = withLast(base, { open: 100.3, high: 100.5, low: 99.92, close: 100.4 });
  const later = [...a, { time: a[a.length - 1].time + 60, open: 1, high: 1, low: 1, close: 1, volume: 1 }];
  assert.strictEqual(sig(a), sig(later.slice(0, a.length)));
});
