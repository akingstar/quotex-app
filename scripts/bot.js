// Paper-signal bot for GitHub Actions. No orders are ever placed.
const fs = require('fs');
const path = require('path');
const P = require('../docs/js/paper.js');
const core = fs.readFileSync(path.join(__dirname, '../docs/js/core.js'), 'utf8');
const { features, learn } = new Function(core + ';return {features,learn}')();

const FILE = path.join(__dirname, '../docs/data/bot.json');
const PAIRS = 'BTC ETH SOL BNB XRP DOGE ADA TRX LINK AVAX'.split(' ').map((c) => c + 'USDT');
const BE = 10000 / 185, DUR = 60, cache = {};
let log = [];
try { log = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
// Change scripts/config.json: days = history to study (1-30), minBacktest = only rules above this %.
let cfg = {};
try { cfg = require('./config.json'); } catch {}
const DAYS = Math.min(30, Math.max(1, Number(cfg.days) || 7));
const MIN = Math.max(BE, Number(cfg.minBacktest) || 0);
const KEEP = DAYS * 1440;
const HB = path.join(__dirname, '../docs/data/heartbeat.json');
let scans = 0;
const beat = () => fs.writeFileSync(HB, JSON.stringify({ at: Date.now(), scans, records: log.length, days: DAYS, minBacktest: MIN }));
const save = () => fs.writeFileSync(FILE, JSON.stringify(log.slice(-5000)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (u) => {
  const r = await fetch('https://data-api.binance.vision/api/v3/' + u, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw Error('Binance ' + r.status);
  return r.json();
};

async function candles(s) {
  const old = cache[s] || [];
  let pages;
  if (old.length) pages = [await get(`klines?symbol=${s}&interval=1m&limit=10`)];
  else {
    pages = [];
    let end = Date.now();
    for (let left = KEEP; left > 0; left -= 1000) {
      const page = await get(`klines?symbol=${s}&interval=1m&limit=1000&endTime=${end}`);
      if (!page.length) break;
      pages.push(page);
      end = page[0][0] - 1;
    }
  }
  const m = new Map(old.map((k) => [k.t, k]));
  for (const k of pages.flat()) if (k[6] < Date.now()) m.set(k[0] / 1000, { t: k[0] / 1000, o: +k[1], h: +k[2], l: +k[3], c: +k[4] });
  return (cache[s] = [...m.values()].sort((a, b) => a.t - b.t).slice(-KEEP));
}

async function settle() {
  for (const x of log.filter((x) => !x.res && Date.now() > x.exp + 2000)) {
    try {
      let q = null;
      for (const span of [3000, 300]) {
        const r = await get(`aggTrades?symbol=${x.s}&startTime=${x.exp - span}&endTime=${x.exp}&limit=1000`);
        if (r.length < 1000) { q = P.priceAt(r, x.exp, 3000); break; }
      }
      x.exit = q ? q.p : null;
      x.res = P.result(x.sig, x.entry, x.exit);
    } catch (e) {
      if (Date.now() - x.exp > 36e5) x.res = 'UNVERIFIED';
    }
  }
}

async function scan(bar) {
  const off = P.lessons(log, BE), found = [];
  for (const s of PAIRS) {
    try {
      const c = await candles(s);
      if (c.length < 500 || c[c.length - 1].t !== bar - DUR) continue;
      const F = features(c), f = F[F.length - 1], regime = f.adx + '/' + f.trend;
      // Rule is chosen ONLY on the validation window and must also win in >=3 of 4 rolling
      // walk-forward windows. The test window is not used for selection (no peeking).
      // Lower bound uses z=2.9 because many rules x pairs are compared at once.
      const r = learn(c, F).find((r) => r.good >= 3 && r.val.t >= 30 && P.strictLow(r.val.w, r.val.t) > MIN && r.fn(f) && !P.isOff(off, r.name, DUR, regime));
      if (r) found.push({ s, sig: r.fn(f) === 'up' ? 'CALL' : 'PUT', rule: r.name, regime, raw: r.val.p, folds: r.good, score: P.strictLow(r.val.w, r.val.t) });
    } catch (e) { console.log(s, e.message); }
  }
  for (const x of found.sort((a, b) => b.score - a.score).slice(0, 3)) {
    const [t] = await get(`aggTrades?symbol=${x.s}&limit=1`);
    if (P.isLate(Date.now(), bar * 1000, DUR) || Date.now() - t.T > 3000) continue;
    delete x.score;
    x.folds = x.folds;
    const rec = { ...x, dur: DUR, bar, kind: 'live', entry: +t.p, at: t.T, exp: t.T + DUR * 1000 };
    if (!log.some((y) => P.recKey(y) === P.recKey(rec))) log.push(rec);
  }
}

(async () => {
  const end = Date.now() + Number(process.env.BOT_MINUTES || 20) * 60000;
  console.log('history days', DAYS, 'min backtest %', MIN.toFixed(1));
  await get('time'); // fail the run visibly if Binance cannot be reached
  for (const s of PAIRS) await candles(s).catch((e) => console.log(s, e.message));
  while (Date.now() < end) {
    await sleep(60000 - (Date.now() % 60000) + 1500);
    try { await settle(); await scan(Math.floor(Date.now() / 60000) * 60); scans++; save(); beat(); }
    catch (e) { console.log(e.message); }
    console.log('records', log.length);
  }
  await sleep(65000);
  await settle();
  save();
  beat();
})().catch((e) => { console.error(e); process.exit(1); });
