// Runs the server's API routes inside the browser, for GitHub Pages.
const { handleApiRequest } = require('../src/routes/api');
const market = require('../src/market/marketService');
const KEY = 'qx-history';
try { market.signalHistory = JSON.parse(localStorage.getItem(KEY)) || []; } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(market.signalHistory)); } catch {} };
// Same watchlist refresh the Node server runs, so GitHub Pages gets every pair too.
market.refreshLiveTickers();
setInterval(() => market.refreshLiveTickers(), 5000);
const realFetch = window.fetch.bind(window);

function call(url, init, onStart, onWrite, onEnd) {
  const on = {};
  const req = { method: init.method || 'GET', url, headers: {}, destroy() {},
    on(name, fn) { on[name] = fn; return req; } };
  let status = 200;
  const res = { writeHead(s) { status = s; onStart(s); }, write: onWrite,
    end(body) { onEnd(status, body); }, on() {} };
  Promise.resolve(handleApiRequest(req, res)).catch((e) => onEnd(500, JSON.stringify({ error: e.message })));
  setTimeout(() => {
    if (init.body && on.data) on.data(init.body);
    if (on.end) on.end();
  }, 0);
  return () => on.close && on.close();
}

window.fetch = (input, init = {}) => {
  if (typeof input !== 'string' || !input.startsWith('/api/')) return realFetch(input, init);
  return new Promise((resolve) => call(input, init, () => {}, () => {},
    (status, body) => { save(); resolve(new Response(body || null, { status })); }));
};

window.EventSource = class {
  constructor(url) {
    this.listeners = {};
    this.stop = call(url, {}, () => {}, (frame) => {
      const m = /^event: (.*)\ndata: (.*)\n\n$/.exec(frame);
      if (m && this.listeners[m[1]]) this.listeners[m[1]]({ data: m[2] });
    }, () => {});
  }
  addEventListener(name, fn) { this.listeners[name] = fn; }
  close() { this.stop(); }
};
