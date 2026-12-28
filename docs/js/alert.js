// Popup for a new signal. Works while the page is open. Shows what the signal is and why.
(() => {
  const css = `.sa-box{position:fixed;left:8px;right:8px;top:8px;z-index:9999;display:flex;flex-direction:column;gap:8px;pointer-events:none}
.sa-card{pointer-events:auto;background:#1d1539;border:2px solid #a855f7;border-radius:14px;padding:12px;color:#f1f5f9;font:14px system-ui;box-shadow:0 8px 30px #000a;max-width:520px;margin:auto;width:100%}
.sa-card.CALL{border-color:#22d3a6}.sa-card.PUT{border-color:#ff5c7a}
.sa-big{font-size:44px;font-weight:800;line-height:1.1}.CALL .sa-big{color:#22d3a6}.PUT .sa-big{color:#ff5c7a}
.sa-card small{color:#a5b4fc;display:block;margin-top:6px}.sa-x{float:right;background:none;border:0;color:#fff;font-size:18px}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const box = document.createElement('div'); box.className = 'sa-box'; document.body.appendChild(box);
  const esc = (t) => String(t ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  // Browsers only allow the permission prompt after a tap.
  addEventListener('click', () => { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); }, { once: true });
  const secs = (e) => { const m = /(\d+)\s*(s|m)/i.exec(String(e)); return m ? +m[1] * (m[2].toLowerCase() === 'm' ? 60 : 1) : 60; };
  window.SignalAlert = {
    // sig: { signal, symbol, expiry, entry, rule, why: [..], note }
    show(sig) {
      const exp = secs(sig.expiry), win = Math.min(15, Math.max(3, Math.round(exp * 0.25))), born = Date.now();
      const card = document.createElement('div');
      card.className = 'sa-card ' + sig.signal;
      card.innerHTML = `<button class="sa-x" aria-label="close">×</button>
        <div class="sa-big">${esc(sig.signal)} <span style="font-size:20px">${esc(sig.symbol)}</span></div>
        <div class="sa-clock" style="font-size:20px;font-weight:700;margin:4px 0"></div>
        <div>Expiry <b>${esc(sig.expiry)}</b> · Signal ke waqt ka price <b>${esc(sig.entry)}</b></div>
        <div>Rule: ${esc(sig.rule)}</div>
        <div style="margin-top:4px">${(sig.why || []).slice(0, 3).map((w) => '• ' + esc(w)).join('<br>')}</div>
        <small>Quotex mein yeh pair ya uska price alag ho sakta hai (yeh Binance ka signal hai, OTC ka nahi). ${esc(sig.note || 'Jeetne ki guarantee nahi. Demo account par hi try karo.')}</small>`;
      const clock = card.querySelector('.sa-clock');
      const tick = () => {
        const left = win - (Date.now() - born) / 1000;
        if (left > 0) clock.textContent = `Entry ke liye ${Math.ceil(left)} sec baaki`;
        else { clock.textContent = 'Waqt nikal gaya: ab mat lo'; card.style.opacity = '.5'; clearInterval(iv); }
      };
      const iv = setInterval(tick, 250); tick();
      card.querySelector('.sa-x').onclick = () => { clearInterval(iv); card.remove(); };
      box.prepend(card);
      setTimeout(() => { clearInterval(iv); card.remove(); }, 30000);
      while (box.children.length > 3) box.lastChild.remove();
      try {
        if ('Notification' in window && Notification.permission === 'granted' && document.hidden)
          new Notification(`${sig.signal} ${sig.symbol}`, { body: `Expiry ${sig.expiry}, entry ${sig.entry}. ${sig.rule}` });
      } catch {}
      try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch {}
    }
  };
})();
