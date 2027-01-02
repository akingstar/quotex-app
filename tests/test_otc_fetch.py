import os, sys, tempfile, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import otc_fetch as O

class Fake:
    def __init__(self):
        self.calls = []
    def symbols(self):
        return {"symbols": [
            {"symbol": "EURUSD_otc", "name": "EUR/USD OTC", "broker": "quotex"},
            {"symbol": "po.EURUSD_otc", "name": "EUR/USD OTC", "broker": "pocket"},
            {"symbol": "BTCUSD_otc", "name": "Bitcoin OTC", "broker": "quotex"},
            {"symbol": "fx.EURUSD", "name": "EURUSD", "broker": "forex"}]}
    def candles(self, sym, tf, limit, start, end):
        self.calls.append((sym, start, end))
        return [{"time": t, "open": 1.0, "high": 1.1, "low": 0.9, "close": 1.05, "complete": t < end - 120}
                for t in range(start - start % 60, end, 60)][:limit]

class T(unittest.TestCase):
    def test_only_listed_quotex_otc_pairs_are_fetched(self):
        with tempfile.TemporaryDirectory() as d:
            f = Fake()
            info, missing = O.run(f, "# note\nBTC/USD\nEUR/USD (OTC)\nGBP/USD (OTC)", now=1_700_000_000, out_dir=d)
            self.assertEqual([i["symbol"] for i in info], ["EURUSD_otc"])   # not po., not fx., not the non-OTC BTC line
            self.assertEqual(missing, ["GBP/USD (OTC)"])                      # reported, never invented
            self.assertEqual(info[0]["label"], "EUR/USD")

    def test_incremental_no_duplicates_no_forming_candle_no_gap_fill(self):
        with tempfile.TemporaryDirectory() as d:
            f = Fake()
            O.run(f, "EUR/USD (OTC)", now=1_700_000_000, out_dir=d)
            rows1 = O.read_rows(os.path.join(d, "EURUSD_otc.csv"))
            self.assertTrue(all(r[0] < 1_700_000_000 - 120 for r in rows1))   # unfinished candles dropped
            O.run(f, "EUR/USD (OTC)", now=1_700_003_600, out_dir=d)
            rows2 = O.read_rows(os.path.join(d, "EURUSD_otc.csv"))
            times = [r[0] for r in rows2]
            self.assertEqual(times, sorted(set(times)))                        # no duplicates
            self.assertGreater(len(rows2), len(rows1))
            self.assertEqual(f.calls[-1][1], rows1[-1][0] + 60)                # asked only for what was missing

    def test_no_otc_line_with_auto_off_means_no_candle_requests(self):
        with tempfile.TemporaryDirectory() as d:
            f = Fake()
            info, missing = O.run(f, "BTC/USD\nEthereum", now=1_700_000_000, out_dir=d, auto=False)
            self.assertEqual((info, missing, f.calls), ([], [], []))

    def test_auto_mode_takes_only_quotex_otc_pairs_and_writes_the_full_list(self):
        import json
        with tempfile.TemporaryDirectory() as d:
            f = Fake()
            info, _ = O.run(f, "BTC/USD", now=1_700_000_000, out_dir=d)
            self.assertEqual([i["symbol"] for i in info], ["BTCUSD_otc", "EURUSD_otc"])  # no po., no fx., sorted
            listed = json.load(open(os.path.join(d, "symbols.json")))["symbols"]
            self.assertEqual([s["symbol"] for s in listed], ["BTCUSD_otc", "EURUSD_otc"])
            self.assertTrue(json.load(open(os.path.join(d, "index.json")))["auto"])

if __name__ == "__main__":
    unittest.main()
