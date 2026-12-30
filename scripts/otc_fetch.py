#!/usr/bin/env python3
"""Daily OTC history for the pairs the user listed as OTC in docs/data/quotex-assets.txt.

Uses the OTCFeed free key (OTCFEED_API_KEY). Free data is 15 minutes old with 3 days of history and
50 requests a day, so this is for research only, never for live signals. Candles are stored as they
come: nothing is filled in or invented. Run: python scripts/otc_fetch.py
"""
import json
import os
import re
import sys
import time

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DATA = os.path.join(ROOT, "docs", "data")
OUT = os.path.join(DATA, "otc")
KEEP = 14 * 1440        # rows kept per pair
MAX_PAIRS = 10          # 1 request per pair + 1 for the symbol list: stays far under 50 a day


def norm(text):
    return re.sub(r"[^a-z0-9]", "", re.sub(r"otc", "", str(text), flags=re.I).lower())


def wanted(text):
    """(original line, normalised name) for every non-comment line that says OTC."""
    out = []
    for raw in str(text).splitlines():
        line = raw.strip()
        if line and not line.startswith("#") and re.search(r"otc", line, re.I):
            out.append((line, norm(line)))
    return out


def match(symbols, lines):
    """Pairs the user listed that really exist as Quotex OTC symbols. Nothing is guessed."""
    chosen, missing = [], []
    for line, n in lines:
        hits = [
            s for s in symbols
            if "otc" in s.get("symbol", "").lower()
            and s.get("broker", "quotex") == "quotex"
            and n in (norm(s.get("symbol", "")), norm(s.get("name", "")))
        ]
        if hits:
            chosen.append((hits[0]["symbol"], re.sub(r"\s*\(?otc\)?\s*", " ", line, flags=re.I).strip()))
        else:
            missing.append(line)
    return chosen, missing


def read_rows(path):
    rows = []
    if os.path.exists(path):
        with open(path) as f:
            for line in f:
                p = line.strip().split(",")
                if len(p) == 5:
                    try:
                        rows.append([int(p[0])] + [float(x) for x in p[1:]])
                    except ValueError:
                        pass
    return rows


def write_rows(path, rows):
    with open(path, "w") as f:
        for r in rows:
            f.write("%d,%s,%s,%s,%s\n" % (r[0], r[1], r[2], r[3], r[4]))


def run(client, wanted_text, now=None, out_dir=OUT):
    now = int(now or time.time())
    os.makedirs(out_dir, exist_ok=True)
    lines = wanted(wanted_text)
    if not lines:
        print("Quotex list mein koi OTC pair nahi likha (naam ke saath OTC likho).")
        chosen, missing = [], []
    else:
        symbols = client.symbols().get("symbols", [])
        chosen, missing = match(symbols, lines)
    info = []
    for sym, label in chosen[:MAX_PAIRS]:
        path = os.path.join(out_dir, sym + ".csv")
        rows = read_rows(path)
        start = rows[-1][0] + 60 if rows else now - 3 * 86400
        new = client.candles(sym, "1m", 5000, start, now)
        have = {r[0] for r in rows}
        for c in new:
            # only finished candles; keep what the feed gave, never fill gaps
            if c.get("complete", True) and c["time"] >= start and c["time"] not in have:
                rows.append([int(c["time"]), c["open"], c["high"], c["low"], c["close"]])
                have.add(c["time"])
        rows.sort(key=lambda r: r[0])
        rows = rows[-KEEP:]
        write_rows(path, rows)
        info.append({"symbol": sym, "label": label, "rows": len(rows), "first": rows[0][0] if rows else None, "last": rows[-1][0] if rows else None})
        print(sym, "rows", len(rows), "new", len(new))
    with open(os.path.join(out_dir, "index.json"), "w") as f:
        json.dump({"updated": now * 1000, "delayMinutes": 15, "pairs": info, "notFound": missing}, f)
    return info, missing


def main():
    key = os.environ.get("OTCFEED_API_KEY")
    if not key:
        print("OTCFEED_API_KEY set nahi hai, kuch nahi kiya.")
        return 0
    from otcfeed import OTCFeed  # pip install otcfeed
    text = open(os.path.join(DATA, "quotex-assets.txt")).read()
    run(OTCFeed(key), text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
