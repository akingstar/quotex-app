// One record store and one settlement for AI Lab and Top 3. Records are never deleted.
let db = null;
const api = async (u) => { const r = await fetch('https://data-api.binance.vision/api/v3/' + u, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw Error('Binance ' + r.status); return r.json(); };
const tx = (mode, fn) => new Promise((res) => { if (!db) return res(); const t = db.transaction('r', mode), q = fn(t.objectStore('r')); t.oncomplete = () => res(q.result); t.onerror = t.onabort = () => res(); });
const addRec = (x) => tx('readwrite', (o) => o.add(x, recKey(x))); // first write wins
const allRecs = async () => (await tx('readonly', (o) => o.getAll())) || [];
const ready = new Promise((res) => { const q = indexedDB.open('top3', 1); q.onupgradeneeded = () => q.result.createObjectStore('r'); q.onsuccess = () => { db = q.result; res(); }; q.onerror = () => res(); }).then(async () => {
  for (const key of ['top3-v1', 'ailab-v1']) {
    let old = [];
    try { old = JSON.parse(localStorage.getItem(key)) || []; } catch {}
    for (const x of old) await addRec({ ...x, bar: x.bar ?? x.t, dur: x.dur ?? x.tf, kind: 'legacy' });
  }
});
async function settleAll() {
  for (const x of (await allRecs()).filter((x) => x.kind === 'live' && !x.res && Date.now() > x.exp + 2000)) {
    try {
      const r = await api(`aggTrades?symbol=${x.s}&startTime=${x.exp - maxAge(x.dur)}&endTime=${x.exp}&limit=1000`);
      const q = r.length < 1000 ? priceAt(r, x.exp, maxAge(x.dur)) : null;
      x.exit = q?.p ?? null;
      x.res = result(x.sig, x.entry, x.exit);
    } catch (e) {
      if (Date.now() - x.exp < 6e5) continue;
      x.res = 'UNVERIFIED';
    }
    await tx('readwrite', (o) => o.put(x, recKey(x)));
  }
}
const COLS = ['at', 's', 'dur', 'bar', 'sig', 'rule', 'regime', 'raw', 'entry', 'exit', 'res', 'kind'];
function exportCsv(list) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([[COLS, ...list.map((x) => COLS.map((c) => x[c] ?? ''))].map((r) => r.join(',')).join('\n')], { type: 'text/csv' }));
  a.download = 'records.csv';
  a.click();
}
// Imported rows are kept for viewing only: kind "imported" never trains the app.
async function importCsv(file) {
  const [head, ...rows] = (await file.text()).trim().split('\n').map((l) => l.split(','));
  for (const r of rows) {
    const x = Object.fromEntries(head.map((h, i) => [h, r[i]]));
    if (x.s && x.bar) await addRec({ ...x, dur: +x.dur, bar: +x.bar, at: +x.at, kind: 'imported' });
  }
}
function lessonsHtml(list, pay) {
  const off = lessons(list, 10000 / (100 + pay));
  const cal = curve(list).map((b) => `${b.from}-${b.from + 10}%: asli ${b.actual.toFixed(0)}% (${b.n})`).join(', ');
  return `<b>App ne kya sikha</b><br>${off.length ? off.map((o) => `Band kiya: ${o.rule}, ${o.dur}s, ${o.regime} market. ${o.w}/${o.n} jeeta.`).join('<br>') : 'Abhi kuch nahi: kisi rule ko band karne ke liye ek halat mein 20+ haar-jeet wale result chahiye.'}<br><small>Calibration (backtest % vs asli): ${cal || '30+ results ke baad'}</small>`;
}
