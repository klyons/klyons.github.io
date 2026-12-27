#!/usr/bin/env python3
"""Real flight-route arcs for the homepage globe.

Source: OpenFlights (openflights.org) airports.dat + routes.dat, mirrored at
github.com/jpatokal/openflights. Open data under ODbL; attribution on page.
Caveat: OpenFlights route snapshot is dated (~2014, community-maintained) --
routes are real scheduled airport pairs, but not live/current schedules.
No invented routes: every arc is an airport pair present in routes.dat,
ranked by number of distinct airlines serving the pair (both directions).
"""
import csv, io, json, math, urllib.request
from collections import defaultdict
from pathlib import Path

BASE = "https://raw.githubusercontent.com/jpatokal/openflights/master/data/"
OUT = Path(__file__).parent / "monitors/data/flights.json"
TOP_N = 160

def fetch(name):
    req = urllib.request.Request(BASE + name, headers={"User-Agent": "klyons-homepage"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8", "replace")

def main():
    airports = {}
    for row in csv.reader(io.StringIO(fetch("airports.dat"))):
        if len(row) < 8 or row[4] in ("\\N", ""):
            continue
        try:
            airports[row[4]] = {"city": row[2], "country": row[3],
                                "lat": float(row[6]), "lon": float(row[7])}
        except ValueError:
            continue
    pairs = defaultdict(set)  # frozenset-ish sorted tuple -> airlines
    total = 0
    for row in csv.reader(io.StringIO(fetch("routes.dat"))):
        if len(row) < 6:
            continue
        airline, src, dst = row[0], row[2], row[4]
        if src in airports and dst in airports and src != dst:
            pairs[tuple(sorted((src, dst)))].add(airline)
            total += 1
    ranked = sorted(pairs.items(), key=lambda kv: (-len(kv[1]), kv[0]))[:TOP_N]
    routes = []
    for (a, b), airlines in ranked:
        A, B = airports[a], airports[b]
        routes.append({
            "from": a, "to": b,
            "from_city": A["city"], "to_city": B["city"],
            "airlines": len(airlines),
            "lon1": round(A["lon"], 3), "lat1": round(A["lat"], 3),
            "lon2": round(B["lon"], 3), "lat2": round(B["lat"], 3),
            # pulse intensity: log-scaled airline count, 0..1
            "w": round(math.log1p(len(airlines)) / math.log1p(len(ranked[0][1])), 3),
        })
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "source": "OpenFlights airports.dat + routes.dat (ODbL), snapshot ~2014",
        "note": "Real scheduled airport pairs ranked by distinct airlines serving the pair; not live schedules.",
        "route_rows": total, "unique_pairs": len(pairs), "shown": len(routes),
        "routes": routes}, indent=1))
    print(f"airports={len(airports)} route_rows={total} unique_pairs={len(pairs)} shown={len(routes)}")
    for r in routes[:10]:
        print(r["from"], r["to"], r["airlines"], r["from_city"], "->", r["to_city"])

if __name__ == "__main__":
    main()
