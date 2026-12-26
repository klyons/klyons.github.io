#!/usr/bin/env python3
"""Metals data: prices (Yahoo futures/proxies) + production shares.

Production: USGS Mineral Commodity Summaries 2026 (2025 estimates) country
shares, grouped; copper refined balance ICSG Dec 2026 bulletin (Oct 2026
data). LME stocks: official 23 Dec 2026 snapshot (day-delayed public).
Annual shares are labelled as such on the page — only copper has free
monthly world production (ICSG press tables); aluminium/nickel/zinc/tin
monthly balances sit behind IA I/INSG/ILZSG/ITA memberships.
"""
import json, pathlib, requests
OUT=pathlib.Path(__file__).parent/"monitors/data/metals.json"
# name, unit/yr world, regions [(label, share%)], price symbol, price unit, note
METALS={
 "copper":{"label":"Copper","world":28.6,"unit":"Mt/yr refined","sym":"HG=F","punit":"$/lb",
  "regions":[["Chile (mine)",23],["DR Congo",14],["Peru",12],["China (mine)",8],["Russia",6],["Rest of world",37]],
  "lme_stocks_t":349800,"note":"ICSG monthly: refined output Jan–Oct 2026 +1.4% YoY, apparent surplus 257kt; mine output −0.5%. China refines ~48%."},
 "aluminium":{"label":"Aluminium","world":73,"unit":"Mt/yr smelted","sym":"ALI=F","punit":"$/t",
  "regions":[["China",60],["India",6],["Russia",5],["Canada",4],["UAE",4],["Rest of world",21]],
  "lme_stocks_t":223925,"note":"Smelting follows cheap power; China ~60% and capped. Monthly IAI data partly free."},
 "nickel":{"label":"Nickel","world":3.9,"unit":"Mt/yr mine","sym":None,"punit":"$/t",
  "regions":[["Indonesia",67],["Philippines",7],["Russia",5],["New Caledonia",4],["Canada",4],["Rest of world",13]],
  "lme_stocks_t":260472,"note":"Indonesia flooded the market; INSG monthly balance is member-only. LME price/stocks day-delayed free."},
 "zinc":{"label":"Zinc","world":12.5,"unit":"Mt/yr mine","sym":None,"punit":"$/t",
  "regions":[["China",32],["Peru",11],["Australia",10],["India",7],["USA",6],["Rest of world",34]],
  "lme_stocks_t":140650,"note":"ILZSG monthly balance member-only; USGS annual shares free."},
 "tin":{"label":"Tin","world":0.30,"unit":"Mt/yr mine","sym":None,"punit":"$/t",
  "regions":[["China",24],["Indonesia",23],["Myanmar",15],["Peru",10],["DR Congo",8],["Rest of world",20]],
  "lme_stocks_t":3170,"note":"Tiny market, thin LME stocks — squeezes happen. ITA data paid."},
 "lithium":{"label":"Lithium","world":0.29,"unit":"Mt/yr Li content","sym":"LIT","punit":"ETF $",
  "regions":[["Australia",32],["China",21],["Chile",19],["Zimbabwe",10],["Argentina",8],["Rest of world",10]],
  "note":"No liquid futures benchmark; LIT ETF is a miner proxy, not lithium price. China refines ~75% (IEA)."},
 "silver":{"label":"Silver","world":25,"unit":"kt/yr mine","sym":"SI=F","punit":"$/oz",
  "regions":[["Mexico",24],["China",14],["Peru",13],["Chile",8],["Poland",6],["Rest of world",35]],
  "note":"Mostly by-product of lead/zinc/copper/gold mines — supply barely responds to silver price."},
 "gold":{"label":"Gold","world":3.6,"unit":"kt/yr mine","sym":"GC=F","punit":"$/oz",
  "regions":[["China",12],["Russia",10],["Australia",9],["Canada",7],["USA",5],["Rest of world",57]],
  "note":"Above-ground stock ~200kt dwarfs annual mine flow; price is monetary, not industrial balance."},
 "uranium":{"label":"Uranium","world":60,"unit":"kt/yr U3O8","sym":"URA","punit":"ETF $",
  "regions":[["Kazakhstan",43],["Canada",15],["Namibia",11],["Australia",9],["Uzbekistan",7],["Rest of world",15]],
  "note":"WNA annual production; spot price via UxC/TradeTech paid. URA is a miner ETF proxy."},
 "cobalt":{"label":"Cobalt","world":0.31,"unit":"Mt/yr mine","sym":None,"punit":"$/t",
  "regions":[["DR Congo",74],["Indonesia",14],["Rest of world",12]],
  "note":"By-product of DRC copper / Indonesian nickel; China refines ~82%. No liquid futures."},
 "rareearths":{"label":"Rare earths","world":0.39,"unit":"Mt/yr REO","sym":None,"punit":"index",
  "regions":[["China",69],["USA",13],["Australia",7],["Myanmar",6],["Rest of world",5]],
  "note":"China mines 69% and separates ~90%+ of magnet rare earths; export licences since 2025. No futures price."},
}

# Demand by end use: [label, share %] unless demand_values (absolute, share computed).
# Sources per metal in demand_source; shares rounded, labelled by year on page.
DEMAND={
 "copper":{"year":2021,"source":"ICA/IWCC end-use","segments":[["Power grid",44],["Construction",20],["Appliances & electronics",14],["Transport",12],["Other",10]],
  "note":"About 70% is electrical: grid, wiring, motors and electronics. Demand follows grid build-out, EVs and data centres."},
 "aluminium":{"year":2020,"source":"CRU for IAI, semi-finished use","segments":[["Construction",25],["Transport",23],["Electrical",12],["Machinery",11],["Foil",9],["Packaging",8],["Consumer durables",6],["Other",6]],
  "note":"Transport is the growth edge (EV lightweighting, solar frames); construction is the cyclical anchor."},
 "nickel":{"year":2023,"source":"INSG World Nickel Factbook","segments":[["Stainless steel",65],["Batteries",16],["Alloys, plating & other",19]],
  "note":"A stainless story with a battery kicker — and LFP chemistry (no nickel) caps the battery share."},
 "zinc":{"year":2024,"source":"ILZSG/IZA end use","segments":[["Galvanizing steel",60],["Die-casting alloys",15],["Brass & bronze",14],["Chemicals & other",11]],
  "note":"Zinc demand is steel demand: coating bridges, cars and towers against rust."},
 "tin":{"year":2024,"source":"International Tin Association","segments":[["Solder",53],["Chemicals",16],["Tinplate (cans)",11],["Lead-acid batteries",8],["Tin-copper alloys",5],["Other",7]],
  "note":"Over half is solder — tin is a bet on electronics and solar-panel production."},
 "lithium":{"year":2025,"source":"USGS MCS 2026 global end use","segments":[["Batteries",88],["Ceramics & glass",4],["Lubricating greases",2],["Air treatment, casting, medical & other",6]],
  "note":"Batteries took 88% in 2025, up from ~35% a decade earlier. Everything else is a rounding error now."},
 "silver":{"year":2024,"source":"Silver Institute / Metals Focus, World Silver Survey 2025","total":1164.1,"total_unit":"Moz demand",
  "values":[["Solar panels (PV)",197.6],["Other electrical & electronics",262.9],["Other industrial incl. brazing",220.0],["Jewellery",208.7],["Coins & bars (investment)",190.9],["Silverware",54.2],["Photography",25.5],["Net hedging",4.3]],
  "note":"Industrial use is 58% and solar alone 17% — silver is an industrial metal with a monetary kicker. 2024 ran a 148.9 Moz deficit, the fourth straight."},
 "gold":{"year":2024,"source":"World Gold Council / Metals Focus, Gold Demand Trends","total":4974.5,"total_unit":"t demand",
  "values":[["Jewellery fabrication",2003.5],["Investment (bars, coins, ETFs)",1179.5],["Central banks",1044.6],["Technology",326.1],["OTC & other",420.7]],
  "note":"Central banks + investors took ~45% of 2024 demand — gold demand is monetary first, jewellery second. Mine supply was 3,661t; recycling filled the rest."},
 "uranium":{"year":2025,"source":"WNA World Nuclear Fuel Report 2025","total":68920,"total_unit":"tU reactor requirements",
  "segments":[["Nuclear power reactors",100]],
  "note":"Essentially one buyer: power reactors. Requirements ~68,920 tU in 2025 vs ~60kt mined — secondary supply covers the gap. Naval/research use is small and largely undisclosed."},
 "cobalt":{"year":2024,"source":"Cobalt Institute / Benchmark, Cobalt Market Report","segments":[["EV batteries",43],["Portable electronics batteries",30],["Other batteries",3],["Superalloys (jet engines)",8],["Hard metals & catalysts",7],["Other industrial",9]],
  "note":"Batteries are 76% of demand and face chemistry substitution (LFP uses none); superalloys have no substitute."},
 "rareearths":{"year":2024,"source":"Natural Resources Canada end use","segments":[["Permanent magnets",47.6],["Catalysts",15.7],["Polishing powders",10.5],["Metallurgy",6.4],["Glass",5.9],["Ceramics",3.1],["Battery alloys & other",10.8]],
  "note":"Magnets are ~48% of volume and most of the value — EV motors and wind turbines. Catalysts/polishing use the abundant light rare earths."},
}

def series(sym):
    if not sym:return []
    try:
        r=requests.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}",
            params={"range":"7mo","interval":"1mo"},headers={"User-Agent":"Mozilla/5.0"},timeout=20)
        res=r.json()["chart"]["result"][0]
        closes=res["indicators"]["quote"][0]["close"]
        return [round(c,3) for c in closes if c][-6:]
    except Exception as e:
        print(sym,"failed",e);return []
def main():
    out={"asof":"2026-12-26","source":"USGS MCS 2026 (2025e shares); ICSG Dec 2026; LME stocks 23 Dec 2026; Yahoo futures",
         "metals":{}}
    for k,m in METALS.items():
        d=dict(m);d["demand"]=DEMAND.get(k);d["price_history"]=series(m["sym"])
        d["price_now"]=d["price_history"][-1] if d["price_history"] else None
        out["metals"][k]=d;print(k,d["price_now"],len(d["price_history"]))
    OUT.write_text(json.dumps(out,indent=1));print("wrote",OUT)
if __name__=="__main__":main()
