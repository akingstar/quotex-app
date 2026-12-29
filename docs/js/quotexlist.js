// "Is this pair on Quotex?" comes ONLY from a list the user pastes or puts in data/quotex-assets.txt.
// Nothing is guessed. OTC names are kept apart because OTC prices are not the real market's.
(function (root) {
  const NAMES = {
    BTC: ['bitcoin'], ETH: ['ethereum'], SOL: ['solana'], BNB: ['binancecoin', 'bnb'], XRP: ['ripple'], DOGE: ['dogecoin'],
    ADA: ['cardano'], TRX: ['tron'], LINK: ['chainlink'], AVAX: ['avalanche'], DOT: ['polkadot'], LTC: ['litecoin'],
    BCH: ['bitcoincash'], SHIB: ['shibainu'], UNI: ['uniswap'], ATOM: ['cosmos'], XLM: ['stellar'], NEAR: ['nearprotocol'],
    APT: ['aptos'], ARB: ['arbitrum'], OP: ['optimism'], FIL: ['filecoin'], INJ: ['injective'], SUI: ['sui'],
    PEPE: ['pepe'], TON: ['toncoin', 'ton'], ETC: ['ethereumclassic'], AAVE: ['aave'], HBAR: ['hedera'], ICP: ['internetcomputer']
  };
  function parse(text) {
    const regular = new Set(), otc = new Set(), labels = {};
    for (const raw of String(text || '').split(/[\n,;]+/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const isOtc = /otc/i.test(line);
      const clean = line.replace(/otc/gi, '').replace(/[^a-z]/gi, '').toLowerCase();
      for (const [base, names] of Object.entries(NAMES)) {
        const b = base.toLowerCase();
        const hit = clean === b || clean === b + 'usd' || clean === b + 'usdt' || names.some((n) => clean === n || clean === n + 'usd');
        if (hit) { (isOtc ? otc : regular).add(base); if (!isOtc && !labels[base]) labels[base] = line; }
      }
    }
    return { regular, otc, labels };
  }
  const KEY = 'quotexList';
  let lists = parse('');
  let version = 0;
  const api = {
    parse,
    get version() { return version; },
    kind(symbol) {
      const base = String(symbol).replace(/USDT$/, '');
      return lists.regular.has(base) ? 'regular' : lists.otc.has(base) ? 'otc' : null;
    },
    count() { return lists.regular.size; },
    // The name exactly as the user wrote it from the Quotex app, so it can be found there easily.
    label(symbol) { const b = String(symbol).replace(/USDT$/, ''); return lists.labels[b] || b; },
    symbols() { return [...lists.regular].map((b) => b + 'USDT'); },
    set(text) { lists = parse(text); version++; },
    async load() {
      let text = '';
      try { text = localStorage.getItem(KEY) || ''; } catch {}
      try { const r = await fetch('data/quotex-assets.txt?' + Date.now()); if (r.ok) text += '\n' + (await r.text()); } catch {}
      api.set(text);
      return text;
    },
    save(text) { try { localStorage.setItem(KEY, text); } catch {} api.set(text); },
    raw() { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } }
  };
  if (typeof module !== 'undefined') module.exports = api; else root.QuotexList = api;
})(typeof window !== 'undefined' ? window : globalThis);
