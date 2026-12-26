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
        d=dict(m);d["price_history"]=series(m["sym"])
        d["price_now"]=d["price_history"][-1] if d["price_history"] else None
        out["metals"][k]=d;print(k,d["price_now"],len(d["price_history"]))
    OUT.write_text(json.dumps(out,indent=1));print("wrote",OUT)
if __name__=="__main__":main()
