#!/usr/bin/env python3
"""Build the detail-map geography in maps/ from public-domain Natural Earth data.

  maps/detail.json  cities, state/province lines, rivers, lakes (1:50m, world)
  maps/close.json   1:10m country polygons, only those near the tight views

Views come from maps/views.json. Re-run after adding or moving a view.
"""
import json
import math
import urllib.request
from pathlib import Path

OUT = Path(__file__).parent / "maps"
NE = "https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/geojson/"
ATLAS = "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-10m.json"
CLOSE_DEG = 4  # views tighter than this half-height use the 1:10m coastline (same constant in maps.js)


def get(url):
    with urllib.request.urlopen(url, timeout=120) as r:
        return json.load(r)


def windows():
    """lon/lat boxes around every tight view, padded past the 560:260 frame."""
    v = json.loads((OUT / "views.json").read_text())
    views = v["energy"] + v["chips"] + list(v["ships"].values()) + v["weather"]
    boxes = []
    for w in views:
        if w["radius"] < CLOSE_DEG:
            (lon, lat), r = w["center"], w["radius"]
            dx = r * 2.6 / math.cos(math.radians(lat))
            boxes.append((lon - dx, lat - r * 1.3, lon + dx, lat + r * 1.3))
    return boxes


def hits(pts, boxes):
    x0, x1 = min(p[0] for p in pts), max(p[0] for p in pts)
    y0, y1 = min(p[1] for p in pts), max(p[1] for p in pts)
    return any(x0 <= b[2] and x1 >= b[0] and y0 <= b[3] and y1 >= b[1] for b in boxes)


def rounded(line, dp=2):
    out = []
    for p in line:
        q = [round(p[0], dp), round(p[1], dp)]
        if not out or q != out[-1]:
            out.append(q)
    return out


def lines(fc):
    out = []
    for f in fc["features"]:
        g = f["geometry"]
        if g:
            out += [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
    return [l for l in map(rounded, out) if len(l) > 1]


def polys(fc, dp=2):
    out = []
    for f in fc["features"]:
        g = f["geometry"]
        if g:
            out += [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    return [p for p in ([r for r in (rounded(r, dp) for r in poly) if len(r) > 3] for poly in out) if p]


def build_detail(boxes):
    cities = []
    for f in get(NE + "ne_10m_populated_places_simple.geojson")["features"]:
        p, (lon, lat) = f["properties"], f["geometry"]["coordinates"]
        if p["scalerank"] <= 7 or hits([(lon, lat)], boxes):
            cities.append([p["name"], round(lon, 3), round(lat, 3), max(p["pop_max"] or 0, 0) // 1000,
                           int(p["featurecla"] == "Admin-0 capital"), p["adm0name"]])
    cities.sort(key=lambda c: -(c[3] + 3000 * c[4]))  # label priority: size, capitals favoured
    lakes = polys(get(NE + "ne_50m_lakes.geojson"))
    lakes += [p for p in polys(get(NE + "ne_10m_lakes.geojson"), 3) if hits(p[0], boxes)]
    return {"cities": cities,
            "states": lines(get(NE + "ne_50m_admin_1_states_provinces_lines.geojson")),
            "rivers": lines(get(NE + "ne_50m_rivers_lake_centerlines.geojson")),
            "lakes": lakes}


def build_close(boxes):
    t = get(ATLAS)
    (kx, ky), (tx, ty) = t["transform"]["scale"], t["transform"]["translate"]
    decoded = []
    for arc in t["arcs"]:
        x = y = 0
        pts = []
        for dx, dy in arc:
            x += dx
            y += dy
            pts.append((x * kx + tx, y * ky + ty))
        decoded.append(pts)
    remap, arcs, geoms = {}, [], []

    def keep(i):
        j = i if i >= 0 else ~i
        if j not in remap:
            remap[j] = len(arcs)
            arcs.append(t["arcs"][j])
        return remap[j] if i >= 0 else ~remap[j]

    for g in t["objects"]["countries"]["geometries"]:
        ps = [g["arcs"]] if g["type"] == "Polygon" else g.get("arcs", [])
        near = [p for p in ps if hits([q for i in p[0] for q in decoded[i if i >= 0 else ~i]], boxes)]
        if near:
            geoms.append({"type": "MultiPolygon", "id": g.get("id"), "properties": g["properties"],
                          "arcs": [[[keep(i) for i in ring] for ring in p] for p in near]})
    return {"type": "Topology", "transform": t["transform"], "arcs": arcs,
            "objects": {"countries": {"type": "GeometryCollection", "geometries": geoms}}}


if __name__ == "__main__":
    b = windows()
    for name, data in (("detail.json", build_detail(b)), ("close.json", build_close(b))):
        path = OUT / name
        path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False))
        print("wrote", path, path.stat().st_size, "bytes")
