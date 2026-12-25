#!/usr/bin/env python3
"""NBA/NFL win-probability + point-total model for Our Connected World.

Data (all free, no keys):
  ESPN site API   scoreboard (schedule, scores, DraftKings odds when present),
                  injuries (status, type, return date, position),
                  statistics/byathlete (NBA scoring/minutes -> player value)
  Kalshi public   KXNBATOTAL / KXNFLTOTAL ladders -> implied total
  Open-Meteo      NFL game-time forecast at stadium coords (outdoor only)

Model (mechanism-first, same construction as totals-study backtest):
  Team expected points = shrunk trailing scoring rate (points for) blended
  with opponent's shrunk points-against rate; home advantage split across
  teams (margin only, total unchanged).
  NBA: + rest/back-to-back adjustment (train-fit coefficients).
  NFL: + weather adjustment (train-fit: wind -0.22 pts/mph, rain -1.63,
       cold, dome; snow coefficient positive in train, likely confounded,
       shown but small). Outdoor stadiums only; domes get dome term.
  Injuries: per-player estimated point value x probability of missing
  (Out 1.0, Doubtful .75, Questionable .35, Day-To-Day .5, Probable .1),
  applied at face value in NBA, 50% in NFL (position-value sums hit
  the cap and defensive absences do not deduct own points), team cap
  applied. (Dec 25 2026 audit PHI@LAL:
  a flat 50% weight halved a fresh star absence that trailing rates —
  mostly games with the player — had not absorbed; long-term absences
  are already discounted 75% in injuries(), so 50% double-discounted.
  See totals-study/REPORT_LAL_PHI.md.)
  NBA player value v2 (Dec 25 2026, REPORT_INJURY_CAP.md): production
  index (scoring, assists, rebounds, stocks, true-shooting, minutes)
  scaled 0.75, player cap 9.0, team cap 11.0. Anchors: published
  absence-cost distribution puts the league's best ~8-8.75 pts/game
  (Jokic), top-5 ~5.8 worth; cap 6 truncated the tail and ppg-only
  formula rated Jokic 3.55. Cap is a ceiling, not a typical value:
  current top Luka ~8.0, median rotation ~1.2.
  Win prob = Normal CDF(expected margin / margin sigma).
  Total distribution = Normal(mu, sigma) from backtest residuals.
  Edge flag: |model mu - market total| >= threshold (NBA 4, NFL 3) AND
  model prob vs market-implied prob >= 4pp. Selective by design: most
  games no flag. Backtest verdict: closing totals are efficient vs this
  model; flags are monitoring spots, not proven edge.

Usage: build_sports.py NBA|NFL   (wrappers build_nba.py / build_nfl.py)
Writes monitors/data/nba.json or nfl.json
Daily refresh: add `python3 build_nba.py && python3 build_nfl.py` after
build_oil_model.py in the homepage-daily-refresh cron.
"""
import json, math, os, sys, urllib.request
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from statistics import NormalDist

NORM = NormalDist()
ROOT = os.path.dirname(os.path.abspath(__file__))
META = {  # totals-study train-fit (~/workspace/totals-study/totals_model_meta.json)
    "nfl_coef": {"wind_o": -0.2185, "temp_o": -0.0013, "cold": -0.0498,
                 "rain": -1.6296, "snow": 0.9475, "dome": -0.8141,
                 "denver": 0.3131, "grass": -1.0425, "wind_x_mu": -0.0574,
                 "precip_x_run": 0.0618},
    "nfl_sigma": 13.56, "nba_sigma": 18.86,
    "nba_rest_coef": [-0.8725, 0.3665, -0.3090],
    # Tightening study Dec 25 2026 (PREREG_TOTALS_TIGHTEN): linear
    # recalibration mu' = a + b*mu_raw train-fit + probability
    # temperature T=4 (season-fold CV). Brier NFL 0.259->0.251,
    # NBA 0.264->0.251; market blend weight train-CV optimum w=0.
    "recal": {"NBA": (-134.55, 1.616), "NFL": (-18.19, 1.409)},
    "temp_T": 4.0}
CFG = {
 "NBA": dict(espn="basketball/nba", series="KXNBATOTAL", league_pts=110.0,
             sigma=META["nba_sigma"], margin_sigma=11.5, hca=2.6,
             hist_n=30, min_games=5, shrink_w=20, edge_pts=5.0,
             inj_cap=11.0, inj_weight=1.0, days_back=75),
 "NFL": dict(espn="football/nfl", series="KXNFLTOTAL", league_pts=23.0,
             sigma=META["nfl_sigma"], margin_sigma=13.45, hca=1.8,
             hist_n=24, min_games=4, shrink_w=12, edge_pts=4.5,
             inj_cap=7.0, inj_weight=0.5, days_back=150)}
ABBR = {"GS": "GSW", "NY": "NYK", "SA": "SAS", "NO": "NOP", "UTAH": "UTA",
        "WSH": "WAS", "LAR": "LA"}
STADIUM = {  # home abbr -> (lat, lon, dome) approx
 "ARI": (33.53,-112.26,1),"ATL": (33.76,-84.40,1),"BAL": (39.28,-76.62,0),
 "BUF": (42.77,-78.79,0),"CAR": (35.23,-80.85,0),"CHI": (41.86,-87.62,0),
 "CIN": (39.10,-84.52,0),"CLE": (41.51,-81.70,0),"DAL": (32.75,-97.09,1),
 "DEN": (39.74,-105.02,0),"DET": (42.34,-83.05,1),"GB": (44.50,-88.06,0),
 "HOU": (29.68,-95.41,1),"IND": (39.76,-86.16,1),"JAX": (30.32,-81.64,0),
 "KC": (39.05,-94.48,0),"LAC": (33.95,-118.34,1),"LA": (33.95,-118.34,1),
 "LV": (36.09,-115.18,1),"MIA": (25.96,-80.24,0),"MIN": (44.97,-93.26,1),
 "NE": (42.09,-71.26,0),"NO": (29.95,-90.08,1),"NYG": (40.81,-74.07,0),
 "NYJ": (40.81,-74.07,0),"PHI": (39.90,-75.17,0),"PIT": (40.45,-80.02,0),
 "SEA": (47.60,-122.33,0),"SF": (37.40,-121.97,0),"TB": (27.98,-82.50,0),
 "TEN": (36.17,-86.77,0),"WAS": (38.91,-76.86,0),"NOP": (29.95,-90.08,1)}
STATUS_P = {"out": 1.0, "doubtful": 0.75, "questionable": 0.35,
            "day-to-day": 0.5, "probable": 0.1}
STAR_FALLBACK = {"Stephen Curry": 6.5, "Nikola Jokic": 7.5,
                 "Luka Doncic": 8.0, "Giannis Antetokounmpo": 6.9,
                 "Shai Gilgeous-Alexander": 6.5, "Victor Wembanyama": 7.5,
                 "Jayson Tatum": 5.6, "Joel Embiid": 5.0, "LeBron James": 4.2,
                 "Chet Holmgren": 4.5, "Jalen Williams": 4.0,
                 "Jimmy Butler III": 4.0, "Kristaps Porzingis": 3.5,
                 "Kawhi Leonard": 5.0, "Kyrie Irving": 4.5,
                 "Tyrese Haliburton": 4.5, "Damian Lillard": 4.5,
                 "Trae Young": 4.0, "Ja Morant": 4.0, "Anthony Edwards": 5.5,
                 "Kevin Durant": 4.5, "Devin Booker": 4.4}
NFL_POS_VALUE = {"QB": 4.5, "WR": 0.8, "TE": 0.7, "RB": 0.7, "OT": 0.5,
                 "OG": 0.4, "C": 0.4, "DE": 0.7, "DT": 0.4, "LB": 0.4,
                 "CB": 0.7, "S": 0.4, "PK": 0.3, "K": 0.3, "P": 0.15}

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "ocw-sports/1.0"})
    with urllib.request.urlopen(req, timeout=30) as f:
        return json.load(f)

def parse_ts(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))

def espn_events(league, cfg, days_fwd=8):
    # ESPN scoreboard is per-day only; fetch in parallel, cache completed
    # days locally (.sports_cache/, do not push) so daily refresh is fast.
    from concurrent.futures import ThreadPoolExecutor
    today = datetime.now(timezone.utc).date()
    cache_dir = os.path.join(ROOT, ".sports_cache")
    os.makedirs(cache_dir, exist_ok=True)
    cache_f = os.path.join(cache_dir, f"{league.lower()}.json")
    cache = json.load(open(cache_f)) if os.path.exists(cache_f) else {}
    days = [today + timedelta(days=off)
            for off in range(-cfg["days_back"], days_fwd + 1)]
    todo = [d for d in days if d.isoformat() not in cache or d >= today - timedelta(days=1)]
    def fetch(day):
        try:
            return day, get(f"https://site.api.espn.com/apis/site/v2/sports/"
                            f"{cfg['espn']}/scoreboard?dates={day:%Y%m%d}&limit=100")
        except Exception as e:
            print(f"espn {day} fail {e}", file=sys.stderr); return day, None
    raw = {}
    with ThreadPoolExecutor(max_workers=16) as ex:
        for day, d in ex.map(fetch, todo):
            if d is not None:
                raw[day.isoformat()] = d.get("events", [])
    out = []
    for day in days:
        key = day.isoformat()
        events_raw = raw.get(key, cache.get(key, []))
        if day < today - timedelta(days=1) and key in raw:
            cache[key] = raw[key]
        for e in events_raw:
            c = e["competitions"][0]
            teams = {}
            for t in c["competitors"]:
                ab = t["team"]["abbreviation"]
                rec = next((r["summary"] for r in t.get("records", [])
                            if r.get("type") == "total"), "")
                teams[t["homeAway"]] = {
                    "abbr": ABBR.get(ab, ab), "name": t["team"]["displayName"],
                    "score": float(t.get("score") or 0), "record": rec}
            odds = (c.get("odds") or [{}])[0]
            oo = uo = None
            try:
                oo = float(odds["total"]["over"]["close"]["odds"])
                uo = float(odds["total"]["under"]["close"]["odds"])
            except Exception:
                pass
            if (e.get("season") or {}).get("type") == 1:
                continue  # preseason: not representative scoring
            out.append({"id": e["id"], "date": e["date"], "name": e["name"],
                        "home": teams.get("home"), "away": teams.get("away"),
                        "completed": bool(e["status"]["type"].get("completed")),
                        "book_total": odds.get("overUnder"),
                        "book_over_odds": oo, "book_under_odds": uo,
                        "book_spread": odds.get("spread"),
                        "book_details": odds.get("details"),
                        "book_provider": (odds.get("provider") or {}).get("name")})
    json.dump(cache, open(cache_f, "w"))
    return out

def team_rates(cfg, events):
    hist = defaultdict(lambda: deque(maxlen=cfg["hist_n"]))
    last = {}
    for e in sorted([e for e in events if e["completed"] and e["home"] and e["away"]],
                    key=lambda e: e["date"]):
        h, a = e["home"], e["away"]
        hist[h["abbr"]].append((h["score"], a["score"]))
        hist[a["abbr"]].append((a["score"], h["score"]))
        last[h["abbr"]] = last[a["abbr"]] = parse_ts(e["date"])
    return hist, last

def shr(cfg, x):
    L, w = cfg["league_pts"], cfg["shrink_w"]
    return L if x is None else (x * w + L * (w // 2)) / (w + w // 2)

def rate(cfg, hist, team, idx):
    h = list(hist.get(team, []))
    if len(h) < cfg["min_games"]:
        return None
    vals = [x[idx] for x in h]
    w = [0.5 + 0.5 * i / max(1, len(vals) - 1) for i in range(len(vals))]
    return sum(v * wi for v, wi in zip(vals, w)) / sum(w)

def weather(home, start):
    if home not in STADIUM:
        return None
    lat, lon, dome = STADIUM[home]
    if dome:
        return {"wind": 0, "temp": 65, "rain": 0, "snow": 0, "dome": 1,
                "note": "dome / roof closed"}
    try:
        d = get(f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
                f"&hourly=temperature_2m,wind_speed_10m,precipitation,snowfall"
                f"&temperature_unit=fahrenheit&wind_speed_unit=mph&forecast_days=10"
                f"&timezone=UTC")
        times = d["hourly"]["time"]
        i = min(range(len(times)),
                key=lambda j: abs((parse_ts(times[j] + ":00Z") - start).total_seconds()))
        temp = d["hourly"]["temperature_2m"][i]
        wind = d["hourly"]["wind_speed_10m"][i]
        precip = d["hourly"]["precipitation"][i] or 0
        snow = d["hourly"]["snowfall"][i] or 0
        rain = 1.0 if precip > 0.5 and temp > 35 else 0.0
        sn = 1.0 if snow > 0 or (precip > 0.5 and temp <= 35) else 0.0
        cond = "snow" if sn else ("rain" if rain else "dry")
        return {"wind": wind, "temp": temp, "rain": rain, "snow": sn, "dome": 0,
                "note": f"outdoor, {temp:.0f}°F, wind {wind:.0f} mph, {cond}"}
    except Exception as e:
        print(f"weather {home} fail {e}", file=sys.stderr)
        return None

def nba_player_values():
    """name -> stat dict from ESPN byathlete statistics (all pages)."""
    vals, page = {}, 1
    while page <= 10:
        try:
            d = get("https://site.web.api.espn.com/apis/common/v3/sports/"
                    f"basketball/nba/statistics/byathlete?limit=100&page={page}")
        except Exception as e:
            print(f"nba stats fail {e}", file=sys.stderr); break
        names = {c["name"]: c["names"] for c in d.get("categories", [])}
        for a in d.get("athletes", []):
            got = {}
            for c in a.get("categories", []):
                for n, v in zip(names.get(c["name"], []), c.get("values", [])):
                    got[n] = v
            vals[a["athlete"]["displayName"]] = got
        if page >= d["pagination"]["pages"]:
            break
        page += 1
    return vals

def injuries(league, cfg):
    """team abbr -> list of {player,pos,status,type,return,value,impact}"""
    try:
        teams = get(f"https://site.api.espn.com/apis/site/v2/sports/{cfg['espn']}"
                    f"/teams?limit=100")["sports"][0]["leagues"][0]["teams"]
        id2abbr = {t["team"]["id"]: ABBR.get(t["team"]["abbreviation"],
                                             t["team"]["abbreviation"])
                   for t in teams}
        d = get(f"https://site.api.espn.com/apis/site/v2/sports/{cfg['espn']}/injuries")
    except Exception as e:
        print(f"injuries fail {e}", file=sys.stderr); return {}
    pvals = nba_player_values() if league == "NBA" else {}
    out = {}
    for t in d.get("injuries", []):
        abbr = id2abbr.get(t["id"])
        if not abbr:
            continue
        rows = []
        for i in t.get("injuries", []):
            ath = i.get("athlete", {})
            ateam = (ath.get("team") or {}).get("id")
            if ateam and str(ateam) != str(t["id"]):
                continue  # ESPN occasionally groups a player under wrong team
            name = ath.get("displayName", "?")
            pos = (ath.get("position") or {}).get("abbreviation", "")
            status = i.get("status", "")
            p_miss = STATUS_P.get(status.lower(), 0.0)  # Active/unknown = no impact
            if league == "NBA":
                g = pvals.get(name) or {}
                ppg = g.get("avgPoints", 0)
                if ppg:
                    mpg = g.get("avgMinutes", 0)
                    stocks = g.get("avgSteals", 0) + g.get("avgBlocks", 0)
                    tsa = g.get("avgFieldGoalsAttempted", 0) + \
                        0.44 * g.get("avgFreeThrowsAttempted", 0)
                    ts = ppg / (2 * tsa) if tsa else 0.55
                    prod = ((ppg - 10) * 0.22 + (g.get("avgAssists", 0) - 2) * 0.35
                            + (g.get("avgRebounds", 0) - 4) * 0.18
                            + (stocks - 1) * 0.5 + (ts - 0.55) * 18
                            + (mpg - 24) * 0.06)
                    value = min(9.0, max(0.15, 0.75 * prod))
                    basis = (f"{ppg:.1f} ppg, {g.get('avgAssists',0):.1f} apg, "
                             f"{g.get('avgRebounds',0):.1f} rpg, {mpg:.0f} mpg")
                elif name in STAR_FALLBACK:
                    # ESPN byathlete omits some long-injured stars
                    # (Curry absent Dec 2026); 0.3 would be absurd.
                    value = STAR_FALLBACK[name]
                    basis = "star fallback (no ESPN stats)"
                else:
                    value, basis = 0.3, "no stats"
            else:
                value = NFL_POS_VALUE.get(pos, 0.15)
                basis = f"position {pos or '?'}"
            if league == "NBA":
                # absence already in trailing rates in proportion to
                # games missed: fresh absence (played ~25+) full weight,
                # long absence (few games / missing from stats feed)
                # mostly absorbed already.
                gp = (pvals.get(name) or {}).get("gamesPlayed", 0)
                p_miss *= min(1.0, gp / 25) if gp else 0.35
            det = i.get("details") or {}
            # long-term absences already reflected in trailing team rates
            try:
                rd = datetime.fromisoformat(det.get("returnDate", ""))
                if (rd - datetime.now()).days > 21:
                    p_miss *= 0.25
            except Exception:
                pass
            rows.append({"player": name, "pos": pos, "status": status,
                         "type": det.get("type", ""),
                         "return": det.get("returnDate", ""),
                         "value_pts": round(value, 2), "basis": basis,
                         "impact_pts": round(value * p_miss, 2)})
        rows.sort(key=lambda r: -r["impact_pts"])
        out[abbr] = rows
    return out

def kalshi_implied(cfg):
    """(away,home) pair string -> implied total mu from ladder mids."""
    out, cursor = {}, ""
    markets = []
    try:
        while True:
            u = (f"https://api.elections.kalshi.com/trade-api/v2/markets"
                 f"?series_ticker={cfg['series']}&status=open&limit=1000")
            if cursor:
                u += f"&cursor={cursor}"
            d = get(u); markets += d.get("markets", [])
            cursor = d.get("cursor", "")
            if not cursor:
                break
    except Exception as e:
        print(f"kalshi fail {e}", file=sys.stderr); return out
    ladders = defaultdict(list)
    for m in markets:
        ladders[m["event_ticker"]].append(m)
    for ev, ladder in ladders.items():
        pair = ev.split("-")[-1][7:]  # e.g. 26DEC25DENGSW -> DENGSW
        implied = []
        for m in ladder:
            bid = float(m.get("yes_bid_dollars") or 0)
            ask = float(m.get("yes_ask_dollars") or 1)
            mid = (bid + ask) / 2
            if 0.02 < mid < 0.98:
                implied.append(float(m["floor_strike"])
                               + cfg["sigma"] * NORM.inv_cdf(mid))
        if implied:
            implied.sort()
            out[pair] = round(implied[len(implied) // 2], 1)
    return out

def devig_p(oo, uo):
    if oo is None or uo is None:
        return None
    imp = lambda o: -o / (-o + 100) if o < 0 else 100 / (o + 100)
    po, pu = imp(oo), imp(uo)
    return po / (po + pu)

# --- Nested Monte Carlo (Kelly spec Dec 25 2026) ---
# Outer loop B=50 parameter draws (pace/drives, efficiency matchup,
# injury impact uncertainty); inner 20 games each = 1000 simulated
# games, possession-by-possession (NBA ~100 poss/team, outcomes
# 0/1/2/3 pts) or drive-by-drive (NFL ~11 drives/team, outcomes
# 0/2/3/6/7/8). Category probs exponentially tilted to team PPP /
# points-per-drive. Intensive: capped at next 8 games chronologically.
# Backtest: nested MC beat Normal in NFL (Brier 0.256 vs 0.257),
# lost in NBA (0.267 vs 0.263); recalibrated analytic probabilities
# remain the headline. MC shown as distribution view.
import random as _random
def _tilt(base, vals, target):
    lo, hi = -3.0, 3.0
    for _ in range(40):
        mid = (lo+hi)/2
        w = [b*math.exp(mid*v) for b, v in zip(base, vals)]; tot = sum(w)
        mean = sum(wi*v for wi, v in zip(w, vals))/tot
        if mean < target: lo = mid
        else: hi = mid
    w = [b*math.exp((lo+hi)/2*v) for b, v in zip(base, vals)]; tot = sum(w)
    return [wi/tot for wi in w]
def nested_mc(league, exp_home, exp_away, market_total, seed=42):
    rng = _random.Random(seed)
    totals, margins = [], []
    for _b in range(50):  # outer: parameter uncertainty
        if league == "NBA":
            pace = rng.gauss(100, 2.0)
            ppp_h = rng.gauss(exp_home/100, 0.025)
            ppp_a = rng.gauss(exp_away/100, 0.025)
            inj = rng.gauss(0, 1.5)
            ph = _tilt([.48,.04,.35,.13], [0,1,2,3], min(1.5, max(.8, ppp_h)))
            pa = _tilt([.48,.04,.35,.13], [0,1,2,3], min(1.5, max(.8, ppp_a)))
            nposs = max(80, round(pace))
            for _g in range(20):  # inner: possession by possession
                ch = sum(rng.choices([0,1,2,3], ph)[0] for _ in range(nposs))
                ca = sum(rng.choices([0,1,2,3], pa)[0] for _ in range(nposs))
                totals.append(ch+ca+inj); margins.append(ch-ca)
        else:
            drives = max(7, rng.gauss(11, 1.2))
            ppd_h = rng.gauss(exp_home/11, 0.18)
            ppd_a = rng.gauss(exp_away/11, 0.18)
            inj = rng.gauss(0, 1.0)
            ph = _tilt([.60,.02,.14,.02,.20,.02], [0,2,3,6,7,8], min(3.2, max(.8, ppd_h)))
            pa = _tilt([.60,.02,.14,.02,.20,.02], [0,2,3,6,7,8], min(3.2, max(.8, ppd_a)))
            nd = max(7, round(drives))
            for _g in range(20):  # inner: drive by drive
                ch = sum(rng.choices([0,2,3,6,7,8], ph)[0] for _ in range(nd))
                ca = sum(rng.choices([0,2,3,6,7,8], pa)[0] for _ in range(nd))
                totals.append(ch+ca+inj); margins.append(ch-ca)
    # centre simulated totals on model mu (outer-draw sampling noise
    # in the mean is not information; shape/spread is the MC output)
    _shift = (exp_home + exp_away) - sum(totals)/len(totals)
    totals = [t + _shift for t in totals]
    totals.sort(); margins.sort()
    n = len(totals)
    mean = sum(totals)/n
    sd = (sum((t-mean)**2 for t in totals)/n) ** 0.5
    # histogram: 15 bins
    lo_b, hi_b = totals[int(.01*n)], totals[int(.99*n)]
    width = max(1.0, (hi_b-lo_b)/15)
    bins = [0]*15
    for t in totals:
        bins[min(14, max(0, int((t-lo_b)/width)))] += 1
    return {"sims": n, "mean": round(mean, 1), "sd": round(sd, 1),
            "p10": round(totals[int(.10*n)], 1), "p50": round(totals[n//2], 1),
            "p90": round(totals[int(.90*n)], 1),
            "p_home_win_mc": round(sum(1 for m in margins if m > 0)/n, 3),
            "p_over_market_mc": (round(sum(1 for t in totals if t > market_total)/n, 3)
                                 if market_total else None),
            "hist": {"lo": round(lo_b, 1), "width": round(width, 2), "bins": bins}}

def build(league):
    cfg = CFG[league]
    now = datetime.now(timezone.utc)
    events = espn_events(league, cfg)
    hist, last = team_rates(cfg, events)
    inj = injuries(league, cfg)
    kal = kalshi_implied(cfg)
    games = []
    # Kelly scope Dec 25 2026: today + tomorrow only (America/Los_Angeles
    # calendar days), not the whole week. Intensive nested Monte Carlo
    # (below) is capped at the next 8 games chronologically; any further
    # games in the window stay analytic.
    from zoneinfo import ZoneInfo
    pt = ZoneInfo("America/Los_Angeles")
    today_pt = now.astimezone(pt).date()
    window = {today_pt, today_pt + timedelta(days=1)}
    upcoming = [e for e in events if not e["completed"] and e["home"] and e["away"]
                and parse_ts(e["date"]) > now - timedelta(hours=6)
                and parse_ts(e["date"]).astimezone(pt).date() in window]
    seen = set()
    for e in sorted(upcoming, key=lambda e: e["date"]):
        if e["id"] in seen:
            continue
        seen.add(e["id"])
        home, away = e["home"]["abbr"], e["away"]["abbr"]
        start = parse_ts(e["date"])
        exp_home = (shr(cfg, rate(cfg, hist, home, 0))
                    + shr(cfg, rate(cfg, hist, away, 1))) / 2 + cfg["hca"] / 2
        exp_away = (shr(cfg, rate(cfg, hist, away, 0))
                    + shr(cfg, rate(cfg, hist, home, 1))) / 2 - cfg["hca"] / 2
        mu_raw = exp_home + exp_away
        notes = []
        if league == "NBA":
            def b2b(t):
                return 1.0 if t in last and (start - last[t]).days <= 1 else 0.0
            def rest(t):
                return min(4, (start - last[t]).days) if t in last else 3
            c = META["nba_rest_coef"]
            adj = c[0] * b2b(home) + c[1] * b2b(away) + c[2] * (rest(home) - rest(away))
            exp_home += adj / 2; exp_away += adj / 2
            if b2b(home): notes.append(f"{home} on back-to-back")
            if b2b(away): notes.append(f"{away} on back-to-back")
            notes.append(f"rest {away} {rest(away)}d / {home} {rest(home)}d")
        wx_note = ""
        if league == "NFL":
            wx = weather(home, start)
            if wx:
                wx_note = wx["note"]
                mu0 = exp_home + exp_away
                coef = META["nfl_coef"]
                feats = {"wind_o": wx["wind"], "temp_o": wx["temp"],
                         "cold": max(0, 40 - wx["temp"]) if not wx["dome"] else 0,
                         "rain": wx["rain"], "snow": wx["snow"], "dome": wx["dome"],
                         "denver": 1.0 if home == "DEN" else 0.0, "grass": 0.0,
                         "wind_x_mu": wx["wind"] * (mu0 - 45) / 10,
                         "precip_x_run": (wx["rain"] + wx["snow"]) * max(0, 45 - mu0) / 10}
                adj = sum(coef[k] * v for k, v in feats.items())
                exp_home += adj / 2; exp_away += adj / 2
                notes.append(f"weather adj {adj:+.1f} pts")
        # injuries: face value, capped (long-term already discounted
        # in injuries(); fresh absences are not in trailing rates)
        inj_adj = {}
        for team in (home, away):
            impacts = sorted((r["impact_pts"] for r in inj.get(team, [])),
                             reverse=True)
            # replacements overlap: full weight largest absence,
            # half weight the rest (single-star absence undiminished)
            tot = min(cfg["inj_cap"],
                      (impacts[0] + 0.5 * sum(impacts[1:])) if impacts else 0.0)
            inj_adj[team] = round(cfg["inj_weight"] * tot, 2)
        if league == "NBA":
            # value is margin points: replacement teammates re-score most
            # of the points, so own scoring drops 70% of value and
            # opponent scoring rises 30% (defense/pace). Margin moves
            # the full value; total moves only 40% of it. Declared
            # assumption, forward shadow log will validate.
            exp_home += -0.7 * inj_adj[home] + 0.3 * inj_adj[away]
            exp_away += -0.7 * inj_adj[away] + 0.3 * inj_adj[home]
        else:
            exp_home -= inj_adj[home]; exp_away -= inj_adj[away]
        # recalibrate raw base, keep adjustments at face value, split
        # the recalibration shift evenly (margin unchanged)
        a_r, b_r = META["recal"][league]
        shift = (a_r + b_r * mu_raw) - mu_raw
        exp_home += shift / 2; exp_away += shift / 2
        mu = exp_home + exp_away
        margin = exp_home - exp_away
        p_home = NORM.cdf(margin / cfg["margin_sigma"])
        market_total = e["book_total"]
        kal_total = kal.get(away + home) or kal.get(home + away)
        if start <= now:
            kal_total = None  # in-play ladder is not a pregame total
        ref_total = market_total if market_total else kal_total
        edge = None
        if ref_total and start > now:
            p_raw = 1 - NORM.cdf((ref_total - mu) / cfg["sigma"])
            p_raw = min(0.999, max(0.001, p_raw))
            import math as _m
            p_model_over = 1 / (1 + _m.exp(-_m.log(p_raw/(1-p_raw)) / META["temp_T"]))
            p_mkt = devig_p(e["book_over_odds"], e["book_under_odds"]) or 0.5
            diff_pp = (p_model_over - p_mkt) * 100
            if abs(mu - ref_total) >= cfg["edge_pts"] and abs(diff_pp) >= 4:
                edge = {"side": "over" if diff_pp > 0 else "under",
                        "diff_pp": round(diff_pp, 1),
                        "pts": round(mu - ref_total, 1)}
        games.append({
            "id": e["id"], "start": e["date"], "name": e["name"],
            "home": {**e["home"], "exp_pts": round(exp_home, 1),
                     "inj_adj": inj_adj[home],
                     "injuries": inj.get(home, [])[:8]},
            "away": {**e["away"], "exp_pts": round(exp_away, 1),
                     "inj_adj": inj_adj[away],
                     "injuries": inj.get(away, [])[:8]},
            "model_total": round(mu, 1), "sigma": round(cfg["sigma"], 1),
            "p_home_win": round(p_home, 3),
            "market_total": market_total, "kalshi_total": kal_total,
            "book_provider": e["book_provider"],
            "book_details": e["book_details"],
            "wx": wx_note, "notes": notes, "edge": edge})
    for g in games[:8]:  # intensive MC cap: next 8 chronological
        ref = g["market_total"] if g["market_total"] else g["kalshi_total"]
        g["mc"] = nested_mc(league, g["home"]["exp_pts"], g["away"]["exp_pts"], ref)
    data = {"league": league, "generated": now.isoformat(), "games": games,
            "model": {"sigma": cfg["sigma"], "margin_sigma": cfg["margin_sigma"],
                      "hca": cfg["hca"], "edge_pts": cfg["edge_pts"]}}
    path = os.path.join(ROOT, "monitors", "data", f"{league.lower()}.json")
    json.dump(data, open(path, "w"), indent=1)
    print(f"{league}: {len(games)} games -> {path}")
    for g in games:
        print(f"  {g['away']['abbr']}@{g['home']['abbr']} {g['start']} "
              f"model {g['model_total']} mkt {g['market_total']} "
              f"kalshi {g['kalshi_total']} p_home {g['p_home_win']} "
              f"edge {g['edge']} wx {g['wx']}")
    return data

if __name__ == "__main__":
    build(sys.argv[1].upper() if len(sys.argv) > 1 else "NBA")
