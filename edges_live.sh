#!/bin/bash
# Edges live update (Kelly Dec 29): q5m during games only.
# build_edges.py --live exits without any network call when no game is
# in window (tip within 30m / started <5h ago) or in 429 cooldown,
# fetches Kalshi only for window leagues, keeps last-good on 429.
# Pushes edges.json to GitHub Pages only when it changed.
set -u
cd ~/workspace/homepage || exit 1
LOG=~/workspace/goals/invest-more-intentionally/hidden_files/edges-live.log
mkdir -p "$(dirname "$LOG")"
exec 9>.edges_live.lock
flock -n 9 || { echo "$(date -Is) skip: already running" >>"$LOG"; exit 0; }
before=$(md5sum monitors/data/edges.json 2>/dev/null | cut -d' ' -f1)
out=$(python3 build_edges.py --live 2>&1); rc=$?
echo "$(date -Is) rc=$rc $out" >>"$LOG"
[ $rc -ne 0 ] && exit 0   # 429 cooldown set inside; last-good kept
after=$(md5sum monitors/data/edges.json | cut -d' ' -f1)
[ "$before" = "$after" ] && exit 0
if ~/workspace/custom-connectors/custom.legacy-github/bin/gh-push-tree \
     klyons/klyons.github.io "Edges live update" \
     monitors/data/edges.json=monitors/data/edges.json >>"$LOG" 2>&1; then
  echo "$(date -Is) pushed" >>"$LOG"
else
  echo "$(date -Is) PUSH FAILED (files ready locally)" >>"$LOG"
fi
