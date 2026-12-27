"""Save the last 24h of OTC 1m candles to a CSV for the AI Lab page."""
import os, sys
from alltradingapi import Client

asset = sys.argv[1] if len(sys.argv) > 1 else "EURUSD_otc"
with Client(update_policy="warn") as ata:
    rows = ata.candles(asset, hours=24, timeframe="1m")[:-1]  # drop unfinished candle
folder = os.path.expanduser("~/storage/downloads")
path = os.path.join(folder if os.path.isdir(folder) else ".", asset + ".csv")
with open(path, "w") as f:
    for c in rows:
        f.write(f"{c.open},{c.high},{c.low},{c.close}\n")
print(len(rows), "candles saved:", path)
