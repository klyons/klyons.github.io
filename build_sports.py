#!/usr/bin/env python3
"""NBA/NFL win-probability + point-total model for Our Connected World.

Data (all free, no keys):
  ESPN site API   scoreboard (schedule, scores; no book odds used),
                  injuries (status, type, return date, position),
                  statistics/byathlete (NBA scoring/minutes -> player value)
  Kalshi public   KXNBATOTAL / KXNFLTOTAL ladders -> implied total +
                  best executable strike; KXNBAGAME / KXNFLGAME -> win prob.
                  Kalshi is the ONLY market source (Kelly Dec 26 2026:
                  instead of DraftKings, look for edge on Kalshi totals;
                  some games will have it, most will not). On a Kalshi
                  fetch failure (e.g. 429) the last-good Kalshi total is
                  carried and labelled stale, with NO edge flag.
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
  Edge flag (selective, aligned with totals-study shadow logger):
  |model mu - Kalshi implied total| >= 5 pts NBA / 4.5 NFL AND best
  near-line strike (within 0.15 sigma of implied total, spread <= 10c; wider strikes manufacture fake edge from temperature shrinkage toward 50/50)
  has model prob beating the executable Kalshi price by >= 4pp NET of
  Kalshi taker fee 0.07*p*(1-p). Most games: no flag, by design. Backtest verdict: closing totals are efficient vs this
  model; flags are monitoring spots, not proven edge.

Usage: build_sports.py NBA|NFL   (wrappers build_nba.py / build_nfl.py)
Writes monitors/data/nba.json or nfl.json
Daily refresh: add `python3 build_nba.py && python3 build_nfl.py` after
build_oil_model.py in the homepage-daily-refresh cron.
"""
import json, math, os, sys, urllib.error, urllib.request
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
    "nfl_sigma": 13.56, "nba_sigma": 18.38,
    "nba_rest_coef": [-0.8725, 0.3665, -0.3090],
    # NBA V1 Dec 27 2026 (totals-study/nba_mc_v2_validation.py,
    # walk-forward 2018-23 n=6,494): total mu from hl5 decay-weighted
    # scored/allowed (CRPS 10.688 vs linear-30 10.806, Brier 0.2624 vs
    # 0.2650; pace-efficiency hl5 10.678 but live ESPN feed has no
    # point-in-time pace). Margin mu keeps linear-30 weighting: hl5
    # hurt winners (Brier 0.2245 vs 0.2216) -- recency helps the pace
    # regime (total), not team-strength difference (margin). Total and
    # margin recalibrated separately, fit <=2023. Temperature T=4 kept
    # for edge flagging only: prior-OOF optimum is far stronger shrink
    # (T>=10, asymptote p=0.5; model-vs-line gap is mostly noise), so
    # flags are monitoring spots, not proven edge. Shadow logs raw and
    # T=10 probabilities alongside for forward judging.
    "recal": {"NBA": (-124.544, 1.5692), "NFL": (-18.19, 1.409)},
    "nba_margin_recal": (-3.216, 2.1875),
    "temp_T": 4.0}
CFG = {
 "NBA": dict(espn="basketball/nba", series="KXNBATOTAL", game_series="KXNBAGAME", league_pts=110.0,
             sigma=META["nba_sigma"], margin_sigma=12.82, hca=2.6,
             hist_n=30, min_games=5, shrink_w=20, edge_pts=5.0,
             inj_cap=11.0, inj_weight=1.0, days_back=75),
 "NFL": dict(espn="football/nfl", series="KXNFLTOTAL", game_series="KXNFLGAME", league_pts=23.0,
             sigma=META["nfl_sigma"], margin_sigma=13.45, hca=1.8,
             hist_n=24, min_games=4, shrink_w=12, edge_pts=4.5,
             inj_cap=7.0, inj_weight=0.5, days_back=150),
 # CFB (Kelly Dec 30): EPA/pace model in build_cfb.py; sigma/margin
 # declared from 2026 in-sample residuals (total 14.6, shrunk up).
 "CFB": dict(espn="football/college-football", series="KXNCAAFTOTAL",
             game_series="KXNCAAFGAME", league_pts=25.6,
             sigma=15.0, margin_sigma=16.0, hca=0.0,
             hist_n=12, min_games=4, shrink_w=12, edge_pts=4.5,
             inj_cap=7.0, inj_weight=0.5, days_back=150)}
ABBR = {"GS": "GSW", "NY": "NYK", "SA": "SAS", "NO": "NOP", "UTAH": "UTA",
        "WSH": "WAS", "LAR": "LA", "MIZZ": "MIZ", "OKLA": "OU"}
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

class RateLimited(Exception):
    """Kalshi 429: hard stop, no retry (edges live guard)."""

def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "ocw-sports/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as f:
            return json.load(f)
    except urllib.error.HTTPError as e:
        if e.code == 429:
            raise RateLimited(url) from e
        raise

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
            if (e.get("season") or {}).get("type") == 1:
                continue  # preseason: not representative scoring
            st = e["status"]
            out.append({"id": e["id"], "date": e["date"], "name": e["name"],
                        "home": teams.get("home"), "away": teams.get("away"),
                        "completed": bool(st["type"].get("completed")),
                        "state": st["type"].get("state", "pre"),
                        "period": st.get("period", 0),
                        "clock": st.get("displayClock", ""),
                        "detail": st["type"].get("shortDetail", "")})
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

def rate(cfg, hist, team, idx, mode="cur"):
    h = list(hist.get(team, []))
    if len(h) < cfg["min_games"]:
        return None
    vals = [x[idx] for x in h]
    if mode == "hl5":  # exponential decay, half-life 5 games (NBA total)
        w = [0.5 ** ((len(vals) - 1 - i) / 5.0) for i in range(len(vals))]
    else:  # linear 0.5->1 over trailing window (margin, NFL)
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

def _kalshi_series(series):
    out, cursor = [], ""
    while True:
        u = (f"https://api.elections.kalshi.com/trade-api/v2/markets"
             f"?series_ticker={series}&status=open&limit=1000")
        if cursor:
            u += f"&cursor={cursor}"
        d = get(u); out += d.get("markets", [])
        cursor = d.get("cursor", "")
        if not cursor:
            return out

def kalshi_markets(cfg, strict=False):
    """pair (away+home concat) -> {total, ladder[], p_win{abbr:prob}}.
    Totals ladder mids -> implied total mu (median strike+sigma*Phi^-1(mid));
    game-winner mids normalized across the two sides. Fetch failure
    (429 etc.) returns {} for that series; caller carries last-good."""
    out = {}
    try:
        ladders = defaultdict(list)
        for m in _kalshi_series(cfg["series"]):
            ladders[m["event_ticker"]].append(m)
        for ev, ladder in ladders.items():
            pair = ev.split("-")[-1][7:].replace("MIZZ","MIZ").replace("OKLA","OU")
            rows, implied = [], []
            for m in sorted(ladder, key=lambda x: float(x["floor_strike"])):
                bid = float(m.get("yes_bid_dollars") or 0)
                ask = float(m.get("yes_ask_dollars") or 1)
                mid = (bid + ask) / 2
                rows.append({"strike": float(m["floor_strike"]), "bid": bid,
                             "ask": ask, "mid": round(mid, 4),
                             "volume": float(m.get("volume_fp") or 0)})
                if 0.02 < mid < 0.98:
                    implied.append(float(m["floor_strike"])
                                   + cfg["sigma"] * NORM.inv_cdf(mid))
            if implied:
                # Implied total = strike where the ladder mid crosses
                # 50% (interpolated), NOT strike+sigma*Phi^-1(mid) at
                # pregame sigma: live, the ladder sigma is ~7 not 18,
                # so the old formula inflated the market total (252.4
                # vs a 247.6 median, Dec 29) and shifted the near-money
                # strike window onto far overs. Fall back to the old
                # extrapolation only if 50% is outside the ladder.
                total = None
                for a, b in zip(rows, rows[1:]):
                    if a["mid"] >= 0.5 >= b["mid"] and a["mid"] > b["mid"]:
                        t = (a["mid"] - 0.5) / (a["mid"] - b["mid"])
                        total = a["strike"] + t * (b["strike"] - a["strike"])
                        break
                if total is None:
                    implied.sort()
                    total = implied[len(implied) // 2]
                out[pair] = {"total": round(total, 1),
                             "ladder": rows, "p_win": {}}
    except RateLimited:
        if strict: raise
        print("kalshi totals fail 429", file=sys.stderr)
    except Exception as e:
        print(f"kalshi totals fail {e}", file=sys.stderr)
    try:
        games = defaultdict(dict)
        for m in _kalshi_series(cfg["game_series"]):
            pair = m["event_ticker"].split("-")[-1][7:].replace("MIZZ","MIZ").replace("OKLA","OU")
            team = ABBR.get(m["ticker"].split("-")[-1],
                            m["ticker"].split("-")[-1])
            bid = float(m.get("yes_bid_dollars") or 0)
            ask = float(m.get("yes_ask_dollars") or 1)
            if 0 < bid < ask < 1:
                games[pair][team] = dict(mid=(bid + ask) / 2, bid=bid,
                                         ask=ask,
                                         volume=float(m.get("volume_fp") or 0))
        for pair, sides in games.items():
            tot = sum(v["mid"] for v in sides.values())
            if tot > 0 and len(sides) == 2:
                out.setdefault(pair, {"total": None, "ladder": [], "p_win": {}})
                out[pair]["p_win"] = {k: round(v["mid"] / tot, 3)
                                      for k, v in sides.items()}
                # Real winner book (bid/ask/vol) so edges can price the
                # winner leg executably instead of mid+-1c synthetic.
                out[pair]["p_win_book"] = sides
    except RateLimited:
        if strict: raise
        print("kalshi game fail 429", file=sys.stderr)
    except Exception as e:
        print(f"kalshi game fail {e}", file=sys.stderr)
    return out

# NBA overtime mixture (V2): regulation Normal + explicit OT mass.
# Constants from matched historical sample (CODEX_NBA_MC.md): OT rate
# 5.6%, OT extra total mean 23.2 sd 11.1 vs regulation. Per-game OT
# prob from margin tie density x1.8 (endgame fouling keeps games
# closer than a Normal margin implies), capped [0.008, 0.12].
# Mean-preserving: regulation mu/sigma reduced so total mu/sigma match
# the recalibrated predictive distribution. Walk-forward: CRPS
# 10.668 vs Normal 10.688, same mu; shape/skew for alt strikes.
OT_EXTRA_MEAN, OT_EXTRA_SD, OT_TIE_SCALE = 23.2, 11.1, 1.8
def nba_p_ot(margin_mu, margin_sigma=12.82):
    return min(0.12, max(0.008, OT_TIE_SCALE
                         * NORM.pdf(margin_mu / margin_sigma) / margin_sigma))
def nba_p_over_raw(mu, sigma, strike, margin_mu=0.0):
    """P(total > strike) under OT mixture, no temperature."""
    p_ot = nba_p_ot(margin_mu)
    var_reg = max(sigma ** 2 - p_ot * (OT_EXTRA_SD ** 2
                                       + (1 - p_ot) * OT_EXTRA_MEAN ** 2),
                  100.0)
    sig_reg = math.sqrt(var_reg)
    mu_reg = mu - p_ot * OT_EXTRA_MEAN
    return ((1 - p_ot) * (1 - NORM.cdf((strike - mu_reg) / sig_reg))
            + p_ot * (1 - NORM.cdf((strike - mu_reg - OT_EXTRA_MEAN)
                                   / math.sqrt(sig_reg ** 2
                                               + OT_EXTRA_SD ** 2))))
def model_p_over(mu, sigma, strike, margin_mu=0.0, league="NBA"):
    """Temperature-shrunk model P(total > strike); same as shadow logger.
    NBA raw prob is the OT mixture; NFL plain Normal."""
    if league == "NBA":
        p_raw = nba_p_over_raw(mu, sigma, strike, margin_mu)
    else:
        p_raw = 1 - NORM.cdf((strike - mu) / sigma)
    p_raw = min(0.999, max(0.001, p_raw))
    return 1 / (1 + math.exp(-math.log(p_raw / (1 - p_raw)) / META["temp_T"]))

def best_kalshi_edge(cfg, mu, kal, margin_mu=0.0, league="NBA"):
    """Best near-line executable strike vs model, net of taker fee.
    Returns dict or None. Selective: within 0.5 sigma of Kalshi implied
    total, spread <= 10c (wide/stale quotes manufacture fake edge)."""
    if not kal or kal.get("total") is None:
        return None
    best = None
    for r in kal["ladder"]:
        if abs(r["strike"] - kal["total"]) > 0.15 * cfg["sigma"]:
            continue
        if r["ask"] - r["bid"] > 0.10 or not (0 < r["bid"] < r["ask"] < 1):
            continue
        mp = model_p_over(mu, cfg["sigma"], r["strike"], margin_mu, league)
        fee = lambda p: 0.07 * p * (1 - p)
        cands = [("over", r["ask"], mp - r["ask"] - fee(r["ask"])),
                 ("under", round(1 - r["bid"], 4),
                  r["bid"] - mp - fee(1 - r["bid"]))]
        for side, price, net in cands:
            if best is None or net > best["net"]:
                best = {"side": side, "strike": r["strike"], "price": price,
                        "model_p": round(mp if side == "over" else 1 - mp, 3),
                        "net": net, "net_pp": round(net * 100, 1),
                        "spread_c": round((r["ask"] - r["bid"]) * 100, 1),
                        "volume": r["volume"]}
    if best:
        best.pop("net")
    return best

# --- Monte Carlo ---
# NBA V2 Dec 27 2026: see nested_mc docstring (correlated latent
# shocks, score-state feedback, OT mixture, 5,000 sims). NFL keeps
# the Dec 25 nested drive simulation. Capped at next 8 games.
# Analytic recalibrated probabilities remain the headline; MC is the
# calibrated distribution view (walk-forward CRPS in totals-study).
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
    """NBA V2 (Dec 27 2026): 5,000 independent simulated games (one
    parameter draw per game; the old 50x20 nesting wasted effective
    sample size). Possession outcomes 0/1/2/3 in 20 blocks of 5 per
    team, outcome probs tilted to each team's PPP. Latent shocks:
    pace sd 2.5 poss, shared efficiency shock sd 0.022 PPP correlated
    -0.45 with pace (fast games shoot worse), team PPP shocks sd
    0.015. Score-state feedback: leading team's PPP falls / trailing
    rises with margin deviation (k=0.27), compressing margin variance
    and inducing positive score correlation -- the mechanism the old
    MC lacked (total sd 17.3 too narrow, margin sd 16.7 too wide).
    Explicit OT mixture on top (p_ot from margin, extra total
    Normal(23.2, 11.1), OT margin noise sd 5.3); totals centred on
    model mu. Moment check (80k sims, even game): total sd 18.3,
    margin sd 13.0, score corr 0.33, skew +0.19 vs targets
    18.2 / 12.8-13.0 / 0.33 / +0.15. exp_home/exp_away are the
    calibrated split (total hl5, margin linear-30), so winners are
    not exchangeable. NFL: previous nested drive simulation."""
    if league == "NBA":
        import numpy as np
        n = 5000
        rng = np.random.default_rng(seed)
        z1 = rng.standard_normal(n); z2 = rng.standard_normal(n)
        pace = 100 + 2.5 * z1
        shared = 0.022 * (-0.45 * z1 + math.sqrt(1 - 0.45 ** 2) * z2)
        ppp_h = (exp_home / 100 + shared
                 + rng.normal(0, 0.015, n)) * (pace / 100)
        ppp_a = (exp_away / 100 + shared
                 + rng.normal(0, 0.015, n)) * (pace / 100)
        sh = np.zeros(n); sa = np.zeros(n)
        base = np.array([.48, .04, .35, .13])
        vals = np.array([0., 1, 2, 3])
        for b in range(20):
            dev = (sh - sa) - (exp_home - exp_away) * (b / 20)
            adj = 0.27 * dev / 100
            for ppp, is_home in ((ppp_h - adj, True), (ppp_a + adj, False)):
                lam = (np.clip(ppp, .7, 1.5) - 1.13) / 1.33
                w = base * np.exp(np.outer(lam, vals))
                cum = np.cumsum(w / w.sum(1, keepdims=True), axis=1)[:, :3]
                pts = (rng.random((n, 5))[:, :, None]
                       > cum[:, None, :]).sum(2).sum(1)
                if is_home:
                    sh += pts
                else:
                    sa += pts
        p_ot = nba_p_ot(exp_home - exp_away)
        ot = rng.random(n) < p_ot
        totals = sh + sa + np.where(ot, rng.normal(OT_EXTRA_MEAN,
                                                   OT_EXTRA_SD, n), 0)
        margins = sh - sa + np.where(ot, rng.normal(0, 5.3, n), 0)
        totals = totals + (exp_home + exp_away - totals.mean())
        totals_l = sorted(totals.tolist()); margins_l = sorted(margins.tolist())
        mean = sum(totals_l) / n
        sd = (sum((t - mean) ** 2 for t in totals_l) / n) ** 0.5
        lo_b, hi_b = totals_l[int(.01 * n)], totals_l[int(.99 * n)]
        width = max(1.0, (hi_b - lo_b) / 15)
        bins = [0] * 15
        for t in totals_l:
            bins[min(14, max(0, int((t - lo_b) / width)))] += 1
        return {"sims": n, "mean": round(mean, 1), "sd": round(sd, 1),
                "margin_sd": round(float(np.std(margins)), 1),
                "p_ot": round(p_ot, 3),
                "p10": round(totals_l[int(.10 * n)], 1),
                "p50": round(totals_l[n // 2], 1),
                "p90": round(totals_l[int(.90 * n)], 1),
                "p_home_win_mc": round(float(np.mean(margins > 0)
                                             + 0.5 * np.mean(margins == 0)), 3),
                "p_over_market_mc": (round(float(np.mean(totals
                                                         > market_total)), 3)
                                     if market_total else None),
                "hist": {"lo": round(lo_b, 1), "width": round(width, 2),
                         "bins": bins}}
    rng = _random.Random(seed)
    totals, margins = [], []
    for _b in range(50):  # outer: parameter uncertainty (NFL)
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
    _shift = (exp_home + exp_away) - sum(totals)/len(totals)
    totals = [t + _shift for t in totals]
    totals.sort(); margins.sort()
    n = len(totals)
    mean = sum(totals)/n
    sd = (sum((t-mean)**2 for t in totals)/n) ** 0.5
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
    kal = kalshi_markets(cfg)
    # last-good Kalshi totals by ESPN id (429 resilience; labelled stale,
    # never edge-flagged)
    prev = {}
    try:
        _pp = os.path.join(ROOT, "monitors", "data", f"{league.lower()}.json")
        for _g in json.load(open(_pp)).get("games", []):
            if _g.get("kalshi_total") is not None:
                prev[str(_g["id"])] = _g
    except Exception:
        pass
    games = []
    # Kelly scope Dec 25 2026: today + tomorrow only (America/Los_Angeles
    # calendar days), not the whole week. Intensive nested Monte Carlo
    # (below) is capped at the next 8 games chronologically; any further
    # games in the window stay analytic.
    from zoneinfo import ZoneInfo
    pt = ZoneInfo("America/Los_Angeles")
    today_pt = now.astimezone(pt).date()
    # NFL: full upcoming slate (next 8 days, Kelly Dec 28: all NFL games);
    # NBA: today + tomorrow (all of tomorrow's games).
    ndays = 8 if league == "NFL" else 1
    window = {today_pt + timedelta(days=i) for i in range(ndays + 1)}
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
        margin_raw = exp_home - exp_away
        adj_total = 0.0
        adj_margin = 0.0
        if league == "NBA":
            # V1: total from hl5 decay rates, margin from linear-30
            # rates above (walk-forward: hl5 helps total, hurts margin)
            eh5 = (shr(cfg, rate(cfg, hist, home, 0, "hl5"))
                   + shr(cfg, rate(cfg, hist, away, 1, "hl5"))) / 2
            ea5 = (shr(cfg, rate(cfg, hist, away, 0, "hl5"))
                   + shr(cfg, rate(cfg, hist, home, 1, "hl5"))) / 2
            mu_raw = eh5 + ea5
        notes = []
        if league == "NBA":
            def b2b(t):
                return 1.0 if t in last and (start - last[t]).days <= 1 else 0.0
            def rest(t):
                return min(4, (start - last[t]).days) if t in last else 3
            c = META["nba_rest_coef"]
            adj = c[0] * b2b(home) + c[1] * b2b(away) + c[2] * (rest(home) - rest(away))
            adj_total += adj  # rest coef is a total effect, face value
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
            adj_total += -0.4 * (inj_adj[home] + inj_adj[away])
            adj_margin += -(inj_adj[home] - inj_adj[away])
        else:
            exp_home -= inj_adj[home]; exp_away -= inj_adj[away]
        # recalibrate raw base, keep adjustments at face value.
        # NBA: total and margin recalibrated separately, team
        # expectations derived from the calibrated (mu, margin) split.
        a_r, b_r = META["recal"][league]
        if league == "NBA":
            mu = a_r + b_r * mu_raw + adj_total
            am, bm = META["nba_margin_recal"]
            margin = am + bm * margin_raw + adj_margin
            exp_home = (mu + margin) / 2
            exp_away = (mu - margin) / 2
        else:
            shift = (a_r + b_r * mu_raw) - mu_raw
            exp_home += shift / 2; exp_away += shift / 2
            mu = exp_home + exp_away
            margin = exp_home - exp_away
        p_home = NORM.cdf(margin / cfg["margin_sigma"])
        k = kal.get(away + home) or kal.get(home + away)
        kal_total = k["total"] if k else None
        kal_p_home = (k.get("p_win") or {}).get(home) if k else None
        kal_stale = False
        if start <= now:
            kal_total = None  # in-play ladder is not a pregame total
            kal_p_home = None
        elif kal_total is None and str(e["id"]) in prev:
            kal_total = prev[str(e["id"])]["kalshi_total"]
            kal_p_home = prev[str(e["id"])].get("kalshi_p_home_win")
            kal_stale = True
        best = (best_kalshi_edge(cfg, mu, k, margin, league)
                if (k and start > now) else None)
        edge = None
        if (best and not kal_stale and kal_total is not None
                and abs(mu - kal_total) >= cfg["edge_pts"]
                and best["net_pp"] >= 4.0):
            edge = {"side": best["side"], "strike": best["strike"],
                    "price": best["price"], "model_p": best["model_p"],
                    "diff_pp": best["net_pp"],
                    "pts": round(mu - kal_total, 1)}
        games.append({
            "id": e["id"], "start": e["date"], "name": e["name"],
            "home": {**e["home"], "exp_pts": round(exp_home, 1),
                     "inj_adj": inj_adj[home],
                     "injuries": inj.get(home, [])[:8]},
            "away": {**e["away"], "exp_pts": round(exp_away, 1),
                     "inj_adj": inj_adj[away],
                     "injuries": inj.get(away, [])[:8]},
            "model_total": round(mu, 1), "sigma": round(cfg["sigma"], 1),
            "model_margin": round(margin, 1),
            "p_ot": round(nba_p_ot(margin), 3) if league == "NBA" else None,
            "model_version": "nba-mc-v2" if league == "NBA" else "nfl-v1",
            "p_home_win": round(p_home, 3),
            "market_total": kal_total, "kalshi_total": kal_total,
            "market_source": "Kalshi", "kalshi_stale": kal_stale,
            "kalshi_p_home_win": kal_p_home, "kalshi_best": best,
            "wx": wx_note, "notes": notes, "edge": edge})
    for g in games[:8]:  # intensive MC cap: next 8 chronological
        ref = g["kalshi_total"]
        g["mc"] = nested_mc(league, g["home"]["exp_pts"], g["away"]["exp_pts"], ref)
    data = {"league": league, "generated": now.isoformat(), "games": games,
            "model": {"sigma": cfg["sigma"], "margin_sigma": cfg["margin_sigma"],
                      "hca": cfg["hca"], "edge_pts": cfg["edge_pts"],
                      "version": "nba-mc-v2" if league == "NBA" else "nfl-v1",
                      "note": ("hl5 total, linear-30 margin, separate "
                               "recalibration, OT mixture, correlated-shock "
                               "MC 5000 sims; walk-forward 2018-23 in "
                               "totals-study REPORT_NBA_MC_V2.md")
                      if league == "NBA" else ""}}
    path = os.path.join(ROOT, "monitors", "data", f"{league.lower()}.json")
    json.dump(data, open(path, "w"), indent=1)
    print(f"{league}: {len(games)} games -> {path}")
    for g in games:
        print(f"  {g['away']['abbr']}@{g['home']['abbr']} {g['start']} "
              f"model {g['model_total']} kalshi {g['kalshi_total']}"
              f"{' (stale)' if g['kalshi_stale'] else ''} "
              f"p_home {g['p_home_win']} kalshi_p_home {g['kalshi_p_home_win']} "
              f"edge {g['edge']} wx {g['wx']}")
    return data

if __name__ == "__main__":
    build(sys.argv[1].upper() if len(sys.argv) > 1 else "NBA")
