#!/usr/bin/env python3
"""Who supplies the world: oil + gas production/export shares, and prices.

Production: Our World in Data energy dataset (Energy Institute), latest year,
TWh converted approx (oil 1 Mbbl/d ~ 620 TWh/yr; gas 1 Bcf/d ~ 111 TWh/yr).
Exports: approximate recent public figures, rounded — crude exports Mbbl/d
(OPEC ASB / CEIC 2024, world crude trade ~43 Mbbl/d); gas pipeline+LNG
exports Bcf/d (EIA 2024, world ~120 Bcf/d). Labelled approximate on the page.
Prices: Yahoo Finance monthly closes, Brent BZ=F $/bbl, Henry Hub NG=F $/MMBtu.
"""
import io, json
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import requests

HERE = Path(__file__).parent
OUT = HERE / "monitors" / "data"
OWID = "https://raw.githubusercontent.com/owid/energy-data/master/owid-energy-data.csv"

# Approximate exports, rounded. Oil: crude only, Mbbl/d, 2024.
OIL_EXPORTS = {"Saudi Arabia": 6.0, "Russia": 4.5, "United States": 4.1, "Canada": 3.6,
               "Iraq": 3.4, "United Arab Emirates": 2.7, "Kuwait": 1.8, "Brazil": 1.8,
               "Iran": 1.6, "Norway": 1.5, "Kazakhstan": 1.4, "Nigeria": 1.3,
               "Mexico": 0.8, "China": 0.0}
# Gas: pipeline + LNG, Bcf/d, 2024 approx (EIA).
GAS_EXPORTS = {"United States": 21, "Russia": 14, "Norway": 12, "Qatar": 12,
               "Australia": 10, "Canada": 9, "Algeria": 5, "Malaysia": 4,
               "Turkmenistan": 3.5, "Indonesia": 2, "United Arab Emirates": 1,
               "Iran": 1, "China": 0.5, "Saudi Arabia": 0}
CHOKEPOINTS = [  # oil flow Mbbl/d, from the Energy page globe hover figures (EIA-style)
    {"name": "Strait of Hormuz", "oil": 20, "gas": 11, "eff": 0.65, "note": "~20% of world oil; Saudi/UAE bypass pipelines offset ~1/3"},
    {"name": "Strait of Malacca", "oil": 23, "gas": 0, "eff": 0.15, "note": "largest by volume; most reroutes via Lombok +2–3 days"},
    {"name": "Suez / Bab el-Mandeb", "oil": 8, "gas": 0, "eff": 0.2, "note": "Red Sea route; most reroutes via Cape +10–14 days"},
    {"name": "Turkish Straits (Bosporus)", "oil": 3, "gas": 0, "eff": 0.8, "note": "Russian/Kazakh crude to market, little bypass"},
    {"name": "Panama Canal", "oil": 1, "gas": 1, "eff": 0.5, "note": "LPG/LNG and products; partial reroute"},
]


def supply():
    df = pd.read_csv(io.StringIO(requests.get(OWID, timeout=120).text),
                     usecols=["country", "iso_code", "year", "oil_production", "gas_production"])
    year = int(df[df.oil_production.notna()].year.max())
    out = {"year": year, "source": "Production: OWID / Energy Institute; exports approximate (OPEC/EIA 2024)",
           "chokepoints": CHOKEPOINTS, "fuels": {}}
    specs = [("oil", "oil_production", 620, OIL_EXPORTS, 43, "Mbbl/d", 3.5),
             ("gas", "gas_production", 111, GAS_EXPORTS, 120, "Bcf/d", None)]
    for fuel, col, conv, exports, world_exp, unit, spare in specs:
        d = df[(df.year == year) & df[col].notna() & df.iso_code.notna()]
        world = df[(df.year == year) & (df.country == "World")][col].iloc[0] / conv
        rows = []
        for _, r in d.nlargest(12, col).iterrows():
            prod = r[col] / conv
            exp = exports.get(r.country, 0)
            rows.append({"country": r.country, "prod": round(prod, 1),
                         "prod_share": round(100 * prod / world, 1),
                         "exports": exp, "export_share": round(100 * exp / world_exp, 1)})
        out["fuels"][fuel] = {"unit": unit, "world_prod": round(world),
                              "world_exports": world_exp, "spare": spare, "top": rows}
    (OUT / "energy_supply.json").write_text(json.dumps(out, separators=(",", ":")))
    print("energy_supply", year, {k: (v["world_prod"], v["top"][0]) for k, v in out["fuels"].items()})


def prices():
    out = {"source": "Yahoo Finance front-month futures, monthly closes", "fuels": {}}
    for fuel, sym, unit in [("oil", "BZ=F", "$/bbl Brent"), ("gas", "NG=F", "$/MMBtu Henry Hub")]:
        r = requests.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}",
                         params={"range": "6y", "interval": "1mo"},
                         headers={"User-Agent": "Mozilla/5.0"}, timeout=30)
        r.raise_for_status()
        d = r.json()["chart"]["result"][0]
        closes = d["indicators"]["quote"][0]["close"]
        series = [[datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m"), round(c, 2)]
                  for t, c in zip(d["timestamp"], closes) if c]
        out["fuels"][fuel] = {"symbol": sym, "unit": unit,
                              "current": round(d["meta"]["regularMarketPrice"], 2), "monthly": series}
    (OUT / "energy_prices.json").write_text(json.dumps(out, separators=(",", ":")))
    print("energy_prices", {k: v["current"] for k, v in out["fuels"].items()})


if __name__ == "__main__":
    supply(); prices()
