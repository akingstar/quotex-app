const test = require('node:test');
const assert = require('node:assert');
const Q = require('../public/js/quotexlist.js');

test('only pairs the user listed are marked Quotex; OTC is kept apart', () => {
  Q.set('BTC/USD\nEthereum\nDogecoin (OTC)\nEUR/USD\n# comment\nBNBUSD');
  assert.strictEqual(Q.kind('BTCUSDT'), 'regular');
  assert.strictEqual(Q.kind('ETHUSDT'), 'regular');
  assert.strictEqual(Q.kind('BNBUSDT'), 'regular');
  assert.strictEqual(Q.kind('DOGEUSDT'), 'otc');
  assert.strictEqual(Q.kind('SOLUSDT'), null);
  assert.strictEqual(Q.count(), 3);
});
test('empty list marks nothing, and look-alike names do not match', () => {
  Q.set('');
  assert.strictEqual(Q.kind('BTCUSDT'), null);
  Q.set('UNITED STATES\nOPEN\nADAPTER');
  for (const s of ['UNIUSDT', 'OPUSDT', 'ADAUSDT']) assert.strictEqual(Q.kind(s), null);
});
test('the name shown is the one the user wrote, and OTC is never traded', () => {
  Q.set('BTC/USD\nDogecoin (OTC)\nEthereum');
  assert.strictEqual(Q.label('BTCUSDT'), 'BTC/USD');
  assert.strictEqual(Q.label('ETHUSDT'), 'Ethereum');
  assert.deepStrictEqual(Q.symbols().sort(), ['BTCUSDT', 'ETHUSDT']);
});
