#!/bin/bash
# Player-props board refresh (Kelly Dec 29): props list game-day
# morning with wide spreads/vol 0 and tighten toward tip, so refresh
# late morning + mid-afternoon PT, then rebuild /edges/ and push if
# changed. Same flock as edges_live.sh (no concurrent edges.json
# writes). Kalshi 429 in either step = hard stop, last-good kept,
# no retry. Paper/shadow only, no orders.
set -u
cd ~/workspace/homepage || exit 1
LOG=~/workspace/goals/invest-more-intentionally/hidden_files/edges-props.log
mkdir -p "$(dirname "$LOG")"
exec 9>.edges_live.lock
flock -n 9 || { echo "$(date -Is) skip: edges job already running" >>"$LOG"; exit 0; }
out=$(python3 ~/workspace/totals-study/nba-props/model.py 2>&1); rc=$?
echo "$(date -Is) nba-props rc=$rc $out" >>"$LOG"
# NFL props (Kelly Dec 29: rushing/receptions/receiving yards, alert on
# edge): refresh model-vs-Kalshi board for all listed games. Failure
# keeps last board; still rebuild edges with whatever is current.
out=$(~/workspace/corn-monitor/.venv/bin/python ~/workspace/totals-study/props/props_model.py --refresh-current 2>&1); rc=$?
echo "$(date -Is) nfl-props rc=$rc $out" >>"$LOG"
# CFB (Kelly Dec 30): EPA/pace games + Kalshi winner/total/team
# rushing/receiving ladders. Failure keeps last cfb.json.
out=$(python3 build_cfb.py 2>&1); rc=$?
echo "$(date -Is) cfb rc=$rc $out" >>"$LOG"
before=$(md5sum monitors/data/edges.json 2>/dev/null | cut -d' ' -f1)
out=$(python3 build_edges.py 2>&1); rc=$?
echo "$(date -Is) edges rc=$rc $out" >>"$LOG"
[ $rc -ne 0 ] && exit 0
after=$(md5sum monitors/data/edges.json | cut -d' ' -f1)
# Edge alert: eligible NFL player props (3-8pp net, spread/vol/conf
# filters passed) printed for the cron worker to report to Kelly.
python3 - <<'PYEOF' | tee -a "$LOG"
import json, os, re
d=json.load(open("monitors/data/edges.json"))
seen_f=os.path.expanduser("~/workspace/goals/invest-more-intentionally/hidden_files/nfl-edge-alerts-seen.json")
seen=set(json.load(open(seen_f))) if os.path.exists(seen_f) else set()
# One paper trade per player (Kelly Dec 30): alert key is game date +
# game + player, not side/threshold/stat — JSN 120+ then 110+ is the
# same trade, not a new alert. Migrate old label keys so the switch
# does not re-alert the current board. Seen accumulates (dated keys),
# so a player dropping out and reappearing is not re-alerted either.
def player(o):
    if o.get("player"): return o["player"]
    m=re.match(r"(.+?) \d+\+", o["label"])
    return m.group(1) if m else o["label"]
migrated=set()
for k in seen:
    parts=k.split("|")
    if len(parts)==3:  # old game|side|label
        m=re.match(r"(.+?) \d+\+", parts[2])
        migrated.add(f"{parts[0]}|{m.group(1) if m else parts[2]}")
    else:
        migrated.add(k)
seen=migrated
cur=set()
for o in sorted(d.get("props_focus",[]),
                key=lambda o: -o.get("log_growth_bp",0)):
    if o.get("league")=="NFL" and o.get("eligible"):
        key=f"{o.get('start','')[:10]}|{o['game']}|{player(o)}"
        if key in cur: continue  # belt+braces: builder already dedups
        cur.add(key)
        if key in seen or f"{o['game']}|{player(o)}" in seen: continue
        print(f"EDGE ALERT NFL {o['game']} — {o['side']} {o['label']} "
              f"model {o['model_c']}c vs Kalshi {o['kalshi_c']}c "
              f"net +{o['net_pp']}pp vol {o['volume']}")
json.dump(sorted(seen|cur), open(seen_f,"w"))
PYEOF
[ "$before" = "$after" ] && exit 0
if ~/workspace/custom-connectors/custom.legacy-github/bin/gh-push-tree \
     klyons/klyons.github.io "Edges player-props refresh" \
     monitors/data/edges.json=monitors/data/edges.json >>"$LOG" 2>&1; then
  echo "$(date -Is) pushed" >>"$LOG"
else
  echo "$(date -Is) PUSH FAILED (files ready locally)" >>"$LOG"
fi
