// Popup for a new signal. Works while the page is open. Shows what the signal is and why.
(() => {
  const css = `.sa-box{position:fixed;left:8px;right:8px;top:8px;z-index:9999;display:flex;flex-direction:column;gap:8px;pointer-events:none}
.sa-card{pointer-events:auto;background:#1d1539;border:2px solid #a855f7;border-radius:14px;padding:12px;color:#f1f5f9;font:14px system-ui;box-shadow:0 8px 30px #000a;max-width:520px;margin:auto;width:100%}
.sa-card.CALL{border-color:#22d3a6}.sa-card.PUT{border-color:#ff5c7a}
.sa-big{font-size:26px;font-weight:800}.CALL .sa-big{color:#22d3a6}.PUT .sa-big{color:#ff5c7a}
.sa-card small{color:#a5b4fc;display:block;margin-top:6px}.sa-x{float:right;background:none;border:0;color:#fff;font-size:18px}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const box = document.createElement('div'); box.className = 'sa-box'; document.body.appendChild(box);
  const esc = (t) => String(t ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  // Browsers only allow the permission prompt after a tap.
  addEventListener('click', () => { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); }, { once: true });
  window.SignalAlert = {
    // sig: { signal, symbol, expiry, entry, rule, why: [..], note }
    show(sig) {
      const card = document.createElement('div');
      card.className = 'sa-card ' + sig.signal;
      card.innerHTML = `<button class="sa-x" aria-label="close">×</button>
        <div><span class="sa-big">${esc(sig.signal)}</span> <b>${esc(sig.symbol)}</b> · expiry ${esc(sig.expiry)}</div>
        <div>Entry price: <b>${esc(sig.entry)}</b> · Rule: ${esc(sig.rule)}</div>
        <div>${(sig.why || []).slice(0, 3).map((w) => '• ' + esc(w)).join('<br>')}</div>
        <small>${esc(sig.note || 'Yeh andaza hai, jeetne ki guarantee nahi. Demo hi rakho.')}</small>`;
      card.querySelector('.sa-x').onclick = () => card.remove();
      box.prepend(card);
      setTimeout(() => card.remove(), 20000);
      while (box.children.length > 3) box.lastChild.remove();
      try {
        if ('Notification' in window && Notification.permission === 'granted' && document.hidden)
          new Notification(`${sig.signal} ${sig.symbol}`, { body: `Expiry ${sig.expiry}, entry ${sig.entry}. ${sig.rule}` });
      } catch {}
      try { navigator.vibrate && navigator.vibrate(200); } catch {}
    }
  };
})();
