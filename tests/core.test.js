const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../docs/js/core.js'), 'utf8');
const { features, learn, low } = new Function(src + ';return {features,learn,low}')();

let s = 7;
const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
let p = 100;
const candles = Array.from({ length: 1500 }, (_, i) => {
  const o = p;
  p += r() - 0.5;
  return { t: 1700000000 + i * 60, o, c: p, h: Math.max(o, p) + r() * 0.2, l: Math.min(o, p) - r() * 0.2 };
});

test('features never use future candles', () => {
  const all = features(candles);
  for (const n of [100, 777, 1200]) assert.deepStrictEqual(features(candles.slice(0, n))[n - 1], all[n - 1]);
});
test('ICT events appear', () => {
  const F = features(candles);
  for (const [k, v] of [['br', 'bosUp'], ['br', 'chochDn'], ['sweep', 'highSweep'], ['fvg', 'bull']])
    assert.ok(F.some((f) => f[k] === v), k + ' ' + v);
});
test('learning keeps test data separate and in range', () => {
  for (const x of learn(candles, features(candles))) assert.ok(x.test.p >= 0 && x.test.p <= 100 && x.val.t <= 300);
});
test('lower bound is cautious', () => assert.ok(low(30, 50) < 60 && low(0, 0) === 0));
test('walk-forward windows cannot see later data', () => {
  const later = candles.map((k, i) => (i > 900 ? { ...k, o: k.c, c: k.o } : k));
  const a = learn(candles, features(candles));
  const b = learn(later, features(later));
  for (const x of a) assert.deepStrictEqual(x.folds[0], b.find((y) => y.name === x.name).folds[0]);
});
