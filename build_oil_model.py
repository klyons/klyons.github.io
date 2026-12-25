#!/usr/bin/env python3
"""Oil fair-value / Monte Carlo model v1 for Our Connected World /energy/.

Structural, deliberately simple and honest:
  12-month price paths = current Brent x exp(balance pressure / |elasticity|
  + shock jumps + diffusive vol), Monte Carlo over:
    - supply-demand balance gap (Mbbl/d, Normal around a small surplus prior)
    - demand elasticity U[-0.15,-0.05] (short-run oil demand is inelastic)
    - spare-capacity deployment offsetting part of any deficit
    - chokepoint/outage shock: ~8%/yr chance, size from chokepoint table
    - AIS tanker-presence flow index: small capped tightness adjustment
      (presence != barrels; counts are snapshot-capped, caveated on page)
  Fair-value band = no-shock MC median + IQR. Current price percentile
  within the full MC says rich/cheap vs balance fundamentals.
Calibration: same MC anchored at each month-end 2021-2025 vs realized
Brent 12 months later: band coverage + median error. No fitting to the
calibration window; parameters are priors stated here.
Gaps: no inventory series on disk (EIA key not submitted, FRED blocked),
so inventory buffer enters only as a dampening prior, not data.
"""
import json, math, random, statistics, urllib.request, os

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "monitors", "data")
random.seed(20261224)

def brent_monthly():
    d = json.load(open(os.path.join(DATA, "energy_prices.json")))
    oil = d["fuels"]["oil"]
    return oil["current"], [(m, p) for m, p in oil["monthly"] if p]

def ais_flow_index():
    """Mean vessel presence across hubs, latest vs own-history median.
    Counts snapshot-capped (~20/hub) -> index is a weak proxy, capped effect."""
    d = json.load(open(os.path.join(DATA, "ais.json")))["daily"]
    ratios, hubs = [], {}
    for hub, rows in d.items():
        vals = [r["vessels"] for r in rows if r.get("vessels") is not None]
        if len(vals) >= 4:
            med = statistics.median(vals)
            if med > 0:
                ratios.append(vals[-1] / med)
                hubs[hub] = {"latest": vals[-1], "median": med, "n": len(vals)}
    idx = statistics.median(ratios) if ratios else 1.0
    return idx, hubs

SUPPLY = json.load(open(os.path.join(DATA, "energy_supply.json")))
OIL = SUPPLY["fuels"]["oil"]
WORLD = OIL["world_prod"]          # Mbbl/d
SPARE = OIL.get("spare") or 3.5    # Mbbl/d
CHOKE = SUPPLY["chokepoints"]

def simulate(p0, months=12, paths=4000, ais_idx=1.0, allow_shock=True, use_spare=True):
    """Return sorted terminal prices + monthly percentile fan."""
    fan = [[] for _ in range(months + 1)]
    term, term_noshock = [], []
    vol_m = 0.32 / math.sqrt(12)   # ~32% annual Brent vol prior
    for _ in range(paths):
        elas = random.uniform(0.05, 0.15)
        # balance gap Mbbl/d: slight surplus prior, wide uncertainty
        gap = random.gauss(-0.4, 1.1)          # + = deficit (tight)
        # AIS flow: more tankers moving = looser prompt supply (weak, capped)
        gap += max(-0.5, min(0.5, (1.0 - ais_idx) * 2.0))
        # spare capacity deployed against deficits
        eff_gap = gap - (min(SPARE * random.uniform(0.3, 0.8), max(gap, 0)) if use_spare else 0)
        drift_total = (eff_gap / WORLD) / elas * 0.55   # inventory dampening 0.55
        shock_jump, shock_month = 0.0, None
        if allow_shock and random.random() < 0.08:
            c = random.choice(CHOKE)
            loss = c["oil"] * c["eff"] * random.uniform(0.3, 1.0)
            shock_jump = (loss / WORLD) / elas * 0.7
            shock_month = random.randint(1, months)
        p, p_ns = p0, p0
        fan[0].append(p)
        for m in range(1, months + 1):
            step = drift_total / months + random.gauss(0, vol_m)
            p *= math.exp(step); p_ns *= math.exp(step)
            if shock_month == m:
                p *= math.exp(shock_jump)
            fan[m].append(p)
        term.append(p); term_noshock.append(p_ns)
    def pct(sorted_vals, q):
        return sorted_vals[min(len(sorted_vals) - 1, int(q * len(sorted_vals)))]
    fan_pct = []
    for m in range(months + 1):
        s = sorted(fan[m])
        fan_pct.append({"m": m, "p10": round(pct(s, .10), 1), "p25": round(pct(s, .25), 1),
                        "p50": round(pct(s, .50), 1), "p75": round(pct(s, .75), 1),
                        "p90": round(pct(s, .90), 1)})
    ts, tns = sorted(term), sorted(term_noshock)
    return {"fan": fan_pct, "term": ts, "term_noshock": tns, "pct": pct}

def calibration(monthly):
    """Anchor MC at month t, compare vs realized t+12. Priors unchanged."""
    rows = []
    price = dict(monthly)
    months = [m for m, _ in monthly]
    for i, m in enumerate(months[:-12]):
        if m < "2021-01":
            continue
        p0, realized = price[m], price[months[i + 12]]
        sim = simulate(p0, paths=800, ais_idx=1.0)
        t, pct = sim["term"], sim["pct"]
        rows.append({"anchor": m, "p0": p0, "realized": realized,
                     "med": round(pct(t, .5), 1),
                     "in50": pct(t, .25) <= realized <= pct(t, .75),
                     "in80": pct(t, .10) <= realized <= pct(t, .90),
                     "err_pct": round(100 * (pct(t, .5) / realized - 1), 1)})
    if not rows:
        return {"n": 0}
    by_year = {}
    for r in rows:
        by_year.setdefault(r["anchor"][:4], []).append(r)
    folds = {y: {"n": len(v),
                 "coverage50": round(100 * sum(r["in50"] for r in v) / len(v)),
                 "coverage80": round(100 * sum(r["in80"] for r in v) / len(v))}
             for y, v in sorted(by_year.items())}
    return {"n": len(rows), "by_year": folds,
            "coverage50": round(100 * sum(r["in50"] for r in rows) / len(rows)),
            "coverage80": round(100 * sum(r["in80"] for r in rows) / len(rows)),
            "median_err_pct": round(statistics.median(r["err_pct"] for r in rows), 1),
            "mae_pct": round(statistics.mean(abs(r["err_pct"]) for r in rows), 1),
            "window": f"{rows[0]['anchor']}..{rows[-1]['anchor']} anchors, +12m realized"}


def decomposition(current, ais_idx):
    """Why the middle prediction is what it is: add one ingredient at a time.
    Same seed each run so differences are the ingredient, not luck."""
    steps = [
        ("Today's price", None),
        ("Supply vs demand balance", dict(ais_idx=1.0, allow_shock=False, use_spare=False)),
        ("Spare capacity held back by producers", dict(ais_idx=1.0, allow_shock=False, use_spare=True)),
        ("Tanker traffic right now", dict(ais_idx=ais_idx, allow_shock=False, use_spare=True)),
        ("Chance of a big shock in the next year", dict(ais_idx=ais_idx, allow_shock=True, use_spare=True)),
    ]
    out, prev = [], current
    for name, kw in steps:
        if kw is None:
            med = current
        else:
            random.seed(777)
            sim = simulate(current, paths=4000, **kw)
            med = round(sim["pct"](sim["term"], .5), 1)
        out.append({"step": name, "price": med, "change": round(med - prev, 1)})
        prev = med
    return out

def scenario_impact(current, loss_mbbl_d, paths=4000, spare_lo=0.3, spare_hi=0.8):
    """Price while a disruption lasts, same maths as the model shocks:
    net loss after spare capacity is partly used, divided by how little
    demand budges (elasticity 0.05-0.15), dampened 0.7 as in simulate()."""
    random.seed(4242)
    prices = []
    for _ in range(paths):
        elas = random.uniform(0.05, 0.15)
        net = loss_mbbl_d - min(SPARE * random.uniform(spare_lo, spare_hi), loss_mbbl_d)
        prices.append(current * math.exp((net / WORLD) / elas * 0.7))
    prices.sort()
    pct = lambda q: round(prices[min(len(prices)-1, int(q*len(prices)))], 0)
    return {"price_low": pct(.25), "price_mid": pct(.5), "price_high": pct(.75)}

def scenarios(current):
    """Named what-if cases. Sizes are stated assumptions, impacts computed
    by scenario_impact(). MC weight = chance per year inside the model:
    shocks are 8%/yr total, split evenly over the 5 chokepoints."""
    hormuz = next(c for c in CHOKE if "Hormuz" in c["name"])
    malacca = next(c for c in CHOKE if "Malacca" in c["name"])
    cases = [
        ("Hurricane shuts US Gulf oil fields",
         "All Gulf production stops, about 1.9 million barrels a day (2% of world supply), for a few weeks. Spare capacity elsewhere could replace it on paper, but not in the first days, so the price jumps first and eases as replacement oil arrives.",
         1.9, "a few weeks", "not in the model — shown for scale", (0.0, 0.3)),
        ("Big refinery outages",
         "Refineries that turn crude into petrol and diesel go offline, about 1 million barrels a day of capacity. "
         "This mainly raises fuel prices; crude itself can even soften because refineries buy less of it, so treat this as an upper guide.",
         1.0, "weeks to months", "not in the model — shown for scale", (0.3, 0.8)),
        ("Iran closes the Strait of Hormuz",
         "About 20 million barrels a day normally pass through. Pipelines bypass roughly a third, "
         "so about 13 million barrels a day (15% of world supply) are stuck.",
         hormuz["oil"] * hormuz["eff"], "as long as it stays closed",
         "about 2 in 100 years in the model (8% shock chance split over 5 routes)", (0.3, 0.8)),
        ("Strait of Malacca blocked",
         "About 23 million barrels a day pass through, but most ships can reroute around Indonesia, "
         "adding days. Net loss about 3.5 million barrels a day (4% of world supply).",
         malacca["oil"] * malacca["eff"], "as long as it stays blocked",
         "about 2 in 100 years in the model", (0.3, 0.8)),
    ]
    out = []
    for name, desc, loss, duration, weight, spare in cases:
        out.append({"name": name, "what": desc, "loss_mbbl_d": round(loss, 1),
                    "loss_pct_world": round(100 * loss / WORLD),
                    "duration": duration, "model_weight": weight,
                    **scenario_impact(current, loss, spare_lo=spare[0], spare_hi=spare[1])})
    return out

def main():
    current, monthly = brent_monthly()
    ais_idx, hubs = ais_flow_index()
    sim = simulate(current, ais_idx=ais_idx)
    t, tns, pct = sim["term"], sim["term_noshock"], sim["pct"]
    rank = sum(1 for x in t if x < current) / len(t)
    out = {
        "asof": monthly[-1][0], "brent_current": current,
        "fair_value": {"p25": round(pct(tns, .25), 1), "median": round(pct(tns, .5), 1),
                       "p75": round(pct(tns, .75), 1)},
        "mc_12m": {"p10": round(pct(t, .10), 1), "p25": round(pct(t, .25), 1),
                    "median": round(pct(t, .5), 1), "p75": round(pct(t, .75), 1),
                    "p90": round(pct(t, .90), 1)},
        "current_percentile": round(100 * rank),
        "fan": sim["fan"],
        "history": monthly[-60:],
        "inputs": {"world_prod_mbbl_d": WORLD, "spare_mbbl_d": SPARE,
                   "ais_flow_index": round(ais_idx, 3), "ais_hubs": hubs,
                   "elasticity": "U[-0.15,-0.05]", "shock_prob_yr": 0.08},
        "calibration": calibration(monthly),
        "decomposition": decomposition(current, ais_idx),
        "scenarios": scenarios(current),
        "gaps": ["No inventory series (EIA key pending; buffer is a prior, not data)",
                 "AIS presence != barrels; snapshot counts capped per hub",
                 "Balance gap is a prior distribution, not measured S/D"],
    }
    path = os.path.join(DATA, "oil_model.json")
    json.dump(out, open(path, "w"), indent=1)
    print(json.dumps({k: out[k] for k in
          ("asof", "brent_current", "fair_value", "mc_12m",
           "current_percentile", "calibration")}, indent=1))
    print("AIS idx", ais_idx, "hubs", len(hubs), "->", path)

if __name__ == "__main__":
    main()
