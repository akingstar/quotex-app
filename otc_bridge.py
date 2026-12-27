"""OTC candles (alltradingapi, third party) -> local app -> signal + WIN/LOSS log. No trades placed."""
import json, sys, time, urllib.request
from alltradingapi import Client

asset = sys.argv[1] if len(sys.argv) > 1 else "EURUSD_otc"
APP = "http://127.0.0.1:3000/api/predict-custom"
wins = total = 0
pending = None  # (signal, candle start)

with Client(update_policy="warn") as ata:
    while True:
        time.sleep(60 - time.time() % 60 + 3)  # 3s after a new minute
        minute = int(time.time() // 60 * 60)
        try:
            raw = ata.candles(asset, hours=3, timeframe="1m")
            closed = raw[:-1][-180:]  # last one is still forming
            rows = [{"time": minute - (len(closed) - i) * 60, "open": float(c.open),
                     "high": float(c.high), "low": float(c.low), "close": float(c.close)}
                    for i, c in enumerate(closed)]
            if pending and pending[1] == minute - 60:
                sig, k = pending[0], rows[-1]
                if k["close"] != k["open"]:
                    won = (k["close"] > k["open"]) == (sig == "CALL")
                    wins += won
                    total += 1
                    line = f"{time.ctime()},{asset},{sig},{'WIN' if won else 'LOSS'},{wins}/{total}"
                    print(line, f"({100 * wins / total:.1f}%)")
                    open("otc_log.csv", "a").write(line + "\n")
            pending = None
            req = urllib.request.Request(APP, json.dumps({"strategy": "video", "candles": rows}).encode(),
                                         {"Content-Type": "application/json"})
            p = json.load(urllib.request.urlopen(req, timeout=10))["prediction"]
            print(time.strftime("%H:%M:%S"), asset, p["signal"], p["summary"])
            if p["signal"] != "WAIT":
                pending = (p["signal"], minute)
        except Exception as e:
            print("Error:", e)
            pending = None
