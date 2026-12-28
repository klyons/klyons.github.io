#!/usr/bin/env python3
"""Edges page data: model price vs Kalshi price, by game, top 5/game.
Totals: temperature-shrunk (build_sports.model_p_over). Winner: raw model
p shrunk logit/2 for edge (uncalibrated vs market, haircut). NFL props:
props model_p with Platt slopes (2026 fit, overnight_results.json), live
Kalshi bid/ask matched to current_vs_kalshi.csv rows. Net edge = calibrated
model p - executable ask - taker fee 0.07p(1-p). Diversify top5: max 2
totals, 1 winner, 2 per player. Last-good fallback on Kalshi 429."""
import csv, json, math, os, re, sys, time, urllib.request
from datetime import datetime, timezone
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_sports import CFG, kalshi_markets, model_p_over
ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "monitors/data/edges.json")
fee = lambda p: 0.07 * p * (1 - p)
logit = lambda p: math.log(min(.999, max(.001, p)) / (1 - min(.999, max(.001, p))))
sig = lambda x: 1 / (1 + math.exp(-x))
PLATT = {("rec",2):(.942,-.083),("rec",3):(.913,-.058),("rec",4):(.906,-.086),
 ("rec",5):(.873,-.165),("rush",20):(.975,.154),("rush",50):(1.040,.203),
 ("rush",70):(1.025,.095)}

def opp(kind, label, model_p, bid, ask, vol):
    if not (0 < bid < ask < 1) or ask - bid > .10: return None
    cands = [("Yes", model_p, ask), ("No", 1-model_p, round(1-bid,4))]
    side, mp, price = max(cands, key=lambda c: c[1]-c[2]-fee(c[2]))
    return dict(kind=kind, label=label, side=side, model_c=round(mp*100,1),
                kalshi_c=round(price*100,1), bid_c=round(bid*100,1),
                ask_c=round(ask*100,1), net_pp=round((mp-price-fee(price))*100,1),
                volume=round(vol))

def fetch_props():
    rows = {}
    for series in ["KXNFLREC", "KXNFLRSHYDS"]:
        for attempt in range(3):
            try:
                req = urllib.request.Request(
                    f"https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker={series}&status=open&limit=1000",
                    headers={"User-Agent":"Mozilla/5.0"})
                d = json.load(urllib.request.urlopen(req, timeout=30))
                for m in d["markets"]:
                    player = m["title"].split(":")[0]
                    thr = int(re.search(r"(\d+)\+", m["title"]).group(1))
                    rows[(series, player, thr)] = m
                break
            except Exception as e:
                print(f"props {series} {e}", file=sys.stderr); time.sleep(5*(attempt+1))
    return rows

def main():
    games_out, props = [], fetch_props()
    prop_rows = list(csv.DictReader(open(os.path.expanduser(
        "~/workspace/totals-study/props/current_vs_kalshi.csv"))))
    for league in ["NBA", "NFL"]:
        data = json.load(open(os.path.join(ROOT, f"monitors/data/{league.lower()}.json")))
        kal = kalshi_markets(CFG[league])
        for g in data["games"]:
            pair = g["away"]["abbr"] + g["home"]["abbr"]
            k = kal.get(pair) or kal.get(g["home"]["abbr"]+g["away"]["abbr"])
            # Kalshi pair order varies; try both, verify via p_win keys
            if k and k.get("p_win") and g["home"]["abbr"] not in k["p_win"]:
                k = kal.get(g["home"]["abbr"]+g["away"]["abbr"]) or k
            opps = []
            if k and k.get("ladder"):
                for r in k["ladder"]:
                    if abs(r["strike"] - (k["total"] or r["strike"])) > .15*CFG[league]["sigma"]:
                        continue
                    mp = model_p_over(g["model_total"], CFG[league]["sigma"],
                                      r["strike"], g.get("model_margin",0), league)
                    o = opp("Total", f"Over {r['strike']}", mp, r["bid"], r["ask"], r["volume"])
                    if o: opps.append(o)
                pw = k.get("p_win", {})
                if g["home"]["abbr"] in pw:
                    # executable approx: mid +/-1c (ladder fetch has mids only)
                    mid = pw[g["home"]["abbr"]]
                    mp = (g["p_home_win"]+mid)/2
                    o = opp("Winner", f"{g['home']['name']} win", mp,
                            max(.01,mid-.01), min(.99,mid+.01), 0)
                    if o: opps.append(o)
            if league == "NFL":
                for r in prop_rows:
                    m = props.get((r["series"], r["player"], int(r["threshold"])))
                    if not m: continue
                    kind = "rec" if r["series"]=="KXNFLREC" else "rush"
                    unit = "receptions" if kind=="rec" else "rush yards"
                    thr = int(r["threshold"])
                    # nearest Platt bucket
                    key = min([k2 for k2 in PLATT if k2[0]==kind],
                              key=lambda k2: abs(k2[1]-thr))
                    s, i = PLATT[key]
                    mp = sig(s*logit(float(r["model_p"])) + i)
                    o = opp("Prop", f"{r['player']} {thr}+ {unit}", mp,
                            float(m.get("yes_bid_dollars") or 0),
                            float(m.get("yes_ask_dollars") or 1),
                            float(m.get("volume_fp") or 0))
                    if o: opps.append(o)
            opps.sort(key=lambda o: -o["net_pp"])
            top, counts = [], {}
            for o in opps:
                cap = {"Total":2, "Winner":1}.get(o["kind"], 5)
                player = o["label"].split(" ")[0]
                if counts.get(o["kind"],0) >= cap: continue
                if o["kind"]=="Prop" and counts.get(player,0) >= 2: continue
                top.append(o); counts[o["kind"]] = counts.get(o["kind"],0)+1
                counts[player] = counts.get(player,0)+1
                if len(top) == 5: break
            if top:
                games_out.append(dict(league=league, name=g["name"],
                    start=g["start"], model_total=g["model_total"],
                    kalshi_total=(k or {}).get("total") or g.get("kalshi_total"),
                    p_home=g["p_home_win"], kalshi_p_home=g.get("kalshi_p_home_win"),
                    home=g["home"]["abbr"], away=g["away"]["abbr"], opps=top))
    games_out.sort(key=lambda g: g["start"])
    if not games_out and os.path.exists(OUT):
        print("no games fetched; keeping last-good", file=sys.stderr); return
    json.dump(dict(generated=datetime.now(timezone.utc).isoformat(),
                   games=games_out), open(OUT,"w"), indent=1)
    print(f"edges: {len(games_out)} games")

if __name__ == "__main__":
    main()
