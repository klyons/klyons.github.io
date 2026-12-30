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
echo "$(date -Is) props rc=$rc $out" >>"$LOG"
[ $rc -ne 0 ] && exit 0   # 429/error: last board kept, honest timestamp
before=$(md5sum monitors/data/edges.json 2>/dev/null | cut -d' ' -f1)
out=$(python3 build_edges.py 2>&1); rc=$?
echo "$(date -Is) edges rc=$rc $out" >>"$LOG"
[ $rc -ne 0 ] && exit 0
after=$(md5sum monitors/data/edges.json | cut -d' ' -f1)
[ "$before" = "$after" ] && exit 0
if ~/workspace/custom-connectors/custom.legacy-github/bin/gh-push-tree \
     klyons/klyons.github.io "Edges player-props refresh" \
     monitors/data/edges.json=monitors/data/edges.json >>"$LOG" 2>&1; then
  echo "$(date -Is) pushed" >>"$LOG"
else
  echo "$(date -Is) PUSH FAILED (files ready locally)" >>"$LOG"
fi
