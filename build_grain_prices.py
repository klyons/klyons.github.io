#!/usr/bin/env python3
"""Monthly corn/wheat front-month futures closes for the shock-model chart."""
import json
from datetime import datetime, timezone
from pathlib import Path

import requests

OUT = Path(__file__).parent / "monitors" / "data" / "grain_prices.json"
SYMBOLS = {"corn": "ZC=F", "wheat": "ZW=F"}  # CME, cents/bushel


def main():
    out = {"source": "Yahoo Finance CME front-month futures, monthly closes, cents/bushel", "crops": {}}
    for crop, sym in SYMBOLS.items():
        r = requests.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}",
                         params={"range": "6y", "interval": "1mo"},
                         headers={"User-Agent": "Mozilla/5.0"}, timeout=30)
        r.raise_for_status()
        d = r.json()["chart"]["result"][0]
        closes = d["indicators"]["quote"][0]["close"]
        series = [[datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m"), round(c)]
                  for t, c in zip(d["timestamp"], closes) if c]
        out["crops"][crop] = {"symbol": sym, "current": round(d["meta"]["regularMarketPrice"]),
                              "monthly": series}
    OUT.write_text(json.dumps(out, separators=(",", ":")))
    print("wrote", OUT, {k: (v["current"], len(v["monthly"])) for k, v in out["crops"].items()})


if __name__ == "__main__":
    main()
