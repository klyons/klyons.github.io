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

KELLY_FRAC, KELLY_CAP, EDGE_BAR_PP = 0.25, 0.02, 3.0  # quarter-Kelly, 2% cap
def kelly(mp, price):
    """Binary-contract Kelly on calibrated p, effective cost incl taker fee.
    f*=(p-c)/(1-c). Sized only >=3pp net edge and <=8pp (above = likely
    missing info, pass). Returns (full_kelly, sized_frac_of_bankroll)."""
    c = price + fee(price); net_pp = (mp - c) * 100
    full = max(0.0, (mp - c) / (1 - c)) if c < 1 else 0.0
    sized = min(KELLY_CAP, KELLY_FRAC * full) if EDGE_BAR_PP <= net_pp <= 8 else 0.0
    return round(full, 4), round(sized, 4)

STATUS_P = {"out":1.0, "doubtful":.75, "questionable":.35,
            "day-to-day":.5, "probable":.1}
def confidence(g, league="NBA"):
    """Confidence signal (Kelly Dec 29): unresolved injury status, a star
    out (low-data replacement starts), or a no-stats/returning player all
    lower confidence in the model total. Returns score 0..1, level, and
    human reasons. Uncertainty is in points: value x status variance
    (4p(1-p), max at coin-flip status), plus replacement/return terms."""
    unc, reasons = 0.0, []
    game_day = (g.get("start") or "")[:10]
    for side in (g["home"], g["away"]):
        for i in side.get("injuries", []):
            st = (i.get("status") or "").lower(); v = i.get("value_pts") or 0
            p = STATUS_P.get(st)
            if p is None: continue  # Active/IR/unknown: no signal
            if 0 < p < 1 and v >= 0.7:  # unresolved: may or may not play
                u = v * 4 * p * (1 - p); unc += u
                if u >= 0.7:
                    reasons.append((u, f"{i['player']} {i['status']} (value {v:.1f}pts)"))
            if st == "out" and v >= 3.0:  # star out -> low-data starter
                unc += 0.4 * (v - 2.0)
                reasons.append((0.4*(v-2.0), f"{i['player']} out — "
                                f"replacement minutes are low-data"))
            if "no stats" in (i.get("basis") or "") and st != "out":
                unc += 0.3
                reasons.append((0.3, f"{i['player']} {i['status']}, no stats basis"))
            ret = (i.get("return") or "")[:10]
            if ret and game_day and ret <= game_day and st in ("out","day-to-day") \
                    and v >= 0.7:  # due back: minutes ramp unknown
                unc += 0.5
                reasons.append((0.5, f"{i['player']} due back {ret} — ramp unknown"))
    # NFL lists many routine Questionables: wider scale than NBA.
    conf = 1 / (1 + unc / (4.0 if league == "NBA" else 7.0))
    level = "high" if conf >= .75 else "med" if conf >= .5 else "low"
    return dict(conf=round(conf,2), conf_level=level,
                conf_reasons=[t for _,t in sorted(reasons, reverse=True)[:4]])

def log_growth(mp, price, sized):
    """Expected log bankroll growth at the actual quarter-Kelly stake
    (spend fraction `sized`, cost incl fee). Ranking metric: raw pp
    ignores price, EV/$ over-favors longshots (Claude+Codex Dec 29)."""
    if sized <= 0: return 0.0
    c = price + fee(price)
    return mp*math.log(1+sized*(1-c)/c) + (1-mp)*math.log(1-sized)

def opp(kind, label, model_p, bid, ask, vol, conf=None):
    if not (0 < bid < ask < 1) or ask - bid > .10: return None
    # Widen shrink when confidence is low: pull model p toward the
    # market mid (factor 1.0 at conf=1, 0.55 at conf=0) before
    # edge/Kelly — when injuries/low-data starters cloud the model,
    # trust the market more; a bigger raw gap must clear the bar.
    shrink = 1.0 if conf is None else 0.55 + 0.45 * conf["conf"]
    mid = (bid + ask) / 2
    mp_adj = mid + (model_p - mid) * shrink
    cands = [("Yes", mp_adj, ask), ("No", 1-mp_adj, round(1-bid,4))]
    side, mp, price = max(cands, key=lambda c: c[1]-c[2]-fee(c[2]))
    full, sized = kelly(mp, price)
    if conf is not None: sized = round(sized * conf["conf"], 4)
    # Same strike, both sides +edge is impossible in a sane book
    # (model probs sum to 1, asks sum to >=1+spread): if it ever
    # appears it is stale/bad data, not two bets. Flag, suppress.
    nets = [c[1]-c[2]-fee(c[2]) for c in cands]
    check = all(n > 0 for n in nets)
    raw = model_p if side == "Yes" else 1 - model_p
    o = dict(kind=kind, label=label, side=side, model_c=round(mp*100,1),
             raw_model_c=round(raw*100,1),
             kalshi_c=round(price*100,1), bid_c=round(bid*100,1),
             ask_c=round(ask*100,1), net_pp=round((mp-price-fee(price))*100,1),
             kelly_full=full, kelly_frac=sized, volume=round(vol),
             log_growth_bp=round(log_growth(mp, price, sized)*10000, 2),
             check_data=check, category=kind, status="Shadow",
             selected=False)
    if conf is not None: o.update(conf)
    return o


def strike_of(o):
    m = re.search(r"(\d+(?:\.\d+)?)", o["label"].split("win")[0])
    return float(m.group(1)) if m else None

def select(opps):
    """Selection layer (Kelly Dec 29, Claude+Codex synthesis): one
    verdict per game. Filter first (>=3pp, <=8pp, price 15-85c),
    ladder conflict (Yes low strike + No high strike both eligible
    = variance disagreement, pass until ranges proven), then rank
    survivors by expected log growth at quarter-Kelly stake.
    All categories (Total/Winner/Prop player stats) Shadow, unbiased:
    same filter, same ranking, no category gets a head start."""
    for o in opps:
        why = []
        if o.get("check_data"): why.append("both sides +edge same strike")
        if o["net_pp"] < EDGE_BAR_PP: why.append(f"net {o['net_pp']}pp < 3pp bar")
        if o["net_pp"] > 8: why.append("net >8pp, likely missing info")
        if not 15 <= o["kalshi_c"] <= 85: why.append("price outside 15-85c")
        if o.get("conf_level") == "low":
            why.append("low confidence (unresolved injury/low-data starter)")
        if o["volume"] < 50:
            why.append("thin/no book (winner price is mid\u00b11c approx, "
                       "shadow-logged only until real bid/ask fetched)")
        o["eligible"] = not why; o["pass_reasons"] = why; o["selected"]=False
    elig = [o for o in opps if o["eligible"]]
    # Ladder conflict within one ladder (totals, or one player's stat)
    def ladder(o):
        return o["kind"] if o["kind"] != "Prop" else \
            "Prop:" + " ".join(o["label"].split()[0:1]) + o["label"].split("+")[-1]
    conflict = set()
    for a in elig:
        for b in elig:
            if ladder(a) == ladder(b) and a["side"] == "Yes" and b["side"] == "No" \
                    and strike_of(a) is not None and strike_of(b) is not None \
                    and strike_of(a) < strike_of(b):
                conflict.update([id(a), id(b)])
    for o in elig:
        if id(o) in conflict:
            o["eligible"] = False
            o["pass_reasons"].append("ladder conflict: over low + under high "
                                     "both flag = variance disagreement, pass")
    live = [o for o in opps if o["eligible"]]
    if any(o.get("check_data") for o in opps):
        verdict, pick, reason = "CHECK DATA", None, \
            "over and under both show edge at same strike — stale/bad quotes, suppress both"
    elif live:
        pick = max(live, key=lambda o: (o["log_growth_bp"], o["volume"]))
        pick["selected"] = True
        verdict = "PAPER BET"  # all categories Shadow until promotion gate
        reason = (f"best log growth {pick['log_growth_bp']}bp/bet at "
                  f"quarter-Kelly, net {pick['net_pp']}pp")
    elif conflict:
        verdict, pick, reason = "PASS", None, \
            "only edges are a ladder conflict (range bet, variance unproven)"
    elif opps:
        best = max(opps, key=lambda o: o["net_pp"])
        verdict, pick = "PASS", None
        reason = f"best net {best['net_pp']}pp: " + "; ".join(best["pass_reasons"])
    else:
        verdict, pick, reason = "PASS", None, "no qualifying market"
    for o in opps:  # one primary bet per game; alternatives unhighlighted
        if o is not pick: o["kelly_frac"] = 0.0
    return dict(verdict=verdict, reason=reason,
                pick=(dict(kind=pick["kind"], side=pick["side"], label=pick["label"],
                           kalshi_c=pick["kalshi_c"], net_pp=pick["net_pp"],
                           log_growth_bp=pick["log_growth_bp"],
                           kelly_frac=pick["kelly_frac"]) if pick else None))

def shadow_log(games):
    """Unbiased shadow: log every eligible-category market incl passes,
    deduped by day, so categories are scored on games not bets later."""
    path = os.path.expanduser(
        "~/workspace/totals-study/edge-selection/shadow_log.csv")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    day = datetime.now(timezone.utc).date().isoformat()
    seen = set()
    if os.path.exists(path):
        seen = {(r["day"], r["game"], r["kind"], r["label"], r["side"])
                for r in csv.DictReader(open(path))}
    new = not os.path.exists(path)
    with open(path, "a", newline="") as f:
        w = csv.writer(f)
        if new: w.writerow(["day","league","game","kind","label","side",
            "model_c","kalshi_c","net_pp","log_growth_bp","conf",
            "eligible","verdict","status"])
        for g in games:
            for o in g["opps"]:
                key = (day, g["name"], o["kind"], o["label"], o["side"])
                if key in seen: continue
                w.writerow([day, g["league"], g["name"], o["kind"], o["label"],
                    o["side"], o["model_c"], o["kalshi_c"], o["net_pp"],
                    o["log_growth_bp"], o.get("conf",""), o["eligible"],
                    g["verdict"]["verdict"], o["status"]])

def challengers():
    """Main vs challenger totals variants, settled Brier from shadow logger.
    Main: hl5 mu + OT mixture + temperature T=4. Challengers logged every
    snapshot, judged only on settled games; promotion needs n>=100 and
    Brier < main. Raw/T10 columns are new, so n starts at 0 honestly."""
    import collections
    path = os.path.expanduser("~/workspace/totals-study/shadow/brier.csv")
    agg = collections.defaultdict(lambda: collections.defaultdict(list))
    try: rows = list(csv.DictReader(open(path)))
    except Exception: rows = []
    for r in rows:
        if r["bucket"] not in ("T-2h", "T-10m"): continue
        for col in ("model_brier", "model_cal_brier", "model_raw_brier", "kalshi_brier"):
            if r.get(col): agg[r["league"]][col].append(float(r[col]))
    out = []
    for league in ("NBA", "NFL"):
        a = agg[league]
        row = dict(league=league)
        for name, col in (("main_T4","model_brier"), ("chall_T10","model_cal_brier"),
                          ("chall_raw","model_raw_brier"), ("kalshi","kalshi_brier")):
            v = a.get(col, [])
            row[name] = dict(n=len(v), brier=round(sum(v)/len(v),4) if v else None)
        out.append(row)
    return dict(variants=[
        dict(name="Main", desc="hl5 mu + OT mixture + temperature T=4 (live)"),
        dict(name="Challenger A", desc="heavier shrink T=10"),
        dict(name="Challenger B", desc="raw, no temperature shrink"),
        dict(name="Challenger C", desc="B2B margin variant (winner; shadow, gate 150 games)"),
        dict(name="Challenger D", desc="props snaps-ramp + >8pp shrink (shadow)")],
        promotion="Challenger replaces main only if settled Brier < main over n>=100 games (T-2h/T-10m).",
        scoreboard=out)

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
            opps, conf = [], confidence(g, league)
            if k and k.get("ladder"):
                for r in k["ladder"]:
                    if abs(r["strike"] - (k["total"] or r["strike"])) > .15*CFG[league]["sigma"]:
                        continue
                    mp = model_p_over(g["model_total"], CFG[league]["sigma"],
                                      r["strike"], g.get("model_margin",0), league)
                    o = opp("Total", f"Over {r['strike']}", mp, r["bid"], r["ask"], r["volume"], conf)
                    if o: opps.append(o)
                pw = k.get("p_win", {})
                if g["home"]["abbr"] in pw:
                    # executable approx: mid +/-1c (ladder fetch has mids only)
                    mid = pw[g["home"]["abbr"]]
                    mp = (g["p_home_win"]+mid)/2
                    o = opp("Winner", f"{g['home']['name']} win", mp,
                            max(.01,mid-.01), min(.99,mid+.01), 0, conf)
                    if o: opps.append(o)
            if league == "NFL":
                for r in prop_rows:
                    if {r["team"], r["opp"]} != {g["home"]["abbr"], g["away"]["abbr"]}:
                        continue  # props belong to their own game only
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
            verdict = select(opps)
            opps.sort(key=lambda o: (not o["selected"], -o["log_growth_bp"], -o["net_pp"]))
            top, counts = [], {}
            for o in opps:
                cap = {"Total":2, "Winner":1}.get(o["kind"], 5)
                player = o["label"].split(" ")[0]
                if counts.get(o["kind"],0) >= cap: continue
                if o["kind"]=="Prop" and counts.get(player,0) >= 2: continue
                top.append(o); counts[o["kind"]] = counts.get(o["kind"],0)+1
                counts[player] = counts.get(player,0)+1
                if len(top) == 5: break
            if True:  # all games on page, even with no qualifying edge
                games_out.append(dict(league=league, name=g["name"],
                    start=g["start"], model_total=g["model_total"],
                    kalshi_total=(k or {}).get("total") or g.get("kalshi_total"),
                    p_home=g["p_home_win"], kalshi_p_home=g.get("kalshi_p_home_win"),
                    home=g["home"]["abbr"], away=g["away"]["abbr"], opps=top,
                    verdict=verdict, **conf))
    games_out.sort(key=lambda g: g["start"])
    if not games_out and os.path.exists(OUT):
        print("no games fetched; keeping last-good", file=sys.stderr); return
    # Totals focus board: game totals only, best net edge first (Kelly:
    # money focus = totals; props/winner stay in per-game lists below).
    totals = [dict(game=g["name"], league=g["league"], start=g["start"], **o)
              for g in games_out for o in g["opps"] if o["kind"] == "Total"]
    totals.sort(key=lambda o: (not o["eligible"], -o["log_growth_bp"], -o["net_pp"]))
    shadow_log(games_out)
    json.dump(dict(generated=datetime.now(timezone.utc).isoformat(),
                   sizing=dict(fraction=KELLY_FRAC, cap=KELLY_CAP,
                               edge_bar_pp=EDGE_BAR_PP,
                               rule="one verdict/game: filter >=3pp <=8pp "
                                    "15-85c, ladder-conflict pass, rank by "
                                    "expected log growth at quarter-Kelly; "
                                    "all categories Shadow (unbiased). "
                                    "quarter-Kelly on calibrated p incl fee, "
                                    "cap 2% bankroll/bet, size 0 below 3pp "
                                    "or above 8pp (missing info); low confidence "
                                    "(injury/low-data starter) widens shrink "
                                    "toward market and scales stake by conf"),
                   totals_focus=totals[:10], challengers=challengers(),
                   games=games_out), open(OUT,"w"), indent=1)
    print(f"edges: {len(games_out)} games")

if __name__ == "__main__":
    main()
