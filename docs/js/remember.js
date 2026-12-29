// A refresh keeps the same page, choices, pair, timeframe and running scan.
(() => {
  const K = 'ui:' + location.pathname;
  let s = {};
  try { s = JSON.parse(localStorage.getItem(K)) || {}; } catch {}
  const put = () => { try { localStorage.setItem(K, JSON.stringify(s)); } catch {} };
  const pick = (e) => e.target.closest?.('.tf-btn,.watch-item,#go');
  document.addEventListener('click', (e) => {
    const t = pick(e);
    if (!t) return;
    if (t.id === 'go') s.go = 1;
    else if (t.dataset.tf) s.tf = t.dataset.tf;
    else s.pair = t.dataset.symbol;
    put();
  }, true);
  document.addEventListener('change', (e) => {
    if (e.target.id && e.target.type !== 'file') { (s.v ??= {})[e.target.id] = e.target.value; put(); }
  }, true);
  // Only act when something differs, so a page that already restored itself is not reloaded again.
  addEventListener('load', () => setTimeout(() => {
    for (const [id, v] of Object.entries(s.v || {})) {
      const el = document.getElementById(id);
      if (el && el.value !== v) { el.value = v; el.dispatchEvent(new Event('change')); }
    }
    const active = document.querySelector('.watch-item.active');
    if (s.pair && active && active.dataset.symbol !== s.pair) document.querySelector(`.watch-item[data-symbol="${s.pair}"]`)?.click();
    const tf = document.querySelector('.tf-btn.active');
    if (s.tf && tf && tf.dataset.tf !== s.tf) document.querySelector(`.tf-btn[data-tf="${s.tf}"]`)?.click();
    if (s.go) document.getElementById('go')?.click();
  }, 1200));
})();
