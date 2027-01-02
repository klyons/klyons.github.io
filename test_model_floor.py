#!/usr/bin/env python3
"""Synthetic tests: Kelly Jan 1 2027 model >=40% floor (paper only).
Run: python3 ~/workspace/homepage/test_model_floor.py"""
import importlib.util, json, os, subprocess, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_edges as be

def load(name, path):
    spec = importlib.util.spec_from_file_location(name, os.path.expanduser(path))
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m

def one(o):
    v = be.select([o]); return v

# <40% Yes that would otherwise be eligible -> ineligible, PASS, no stake
o = be.opp("Total", "Over 220.5", 0.35, 0.27, 0.28, 1000)
assert o["side"] == "Yes" and 3 <= o["net_pp"] <= 8, o
v = one(o)
assert not o["eligible"] and not o["selected"] and o["kelly_frac"] == 0, o
assert any("model <40%" in r for r in o["pass_reasons"]), o["pass_reasons"]
assert v["verdict"] == "PASS" and v["pick"] is None, v

# <40% No side (model P(Yes)=65% -> No side 35%) -> ineligible
o = be.opp("Winner", "Home win", 0.65, 0.72, 0.73, 1000)
assert o["side"] == "No" and o["model_c"] == 35.0, o
v = one(o); assert not o["eligible"] and v["verdict"] == "PASS", (o, v)

# >=40% unchanged: eligible, PAPER BET, quarter-Kelly as before
o = be.opp("Total", "Over 220.5", 0.45, 0.37, 0.38, 1000)
full, sized = be.kelly(0.45, 0.38)
v = one(o)
assert o["eligible"] and o["selected"] and v["verdict"] == "PAPER BET", (o, v)
assert o["kelly_frac"] == sized and v["pick"]["kelly_frac"] == sized, (o, v)

# Boundary: exactly 40.0% eligible; 39.99% (rounds to 40.0c) is not
o = be.opp("Total", "Over 220.5", 0.40, 0.32, 0.33, 1000)
assert one(o)["verdict"] == "PAPER BET" and o["eligible"], o
o = be.opp("Total", "Over 220.5", 0.3999, 0.32, 0.33, 1000)
assert o["model_c"] == 40.0 and not one(o)["pick"] and not o["eligible"], o

# <40% high-log-growth row does not block a >=40% pick in same game
cheap = be.opp("Prop", "A Player 20+ points", 0.35, 0.27, 0.28, 1000)
cheap["player"] = "A Player"
good = be.opp("Total", "Over 220.5", 0.45, 0.37, 0.38, 1000)
v = be.select([cheap, good])
assert v["verdict"] == "PAPER BET" and v["pick"]["kind"] == "Total", v
assert good["selected"] and not cheap["eligible"] and cheap["kelly_frac"] == 0

# One paper trade per player still dedups among >=40% eligible props
p1 = be.opp("Prop", "A Player 110+ receiving yards", 0.50, 0.42, 0.43, 1000)
p2 = be.opp("Prop", "A Player 120+ receiving yards", 0.45, 0.37, 0.38, 1000)
for p in (p1, p2): p["player"] = "A Player"
v = be.select([p1, p2]); assert v["verdict"] == "PAPER BET", v
assert be.one_per_player([p1, p2]) == 1
assert sum(p["eligible"] for p in (p1, p2)) == 1
assert sum(p["selected"] for p in (p1, p2)) == 1

# Totals shadow floor: side prob, boundary, historical preservation
sh = load("shadow", "~/workspace/totals-study/shadow/shadow.py")
assert sh.floor_ok("yes", 0.40) and not sh.floor_ok("yes", 0.3999)
assert sh.floor_ok("no", 0.60) and not sh.floor_ok("no", 0.6001)
hist = {"ts": "2026-12-25T21:11:42+00:00", "side": "yes", "model_p": "0.3799"}
post = {"ts": "2027-01-02T08:00:00+00:00", "side": "yes", "model_p": "0.3799"}
post_ok = {"ts": "2027-01-02T08:00:00+00:00", "side": "no", "model_p": "0.55"}
assert sh.flag_floor_ok(hist) and not sh.flag_floor_ok(post) and sh.flag_floor_ok(post_ok)

# NFL props trade_decision floor (offline decision helper)
pm = load("props_model", "~/workspace/totals-study/props/props_model.py")
assert pm.trade_decision(0.35, 0.27, 0.28)[0] == "PASS"
assert pm.trade_decision(0.65, 0.72, 0.73)[0] == "PASS"  # No side 35%
assert pm.trade_decision(0.45, 0.37, 0.38)[0] == "BUY_YES"
assert pm.trade_decision(0.40, 0.32, 0.33)[0] == "PASS"  # model not >40
assert pm.trade_decision(0.43, 0.34, 0.35)[0] == "PASS"  # price <=35c
# No side 45% at 38c: only careful under thresholds
assert pm.trade_decision(0.55, 0.62, 0.63, stat="rush", thr=50)[0] == "BUY_NO"
assert pm.trade_decision(0.55, 0.62, 0.63, stat="rush", thr=10)[0] == "PASS"
assert pm.trade_decision(0.55, 0.62, 0.63, stat="rec", thr=5)[0] == "BUY_NO"
assert pm.trade_decision(0.55, 0.62, 0.63, stat="rec", thr=4)[0] == "PASS"
assert pm.trade_decision(0.55, 0.62, 0.63)[0] == "PASS"  # unknown under

# Alert path: run the actual edges_props.sh python block in a sandbox.
# A stale eligible <40% row must not alert; >=40% alerts once, deduped.
script = open(os.path.expanduser("~/workspace/homepage/edges_props.sh")).read()
block = script.split("<<'PYEOF'")[1].split("\n", 1)[1].split("\nPYEOF")[0]
with tempfile.TemporaryDirectory() as td:
    os.makedirs(f"{td}/monitors/data")
    os.makedirs(f"{td}/workspace/goals/invest-more-intentionally/hidden_files")
    rows = [
        dict(league="NFL", eligible=True, game="A at B", start="2027-01-03T18:00Z",
             side="Yes", label="Cheap Player 50+ rush yards", player="Cheap Player",
             model_c=35.0, kalshi_c=28.0, net_pp=5.6, volume=1000, log_growth_bp=99),
        dict(league="NFL", eligible=True, game="A at B", start="2027-01-03T18:00Z",
             side="Yes", label="Good Player 50+ rush yards", player="Good Player",
             model_c=45.0, kalshi_c=38.0, net_pp=5.3, volume=1000, log_growth_bp=10),
        dict(league="NBA", eligible=True, game="C at D", start="2027-01-03T18:00Z",
             side="No", label="Stale Under 5+ points", player="Stale Under",
             category="Prop:pts", model_c=51.0, kalshi_c=46.0, net_pp=3.3,
             volume=1000, log_growth_bp=98),
        dict(league="NBA", eligible=True, game="C at D", start="2027-01-03T18:00Z",
             side="Yes", label="Cheap Over 2+ threes", player="Cheap Over",
             category="Prop:tpm", model_c=43.0, kalshi_c=30.0, net_pp=11.0,
             volume=1000, log_growth_bp=97),
        dict(league="NFL", eligible=True, game="A at B", start="2027-01-03T18:00Z",
             side="No", label="Low Under 10+ rush yards", player="Low Under",
             category="Prop:rush", model_c=51.0, kalshi_c=46.0, net_pp=3.3,
             volume=1000, log_growth_bp=96),
        dict(league="NFL", eligible=True, game="A at B", start="2027-01-03T18:00Z",
             side="Yes", label="Cheap NFL 50+ rush yards", player="Cheap NFL",
             category="Prop:rush", model_c=43.0, kalshi_c=34.0, net_pp=7.4,
             volume=1000, log_growth_bp=95),
        dict(league="NFL", eligible=True, game="A at B", start="2027-01-03T18:00Z",
             side="Yes", label="Good Player 70+ rush yards", player="Good Player",
             model_c=42.0, kalshi_c=35.0, net_pp=5.0, volume=1000, log_growth_bp=9),
    ]
    json.dump({"props_focus": rows}, open(f"{td}/monitors/data/edges.json", "w"))
    env = {**os.environ, "HOME": td}
    r1 = subprocess.run([sys.executable, "-c", block], cwd=td, env=env,
                        capture_output=True, text=True)
    assert r1.returncode == 0, r1.stderr
    assert r1.stdout.count("EDGE ALERT") == 1 and "Good Player" in r1.stdout, r1.stdout
    assert "Cheap Player" not in r1.stdout, r1.stdout
    assert "Stale Under" not in r1.stdout and "Cheap Over" not in r1.stdout
    assert "Low Under" not in r1.stdout and "Cheap NFL" not in r1.stdout
    r2 = subprocess.run([sys.executable, "-c", block], cwd=td, env=env,
                        capture_output=True, text=True)
    assert r2.stdout.count("EDGE ALERT") == 0, r2.stdout  # deduped


# ---- Kelly Jan 2 2027: careful NBA (overs, >35c, props >40%) ----
def mk(kind, label, mp, bid, ask, league, cat=None, player=None):
    o = be.opp(kind, label, mp, bid, ask, 1000, league=league)
    assert o is not None, (kind, label, mp, bid, ask)
    if cat: o["category"] = cat
    if player: o["player"] = player
    return o

# NBA total under / No prop ineligible even with edge, model>=40, price>35
o = mk("Total", "Over 230.5", 0.49, 0.54, 0.55, "NBA")
assert o["side"] == "No" and 3 <= o["net_pp"] <= 8, o
v = be.select([o], "NBA")
assert not o["eligible"] and not o["selected"] and o["kelly_frac"] == 0, o
assert any("NBA overs only" in r for r in o["pass_reasons"]), o
assert v["verdict"] == "PASS" and v["pick"] is None, v
# Final prop rule: over any stat/threshold; under only threshold >8
for cat, lab in (("Prop:pts", "A Player 8+ points"),
                 ("Prop:reb", "A Player 8+ rebounds"),
                 ("Prop:tpm", "A Player 2+ threes"),
                 ("Prop:ast", "A Player 5+ assists")):
    o = mk("Prop", lab, 0.49, 0.54, 0.55, "NBA", cat, "A Player")
    assert o["side"] == "No", o
    be.select([o], "NBA")
    assert not o["eligible"] and not o["paper_pick"], o
    assert any("under only if threshold >8" in r
               for r in o["pass_reasons"]), o
for cat, lab in (("Prop:pts", "A Player 20+ points"),
                 ("Prop:reb", "A Player 9+ rebounds"),
                 ("Prop:tpm", "A Player 9+ threes"),
                 ("Prop:ast", "A Player 9+ assists")):
    o = mk("Prop", lab, 0.49, 0.54, 0.55, "NBA", cat, "A Player")
    assert o["side"] == "No", o
    v = be.select([o], "NBA")
    assert o["eligible"] and o["paper_pick"] and o["selected"], o
    assert v["verdict"] == "PAPER BET", v
# Over any stat/threshold eligible (incl. threes, low thresholds)
for cat, lab in (("Prop:pts", "A Player 7+ points"),
                 ("Prop:reb", "A Player 3+ rebounds"),
                 ("Prop:tpm", "A Player 2+ threes"),
                 ("Prop:ast", "A Player 5+ assists"),
                 ("Prop:ast", "A Player 8+ assists")):
    o = mk("Prop", lab, 0.50, 0.41, 0.42, "NBA", cat, "A Player")
    be.select([o], "NBA")
    assert o["eligible"] and o["paper_pick"], (lab, o)

# NBA over at price <=35c ineligible (exactly 35 too); >35 unchanged
o = mk("Total", "Over 220.5", 0.43, 0.34, 0.35, "NBA")
be.select([o], "NBA")
assert not o["eligible"] and any("price \u226435\u00a2" in r for r in o["pass_reasons"]), o
o = mk("Prop", "A Player 20+ points", 0.43, 0.33, 0.34, "NBA",
       "Prop:pts", "A Player")
be.select([o], "NBA")
assert not o["eligible"] and not o["paper_pick"], o
assert any("price \u226435\u00a2" in r for r in o["pass_reasons"]), o
o = mk("Total", "Over 220.5", 0.45, 0.37, 0.38, "NBA")
v = be.select([o], "NBA")
assert o["eligible"] and o["selected"] and v["verdict"] == "PAPER BET", (o, v)

# NBA winner kept either side if model>=40 and price>35; <=35 passes
o = mk("Winner", "Home win", 0.49, 0.54, 0.55, "NBA")
assert o["side"] == "No", o
be.select([o], "NBA"); assert o["eligible"], o
o = mk("Winner", "Home win", 0.43, 0.34, 0.35, "NBA")
be.select([o], "NBA")
assert not o["eligible"] and any("price \u226435\u00a2" in r for r in o["pass_reasons"]), o

# NBA props strictly >40%: exactly 40.0 passes, 40.01% is a paper pick;
# >40% with insufficient edge is still a pass (no negative-edge props)
o = mk("Prop", "A Player 20+ points", 0.40, 0.341, 0.351, "NBA",
       "Prop:pts", "A Player")
be.select([o], "NBA")
assert not o["eligible"] and any("NBA prop model" in r for r in o["pass_reasons"]), o
o = mk("Prop", "A Player 20+ points", 0.4001, 0.341, 0.351, "NBA",
       "Prop:pts", "A Player")
be.select([o], "NBA"); assert o["eligible"] and o["paper_pick"], o
o = mk("Prop", "A Player 20+ points", 0.45, 0.40, 0.41, "NBA",
       "Prop:pts", "A Player")
assert o["net_pp"] < 3, o
be.select([o], "NBA"); assert not o["eligible"] and not o["paper_pick"], o

# Eligible NBA prop is a paper pick (stake kept) even if total wins
# verdict; logged deduped in paper_picks.csv
tot = mk("Total", "Over 220.5", 0.53, 0.45, 0.46, "NBA")
prop = mk("Prop", "A Player 20+ points", 0.45, 0.37, 0.38, "NBA",
          "Prop:pts", "A Player")
v = be.select([tot, prop], "NBA")
assert prop["eligible"] and prop["paper_pick"] and prop["selected"], prop
assert prop["kelly_frac"] > 0, prop
row = dict(game="A at B", start="2027-01-03T00:00Z", **prop)
old_home = os.environ.get("HOME")
with tempfile.TemporaryDirectory() as td:
    os.environ["HOME"] = td
    try:
        assert be.paper_pick_log([row]) == 1
        assert be.paper_pick_log([row]) == 0  # deduped
        lines = open(f"{td}/workspace/totals-study/edge-selection/"
                     "paper_picks.csv").read().strip().splitlines()
        assert len(lines) == 2 and "A Player 20+ points" in lines[1], lines
    finally:
        if old_home: os.environ["HOME"] = old_home

# One-per-player intact among eligible NBA props (incl. assists under)
p1 = mk("Prop", "A Player 20+ points", 0.50, 0.41, 0.42, "NBA",
        "Prop:pts", "A Player")
p2 = mk("Prop", "A Player 9+ assists", 0.49, 0.54, 0.55, "NBA",
        "Prop:ast", "A Player")
be.select([p1, p2], "NBA")
assert p1["paper_pick"] and p2["paper_pick"], (p1, p2)
assert be.one_per_player([p1, p2]) == 1
assert sum(p["eligible"] for p in (p1, p2)) == 1
assert sum(p["paper_pick"] for p in (p1, p2)) == 1
assert sum(p["selected"] for p in (p1, p2)) == 1

# NFL props careful unders; CFB team props analogous; totals unchanged
for cat, lab, mp, bid, ask, ok in (
        ("Prop:rush", "A Player 10+ rush yards", 0.49, 0.54, 0.55, False),
        ("Prop:rush", "A Player 39+ rush yards", 0.49, 0.54, 0.55, False),
        ("Prop:rush", "A Player 40+ rush yards", 0.49, 0.54, 0.55, True),
        ("Prop:rec", "A Player 4+ receptions", 0.49, 0.54, 0.55, False),
        ("Prop:rec", "A Player 5+ receptions", 0.49, 0.54, 0.55, True),
        ("Prop:recyds", "A Player 39+ receiving yards", 0.49, 0.54, 0.55, False),
        ("Prop:recyds", "A Player 40+ receiving yards", 0.49, 0.54, 0.55, True),
        ("Prop:rush", "A Player 50+ rush yards", 0.43, 0.33, 0.34, False),
        ("Prop:rush", "A Player 50+ rush yards", 0.45, 0.37, 0.38, True)):
    o = mk("Prop", lab, mp, bid, ask, "NFL", cat, "A Player")
    be.select([o], "NFL")
    assert o["eligible"] == ok and o["paper_pick"] == ok, (lab, o)
    if not ok and o["side"] == "No":
        assert any("under threshold too low" in r
                   for r in o["pass_reasons"]), o
o = mk("Prop", "A Player 50+ rush yards", 0.40, 0.341, 0.351, "NFL",
       "Prop:rush", "A Player")
be.select([o], "NFL")
assert not o["eligible"] and any("NFL prop model" in r
                                 for r in o["pass_reasons"]), o
o = mk("Total", "Over 42.5", 0.49, 0.54, 0.55, "NFL")
be.select([o], "NFL"); assert o["eligible"], o  # NFL total under unchanged
o = mk("Total", "Over 42.5", 0.49, 0.54, 0.55, "CFB")
be.select([o], "CFB"); assert o["eligible"], o
o = mk("Prop", "A Team 150+ team rushing yards", 0.49, 0.54, 0.55, "CFB",
       "Prop:team_rush", "A Team team")
be.select([o], "CFB"); assert o["eligible"] and o["paper_pick"], o
o = mk("Prop", "A Team 150+ team rushing yards", 0.43, 0.33, 0.34, "CFB",
       "Prop:team_rush", "A Team team")
be.select([o], "CFB"); assert not o["eligible"], o  # price <=35c

# Breadth: multiple eligible props (diff players, same game) all paper
# picks with stakes, ranked/logged; verdict one/game does not suppress
tot = mk("Total", "Over 42.5", 0.53, 0.45, 0.46, "NFL")
pa = mk("Prop", "A Player 50+ rush yards", 0.50, 0.41, 0.42, "NFL",
        "Prop:rush", "A Player")
pb = mk("Prop", "B Player 6+ receptions", 0.49, 0.54, 0.55, "NFL",
        "Prop:rec", "B Player")
v = be.select([tot, pa, pb], "NFL")
assert pa["paper_pick"] and pb["paper_pick"], (pa, pb)
assert pa["selected"] and pb["selected"], (pa, pb)
assert pa["kelly_frac"] > 0 and pb["kelly_frac"] > 0, (pa, pb)
assert v["pick"] is not None  # one verdict, props still picks
rows = [dict(game="A at B", start="2027-01-03T18:00Z", **x)
        for x in (pa, pb)]
old_home = os.environ.get("HOME")
with tempfile.TemporaryDirectory() as td:
    os.environ["HOME"] = td
    try:
        assert be.paper_pick_log(rows) == 2
        assert be.paper_pick_log(rows) == 0  # deduped
        lines = open(f"{td}/workspace/totals-study/edge-selection/"
                     "paper_picks.csv").read().strip().splitlines()
        assert len(lines) == 3, lines
        # ranked by log growth in ledger
        import csv as _csv
        logged = list(_csv.DictReader(lines))
        assert [float(r["log_growth_bp"]) for r in logged] == sorted(
            [float(r["log_growth_bp"]) for r in logged], reverse=True)
    finally:
        if old_home: os.environ["HOME"] = old_home

# nba-props board eligible helper mirrors the same rules
nbp = load("nba_props_model", "~/workspace/totals-study/nba-props/model.py")
E = nbp.prop_eligible
assert E("pre", "Yes", 0.45, 0.38, 5.0, 100, 0.02, "ok", "pts", 20)
assert E("pre", "Yes", 0.45, 0.38, 5.0, 100, 0.02, "ok", "tpm", 2)
assert E("pre", "Yes", 0.45, 0.38, 5.0, 100, 0.02, "ok", "ast", 5)
assert E("pre", "Yes", 0.45, 0.38, 5.0, 100, 0.02, "ok", "pts", 7)
assert not E("pre", "No", 0.51, 0.46, 3.3, 100, 0.02, "ok", "pts", 8)
assert not E("pre", "No", 0.51, 0.46, 3.3, 100, 0.02, "ok", "tpm", 2)
assert not E("pre", "No", 0.51, 0.46, 3.3, 100, 0.02, "ok", "ast", 8)
assert E("pre", "No", 0.51, 0.46, 3.3, 100, 0.02, "ok", "pts", 20)
assert E("pre", "No", 0.51, 0.46, 3.3, 100, 0.02, "ok", "ast", 9)
assert E("pre", "No", 0.51, 0.46, 3.3, 100, 0.02, "ok", "tpm", 9)
assert not E("pre", "Yes", 0.43, 0.35, 6.4, 100, 0.02, "ok", "pts", 20)
assert not E("pre", "Yes", 0.40, 0.351, 3.3, 100, 0.01, "ok", "pts", 20)
assert not E("pre", "Yes", 0.45, 0.41, 2.3, 100, 0.02, "ok", "pts", 20)

# Totals shadow: future NBA overs/>35 only, NFL unchanged, history kept
assert sh.nba_ok("NBA", "yes", 0.36) and not sh.nba_ok("NBA", "yes", 0.35)
assert not sh.nba_ok("NBA", "no", 0.46) and sh.nba_ok("NFL", "no", 0.30)
hist = {"ts": "2026-12-25T21:11:42+00:00", "league": "NBA",
        "side": "no", "price": "0.31"}
post = {"ts": "2027-01-03T08:00:00+00:00", "league": "NBA",
        "side": "no", "price": "0.46"}
post_ok = {"ts": "2027-01-03T08:00:00+00:00", "league": "NBA",
           "side": "yes", "price": "0.46"}
assert sh.flag_nba_ok(hist) and not sh.flag_nba_ok(post)
assert sh.flag_nba_ok(post_ok)

print("ALL MODEL-FLOOR + NBA-CAREFUL TESTS PASS")
