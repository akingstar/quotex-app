// Paper trade bot for GitHub Actions. Only pairs listed in docs/data/quotex-assets.txt. No orders are ever placed.
const fs = require('fs');
const path = require('path');
const T = require('../docs/js/trade.js');
const Q = require('../public/js/quotexlist.js');

const FILE = path.join(__dirname, '../docs/data/trades.json');
const LIST = path.join(__dirname, '../docs/data/quotex-assets.txt');
const API = 'https://data-api.binance.vision/api/v3/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (u) => {
  const r = await fetch(API + u, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw Error('Binance ' + r.status);
  return r.json();
};
const conv = (k) => ({ t: k[0] / 1000, o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5], close: k[6] });
// closed candles only (the one still forming is dropped)
const closed = (rows, now) => rows.map(conv).filter((k) => k.close < now);

async function oneMinute(sym, fromMs) {
  const out = [];
  let start = Math.floor(fromMs / 60000) * 60000;
  for (let page = 0; page < 3; page++) {
    const rows = await get(`klines?symbol=${sym}&interval=1m&startTime=${start}&limit=1000`);
    out.push(...closed(rows, Date.now()));
    if (rows.length < 1000) break;
    start = rows[rows.length - 1][0] + 60000;
  }
  return out;
}

async function settle(db, now = Date.now()) {
  for (const tr of db.trades.filter((x) => x.status === 'OPEN')) {
    try {
      const res = T.evaluateTrade(tr, await oneMinute(tr.pair, tr.t));
      if (res.status === 'CLOSED') {
        Object.assign(tr, res, { closedAt: now });
        if (tr.R < 0) tr.tags = T.tagLoss(tr);
      }
    } catch (e) { console.log('settle', tr.pair, e.message); }
  }
}

async function scan(db, pairs, now = Date.now()) {
  const blocks = T.learnBlocks(db.trades);
  const prices = {};
  try { for (const x of await get('ticker/price?symbols=' + encodeURIComponent(JSON.stringify(pairs)))) prices[x.symbol] = +x.price; } catch (e) { console.log('price', e.message); }
  for (const sym of pairs) {
    const skip = (why) => { db.skips[why] = (db.skips[why] || 0) + 1; };
    try {
      if (db.trades.some((x) => x.pair === sym && x.status === 'OPEN')) { skip('is pair par trade pehle se khula hai'); continue; }
      const [a, b, c] = await Promise.all([`klines?symbol=${sym}&interval=5m&limit=300`, `klines?symbol=${sym}&interval=15m&limit=200`, `klines?symbol=${sym}&interval=1h&limit=200`].map(get));
      const c5 = closed(a, now);
      const sig = T.analyze({ c5, c15: closed(b, now), c1h: closed(c, now), now, price: prices[sym] });
      if (sig.decision === 'NO-TRADE') { skip(sig.blocks[0] || 'NO-TRADE'); continue; }
      const bar = c5[c5.length - 1].t, id = `${sym}|${bar}`;
      if (db.trades.some((x) => x.id === id)) continue;
      const rec = { id, pair: sym, side: sig.decision, entry: sig.entry, sl: sig.sl, tp1: sig.tp1, tp2: sig.tp2, risk: sig.risk, tp2R: sig.tp2R, score: sig.score, ctx: sig.ctx, reasons: sig.reasons, t: now, bar, status: 'OPEN' };
      const hit = T.blockedBy(rec, blocks);
      if (hit.length) { rec.shadow = true; rec.blockedBy = hit.map((h) => h.key); }
      db.trades.push(rec);
    } catch (e) { console.log(sym, e.message); }
  }
}

function load() {
  try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); return { trades: [], skips: {}, runs: 0, ...d }; } catch { return { trades: [], skips: {}, runs: 0 }; }
}
function save(db) { db.updated = Date.now(); db.trades = db.trades.slice(-3000); fs.writeFileSync(FILE, JSON.stringify(db)); }

async function main() {
  Q.set(fs.readFileSync(LIST, 'utf8'));
  const pairs = Q.symbols();
  const db = load();
  db.runs++;
  db.pairs = pairs.length;
  if (!pairs.length) { console.log('Quotex list khaali hai, kuch scan nahi hua'); save(db); return; }
  await get('time');
  const end = Date.now() + Number(process.env.TRADE_MINUTES || 25) * 60000;
  do {
    await settle(db);
    await scan(db, pairs);
    save(db);
    console.log('open', db.trades.filter((x) => x.status === 'OPEN').length, 'closed', db.trades.filter((x) => x.status === 'CLOSED').length);
    if (Date.now() + 300000 > end) break;
    await sleep(300000 - (Date.now() % 300000) + 20000);
  } while (Date.now() < end);
  await settle(db);
  save(db);
}
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { settle, scan, closed };
