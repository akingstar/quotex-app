import os, sys
from otcharts import Client
otc = Client()
if len(sys.argv) < 2:
    for i in otc.symbols("quotex"): print(i.symbol)
    sys.exit()
name = sys.argv[1]
bars = otc.candles("quotex", name, tf=60, limit=500)[:-1]
path = os.path.expanduser(f"~/storage/downloads/{name}.csv")
with open(path, "w") as f:
    for c in bars: f.write(f"{c.open},{c.high},{c.low},{c.close}\n")
print(len(bars), "candles:", path)
