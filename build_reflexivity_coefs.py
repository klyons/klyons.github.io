#!/usr/bin/env python3
"""Estimate Reflexivity channel coefficients from data.

Local projections (Jordà) on monthly US data, 1990/92-2026, FRED:
shock = 1-month log price change (pp change for inflation/wages/rates),
outcome = cumulative change to horizon h, controls = 6 lags of shock and
outcome change, lagged unemployment and industrial-production growth,
Newey-West SEs (bandwidth max(6,h)). Joint LPs put all commodity shocks
in one regression so a common demand boom is shared, not double-counted.

These are reduced-form pass-through estimates, NOT identified supply
shocks: copper/freight/chips responses are dominated by the demand
cycle or are null, grain cross-responses are common weather/energy
factors, and rates->inflation has the wrong sign (policy is endogenous).
Edges are only replaced where sign, t-stat, basket/cost-share arithmetic
and mechanism agree; the rest stay declared and are labelled as such.
Calibration: each replaced edge is scaled (iteratively, in the model
itself) so the model's total response to a 1-unit impulse held
3 months matches the LP target at the stated horizon, clamped to
[0.4x, 2.5x] of the declared value. Corn/wheat -> inflation targets
come from the food-CPI component x food basket weight (13.7%), because
the headline response is immediate while food CPI does not move for
~3 months -- the immediate headline association is common shocks, the
delayed food response is the mechanism (meat peaks ~12mo, dairy ~6mo,
bakery ~12mo).

Writes monitors/data/reflexivity_coefs.json. The coefficients in
reflexivity.js are updated from this output by hand (documented there);
rerun this to refresh the evidence table and backtest.
"""
import csv, json, math, os, subprocess, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "monitors/data/reflexivity_series_cache.json")
OUT = os.path.join(HERE, "monitors/data/reflexivity_coefs.json")

SER = {  # node/outcome -> FRED id
 "oil": "MCOILWTICO",            # WTI crude, monthly
 "gas": "MHHNGSP",               # Henry Hub, monthly (1997-)
 "corn": "PMAIZMTUSDM",          # IMF global corn price (1992-)
 "wheat": "PWHEAMTUSDM",         # IMF global wheat price
 "copper": "PCOPPUSDM",          # IMF global copper price
 "fertilizer": "WPU0652",        # PPI fertilizer materials
 "freight": "PCU483111483111",   # PPI deep-sea freight transportation
 "chips": "PCU334413334413",     # PPI semiconductor mfg (quality-adj.)
 "headline": "CPIAUCSL", "core": "CPILFESL", "food": "CPIFABSL",
 "energy": "CPIENGSL", "shelter": "CUSR0000SEHA",
 "meat": "CUSR0000SAF112", "dairy": "CUSR0000SAF113",
 "bakery": "CUSR0000SAF111", "wages": "CES0500000003",  # AHE, 2006-
 "rates": "FEDFUNDS", "unrate": "UNRATE", "indpro": "INDPRO",
}

def fetch():
    if os.path.exists(CACHE) and "--refresh" not in sys.argv:
        return json.load(open(CACHE))
    data = {}
    for k, sid in SER.items():  # sequential: parallel FRED times out
        r = subprocess.run(["curl", "-s", "--max-time", "30",
            f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={sid}&cosd=1989-01-01"],
            capture_output=True, text=True)
        rows = list(csv.DictReader(r.stdout.splitlines()))
        data[k] = {row["observation_date"][:7]: float(row[sid])
                   for row in rows if row.get(sid) not in ("", ".", None)}
        print(k, sid, len(data[k]))
    json.dump(data, open(CACHE, "w"))
    return data

raw = fetch()
months = [f"{y}-{m:02d}" for y in range(1990, 2027) for m in range(1, 13)
          if f"{y}-{m:02d}" <= "2026-11"]
idx = {m: i for i, m in enumerate(months)}
def arr(k):
    a = np.full(len(months), np.nan)
    for m, v in raw[k].items():
        if m in idx: a[idx[m]] = v
    return a
P = {k: arr(k) for k in SER}
def dlog(k):
    l = np.log(P[k]); d = np.full(len(months), np.nan)
    d[1:] = (l[1:] - l[:-1]) * 100; return d
def yoy(k):
    l = np.log(P[k]); y = np.full(len(months), np.nan)
    y[12:] = (l[12:] - l[:-12]) * 100; return y
DL = {k: dlog(k) for k in SER}
YOY = {k: yoy(k) for k in ["headline", "core", "food", "energy",
                           "shelter", "meat", "dairy", "bakery", "wages"]}
SHOCK = {k: DL[k] for k in ["oil", "gas", "corn", "wheat", "copper",
                            "fertilizer", "freight", "chips"]}
for k in ["headline", "core", "shelter", "wages"]:
    d = np.full(len(months), np.nan); d[1:] = YOY[k][1:] - YOY[k][:-1]
    SHOCK[k] = d
SHOCK["inflation"] = SHOCK["headline"]
SHOCK["rates"] = np.concatenate([[np.nan], np.diff(P["rates"])])

def outcome_change(kind, key):
    if kind == "price": return DL[key]
    if kind == "rates": return SHOCK["rates"]
    d = np.full(len(months), np.nan)
    d[1:] = YOY[key][1:] - YOY[key][:-1]; return d

def outcome_at(kind, key, t, h):
    if t + h >= len(months) or t < 1: return np.nan
    if kind == "price":
        return (np.log(P[key][t + h]) - np.log(P[key][t - 1])) * 100
    if kind == "rates": return P["rates"][t + h] - P["rates"][t - 1]
    return YOY[key][t + h] - YOY[key][t - 1]

def ols_hac(X, y, lags):
    sc = np.sqrt((X ** 2).mean(0)); sc[sc == 0] = 1
    Xs = X / sc
    XtXi = np.linalg.inv(Xs.T @ Xs + np.eye(X.shape[1]) * 1e-6)
    b = XtXi @ (Xs.T @ y); e = y - Xs @ b
    n, k = X.shape; S = np.zeros((k, k))
    for l in range(lags + 1):
        w = 1 - l / (lags + 1)
        if l == 0: G = Xs.T @ (Xs * e[:, None] ** 2)
        else:
            G = Xs[l:].T @ (Xs[:-l] * (e[l:] * e[:-l])[:, None]); G = G + G.T
        S += w * G
    V = XtXi @ S @ XtXi * (n / (n - k))
    return b / sc, np.sqrt(np.maximum(np.diag(V), 0)) / sc

def lp(sources, kind, key, h, exclude_covid=False, lags=6):
    """Joint LP: sources = list of shock names; returns {src:(beta,se)},n"""
    oc = outcome_change(kind, key); rows, ys = [], []
    for t in range(18, len(months) - h):
        if exclude_covid and "2020-03" <= months[t] <= "2022-12": continue
        y = outcome_at(kind, key, t, h)
        if not np.isfinite(y): continue
        x = [1.0] + [SHOCK[s][t] for s in sources]
        ok = all(np.isfinite(v) for v in x)
        for l in range(1, lags + 1):
            vals = [SHOCK[s][t - l] for s in sources] + [oc[t - l]]
            if not all(np.isfinite(v) for v in vals): ok = False; break
            x += vals
        if not ok: continue
        x += [P["unrate"][t - 1], np.nansum(DL["indpro"][t - 3:t])]
        if not all(np.isfinite(v) for v in x): continue
        rows.append(x); ys.append(y)
    if len(ys) < 80: return None, len(ys)
    b, se = ols_hac(np.array(rows), np.array(ys), max(6, h))
    return {s: (float(b[1 + i]), float(se[1 + i]))
            for i, s in enumerate(sources)}, len(ys)

HS = [0, 1, 2, 3, 4, 6, 9, 12, 18, 24]
def curve(sources, kind, key):
    out = {}
    for h in HS:
        r, n = lp(sources, kind, key, h)
        if r: out[h] = {s: [round(v[0], 4), round(v[1], 4)] for s, v in r.items()}
    return out

# ---------------- model replica (mirrors reflexivity.js) ----------------
NODES = {  # id: (tau, rho)
 "oil": (9, .55), "gas": (7, .55), "freight": (6, .55), "fertilizer": (8, .55),
 "wheat": (12, .55), "corn": (12, .55), "chips": (10, .55), "copper": (12, .55),
 "wages": (18, .85), "inflation": (18, .60), "rates": (18, .80)}
OLD_EDGES = [
 ["oil","gas",.45,1],["gas","oil",.12,2],["oil","fertilizer",.30,1],
 ["gas","fertilizer",.45,1],["oil","freight",.18,1],["fertilizer","corn",.18,3],
 ["fertilizer","wheat",.20,3],["freight","corn",.05,2],["freight","wheat",.05,2],
 ["freight","chips",.04,2],["freight","copper",.05,2],["oil","corn",.09,2],
 ["oil","wheat",.075,2],["oil","chips",.035,2],["oil","copper",.055,2],
 ["copper","chips",.04,3],["chips","copper",.06,4],["corn","wheat",.10,3],
 ["wheat","corn",.08,3],["oil","inflation",.022,1],["gas","inflation",.008,2],
 ["corn","inflation",.007,4],["wheat","inflation",.006,3],
 ["chips","inflation",.003,4],["copper","inflation",.002,5],
 ["freight","inflation",.004,3],["fertilizer","inflation",.002,6],
 ["inflation","wages",.45,6],["wages","inflation",.35,3],
 ["inflation","rates",.55,2],["rates","inflation",-.18,6],
 ["rates","oil",-3.5,6],["rates","corn",-2,6],["rates","wheat",-2,6],
 ["rates","chips",-5,6],["rates","copper",-6,6],["wages","oil",2,6],
 ["wages","corn",1.5,6],["inflation","oil",1.5,3],["inflation","copper",2,3]]
MONTHS = 24

def simulate(edges, impulses, duration=3, fundamentals=None, t0=(.010, .004), rho_infl=None):
    d = []
    for t in range(MONTHS + 1):
        row = {}
        for nid, (tau, rho) in NODES.items():
            if nid == "inflation" and rho_infl is not None: rho = rho_infl
            if fundamentals is not None:
                fund = fundamentals.get(nid, [0] * (MONTHS + 1))[t]
            else:
                fund = impulses.get(nid, 0) * (1 if t <= duration
                                                else math.exp(-(t - duration) / tau))
            if t == 0:
                row[nid] = (t0[0] * impulses.get("oil", 0) + t0[1] * impulses.get("gas", 0)
                            + impulses.get("inflation", 0)) if nid == "inflation" \
                           else impulses.get(nid, 0)
                continue
            target = fund
            for frm, to, coef, lag in edges:
                if to == nid and t >= lag:  # before the lag, source deviation was 0
                    target += coef * d[t - lag][frm]
            row[nid] = rho * d[t - 1][nid] + (1 - rho) * target
        d.append(row)
    return d

# ---------------- estimation targets ----------------
# (from,to): dict(target total response per 1-unit impulse held 3mo,
#                 horizon, new lag or None, sigma, basis)
FOOD_W = 0.137  # CPI food weight (BLS relative importance ~13.7%)
joint_head = curve(["oil","gas","fertilizer","freight","corn","wheat","copper","chips"],
                   "yoy", "headline")
corn_food = curve(["corn"], "yoy", "food")
oil_head = curve(["oil"], "yoy", "headline")
gas_head = curve(["gas"], "yoy", "headline")
oil_fert = curve(["oil"], "price", "fertilizer")
gas_fert = curve(["gas"], "price", "fertilizer")
wheat_food = curve(["wheat"], "yoy", "food")
def beta(c, h, s): return c[h][s][0]
def bse(c, h, s): return c[h][s][1]

TARGETS = {
 ("oil","gas"):       dict(h=6, target=0.65, lag=2, sigma=.35,
   basis="LP oil->gas level +0.85 at 6mo (t=3.5), shrunk: common energy-demand factor"),
 ("gas","oil"):       dict(h=6, target=0.19, lag=2, sigma=.45,
   basis="LP gas->oil +0.19 at 6mo (t=2.1)"),
 ("oil","fertilizer"):dict(h=6, target=beta(oil_fert,6,"oil"), lag=1, sigma=.45,
   basis=f"LP oil->fertilizer total +{beta(oil_fert,6,'oil'):.2f} at 6mo (joint partial +0.28)"),
 ("gas","fertilizer"):dict(h=6, target=beta(gas_fert,6,"gas"), lag=2, sigma=.25,
   basis=f"LP gas->fertilizer total +{beta(gas_fert,6,'gas'):.2f} at 6mo (t=4.2, joint +0.23); declared 0.45 overstated"),
 ("oil","freight"):   dict(h=6, target=0.22, lag=1, sigma=.22,
   basis="LP oil->deep-sea freight PPI +0.24 at 6mo (t=4.6), ex-2020-22 +0.21"),
 ("fertilizer","corn"):dict(h=6, target=0.30, lag=4, sigma=.50,
   basis="LP +0.62 at 6mo is common-factor inflated; capped near fertilizer cost share, shrunk"),
 ("fertilizer","wheat"):dict(h=6, target=0.30, lag=4, sigma=.50,
   basis="LP +0.52 at 6mo, same cap/shrink as corn"),
 ("oil","wheat"):     dict(h=6, target=0.14, lag=2, sigma=.45,
   basis="LP oil->wheat +0.16 univariate / +0.09 joint at 6mo"),
 ("oil","chips"):     dict(h=6, target=0.018, lag=2, sigma=.50,
   basis="LP oil->semiconductor PPI +0.02 at 6mo (t=1.4), joint ~0"),
 ("copper","chips"):  dict(h=6, target=0.048, lag=3, sigma=.50,
   basis="joint LP copper->semiconductor PPI +0.048 at 6mo (t=1.9)"),
 ("oil","inflation"): dict(h=6, target=beta(oil_head, 6, "oil"), lag=1,
   sigma=round(min(.6, max(.15, bse(oil_head, 6, "oil") / abs(beta(oil_head, 6, "oil")))), 2),
   basis=f"LP oil->headline YoY total {beta(oil_head,6,'oil'):.4f}pp per % at 6mo "
         f"(SE {bse(oil_head,6,'oil'):.4f}, joint partial {beta(joint_head,6,'oil'):.4f}); "
         "energy CPI +0.37, core +0.009; +10% oil ~ +0.40pp peak"),
 ("gas","inflation"): dict(h=9, target=beta(gas_head, 9, "gas"), lag=2,
   sigma=round(min(.6, max(.15, bse(gas_head, 9, "gas") / abs(beta(gas_head, 9, "gas")))), 2),
   basis=f"LP gas->headline total {beta(gas_head,9,'gas'):.4f}pp per % at 9mo "
         f"(SE {bse(gas_head,9,'gas'):.4f}, joint partial {beta(joint_head,9,'gas'):.4f}); "
         "energy CPI +0.17 x ~7% weight"),
 ("corn","inflation"):dict(h=12, target=beta(corn_food, 12, "corn") * FOOD_W, lag=8,
   sigma=round(min(.6, max(.15, bse(corn_food, 12, "corn") / abs(beta(corn_food, 12, "corn")))), 2),
   basis=f"LP corn->food CPI {beta(corn_food,12,'corn'):.3f}pp per % at 12mo (t=4.3) "
         f"x food weight {FOOD_W}; food ~0 for 3mo, meat peaks 12mo, dairy 6mo"),
 ("wheat","inflation"):dict(h=12, target=beta(wheat_food, 12, "wheat") * FOOD_W, lag=8,
   sigma=round(min(.6, max(.15, bse(wheat_food, 12, "wheat") / abs(beta(wheat_food, 12, "wheat")))), 2),
   basis=f"LP wheat->food CPI {beta(wheat_food,12,'wheat'):.3f}pp per % at 12mo (t=4.4) "
         f"x food weight; bakery CPI peaks 12mo (+0.119)"),
 ("inflation","wages"):dict(h=12, target=0.25, lag=8, sigma=.50,
   basis="LP inflation->wage growth +0.18 at 12mo (t=1.5, 2006- AHE), shrunk toward declared 0.45"),
 ("inflation","rates"):dict(h=12, target=0.30, lag=4, sigma=.50,
   basis="LP inflation->fed funds +0.19 at 12mo, +0.49 at 24mo; reaction slower than declared lag 2"),
}
DECLARED_SIGMA = {  # wider MC sigma where LP cannot identify the channel
 ("freight","corn"): .5, ("freight","wheat"): .5, ("freight","chips"): .5,
 ("freight","copper"): .6, ("oil","corn"): .45, ("oil","copper"): .5,
 ("chips","copper"): .6, ("corn","wheat"): .5, ("wheat","corn"): .5,
 ("chips","inflation"): .6, ("copper","inflation"): .6,
 ("freight","inflation"): .6, ("fertilizer","inflation"): .5,
 ("wages","inflation"): .5, ("rates","inflation"): .6,
 ("rates","oil"): .6, ("rates","corn"): .6, ("rates","wheat"): .6,
 ("rates","chips"): .6, ("rates","copper"): .6, ("wages","oil"): .6,
 ("wages","corn"): .6, ("inflation","oil"): .6, ("inflation","copper"): .6}
DECLARED_WHY = {
 ("freight","corn"): "LP null (t<1); delivered-cost share declared",
 ("freight","wheat"): "LP null; declared", ("freight","chips"): "LP null; declared",
 ("freight","copper"): "LP wrong sign (demand cycle); declared",
 ("oil","corn"): "LP +0.14 univariate, ~0 joint (wheat absorbs); declared near joint/univariate middle",
 ("oil","copper"): "LP +0.29 is demand boom, not cost; declared",
 ("chips","copper"): "semiconductor PPI is quality-adjusted, LP wrong sign; declared",
 ("corn","wheat"): "LP co-movement +0.7 is common weather/energy, not acreage channel; declared",
 ("wheat","corn"): "same common-factor problem; declared",
 ("chips","inflation"): "LP null (t<1.4, wrong sign late); basket arithmetic declared",
 ("copper","inflation"): "LP +0.06 is demand cycle; direct basket share tiny, declared",
 ("freight","inflation"): "joint LP null/negative; declared",
 ("fertilizer","inflation"): "joint LP allocation unstable; effect runs via grain edges, direct declared small",
 ("wages","inflation"): "LP +0.31 at 12mo but t=0.6 (2006-); declared",
 ("rates","inflation"): "LP wrong sign (policy endogenous); declared",
 ("rates","oil"): "LP wrong sign; declared", ("rates","corn"): "LP noisy; declared",
 ("rates","wheat"): "LP noisy; declared", ("rates","chips"): "LP wrong sign; declared",
 ("rates","copper"): "LP wrong sign; declared",
 ("wages","oil"): "LP null; declared", ("wages","corn"): "LP null; declared",
 ("inflation","oil"): "LP +11 is reverse causality (oil drives inflation); declared",
 ("inflation","copper"): "LP wrong sign late; declared"}

# calibrate: iterative multiplicative scaling inside the model
edges = [list(e) for e in OLD_EDGES]
for e in edges:
    t = TARGETS.get((e[0], e[1]))
    if t and t["lag"] is not None: e[3] = t["lag"]
for _ in range(8):
    for e in edges:
        t = TARGETS.get((e[0], e[1]))
        if not t: continue
        sim = simulate(edges, {e[0]: 1.0}, duration=3, t0=(.013, .003))
        resp = sim[t["h"]][e[1]]
        if resp == 0 or (resp > 0) != (t["target"] > 0): continue
        old = [o for o in OLD_EDGES if o[0] == e[0] and o[1] == e[1]][0][2]
        e[2] = min(max(e[2] * t["target"] / resp, 0.4 * old if old > 0 else 2.5 * old),
                   2.5 * old if old > 0 else 0.4 * old)
NEW_EDGES = edges

# ---------------- backtest: 2008 and 2021-22 ----------------
def backtest(edges, start, t0, rho_infl, mode="goods"):
    si = idx[start]
    goods = ["oil", "gas", "freight", "fertilizer", "wheat", "corn", "chips", "copper"]
    fund = {}
    for g in goods:
        base = np.log(P[g][si - 1])
        fund[g] = [float((np.log(P[g][si + t]) - base) * 100) for t in range(MONTHS + 1)]
    imp = {g: fund[g][0] for g in goods}
    if mode == "goods":
        # actual goods path already embodies cross-commodity propagation;
        # keep only into-inflation + macro-loop edges to avoid double count
        use = [e for e in edges if e[1] in ("inflation", "wages", "rates")]
        sim = simulate(use, imp, fundamentals=fund, t0=t0, rho_infl=rho_infl)
    else:  # oil-only fundamental, full system propagates the rest
        sim = simulate(edges, {"oil": fund["oil"][0]},
                       fundamentals={"oil": fund["oil"]}, t0=t0, rho_infl=rho_infl)
    actual = [float(YOY["headline"][si + t] - YOY["headline"][si - 1])
              for t in range(MONTHS + 1)]
    pred = [r["inflation"] for r in sim]
    rmse = float(np.sqrt(np.mean((np.array(pred) - np.array(actual)) ** 2)))
    return dict(start=start, actual_peak=round(max(actual), 2),
                actual_peak_month=int(np.argmax(actual)),
                pred_peak=round(max(pred), 2), pred_peak_month=int(np.argmax(pred)),
                rmse=round(rmse, 2),
                actual=[round(a, 2) for a in actual], pred=[round(p, 2) for p in pred])

bt = {}
for name, start in [("2008", "2007-07"), ("2021-22", "2020-12")]:
    bt[name] = {"goods_old": backtest(OLD_EDGES, start, (.010, .004), .72),
                "goods_new": backtest(NEW_EDGES, start, (.013, .003), .60),
                "oil_old": backtest(OLD_EDGES, start, (.010, .004), .72, "oil"),
                "oil_new": backtest(NEW_EDGES, start, (.013, .003), .60, "oil")}

# ---------------- evidence extras ----------------
extras = {
 "corn_to_food": corn_food, "corn_to_meat": curve(["corn"], "yoy", "meat"),
 "corn_to_dairy": curve(["corn"], "yoy", "dairy"),
 "wheat_to_bakery": curve(["wheat"], "yoy", "bakery"),
 "oil_to_energy": curve(["oil"], "yoy", "energy"),
 "oil_to_core": curve(["oil"], "yoy", "core"),
 "shelter_to_core": curve(["shelter"], "yoy", "core"),
 "joint_to_headline": joint_head,
 "joint_to_food": curve(["oil","gas","fertilizer","freight","corn","wheat","copper","chips"], "yoy", "food"),
 "inflation_to_wages": curve(["inflation"], "yoy", "wages"),
 "wages_to_headline": curve(["wages"], "yoy", "headline"),
 "inflation_to_rates": curve(["inflation"], "rates", "rates"),
}
edge_rows = []
for old, new in zip(OLD_EDGES, NEW_EDGES):
    key = (new[0], new[1]); t = TARGETS.get(key)
    edge_rows.append(dict(
        **{"from": new[0], "to": new[1]},
        old_coef=old[2], old_lag=old[3],
        coef=round(new[2], 4), lag=new[3],
        source="estimated" if t else "declared",
        sigma=t["sigma"] if t else DECLARED_SIGMA.get(key, .35),
        basis=t["basis"] if t else DECLARED_WHY.get(key, "declared")))
out = dict(
    method="Local projections, monthly FRED 1990/92-2026-11, NW SEs; "
           "joint commodity shocks for headline; food-component x basket "
           "weight for corn/wheat; moment-matched in-model calibration, "
           "clamped [0.4x,2.5x] declared. Reduced-form, not identified "
           "supply shocks.",
    series=SER, edges=edge_rows, backtest=bt, evidence=extras,
    t0_immediate=dict(old=[.010, .004], new=[.013, .003],
                      basis="LP oil->headline h0 +0.0158 (t=6.3), gas h0 +0.0033"))
json.dump(out, open(OUT, "w"), indent=1)
print(f"{'edge':28s} {'old':>8s} {'new':>8s} {'lag':>7s} {'sigma':>5s} source")
for r in edge_rows:
    print(f"{r['from']+'->'+r['to']:28s} {r['old_coef']:8.3f} {r['coef']:8.4f} "
          f"{r['old_lag']:3d}->{r['lag']:<3d} {r['sigma']:5.2f} {r['source']}")
for name, b in bt.items():
    for v in ["goods_old", "goods_new", "oil_old", "oil_new"]:
        r = b[v]
        print(name, v, "actual peak", r["actual_peak"], "mo", r["actual_peak_month"],
              "| pred peak", r["pred_peak"], "mo", r["pred_peak_month"], "| RMSE", r["rmse"])
print("wrote", OUT)
