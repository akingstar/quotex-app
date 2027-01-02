# Q-Predict (research / paper only)

Crypto charts and signals on **real Binance data**, with paper-trade journals. No real orders are ever placed.
Nothing here is a guaranteed or verified profit; the point is to measure honestly.

Pages (GitHub Pages, `docs/`): main chart app, **Trade App** (entry / stop-loss / targets), Top 3, Auto bot record,
AI Lab, History, AI Health, OTC Lab (research on delayed OTC history).

Bots (GitHub Actions): `paper-bot` (1m signals), `trade-bot` (Quotex-listed pairs, SL/TP journal and loss learning),
`otc-data` (daily OTC history, needs the `OTCFEED_API_KEY` secret; with no OTC line in the list it takes the first 10 Quotex OTC pairs).
OTC Lab tests every strategy on OTC history against shuffled-data controls (Web Worker, `docs/js/otc-worker.js` built from `web/otcworker.js`).

Quotex pairs come only from `docs/data/quotex-assets.txt` (you write the names). Quotex OTC prices are made by Quotex and the
free OTC feed is 15 minutes old, so OTC is research only. Quotex itself has CALL/PUT only, no stop-loss or target.

Tests: `npm test` (Node) and `python3 -m unittest tests/test_otc_fetch.py`.
