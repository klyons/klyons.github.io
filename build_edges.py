#!/usr/bin/env python3
"""Edges page data: model price vs Kalshi price, by game, top 5/game.
Totals: temperature-shrunk (build_sports.model_p_over). Winner: raw model
p shrunk logit/2 for edge (uncalibrated vs market, haircut). NFL props:
props model_p with Platt slopes (2026 fit, overnight_results.json), live
Kalshi bid/ask matched to current_vs_kalshi.csv rows. Net edge = calibrated
model p - executable ask - taker fee 0.07p(1-p). Diversify top5: max 2
totals, 1 winner, 2 per player. Kelly Jan 1 2027: no bet whose
side-taken model probability (after calibration/shrinkage) is <40%
— display-only with reason "model <40%".
Kelly Jan 2 2027 (careful NBA, paper/shadow only): NBA totals and
player props are overs/Yes only (no NBA unders/No props) and every
NBA pick needs executable price >35c on top of the >=40% model floor.
NBA winner is not an over/under, so it stays eligible on either side
but only if model >=40% and price >35c (literal reading, chosen over
excluding winner entirely). NBA props (Kelly Jan 2 final, supersedes
stat/threshold restrictions): take over/Yes on any NBA prop event
(any stat/threshold) as long as model >40%; only take under/No if
the threshold has more than eight events (threshold >8, any stat) —
low-count unders are jagged.
Kelly Jan 2 NFL props, careful unders: overs fine, unders only at
higher thresholds — receptions >=5, rushing/receiving yards >=40
(no under 10 rushing yards); model strictly >40%, price >35c, same
edge/liquidity/one-per-player gates. CFB team props analogous:
model >40%, price >35c, unders only team-yards threshold >=40
(listed team ladders are far above that). NFL/CFB totals/winner
unchanged beyond the >=40% floor.
Breadth (Kelly Jan 2): capture edge wherever found within those
rules — every eligible prop across games/leagues is a paper pick
(selected, stake kept, ranked by log growth, logged deduped in
paper_picks.csv), multiple players per game allowed, one per
player; the one-verdict-per-game pick does not suppress prop
breadth. No negative/insufficient-edge expansion: 3-8pp net,
spread/vol/confidence/ladder gates unchanged. Concentration
guardrails: one per player, quarter-Kelly capped 2%/bet, ladder
conflict pass; same-game multi-player correlation is reported in
sizing.props_breadth, not hidden.
NBA props: model must be strictly >40%
("prop bets definitely take as long as over 40%") plus the existing
3-8pp edge/liquidity/confidence/one-per-player gates — a >40% prop
with negative/insufficient edge is still a pass. Every eligible NBA
prop is a paper pick (selected, stake kept, logged deduped in
edge-selection/paper_picks.csv) in addition to the one verdict/game;
totals/winner still compete for that verdict. NFL/CFB unchanged
beyond the >=40% floor. Last-good fallback on 429."""
import csv, json, math, os, re, sys, time, urllib.request
from datetime import datetime, timedelta, timezone
from statistics import NormalDist
from zoneinfo import ZoneInfo
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_sports import (ABBR, CFG, OT_EXTRA_MEAN, OT_EXTRA_SD, RateLimited,
                          get, kalshi_markets, model_p_over, nba_p_ot)
ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "monitors/data/edges.json")
CACHE = os.path.join(ROOT, ".edges_cache.json")      # not pushed
COOLDOWN = os.path.join(ROOT, ".edges_429_until")    # not pushed
NORM = NormalDist()
fee = lambda p: 0.07 * p * (1 - p)
logit = lambda p: math.log(min(.999, max(.001, p)) / (1 - min(.999, max(.001, p))))
sig = lambda x: 1 / (1 + math.exp(-x))
PLATT = {("rec",2):(.942,-.083),("rec",3):(.913,-.058),("rec",4):(.906,-.086),
 ("rec",5):(.873,-.165),("rush",20):(.975,.154),("rush",50):(1.040,.203),
 ("rush",70):(1.025,.095),("recyds",25):(1.0,0.0),("recyds",50):(1.0,0.0),("recyds",75):(1.0,0.0)}

KELLY_FRAC, KELLY_CAP, EDGE_BAR_PP = 0.25, 0.02, 3.0  # quarter-Kelly, 2% cap
MODEL_FLOOR = 0.40  # Kelly Jan 1 2027: side-taken model p must be >=40%
NBA_PRICE_FLOOR_C = 35.0  # Kelly Jan 2 2027: NBA executable price must be >35c (strict)
def nba_prop_stat(o):
    """Stat + threshold for an NBA prop opp (category Prop:<stat>,
    label '<player> <thr>+ <unit> ...')."""
    cat = (o.get("category") or "").split(":")[-1]
    stat = cat if cat in ("pts", "reb", "tpm", "ast") else None
    if stat is None:
        lab = (o.get("label") or "").lower()
        stat = ("ast" if "assist" in lab else "pts" if "point" in lab
                else "reb" if "rebound" in lab else "tpm" if "three" in lab
                else None)
    m = re.search(r"(\d+)\+", o.get("label") or "")
    return stat, (int(m.group(1)) if m else o.get("thr"))
def careful_pass_reasons(league, kind, side, price_c, side_p=None, opp=None):
    """Kelly Jan 2 careful rules. NBA: totals overs only, props over
    any stat/threshold, under only threshold >8, winner either side,
    all price >35c, props model >40%. NFL props: model >40%, price
    >35c, unders only receptions >=5 / rush+rec yards >=40. CFB team
    props: model >40%, price >35c, unders only threshold >=40.
    NFL/CFB totals/winner: no extra rule. Reasons [] = passes."""
    why = []
    if league == "NBA":
        if kind == "Total" and side != "Yes":
            why.append("NBA overs only (Kelly Jan 2: no NBA unders)")
        if kind == "Prop" and side != "Yes":
            _stat, thr = nba_prop_stat(opp or {})
            if thr is None or thr <= 8:
                why.append("NBA prop under only if threshold >8 events "
                           "(Kelly Jan 2: low-count unders are jagged)")
        if price_c is not None and price_c <= NBA_PRICE_FLOOR_C:
            why.append(f"price \u226435\u00a2 ({price_c:.1f}\u00a2; NBA picks need >35\u00a2)")
        if kind == "Prop" and side_p is not None and side_p <= MODEL_FLOOR:
            why.append(f"NBA prop model \u226440% ({side_p*100:.1f}% on side taken; "
                       "props only over 40%)")
    elif league in ("NFL", "CFB") and kind == "Prop":
        stat, thr = nba_prop_stat(opp or {})
        cat = ((opp or {}).get("category") or "").split(":")[-1]
        if side_p is not None and side_p <= MODEL_FLOOR:
            why.append(f"{league} prop model \u226440% ({side_p*100:.1f}% on "
                       "side taken; props only over 40%)")
        if price_c is not None and price_c <= NBA_PRICE_FLOOR_C:
            why.append(f"price \u226435\u00a2 ({price_c:.1f}\u00a2; {league} prop "
                       "picks need >35\u00a2)")
        if side != "Yes":
            need = 5 if cat == "rec" else 40
            if thr is None or thr < need:
                why.append(f"{league} prop under threshold too low "
                           f"({thr}+; unders only receptions \u22655, "
                           "rush/rec yards \u226540 — careful low-count unders)")
    return why
nba_pass_reasons = careful_pass_reasons  # back-compat alias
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

def opp(kind, label, model_p, bid, ask, vol, conf=None, max_spread=.10, league=None):
    # Wide books are display-only, not invisible: pregame player props
    # list with 11-25c spreads and vol 0, tightening game-day. Dropping
    # them here made per-player stats vanish from the page entirely
    # (Kelly Dec 29). select() marks spread>10c ineligible instead.
    if not (0 < bid < ask < 1) or ask - bid > max_spread: return None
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
             model_p=round(mp,4),  # exact side-taken p for the 40% floor
             raw_model_c=round(raw*100,1),
             kalshi_c=round(price*100,1), price_p=round(price,4),
             league=league, paper_pick=False, bid_c=round(bid*100,1),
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

def select(opps, league=None):
    """Selection layer (Kelly Dec 29, Claude+Codex synthesis): one
    verdict per game. Filter first (model >=40% on the side taken
    after calibration/shrinkage, >=3pp, <=8pp, price 15-85c; Kelly
    Jan 2 NBA: totals/props overs only, price >35c, winner kept
    either side under the same model/price guards, NBA props model
    strictly >40% and every eligible NBA prop is a paper pick),
    ladder conflict (Yes low strike + No high strike both eligible
    = variance disagreement, pass until ranges proven), then rank
    survivors by expected log growth at quarter-Kelly stake.
    All categories (Total/Winner/Prop player stats) Shadow, unbiased:
    same filter, same ranking, no category gets a head start."""
    for o in opps:
        why = []
        if o.get("check_data"): why.append("both sides +edge same strike")
        side_p = o.get("model_p", o["model_c"] / 100)
        if side_p < MODEL_FLOOR:
            why.append(f"model <40% ({side_p*100:.1f}% on side taken)")
        price_c = o.get("price_p", o["kalshi_c"] / 100) * 100
        why += careful_pass_reasons(o.get("league") or league, o["kind"],
                                o["side"], price_c, side_p, o)
        if o["net_pp"] < EDGE_BAR_PP: why.append(f"net {o['net_pp']}pp < 3pp bar")
        if o["net_pp"] > 8: why.append("net >8pp, likely missing info")
        if not 15 <= o["kalshi_c"] <= 85: why.append("price outside 15-85c")
        if o.get("conf_level") == "low":
            why.append("low confidence (unresolved injury/low-data starter)")
        if o["volume"] < 50:
            why.append("thin/no book (winner price is mid\u00b11c approx, "
                       "shadow-logged only until real bid/ask fetched)"
                       if o["kind"] == "Winner" else
                       f"thin/no book (vol {o['volume']} < 50)")
        if o["ask_c"] - o["bid_c"] > 10:
            why.append(f"spread {o['ask_c']-o['bid_c']:.0f}c > 10c "
                       "(early/wide book, display only)")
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
    # Kelly Jan 2 breadth: every eligible prop (any league, within
    # careful-unders/model>40 rules) is a paper pick — selected +
    # stake kept even when a total/winner (or another player's prop)
    # wins the one game verdict. Multiple players/game allowed;
    # one-per-player demotion afterwards removes duplicates only.
    for o in opps:
        o["paper_pick"] = bool(o["eligible"] and o["kind"] == "Prop")
        if o["paper_pick"]: o["selected"] = True
    for o in opps:  # alternatives unhighlighted/unfunded
        if o is not pick and not o.get("paper_pick"):
            o["kelly_frac"] = 0.0
    return dict(verdict=verdict, reason=reason,
                pick=(dict(kind=pick["kind"], side=pick["side"], label=pick["label"],
                           kalshi_c=pick["kalshi_c"], net_pp=pick["net_pp"],
                           log_growth_bp=pick["log_growth_bp"],
                           kelly_frac=pick["kelly_frac"]) if pick else None))


def player_of(o):
    """Player identity for a Prop opp (explicit field, else parse label)."""
    if o.get("player"): return o["player"]
    m = re.match(r"(.+?) \d+\+", o["label"])
    return m.group(1) if m else o["label"]

def one_per_player(rows):
    """One paper trade per player (Kelly Dec 30: don't double up on
    JSN). Eligible prop rows for the same player — different
    thresholds (110+/120+ receiving) or different stats (receptions
    + receiving yards) — are one correlated opinion, not separate
    trades. Keep the best by log growth (a game verdict pick wins
    ties: it already has the game's best log growth); demote the
    rest to pass with the reason shown. Display rows stay visible
    as alternatives; only the winner can carry a stake/alert."""
    groups = {}
    for o in rows:
        if o["kind"] == "Prop" and o.get("eligible"):
            groups.setdefault(norm_name(player_of(o)), []).append(o)
    demoted = 0
    for rows_ in groups.values():
        if len(rows_) < 2: continue
        win = max(rows_, key=lambda o: (bool(o.get("selected")),
                                        o["log_growth_bp"], o["volume"]))
        for o in rows_:
            if o is win: continue
            o["eligible"] = False; o["selected"] = False
            o["paper_pick"] = False; o["kelly_frac"] = 0.0
            o.setdefault("pass_reasons", []).append(
                f"one trade per player: {win['side']} {win['label']} is "
                f"the {player_of(o)} paper trade — no doubling up")
            demoted += 1
    return demoted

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
    # Forward settlement ledger (Jan 2, 2027 audit): the shadow log above
    # lacks timestamp, game start, selected pick, bid/ask and volume, so
    # verdict picks had to be reconstructed. Log those fields here,
    # deduped by UTC day + start + market + eligible/selected state.
    # Settlement dedup: first eligible row and first selected row per
    # (start, game, kind, label, side). Paper only.
    fpath = os.path.expanduser(
        "~/workspace/totals-study/settlement-audit/forward_ledger.csv")
    os.makedirs(os.path.dirname(fpath), exist_ok=True)
    fseen = set()
    if os.path.exists(fpath):
        fseen = {(r["day"], r["start"], r["game"], r["kind"], r["label"],
                  r["side"], r["eligible"], r["selected"])
                 for r in csv.DictReader(open(fpath))}
    fnew = not os.path.exists(fpath)
    ts = datetime.now(timezone.utc).isoformat()
    with open(fpath, "a", newline="") as f:
        w = csv.writer(f)
        if fnew: w.writerow(["ts","day","league","game","start","kind",
            "category","player","label","side","model_c","raw_model_c",
            "kalshi_c","bid_c","ask_c","net_pp","log_growth_bp",
            "kelly_frac","volume","conf","conf_level","eligible",
            "selected","verdict","status"])
        for g in games:
            for o in g["opps"]:
                key = (day, g.get("start",""), g["name"], o["kind"],
                       o["label"], o["side"], str(o["eligible"]),
                       str(bool(o.get("selected"))))
                if key in fseen: continue
                fseen.add(key)
                w.writerow([ts, day, g["league"], g["name"],
                    g.get("start",""), o["kind"], o.get("category",""),
                    o.get("player",""), o["label"], o["side"],
                    o["model_c"], o.get("raw_model_c",""), o["kalshi_c"],
                    o.get("bid_c",""), o.get("ask_c",""), o["net_pp"],
                    o["log_growth_bp"], o.get("kelly_frac",""),
                    o.get("volume",""), o.get("conf",""),
                    o.get("conf_level",""), o["eligible"],
                    bool(o.get("selected")), g["verdict"]["verdict"],
                    o["status"]])

def paper_pick_log(rows):
    """Deduped forward ledger of eligible prop paper picks, all
    leagues (Kelly Jan 2 breadth: capture edge wherever found within
    careful-unders/model>40 rules; ranked by log growth). Existing
    shadow_log/forward_ledger only carry each game's top display
    opps, so an eligible prop outside the top-8 could go unlogged;
    this logs every eligible NBA prop from the full pregame prop
    list, first snapshot per day+start+game+label+side. Paper only."""
    path = os.path.expanduser(
        "~/workspace/totals-study/edge-selection/paper_picks.csv")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    day = datetime.now(timezone.utc).date().isoformat()
    seen = set()
    if os.path.exists(path):
        seen = {(r["day"], r["start"], r["game"], r["label"], r["side"])
                for r in csv.DictReader(open(path))}
    fields = ["ts","day","league","game","start","kind","category",
              "player","label","side","model_c","model_p","kalshi_c",
              "net_pp","log_growth_bp","kelly_frac","volume","eligible",
              "paper_pick","status"]
    new = not os.path.exists(path); n = 0
    with open(path, "a", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        if new: w.writeheader()
        ts = datetime.now(timezone.utc).isoformat()
        for o in sorted(rows, key=lambda x: -x.get("log_growth_bp", 0)):
            if not (o["kind"] == "Prop"
                    and o.get("eligible") and o.get("paper_pick")
                    and not careful_pass_reasons(o.get("league"), "Prop",
                        o["side"],
                        o.get("price_p", o["kalshi_c"] / 100) * 100,
                        o.get("model_p"), o)
                    ):
                continue
            key = (day, o.get("start", ""), o["game"], o["label"], o["side"])
            if key in seen: continue
            seen.add(key); n += 1
            w.writerow({k: o.get(k, "") for k in fields} | dict(
                ts=ts, day=day, status=o.get("status", "Shadow")))
    return n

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

def parse_start(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))

def in_window(games, now):
    """Live-update window: tip/kickoff within 30m, or started <5h ago.
    Outside it the 5-min job exits without touching Kalshi/ESPN."""
    return any(now - timedelta(hours=5) <= parse_start(g["start"])
               <= now + timedelta(minutes=30) for g in games)

def cache_load():
    try: return json.load(open(CACHE))
    except Exception: return {}

def cache_save(c):
    json.dump(c, open(CACHE, "w"))

def fetch_props(cache, live_mode, nfl_window):
    """NFL prop markets, one attempt per series (429 = hard stop).
    In live mode outside an NFL window, reuse cache so an NBA night
    does not spend Kalshi calls re-pricing Sunday props."""
    if live_mode and not nfl_window and cache.get("props"):
        return {tuple(k.split("|")): v for k, v in cache["props"].items()}
    rows = {}
    for series in ["KXNFLREC", "KXNFLRSHYDS", "KXNFLRECYDS"]:
        # get() raises RateLimited on 429; other errors -> cache/empty
        try:
            d = get(f"https://api.elections.kalshi.com/trade-api/v2/markets"
                    f"?series_ticker={series}&status=open&limit=1000")
        except RateLimited:
            raise
        except Exception as e:
            print(f"props {series} {e}", file=sys.stderr); continue
        for m in d["markets"]:
            player = m["title"].split(":")[0]
            thr = int(re.search(r"(\d+)\+", m["title"]).group(1))
            rows[(series, player, thr)] = {k: m.get(k) for k in
                ("yes_bid_dollars","yes_ask_dollars","volume_fp")}
    if rows:
        cache["props"] = {"|".join(map(str, k)): v for k, v in rows.items()}
        cache["props_ts"] = datetime.now(timezone.utc).isoformat()
    return rows

CFB_TEAM_SERIES = {"KXNCAAFTEAMRSHYDS": ("team_rush", "team rushing yards", 55.0),
                   "KXNCAAFTEAMRECYDS": ("team_rec", "team receiving yards", 65.0)}
def fetch_cfb_team(cache, live_mode, cfb_window):
    """Kalshi CFB team rushing/receiving ladders (no CFB player props
    are listed; team receptions series exists but has no open markets).
    One attempt per series, 429 hard stop, cache outside CFB window."""
    if live_mode and not cfb_window and cache.get("cfb_team"):
        return cache["cfb_team"]
    rows = {}
    for series in CFB_TEAM_SERIES:
        d = get("https://api.elections.kalshi.com/trade-api/v2/markets"
                f"?series_ticker={series}&status=open&limit=1000")
        for m in d.get("markets", []):
            pair = m["event_ticker"].split("-")[-1][7:] \
                .replace("MIZZ", "MIZ").replace("OKLA", "OU")
            tail = m["ticker"].split("-")[-1]
            mm = re.match(r"([A-Z]+)(\d+)$", tail)
            if not mm: continue
            team = {"MIZZ": "MIZ", "OKLA": "OU"}.get(mm.group(1), mm.group(1))
            rows[f"{series}|{pair}|{team}|{mm.group(2)}"] = {
                k: m.get(k) for k in ("yes_bid_dollars", "yes_ask_dollars",
                                      "volume_fp")}
    if rows:
        cache["cfb_team"] = rows
        cache["cfb_team_ts"] = datetime.now(timezone.utc).isoformat()
    return rows

def live_map(league, games, now):
    """ESPN score/clock by ESPN game id, only for window games.
    Scoreboard is per-day (ET); fetch the PT+ET dates involved."""
    todo = [g for g in games if now - timedelta(hours=5)
            <= parse_start(g["start"]) <= now + timedelta(minutes=30)]
    if not todo: return {}
    dates = set()
    for g in todo:
        for tz in ("America/Los_Angeles", "America/New_York"):
            dates.add(parse_start(g["start"]).astimezone(ZoneInfo(tz)).date())
    out = {}
    for day in sorted(dates):
        try:
            d = get(f"https://site.api.espn.com/apis/site/v2/sports/"
                    f"{CFG[league]['espn']}/scoreboard?dates={day:%Y%m%d}&limit=100")
        except Exception as e:
            print(f"espn live {league} {day} {e}", file=sys.stderr); continue
        for e in d.get("events", []):
            c = e["competitions"][0]; st = e["status"]
            score = {t["homeAway"]: float(t.get("score") or 0)
                     for t in c["competitors"]}
            out[str(e["id"])] = dict(
                state=st["type"].get("state", "pre"),
                period=st.get("period", 0), clock=st.get("displayClock", ""),
                detail=st["type"].get("shortDetail", ""),
                home_score=score.get("home", 0), away_score=score.get("away", 0))
    return out

def clock_left(clock, default):
    """Minutes left in the period from ESPN displayClock. Formats:
    '10:56' normally, but sub-minute and period-end clocks have no
    colon and are in SECONDS: '24.5', and '0.0' at halftime / end of
    quarter. The old parser fell back to a full period on '0.0', so
    halftime priced as 75% of the game left (model total 312 vs
    Kalshi 236, Dec 29) and end-of-3rd as 50% left instead of 25%."""
    try:
        clock = str(clock).strip()
        if ":" in clock:
            m, sec = clock.split(":"); return int(m) + float(sec) / 60
        return float(clock) / 60  # bare number = seconds remaining
    except Exception:
        return default

def frac_remaining(league, period, clock):
    """Fraction of regulation left from period+clock. In OT this is
    ~0 for temperature purposes; live_adjust prices the OT period
    itself separately (remaining OT scoring is not ~0)."""
    per_min = 12 if league == "NBA" else 15
    left = clock_left(clock, per_min)
    if period <= 0: return 1.0
    if period > 4: return min(0.03, left / (4 * per_min))
    return max(0.0, ((4 - period) * per_min + left) / (4 * per_min))

# Live OT/endgame (Kelly Dec 29: a tie sends it to OT, so the under
# is short an extra period; close endgames foul and inflate scoring).
# Declared, shadow only, same constants as the pregame OT mixture
# (build_sports: OT extra 23.2 +/- 11.1 NBA). NFL OT declared smaller.
OT_LIVE = {"NBA": (OT_EXTRA_MEAN, OT_EXTRA_SD, 5.0),   # mean, sd, OT minutes
           "NFL": (7.0, 5.5, 10.0), "CFB": (10.0, 7.0, 10.0)}
FOUL_A = 3.0  # NBA pts: close-endgame fouling deviation vs average game

def p_tie_live(margin_live, sig_m, frac):
    """P(tied at the end of the period | live margin). Tie density of
    the remaining-margin Normal; the 1.8x pregame clustering scale
    (fouling keeps games close) tapers to 1.2 late, when the discrete
    last possessions dominate. Tied at the buzzer is handled by caller."""
    scale = 1.2 + 0.6 * min(1.0, frac)
    return min(0.95, scale * NORM.pdf(margin_live / sig_m) / sig_m)

def live_adjust(g, live, league):
    """Conditional model given score+clock (declared, shadow only).

    Regulation remaining = (pregame mu stripped of its average OT
    expectation) x frac left x pace (observed pace shrunk halfway by
    elapsed fraction, clamped 0.85-1.15), plus a fouling deviation:
    FOUL_A x (P(close finish | live margin) - P(close finish)
    pregame), so a tied endgame scores above the normal rate (FT
    parade, clock stopped) and a blowout below it (clock runs).
    On top sits the OT mixture: with prob p_ot_live (tie density of
    the live margin) an extra period adds OT mean/sd — a tied game
    late is therefore heavily over-weighted, not a coin flip around
    the current score. In OT itself, remaining scoring is the OT
    rate over the OT clock, plus a next-OT tie term. At tip this
    reduces exactly to the pregame mu. Sigma scales sqrt(time left).
    Margin likewise: current + pregame margin x frac."""
    cfg = CFG[league]
    per_min = 12 if league == "NBA" else 15
    reg_min = 4 * per_min
    period = live["period"]
    left = clock_left(live["clock"], per_min)
    f = frac_remaining(league, period, live["clock"])
    cur = live["home_score"] + live["away_score"]
    margin_cur = live["home_score"] - live["away_score"]
    mu, margin = g["model_total"], g.get("model_margin", 0)
    ot_mean, ot_sd, ot_min = OT_LIVE[league]
    p_ot_pre = nba_p_ot(margin) if league == "NBA" else \
        p_tie_live(margin, cfg["margin_sigma"], 1.0)
    elapsed = 1 - f
    pace = 1.0
    if elapsed > 0.05 and mu > 0:
        pace_obs = cur / (mu * elapsed)
        pace = min(1.15, max(0.85, 1 + 0.5 * elapsed * (pace_obs - 1)))
    if period > 4:  # in OT: price the rest of this OT + a possible next
        mins_left = min(left, ot_min)
        rem = ot_mean * (mins_left / ot_min) * pace
        sig_reg = max(1.2, ot_sd * math.sqrt(mins_left / ot_min))
        margin_live = margin_cur + margin * (mins_left / reg_min)
        sig_m_tie = max(0.8, cfg["margin_sigma"] * math.sqrt(mins_left / reg_min))
        p_close_avg = 0.90  # reaching OT already means a close game
    else:
        mins_left = f * reg_min
        rem = (mu - p_ot_pre * ot_mean) * f * pace
        sig_reg = max(1.2 if league == "NBA" else 1.0,
                      cfg["sigma"] * math.sqrt(max(f, 0.002)))
        margin_live = margin_cur + margin * f
        sig_m_tie = max(0.8, cfg["margin_sigma"] * math.sqrt(max(f, 0.002)))
        p_close_avg = (NORM.cdf((8 - margin) / cfg["margin_sigma"])
                       - NORM.cdf((-8 - margin) / cfg["margin_sigma"]))
    # Fouling endgame: deviation only, so tip-off stays at pregame mu.
    foul = 0.0
    if league == "NBA" and mins_left > 0:
        p_close = (NORM.cdf((8 - margin_live) / sig_m_tie)
                   - NORM.cdf((-8 - margin_live) / sig_m_tie))
        foul = FOUL_A * (p_close - p_close_avg)
    mu_reg = cur + rem + foul
    if mins_left <= 0 and margin_cur == 0:
        p_ot = 1.0  # tied at the buzzer: OT is certain, not a density
    elif mins_left <= 0:
        p_ot = 0.0
    else:
        p_ot = p_tie_live(margin_live, sig_m_tie, mins_left / reg_min)
    mu_live = mu_reg + p_ot * ot_mean
    sig_live = math.sqrt(sig_reg ** 2
                         + p_ot * (ot_sd ** 2 + (1 - p_ot) * ot_mean ** 2))
    sig_m = max(2.0, cfg["margin_sigma"] * math.sqrt(max(f, 0.01)))
    return dict(frac_remaining=round(f, 3), pace_factor=round(pace, 3),
                model_total_live=round(mu_live, 1),
                mu_reg_live=round(mu_reg, 1),
                sigma_live=round(sig_live, 1),
                sigma_reg_live=round(sig_reg, 1),
                p_ot_live=round(p_ot, 3), foul_bump=round(foul, 1),
                ot_extra_mean=ot_mean, ot_extra_sd=ot_sd,
                margin_live=round(margin_live, 1),
                p_home_live=round(NORM.cdf(margin_live / sig_m), 3))

def p_over_live(adj, strike):
    """P(final total > strike | score, clock): regulation/OT mixture,
    so No on an over near the current score in a tied game is priced
    short the extra period. Temperature shrink fades with time left
    squared (T=4 at tip -> T=1 at the end): pregame the model-vs-line
    gap is mostly noise, late the score is known."""
    p_ot = adj.get("p_ot_live", 0.0)
    mu_reg = adj.get("mu_reg_live", adj["model_total_live"])
    sig_reg = adj.get("sigma_reg_live", adj["sigma_live"])
    raw = (1 - p_ot) * (1 - NORM.cdf((strike - mu_reg) / sig_reg))
    if p_ot > 0:
        raw += p_ot * (1 - NORM.cdf(
            (strike - mu_reg - adj["ot_extra_mean"])
            / math.sqrt(sig_reg ** 2 + adj["ot_extra_sd"] ** 2)))
    raw = min(0.999, max(0.001, raw))
    t = 1 + 3 * adj["frac_remaining"] ** 2
    return sig(logit(raw) / t)

# --- Live (midgame) NBA player props (Kelly Dec 29: "Reaves likelihood
# to reach 20 points"). P(final >= thr | current stat, minutes played,
# clock, margin, fouls): remaining minutes from pregame expected
# minutes minus played (capped by clock, cut for blowout benching and
# foul trouble, plus OT expectation), per-minute rate = pregame rate
# blended toward tonight's observed rate (weight played/(played+18),
# ratio capped 0.6-1.6x: hot hand regresses), remaining stat NegBin
# with k scaled by minutes share. Declared, shadow only, same filter/
# log-growth selection as every category. Fresh Kalshi prop prices
# each q5m run while a game is in play (one attempt/series, 429 hard
# stop -> last-good + cooldown); ESPN summary boxscore per live game.
PROP_SERIES = {"KXNBAPTS":"pts","KXNBAAST":"ast","KXNBA3PT":"tpm",
               "KXNBAREB":"reb"}
PROP_K = {"pts":12.0,"ast":6.0,"tpm":8.0,"reb":8.0}
# Live remaining-count dispersion: pregame NegBin k mostly prices
# minutes/role uncertainty, already conditioned on live. Scaling k
# down with minutes left made P(no more stat) far too high vs the
# in-play book (a board of fake No edges, Dec 29). Remaining counts
# are near-Poisson (points clustered in 2s/3s, so lower k).
PROP_K_LIVE = {"pts":18.0,"ast":25.0,"tpm":20.0,"reb":25.0}
PROP_UNIT = {"pts":"points","ast":"assists","tpm":"threes","reb":"rebounds"}

def p_ge_nb(mu, k, thr):
    """P(X >= thr), NegBin mean mu size k (same as nba-props model)."""
    if thr <= 0: return 0.999
    if mu <= 0: return 0.001
    p = k / (k + mu); term = p ** k; cdf = term
    for x in range(1, thr):
        term *= (x - 1 + k) / x * (1 - p); cdf += term
    return max(0.001, min(0.999, 1 - cdf))

def norm_name(s):
    import unicodedata
    s = unicodedata.normalize("NFKD", s).encode("ascii","ignore").decode()
    return re.sub(r"[^a-z ]", "", s.lower()).strip()

def fetch_live_prop_markets():
    """Fresh in-play Kalshi NBA prop markets by ticker. 429 raises."""
    out = {}
    for series in PROP_SERIES:
        d = get("https://api.elections.kalshi.com/trade-api/v2/markets"
                f"?series_ticker={series}&status=open&limit=1000")
        for m in d.get("markets", []):
            out[m["ticker"]] = m
    return out

def boxscore(game_id):
    """ESPN summary boxscore: norm name -> live stat line."""
    try:
        d = get("https://site.api.espn.com/apis/site/v2/sports/"
                f"basketball/nba/summary?event={game_id}")
    except Exception as e:
        print(f"boxscore {game_id} {e}", file=sys.stderr); return {}
    out = {}
    for t in d.get("boxscore", {}).get("players", []):
        for st in t.get("statistics", []):
            names = st.get("names", [])
            for a in st.get("athletes", []):
                v = dict(zip(names, a.get("stats") or []))
                if not v: continue
                def num(k):
                    try: return float(str(v.get(k, "0")).split("-")[0])
                    except Exception: return 0.0
                out[norm_name(a["athlete"]["displayName"])] = dict(
                    name=a["athlete"]["displayName"], min=num("MIN"),
                    pts=num("PTS"), ast=num("AST"), reb=num("REB"),
                    tpm=num("3PT"), pf=num("PF"),
                    starter=bool(a.get("starter")),
                    dnp=bool(a.get("didNotPlay")))
    return out

def live_prop_p(row, box, lv, adj):
    """(p_yes, info) for one board row given the live boxscore line."""
    stat, thr = row["stat"], row["thr"]
    cur, played = box[stat], box["min"]
    exp_min = row.get("exp_min") or (32 if box["starter"] else 20)
    f = adj["frac_remaining"] if adj else 0
    period = lv["period"]
    if period > 4:  # OT: share of remaining OT clock + next-OT term
        share = exp_min / 48
        rem = share * min(clock_left(lv["clock"], 5), 5)
        rem += share * 5 * (adj.get("p_ot_live", 0) if adj else 0)
    else:
        # Remaining minutes: blend (expected total - played) with
        # rotation share x clock left. exp-played alone undercounts
        # starters late in close games (coach extends them), which
        # manufactured a board of fake No/under edges Dec 29.
        game_left = f * 48
        rem = 0.5 * max(0.0, exp_min - played) \
            + 0.5 * (exp_min / 48) * game_left
        margin0 = abs(lv["home_score"] - lv["away_score"])
        if period >= 4 and margin0 <= 12 and box["starter"]:
            rem = max(rem, 0.8 * game_left)  # closers stay in
        rem = min(rem, game_left)
        rem += (exp_min / 48) * 5 * (adj.get("p_ot_live", 0) if adj else 0)
    margin = abs(lv["home_score"] - lv["away_score"])
    if period >= 4 and margin >= 20: rem *= 0.35   # starters sit
    elif period >= 4 and margin >= 15: rem *= 0.6
    if box["pf"] >= 5: rem *= 0.5                  # foul trouble
    elif box["pf"] >= 4 and period <= 3: rem *= 0.75
    pre_rate = row["mu"] / exp_min if exp_min else 0
    obs_rate = cur / played if played >= 3 else pre_rate
    w = played / (played + 18)                     # tonight, shrunk
    rate = (1 - w) * pre_rate + w * obs_rate
    if pre_rate > 0:
        rate = min(1.6 * pre_rate, max(0.6 * pre_rate, rate))
    mu_rem = rate * rem
    k_rem = PROP_K_LIVE[stat]
    need = thr - cur
    p = p_ge_nb(mu_rem, k_rem, int(math.ceil(need))) if need > 0 else 0.999
    info = dict(now=cur, played_min=round(played), rem_min=round(rem, 1),
                proj_final=round(cur + mu_rem, 1), need=max(0, need))
    return p, info


def main(live_mode=False):
    now = datetime.now(timezone.utc)
    if live_mode and os.path.exists(COOLDOWN):
        try:
            if float(open(COOLDOWN).read()) > now.timestamp():
                print("edges live: 429 cooldown, skipping"); return
        except Exception: pass
    leagues = [lg for lg in ("NBA", "NFL", "CFB") if os.path.exists(
        os.path.join(ROOT, f"monitors/data/{lg.lower()}.json"))]
    data = {league: json.load(open(os.path.join(
        ROOT, f"monitors/data/{league.lower()}.json"))) for league in leagues}
    window = {league: in_window(data[league]["games"], now) for league in data}
    if live_mode and not any(window.values()):
        print("edges live: no game in window, skipping"); return
    cache = cache_load()
    props = fetch_props(cache, live_mode, window["NFL"])
    cfb_team = fetch_cfb_team(cache, live_mode, window.get("CFB", False)) \
        if "CFB" in data else {}
    prop_rows = list(csv.DictReader(open(os.path.expanduser(
        "~/workspace/totals-study/props/current_vs_kalshi.csv"))))
    # NBA props board, loaded once (was re-read per game). Refreshed by
    # edges_props.sh twice daily; stale >18h is not shown as current.
    try:
        nb = json.load(open(os.path.expanduser(
            "~/workspace/totals-study/nba-props/board.json")))
        nb_age_h = (now - parse_start(nb["generated"])).total_seconds() / 3600
    except Exception:
        nb, nb_age_h = {"rows": [], "generated": None}, 999
    props_board = dict(generated=nb.get("generated"),
                       age_h=round(nb_age_h, 1),
                       pre_rows=sum(r["state"] == "pre" for r in nb["rows"]),
                       pre_games=sorted({r["game"] for r in nb["rows"]
                                         if r["state"] == "pre"}))
    games_out, all_props, live_props = [], [], []
    board_by_ticker = {r["ticker"]: r for r in nb["rows"]}
    for league in leagues:
        # Kalshi: fresh only for window leagues in live mode (429 guard:
        # an NBA night must not re-price the whole NFL slate q5m);
        # other league reuses cache from the last full build.
        if live_mode and not window[league] and cache.get(league):
            kal = cache[league]
        else:
            kal = kalshi_markets(CFG[league], strict=True)
            cache[league] = kal
            cache[league + "_ts"] = now.isoformat()
        live = live_map(league, data[league]["games"], now) if window[league] else {}
        # Midgame props: fresh Kalshi prices + ESPN boxscores, only
        # while an NBA game is actually in play (429 = hard stop).
        live_markets, boxes = {}, {}
        if league == "NBA" and any(v["state"] == "in" for v in live.values()):
            live_markets = fetch_live_prop_markets()
            for gid, v in live.items():
                if v["state"] == "in":
                    boxes[gid] = boxscore(gid)
        for g in data[league]["games"]:
            pair = g["away"]["abbr"] + g["home"]["abbr"]
            k = kal.get(pair) or kal.get(g["home"]["abbr"]+g["away"]["abbr"])
            if k and k.get("p_win") and g["home"]["abbr"] not in k["p_win"]:
                k = kal.get(g["home"]["abbr"]+g["away"]["abbr"]) or k
            lv = live.get(str(g.get("id")))
            start = parse_start(g["start"])
            if lv: state = lv["state"]
            elif start > now: state = "pre"
            elif start < now - timedelta(hours=5): state = "post"
            else: state = "unknown"  # started, no ESPN score: never
            # price a pregame model against in-play Kalshi quotes
            adj = live_adjust(g, lv, league) if state == "in" and lv else None
            opps = []
            conf = g.get("conf_override") or confidence(g, league)
            if state in ("pre", "in") and k and k.get("ladder"):
                for r in k["ladder"]:
                    if abs(r["strike"] - (k["total"] or r["strike"])) > .15*CFG[league]["sigma"]:
                        continue
                    mp = (p_over_live(adj, r["strike"]) if adj else
                          model_p_over(g["model_total"], CFG[league]["sigma"],
                                       r["strike"], g.get("model_margin",0), league))
                    o = opp("Total", f"Over {r['strike']}", mp, r["bid"], r["ask"], r["volume"], conf, league=league)
                    if o: opps.append(o)
                pw = k.get("p_win", {})
                if g["home"]["abbr"] in pw:
                    mid = pw[g["home"]["abbr"]]
                    p_home = adj["p_home_live"] if adj else g["p_home_win"]
                    mp = (p_home + mid) / 2
                    book = (k.get("p_win_book") or {}).get(g["home"]["abbr"])
                    if book:  # real executable winner book
                        o = opp("Winner", f"{g['home']['name']} win", mp,
                                book["bid"], book["ask"], book["volume"], conf,
                                league=league)
                    else:     # synthetic mid+-1c, shadow-logged only
                        o = opp("Winner", f"{g['home']['name']} win", mp,
                                max(.01,mid-.01), min(.99,mid+.01), 0, conf,
                                league=league)
                    if o: opps.append(o)
            # Props are pregame-only: no live player-stat feed, so an
            # in-play prop price vs a pregame model is fake edge.
            if league == "NFL" and state == "pre":
                for r in prop_rows:
                    if {r["team"], r["opp"]} != {g["home"]["abbr"], g["away"]["abbr"]}:
                        continue
                    m = props.get((r["series"], r["player"], int(r["threshold"])))
                    if not m or not r.get("model_p"): continue
                    kind = {"KXNFLREC":"rec","KXNFLRSHYDS":"rush",
                            "KXNFLRECYDS":"recyds"}[r["series"]]
                    unit = {"rec":"receptions","rush":"rush yards",
                            "recyds":"receiving yards"}[kind]
                    thr = int(r["threshold"])
                    key = min([k2 for k2 in PLATT if k2[0]==kind],
                              key=lambda k2: abs(k2[1]-thr))
                    s, i = PLATT[key]
                    mp = sig(s*logit(float(r["model_p"])) + i)
                    o = opp("Prop", f"{r['player']} {thr}+ {unit}", mp,
                            float(m.get("yes_bid_dollars") or 0),
                            float(m.get("yes_ask_dollars") or 1),
                            float(m.get("volume_fp") or 0), max_spread=1.0,
                            league=league)
                    if o:
                        o["category"] = "Prop:" + kind
                        o["player"] = r["player"]
                        o["mu"] = float(r["mu"])
                        opps.append(o)
            # CFB team rushing/receiving (Kelly Dec 30): Kalshi lists
            # team ladders, no player props. Model mu from build_cfb
            # (pace/efficiency), Normal sigma declared, halfway shrink
            # to market. Books are wide/thin (vol ~0): display-only
            # until they pass the same spread/vol filter as everything.
            if league == "CFB" and state == "pre":
                for series, (kind, unit, sigma) in CFB_TEAM_SERIES.items():
                    for abbr in (g["away"]["abbr"], g["home"]["abbr"]):
                        mu = (g.get("team_mu") or {}).get(abbr, {}).get(
                            "rush_mu" if kind == "team_rush" else "rec_mu")
                        if mu is None: continue
                        for key, m in cfb_team.items():
                            s2, pair2, team2, thr2 = key.split("|")
                            if s2 != series or team2 != abbr or \
                                    pair2 not in (pair, g["home"]["abbr"] +
                                                  g["away"]["abbr"]):
                                continue
                            thr = int(thr2)
                            if abs(thr - mu) > 1.2 * sigma: continue
                            bid = float(m.get("yes_bid_dollars") or 0)
                            ask = float(m.get("yes_ask_dollars") or 1)
                            if not 0 < bid < ask < 1: continue
                            p_yes = 1 - NORM.cdf((thr - 0.5 - mu) / sigma)
                            mid = (bid + ask) / 2
                            p_adj = mid + (p_yes - mid) * 0.5
                            name = g["home"]["name"] if abbr == \
                                g["home"]["abbr"] else g["away"]["name"]
                            o = opp("Prop", f"{name} {thr}+ {unit}", p_adj,
                                    bid, ask, float(m.get("volume_fp") or 0),
                                    conf, max_spread=1.0, league=league)
                            if o:
                                o["category"] = "Prop:" + kind
                                o["player"] = name + " team"
                                o["mu"] = mu
                                o["raw_model_c"] = round(
                                    (p_yes if o["side"] == "Yes"
                                     else 1 - p_yes) * 100, 1)
                                opps.append(o)
            # NBA props (Kelly Dec 29: assists/threes/points averages):
            # cached board from totals-study/nba-props/model.py, no extra
            # Kalshi calls in the q5m job. Pregame only, same unbiased
            # filter/log-growth ranking as every category.
            if league == "NBA" and state == "pre" and nb_age_h < 18:
                unit = PROP_UNIT
                for r in nb["rows"]:
                    if r["game"] != pair or r["state"] != "pre":
                        continue
                    # board p_adj is P(Yes) on every row (model.py stores
                    # mp if Yes else 1-mp); flipping No rows here made
                    # fake 80pp edges once wide books became visible.
                    p_yes = r["p_adj"]
                    o = opp("Prop", f"{r['player']} {r['thr']}+ {unit[r['stat']]}",
                            p_yes, r["bid_c"] / 100, r["ask_c"] / 100,
                            r["volume"], conf if r["conf"] == "low" else None,
                            max_spread=1.0, league=league)
                    if o:
                        o["category"] = "Prop:" + r["stat"]
                        o["player"] = r["player"]
                        o["mu"] = r["mu"]  # model average, shown on page
                        if r["conf"] == "low":
                            o["conf_level"] = "low"
                        opps.append(o)
            if league == "NBA" and state == "in" and live_markets:
                box = boxes.get(str(g.get("id")), {})
                for ticker, m in live_markets.items():
                    row = board_by_ticker.get(ticker)
                    if not row or row["game"] != pair:
                        continue
                    line = box.get(norm_name(row["player"]))
                    if not line or line["dnp"]:
                        continue
                    p_yes, info = live_prop_p(row, line, lv, adj)
                    bid = float(m.get("yes_bid_dollars") or 0)
                    ask = float(m.get("yes_ask_dollars") or 1)
                    if not 0 < bid < ask < 1:
                        continue
                    # Same halfway shrink to market as pregame props
                    # (uncalibrated vs market); raw kept for audit.
                    mid = (bid + ask) / 2
                    p_adj = mid + (p_yes - mid) * 0.5
                    o = opp("Prop",
                            f"{row['player']} {row['thr']}+ {PROP_UNIT[row['stat']]}"
                            f" · now {info['now']:.0f} in {info['played_min']}m,"
                            f" ~{info['rem_min']}m left, proj {info['proj_final']}",
                            p_adj, bid, ask,
                            float(m.get("volume_fp") or 0), max_spread=1.0,
                            league=league)
                    if o:
                        o["category"] = "Prop:" + row["stat"]
                        o["player"] = row["player"]
                        o["mu"] = info["proj_final"]
                        o["raw_model_c"] = round(
                            (p_yes if o["side"] == "Yes" else 1 - p_yes) * 100, 1)
                        o["live_prop"] = info
                        opps.append(o)
            verdict = select(opps, league)
            if state == "post":
                verdict = dict(verdict="PASS", pick=None, reason=(
                    f"final {g['away']['abbr']} {lv['away_score']:.0f}–"
                    f"{lv['home_score']:.0f} {g['home']['abbr']}" if lv
                    else "game over"))
            elif state == "unknown":
                verdict = dict(verdict="PASS", pick=None,
                               reason="live score unavailable — not pricing "
                                      "pregame model vs in-play quotes")
            if state == "in":
                live_props += [{**o, "game": g["name"], "league": league,
                                "start": g["start"], "live": lv}
                               for o in opps if o.get("live_prop")]
            if state == "pre":
                all_props += [{**o, "game": g["name"], "league": league,
                               "start": g["start"]}
                              for o in opps if o["kind"] == "Prop"]
            opps.sort(key=lambda o: (not o["selected"], -o["log_growth_bp"], -o["net_pp"]))
            # Display order guarantees per-player stats are visible:
            # pick first, then best prop per stat (points/assists/threes,
            # NFL rec/rush), then the rest. Selection above is unchanged.
            seen_cat, disp = set(), []
            for o in opps:
                if o["kind"] == "Prop" and o["category"] not in seen_cat:
                    seen_cat.add(o["category"]); disp.append(o)
            disp = [o for o in opps if o["selected"]] + disp + \
                   [o for o in opps if o not in disp and not o["selected"]]
            top, counts = [], {}
            limit = 8 if any(o["kind"] == "Prop" for o in opps) else 5
            for o in disp:
                if o in top: continue
                cap = {"Total":2, "Winner":1}.get(o["kind"], 5)
                player = ("player", norm_name(player_of(o)))
                if counts.get(o["kind"],0) >= cap: continue
                if o["kind"]=="Prop" and counts.get(player,0) >= 2: continue
                top.append(o); counts[o["kind"]] = counts.get(o["kind"],0)+1
                counts[player] = counts.get(player,0)+1
                if len(top) == limit: break
            top.sort(key=lambda o: (not o["selected"], o["kind"] != "Prop",
                                    -o["log_growth_bp"], -o["net_pp"]))
            games_out.append(dict(league=league, name=g["name"],
                start=g["start"], model_total=g["model_total"],
                kalshi_total=(k or {}).get("total") or g.get("kalshi_total"),
                p_home=(adj["p_home_live"] if adj else g["p_home_win"]),
                kalshi_p_home=g.get("kalshi_p_home_win"),
                home=g["home"]["abbr"], away=g["away"]["abbr"], opps=top,
                verdict=verdict, state=state, live=lv, live_adj=adj, **conf))
    games_out.sort(key=lambda g: g["start"])
    fetched = len(games_out)
    # Finished games leave the screen (Kelly Dec 29): a final is not
    # an opportunity, and nine final cards bury tomorrow's pregame
    # props. Settlement/scoring lives in the shadow ledgers, not here.
    games_out = [g for g in games_out if g["state"] != "post"]
    finished = fetched - len(games_out)
    if not fetched and os.path.exists(OUT):
        print("no games fetched; keeping last-good", file=sys.stderr); return
    # One paper trade per player, enforced globally: a player can
    # only be the verdict pick once across the whole board (normally
    # impossible — one game per player — but duplicate listings or a
    # doubleheader must not double the exposure). Loser game passes.
    sel = [(g, o) for g in games_out for o in g["opps"]
           if o.get("selected") and o["kind"] == "Prop"]
    by_player = {}
    for g, o in sel:
        by_player.setdefault(norm_name(player_of(o)), []).append((g, o))
    for rows_ in by_player.values():
        if len(rows_) < 2: continue
        win_g, win_o = max(rows_, key=lambda t: (t[1]["log_growth_bp"],
                                                 t[1]["volume"]))
        for g, o in rows_:
            if o is win_o: continue
            o["selected"] = False; o["eligible"] = False
            o["paper_pick"] = False; o["kelly_frac"] = 0.0
            o.setdefault("pass_reasons", []).append(
                f"one trade per player: {player_of(o)} already the paper "
                f"trade in {win_g['name']} — no doubling up")
            # An eligible NBA prop paper pick need not be the verdict
            # pick; only a demoted verdict pick turns the game to PASS.
            vp = g["verdict"].get("pick")
            if vp and vp["label"] == o["label"] and vp["side"] == o["side"]:
                g["verdict"] = dict(verdict="PASS", pick=None, reason=(
                    f"one trade per player: {player_of(o)} paper trade is in "
                    f"{win_g['name']}, not doubled here"))
    # Candidate lists (props focus + NFL alerts read these): demote
    # same-player duplicates before best-per-stat selection, so a
    # second JSN threshold/stat cannot crowd in as a second trade
    # and the freed slot goes to another player.
    # Breadth accounting: eligible props before careful rules (pass
    # reasons only careful-rule ones) vs after, before one-per-player.
    careful_prefixes = ("NBA overs only", "NBA prop under", "price \u226435\u00a2",
                        "NBA prop model", "NFL prop", "CFB prop")
    def _before(o):
        return o.get("eligible") or (o.get("pass_reasons") and all(
            r.startswith(careful_prefixes) for r in o["pass_reasons"]))
    breadth_before = sum(1 for o in all_props if _before(o))
    breadth_after = sum(1 for o in all_props if o.get("eligible"))
    one_per_player(all_props)
    one_per_player(live_props)
    picks = [o for o in all_props if o.get("eligible") and o.get("paper_pick")]
    from collections import Counter as _Counter
    _per_game = _Counter(o["game"] for o in picks)
    props_breadth = dict(
        eligible_before_careful_rules=breadth_before,
        eligible_after_careful_rules=breadth_after,
        paper_picks_after_one_per_player=len(picks),
        by_league=dict(_Counter(o["league"] for o in picks)),
        max_picks_one_game=max(_per_game.values(), default=0),
        games_with_picks=len(_per_game),
        total_paper_stake_frac=round(sum(o.get("kelly_frac", 0)
                                         for o in picks), 4),
        guardrails="one per player; quarter-Kelly cap 2%/bet; 3-8pp "
                   "net/spread/vol/conf/ladder gates; same-game "
                   "multi-player picks are correlated — count/stake "
                   "reported here, verdict still one/game")
    paper_pick_log(all_props)  # eligible props, deduped forward ledger
    for g in games_out:  # game cards too: duplicate player/team rows
        one_per_player(g["opps"])  # demote to pass, pick protected
    totals = [{**o, "game": g["name"], "league": g["league"],
               "start": g["start"], "state": g["state"], "live": g["live"],
               "live_adj": g["live_adj"]}
              for g in games_out for o in g["opps"] if o["kind"] == "Total"]
    totals.sort(key=lambda o: (not o["eligible"], -o["log_growth_bp"], -o["net_pp"]))
    # Player-props focus: best pregame prop per game+stat, so per-player
    # stats are visible at the top even when every book is still wide/
    # thin (ineligible) or the game card is far down the page.
    best_prop = {}
    for o in all_props:
        key = (o["game"], o["category"], o["label"].split("+")[-1].strip())
        cur = best_prop.get(key)
        if cur is None or (o["eligible"], o["net_pp"]) > (cur["eligible"], cur["net_pp"]):
            best_prop[key] = o
    best_live = {}
    for o in live_props:
        key = (o["game"], o["label"].split(" ·")[0].rsplit(" ", 2)[0],
               o["category"])
        cur = best_live.get(key)
        if cur is None or (o["eligible"], o["net_pp"]) > (cur["eligible"], cur["net_pp"]):
            best_live[key] = o
    live_props_focus = sorted(best_live.values(),
        key=lambda o: (not o["eligible"], -o["log_growth_bp"], -o["net_pp"]))[:18]
    # Breadth: every eligible prop ranked by log growth first (cap
    # 60), then best-per-game/stat display rows fill remaining slots.
    _elig_props = sorted([o for o in all_props if o.get("eligible")],
                         key=lambda o: -o["log_growth_bp"])
    _seen_ids = {id(o) for o in _elig_props}
    props_focus = (_elig_props + sorted(
        [o for o in best_prop.values() if id(o) not in _seen_ids],
        key=lambda o: (not (3 <= o["net_pp"] <= 8),
                       -o["log_growth_bp"], -o["net_pp"])))[:60]
    # Shadow scoring is pregame-only; live rows would contaminate it.
    shadow_log([g for g in games_out if g["state"] == "pre"])
    cache_save(cache)
    json.dump(dict(generated=now.isoformat(), live_mode=live_mode,
                   sizing=dict(fraction=KELLY_FRAC, cap=KELLY_CAP,
                               edge_bar_pp=EDGE_BAR_PP,
                               model_floor_pct=MODEL_FLOOR * 100,
                               nba_overs_only="totals overs only; props "
                                              "over any stat/threshold, under "
                                              "only threshold>8 events",
                               nba_price_floor_c=NBA_PRICE_FLOOR_C,
                               nba_winner="kept (not over/under): either "
                                          "side if model >=40% and price >35c",
                               props_breadth=props_breadth,
                               nfl_props="model >40%, price >35c, overs "
                                         "fine, unders only receptions>=5 "
                                         "or rush/rec yards>=40",
                               cfb_props="team props model >40%, price "
                                         ">35c, unders only threshold>=40",
                               nba_props="model strictly >40%, over any "
                                         "stat/threshold, under only "
                                         "threshold>8 events, "
                                         "price >35c, existing edge/liquidity/"
                                         "one-per-player gates; every eligible "
                                         "NBA prop is a paper pick",
                               rule="one verdict/game and one paper trade/"
                                    "player (best log growth; other thresholds/"
                                    "stats for the same player pass — no "
                                    "doubling up): filter model >=40% on side taken "
                                    "(Kelly Jan 1 2027; below = display only, "
                                    "\"model <40%\"); Kelly Jan 2 NBA totals/"
                                    "totals overs only; props over any "
                                    "stat/threshold, under only if "
                                    "threshold >8 events "
                                    "(\"NBA overs only\"), "
                                    "every NBA pick price >35c (\"price \u226435\u00a2\" "
                                    "passes), NBA winner kept either side under "
                                    "model>=40% + price>35c, NBA props model "
                                    "strictly >40% and every eligible NBA prop "
                                    "is a paper pick; NFL props model>40% "
                                    "price>35c unders only rec>=5/yards>=40, "
                                    "CFB team props analogous; every eligible "
                                    "prop any league is a paper pick (multiple "
                                    "players/game, one/player, ranked log "
                                    "growth, logged); >=3pp <=8pp "
                                    "15-85c, ladder-conflict pass, rank by "
                                    "expected log growth at quarter-Kelly; "
                                    "all categories Shadow (unbiased). "
                                    "quarter-Kelly on calibrated p incl fee, "
                                    "cap 2% bankroll/bet, size 0 below 3pp "
                                    "or above 8pp (missing info); low confidence "
                                    "(injury/low-data starter) widens shrink "
                                    "toward market and scales stake by conf. "
                                    "Live games: model conditioned on score+"
                                    "clock (remaining total/margin, sigma "
                                    "sqrt(time left), pace shrunk/clamped, "
                                    "temperature fades to 1; regulation/OT "
                                    "mixture — tie prob from live margin, "
                                    "extra period priced, tied buzzer = OT "
                                    "certain — plus close-endgame fouling "
                                    "deviation); live player props conditioned on "
                                    "current stat + remaining minutes (rate "
                                    "shrunk to pregame, blowout/foul/OT "
                                    "adjustments); updates q5m in game window"),
                   totals_focus=totals[:10], props_focus=props_focus,
                   live_props_focus=live_props_focus,
                   props_board=props_board, challengers=challengers(),
                   games=games_out), open(OUT,"w"), indent=1)
    live_n = sum(1 for g in games_out if g["state"] == "in")
    print(f"edges: {len(games_out)} games, {live_n} live, "
          f"{finished} finished removed"
          f"{' (live mode)' if live_mode else ''}")

if __name__ == "__main__":
    try:
        main(live_mode="--live" in sys.argv)
    except RateLimited:
        # 429 hard stop: keep last-good edges.json, cool down 15m so
        # the q5m job does not hammer Kalshi. No retry.
        until = datetime.now(timezone.utc).timestamp() + 900
        open(COOLDOWN, "w").write(str(until))
        print("edges: Kalshi 429 — last-good kept, 15m cooldown",
              file=sys.stderr)
        sys.exit(2 if "--live" in sys.argv else 0)  # don't break daily chain
