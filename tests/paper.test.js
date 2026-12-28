const test = require('node:test');
const assert = require('node:assert');
const P = require('../docs/js/paper.js');

test('entry and exit use the last real trade, never a later one', () => {
  const t = [{ T: 1000, p: '5' }, { T: 2000, p: '6' }, { T: 2001, p: '9' }];
  assert.strictEqual(P.priceAt(t, 2000, 500).p, 6);
  assert.strictEqual(P.priceAt(t, 9000, 500), null);
});
test('missing price is UNVERIFIED, never WIN or LOSS', () => {
  assert.strictEqual(P.result('CALL', 5, null), 'UNVERIFIED');
  assert.strictEqual(P.result('PUT', 5, 4), 'WIN');
  assert.strictEqual(P.result('CALL', 5, 5), 'DRAW');
});
test('late and stale signals are rejected at candle boundaries', () => {
  assert.ok(!P.isLate(61000, 60000, 60));
  assert.ok(P.isLate(70000, 60000, 60));
  assert.ok(P.isStale({ T: 1000 }, 5000) && P.isStale(undefined, 1));
});
test('same pair, expiry and candle has one key', () => {
  assert.strictEqual(P.recKey({ s: 'A', dur: 5, bar: 10, at: 1 }), P.recKey({ s: 'A', dur: 5, bar: 10, at: 2 }));
});
test('calibration needs 30 live results, Brier and drawdown are right', () => {
  const list = Array.from({ length: 30 }, (_, i) => ({ kind: 'live', raw: 60, bar: i, res: i < 15 ? 'WIN' : 'LOSS' }));
  assert.strictEqual(P.calibrate(list.slice(1), 60), null);
  assert.strictEqual(P.calibrate(list, 60), 0.5);
  assert.ok(Math.abs(P.brier(list, 'raw') - 0.26) < 1e-9);
  assert.ok(P.stats(list, 85).dd > 14.9);
  assert.ok(P.strictLow(60, 100) < 54);
});
test('a losing rule is switched off per regime, unverified rows are ignored', () => {
  const row = (res) => ({ kind: 'live', rule: 'r', dur: 60, regime: 'flat/up', res, raw: 60 });
  const bad = Array.from({ length: 30 }, (_, i) => row(i < 6 ? 'WIN' : 'LOSS'));
  assert.ok(P.isOff(P.lessons(bad, 54), 'r', 60, 'flat/up'));
  assert.ok(!P.isOff(P.lessons(bad, 54), 'r', 60, 'trending/up'));
  assert.strictEqual(P.lessons(Array(50).fill(row('UNVERIFIED')), 54).length, 0);
  assert.strictEqual(P.curve(bad)[0].actual, 20);
});
test('bot selection never reads the test window', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../scripts/bot.js'), 'utf8');
  const pick = src.slice(src.indexOf('const r = learn'), src.indexOf('if (r) found.push'));
  assert.ok(!/\.test\./.test(pick), 'selection must not use test window');
});
test('verified best needs 20 settled results and ranks by lower bound', () => {
  const L = Array.from({ length: 25 }, (_, i) => ({ kind: 'live', s: 'A', rule: 'R', dur: 60, res: i < 18 ? 'WIN' : 'LOSS' }));
  assert.strictEqual(P.verifiedRank(L, 20).length, 1);
  assert.strictEqual(P.verifiedRank(L.slice(0, 10), 20).length, 0);
  assert.strictEqual(P.verifiedRank([{ kind: 'live', s: 'A', rule: 'R', dur: 60, res: 'UNVERIFIED' }], 1).length, 0);
});
test('bot records rank the same way as phone records', () => {
  const bot = Array.from({ length: 25 }, (_, i) => ({ kind: 'live', s: 'BTCUSDT', rule: 'R', dur: 60, res: i < 19 ? 'WIN' : 'LOSS' }));
  assert.strictEqual(P.verifiedRank(bot, 20).length, 1);
});
test('group stats count only settled rows per group', () => {
  const L = [{ s: 'A', bar: 1, res: 'WIN' }, { s: 'A', bar: 2, res: 'LOSS' }, { s: 'B', bar: 3, res: 'UNVERIFIED' }, { s: 'B', bar: 4, res: 'WIN' }];
  const g = P.groupStats(L, 's', 85);
  assert.strictEqual(g.find((x) => x.name === 'A').n, 2);
  assert.strictEqual(g.find((x) => x.name === 'B').n, 1);
});
test('learning trend needs 100 settled and says unclear for small differences', () => {
  const mk = (n, winRate, start) => Array.from({ length: n }, (_, i) => ({ kind: 'live', at: start + i, res: i / n < winRate ? 'WIN' : 'LOSS' }));
  assert.strictEqual(P.trend(mk(50, 0.5, 0)).ok, false);
  const same = [...mk(100, 0.5, 0), ...mk(100, 0.52, 1000)];
  assert.strictEqual(P.trend(same).clear, false);
  const big = [...mk(300, 0.4, 0), ...mk(300, 0.7, 1000)];
  assert.strictEqual(P.trend(big).clear, true);
});
