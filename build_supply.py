#!/usr/bin/env python3
"""Who adds what to global supply: wheat + corn production/export shares.

Source: USDA FAS PSD bulk file (monthly WASDE vintage). Country level — our
globe regions are subnational, so region hovers cite their country as proxy.
Explanatory model: production share = physical weight; export share =
tradable supply, which is what prices actually feel. A 10% crop loss in a
country removes 10% x its production share from world output, but if exports
absorb the loss first, up to 10% x production / world exports of trade.
"""
import io, json, zipfile
from pathlib import Path

import pandas as pd
import requests

HERE = Path(__file__).parent
OUT = HERE / "monitors" / "data" / "supply.json"
URL = "https://apps.fas.usda.gov/psdonline/downloads/psd_grains_pulses_csv.zip"
# globe region key -> PSD country (proxy, labelled as such on the page)
REGION_COUNTRY = {
    "us_corn_belt": "United States", "us_plains_wheat": "United States",
    "brazil_mato_grosso": "Brazil", "argentina_pampas": "Argentina",
    "canada_prairies": "Canada", "ukraine_central": "Ukraine",
    "russia_wheat": "Russia", "china_northeast": "China",
    "india_punjab": "India", "australia_wa": "Australia",
    "france_north": "European Union", "romania_south": "European Union",
    "hungary_plain": "European Union", "italy_povalley": "European Union",
}


def main():
    r = requests.get(URL, timeout=180)
    r.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(r.content)) as z:
        df = pd.read_csv(z.open(z.namelist()[0]), low_memory=False)
    year = int(df.Market_Year.max())
    out = {"season": f"{year}/{str(year + 1)[-2:]}", "source": "USDA FAS PSD, Dec WASDE vintage",
           "crops": {}, "regions": {}}
    for crop in ["Wheat", "Corn"]:
        d = df[(df.Commodity_Description == crop) & (df.Market_Year == year)
               & (df.Attribute_Description.isin(["Production", "Exports", "Ending Stocks"]))]
        p = d.pivot_table(index="Country_Name", columns="Attribute_Description",
                          values="Value", aggfunc="first").fillna(0) / 1000  # MMT
        wp, we = p.Production.sum(), p.Exports.sum()
        rows = []
        for name, row in p.sort_values("Production", ascending=False).head(14).iterrows():
            rows.append({"country": name, "prod_mmt": round(row.Production, 1),
                         "prod_share": round(100 * row.Production / wp, 1),
                         "exports_mmt": round(row.Exports, 1),
                         "export_share": round(100 * row.Exports / we, 1),
                         # 10% crop loss: % of world production, % of world trade if exports absorb it
                         "loss10_world_pct": round(10 * row.Production / wp, 2),
                         "loss10_trade_pct": round(100 * 0.1 * row.Production / we, 1)})
        out["crops"][crop.lower()] = {"world_prod_mmt": round(wp), "world_exports_mmt": round(we),
                                      "trade_share_of_prod": round(100 * we / wp),
                                      "ending_stocks_mmt": round(p["Ending Stocks"].sum()),
                                      "top": rows}
        for key, country in REGION_COUNTRY.items():
            if country in p.index:
                row = p.loc[country]
                out["regions"].setdefault(key, {})[crop.lower()] = {
                    "country": country, "prod_share": round(100 * row.Production / wp, 1),
                    "export_share": round(100 * row.Exports / we, 1)}
    OUT.write_text(json.dumps(out, separators=(",", ":")))
    print("wrote", OUT, OUT.stat().st_size, "season", out["season"])


if __name__ == "__main__":
    main()
