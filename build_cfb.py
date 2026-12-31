#!/usr/bin/env python3
"""College football games for the edges board (Kelly Dec 30: CFB edge —
winners, point totals, rushing, receptions/receiving if Kalshi lists
them; Kalshi lists team rushing/receiving ladders, no player props).

Model: opponent-adjusted EPA/play + pace from 2026 cfbfastR PBP
(monitors/data/cfb_ratings.json, built by totals-study/cfb_ratings.py).
Expected plays = mean(own pace, opp pace allowed) — college pace is
standard here (Auburn lesson Dec 30: pace predicted play count; the
miss was efficiency/opt-outs). Expected points = 25.6 + 0.85 * plays
* matchup EPA (in-sample coef 1.20 shrunk for bowl/OOS). Team rush /
receiving mu = mean(own for, opp allowed) scaled by projected pace.
Bowl opt-outs/injuries are NOT in the ratings, so every CFB game
carries med confidence with that reason: shrink toward Kalshi widens
and stakes scale down in build_edges. Shadow only.
Writes monitors/data/cfb.json in the nba.json/nfl.json game shape."""
import json, math, os, sys
from datetime import datetime, timedelta, timezone
from statistics import NormalDist
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_sports import get

ROOT = os.path.dirname(os.path.abspath(__file__))
NORM = NormalDist()
BASE_PTS, EPA_COEF, MARGIN_SIGMA = 25.6, 0.85, 16.0

def main():
    ratings = json.load(open(os.path.join(
        ROOT, "monitors/data/cfb_ratings.json")))["teams"]
    today = datetime.now(timezone.utc).date()
    games, seen = [], set()
    for off in range(0, 5):
        day = today + timedelta(days=off)
        try:
            d = get("https://site.api.espn.com/apis/site/v2/sports/football/"
                    f"college-football/scoreboard?dates={day:%Y%m%d}&limit=100")
        except Exception as e:
            print(f"cfb espn {day} {e}", file=sys.stderr); continue
        for e in d.get("events", []):
            if e["id"] in seen: continue
            seen.add(e["id"])
            c = e["competitions"][0]
            sides = {}
            for t in c["competitors"]:
                sides[t["homeAway"]] = dict(
                    abbr=t["team"]["abbreviation"],
                    name=t["team"]["displayName"], injuries=[])
            home, away = sides.get("home"), sides.get("away")
            if not home or not away: continue
            rh, ra = ratings.get(home["abbr"]), ratings.get(away["abbr"])
            if not rh or not ra: continue  # unrated (FCS etc.): no model
            def proj(r, opp):
                plays = 0.5 * (r["pace"] + opp["pace_allowed"])
                matchup = r["epa_off"] - opp["epa_def"]
                pts = BASE_PTS + EPA_COEF * plays * matchup
                pace_scale = plays / r["pace"] if r["pace"] else 1.0
                return dict(plays=round(plays, 1), pts=round(pts, 1),
                            rush_mu=round(0.5 * (r["rush_for"] +
                                                 opp["rush_allow"]) * pace_scale, 1),
                            rec_mu=round(0.5 * (r["rec_for"] +
                                                opp["rec_allow"]) * pace_scale, 1))
            ph, pa = proj(rh, ra), proj(ra, rh)
            margin = ph["pts"] - pa["pts"]  # neutral-site bowls: no HCA
            games.append(dict(
                id=e["id"], name=f"{away['name']} at {home['name']}",
                start=e["date"], home=home, away=away,
                model_total=round(ph["pts"] + pa["pts"], 1),
                model_margin=round(margin, 1),
                p_home_win=round(NORM.cdf(margin / MARGIN_SIGMA), 3),
                kalshi_total=None, kalshi_p_home_win=None,
                team_mu={home["abbr"]: ph, away["abbr"]: pa},
                conf_override=dict(conf=0.6, conf_level="med",
                    conf_reasons=["bowl opt-outs/injuries not in ratings "
                                  "— rosters are the model"])))
    games.sort(key=lambda g: g["start"])
    json.dump(dict(generated=datetime.now(timezone.utc).isoformat(),
                   league="CFB", games=games),
              open(os.path.join(ROOT, "monitors/data/cfb.json"), "w"), indent=1)
    print(f"cfb: {len(games)} rated games")
    for g in games:
        print(f"  {g['start']} {g['name']} total {g['model_total']} "
              f"margin {g['model_margin']} p_home {g['p_home_win']} "
              f"rush {g['team_mu'][g['away']['abbr']]['rush_mu']}/"
              f"{g['team_mu'][g['home']['abbr']]['rush_mu']}")

if __name__ == "__main__":
    main()
