#!/usr/bin/env python3
"""Export compact JSON for the native (browser-drawn) charts.

    python3 build_data.py            # everything
    python3 build_data.py --no-fetch # skip the Open-Meteo climate pull, re-export the rest

Outputs to monitors/data/:
  climate.json  daily rainfall (7-day sum, mm) + temperature (7-day mean, F) per crop
                region, this year vs 2021-2025 range/mean, full Jan-Dec; NDVI where available
  energy.json   futures seasonals, forward curves, 3-2-1 crack   (energy-monitor interim)
  chips.json    Singapore / Taiwan / Korea chip export series     (energy-monitor interim)
  ais.json      daily unique vessels per AIS box                  (energy-monitor interim)
  ship_analysis.json  per-strait presence, cargo guess and reading (build_ships.py)
  energy_ships.json  vessels identifiable as energy carriers (name or energy-hub presence)
"""
import csv, json, sys, time
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd
import requests

import build_ships

HERE = Path(__file__).parent
OUT = HERE / "monitors" / "data"
EM = Path.home() / "workspace/energy-monitor/output/interim"
CM = Path.home() / "workspace/corn-monitor/output"
YEAR = date.today().year
HIST = range(YEAR - 5, YEAR)

# key, display name, lon, lat, radius_km (drives the region-map circle + climate sampling)
REGIONS = [
    ("us_corn_belt", "US Corn Belt", -92.5, 41.8, 550),
    ("brazil_mato_grosso", "Brazil — Mato Grosso", -55.5, -13.0, 550),
    ("argentina_pampas", "Argentina Pampas", -61.5, -34.0, 420),
    ("us_plains_wheat", "US Plains wheat", -99.0, 38.0, 420),
    ("canada_prairies", "Canada Prairies", -106.0, 51.5, 480),
    ("ukraine_central", "Ukraine", 32.0, 49.3, 350),
    ("russia_wheat", "Russia — South / Volga", 42.0, 48.5, 600),
    ("china_northeast", "China Northeast", 126.0, 45.5, 550),
    ("india_punjab", "India — Punjab / Haryana", 76.0, 30.2, 230),
    ("australia_wa", "Australia — Western Australia", 117.5, -31.5, 330),
    ("france_north", "France", 2.5, 48.5, 250),
    ("romania_south", "Romania", 25.0, 44.4, 200),
    ("hungary_plain", "Hungary", 19.8, 47.0, 140),
    ("italy_povalley", "Italy — Po Valley", 10.5, 45.2, 130),
]


def sample_points(lon, lat, rkm):
    """Centre + four points at half radius: a region average, not one grid cell."""
    dlat = rkm * 0.5 / 111.0
    dlon = dlat / max(0.2, np.cos(np.radians(lat)))
    return [(lat, lon), (lat + dlat, lon), (lat - dlat, lon), (lat, lon + dlon), (lat, lon - dlon)]


CACHE = HERE / "climate_cache"  # raw regional daily means; history never refetched


def fetch_region(lon, lat, rkm, start=None):
    pts = sample_points(lon, lat, rkm)
    params = {
        "latitude": ",".join(f"{p[0]:.3f}" for p in pts),
        "longitude": ",".join(f"{p[1]:.3f}" for p in pts),
        "start_date": start or f"{HIST[0]}-01-01", "end_date": date.today().isoformat(),
        "daily": "precipitation_sum,temperature_2m_mean,temperature_2m_max",
        "temperature_unit": "fahrenheit", "timezone": "UTC",
    }
    for attempt in range(4):
        r = requests.get("https://archive-api.open-meteo.com/v1/archive", params=params, timeout=120)
        if r.status_code == 429:
            time.sleep(20 * (attempt + 1)); continue
        r.raise_for_status(); break
    data = r.json()
    data = data if isinstance(data, list) else [data]
    frames = []
    for d in data:
        df = pd.DataFrame(d["daily"]).set_index("time")
        frames.append(df.astype(float))
    avg = pd.concat(frames).groupby(level=0).mean()  # NaN-aware mean across sample points
    avg.index = pd.to_datetime(avg.index)
    return avg


def region_series(key, lon, lat, rkm):
    """Cached history + only the recent tail refetched (10-day overlap for archive
    revisions). First run seeds the cache with the full pull; daily runs then cost
    ~14 small calls instead of 14 x 5 points x 6 years, which blew the free quota."""
    CACHE.mkdir(exist_ok=True)
    f = CACHE / f"{key}.csv"
    if f.exists():
        old = pd.read_csv(f, index_col=0, parse_dates=True)
        start = (old.index.max() - pd.Timedelta(days=10)).date().isoformat()
        new = fetch_region(lon, lat, rkm, start=start)
        df = pd.concat([old, new])
        df = df[~df.index.duplicated(keep="last")].sort_index()
    else:
        df = fetch_region(lon, lat, rkm)
    df.to_csv(f)
    return df


def by_doy(series):
    """Series on a continuous daily index -> {year: 365-array}; Feb 29 dropped."""
    s = series[~((series.index.month == 2) & (series.index.day == 29))]
    out = {}
    for y, g in s.groupby(s.index.year):
        arr = np.full(365, np.nan)
        start = pd.Timestamp(y, 1, 1)
        idx = (g.index - start).days.values
        idx = np.where((g.index.month > 2) & (pd.Timestamp(y, 12, 31).dayofyear == 366), idx - 1, idx)
        ok = (idx >= 0) & (idx < 365)
        arr[idx[ok]] = g.values[ok]
        out[y] = arr
    return out


def r1(a):
    return [None if (v is None or np.isnan(v)) else round(float(v), 1) for v in a]


def band(years):
    cur = years.get(YEAR, np.full(365, np.nan))
    hist = np.array([years[y] for y in HIST if y in years])
    with np.errstate(all="ignore"):
        return {"cur": r1(cur), "min": r1(np.nanmin(hist, 0)), "max": r1(np.nanmax(hist, 0)),
                "mean": r1(np.nanmean(hist, 0))}, cur, hist


def ndvi_table():
    f = CM / "modis_ndvi.csv"
    if not f.exists():
        return {}
    rows = list(csv.DictReader(open(f)))
    # Southern-hemisphere regions grow Oct-Mar: group Oct-Dec with the
    # following Jan-Mar as one season year, ordered Oct..Mar on the chart.
    southern = {"brazil_mato_grosso", "argentina_pampas", "australia_wa"}
    out = {}
    for r in rows:
        if not r["ndvi"]:
            continue
        y, m = int(r["month"][:4]), int(r["month"][5:])
        if r["region"] in southern and m >= 10:
            y += 1
        out.setdefault(r["region"], {}).setdefault(m, {})[y] = float(r["ndvi"])
    res = {}
    for reg, months in out.items():
        ms = sorted(months, key=lambda m: (m - 10) % 12) if reg in southern else sorted(months)
        cur = [months[m].get(YEAR) for m in ms]
        hist = [[months[m][y] for y in HIST if y in months[m]] for m in ms]
        res[reg] = {"months": ms, "cur": [None if v is None else round(v, 3) for v in cur],
                    "min": [round(min(h), 3) for h in hist], "max": [round(max(h), 3) for h in hist],
                    "mean": [round(sum(h) / len(h), 3) for h in hist]}
    return res


def build_climate():
    ndvi = ndvi_table()
    regions = []
    for key, name, lon, lat, rkm in REGIONS:
        print("fetching", key, flush=True)
        df = region_series(key, lon, lat, rkm)
        rain7 = df["precipitation_sum"].rolling(7, min_periods=7).sum()
        temp7 = df["temperature_2m_mean"].rolling(7, min_periods=7).mean()
        rain, rc, rh = band(by_doy(rain7))
        temp, tc, th = band(by_doy(temp7))
        # headline stats for hover: YTD rainfall vs same-window history, last-30-day temp anomaly
        daily = by_doy(df["precipitation_sum"])
        cur_daily = daily.get(YEAR, np.full(365, np.nan))
        seen = np.where(~np.isnan(cur_daily))[0]
        last = int(seen.max()) if len(seen) else -1  # early Jan: archive may lag into new year
        ytd = float(np.nansum(cur_daily[: last + 1]))
        ytd_hist = float(np.mean([np.nansum(daily[y][: last + 1]) for y in HIST]))
        tmax = by_doy(df["temperature_2m_max"])
        hot = int(np.nansum(tmax.get(YEAR, np.full(365, np.nan)) >= 95))
        hot_hist = float(np.mean([np.nansum(tmax[y] >= 95) for y in HIST]))
        t30 = float(np.nanmean(temp7.values[-30:]))
        t30h = float(np.nanmean([np.nanmean(by_doy(df["temperature_2m_mean"])[y][max(0, last - 29): last + 1]) for y in HIST]))
        regions.append({
            "key": key, "name": name, "lon": lon, "lat": lat, "radius_km": rkm,
            "last_day": last, "last_date": str(df.index[df["precipitation_sum"].notna()][-1].date()),
            "rain": rain, "temp": temp, "ndvi": ndvi.get(key),
            "stats": {"ytd_rain_mm": round(ytd), "ytd_rain_hist_mm": round(ytd_hist),
                      "days_95f": hot, "days_95f_hist": round(hot_hist, 1),
                      "t30_f": round(t30, 1), "t30_hist_f": round(t30h, 1)},
        })
        time.sleep(1.5)
    return {"as_of": date.today().isoformat(), "year": YEAR, "hist": [HIST[0], HIST[-1]],
            "source": "Open-Meteo ERA5 archive (5-point regional mean); NDVI: MODIS MOD13Q1 via ORNL DAAC",
            "regions": regions}


def build_energy():
    fut = json.load(open(EM / "energy_futures.json"))
    st = json.load(open(EM / "structure.json"))
    seas = []
    for k, v in fut.items():
        seas.append({"key": k, "label": v["label"], "symbol": v["symbol"], "current": v["current"],
                     "vs_norm_pp": v.get("vs_seasonal_norm_pp"),
                     "band": [[s["date"][5:], round(s["min"], 1), round(s["max"], 1), round(s["mean"], 1)] for s in v["seasonal"] if s and s.get("date") and s.get("min") is not None],
                     "cur": [[s["date"], round(s["idx"], 1)] for s in v.get("cur") or v.get(f"y{YEAR}") or [] if s and s.get("idx") is not None]})
    return {"seasonals": seas, "curves": st["curves"], "crack_321": st["crack_321"],
            "source": "Yahoo Finance front-month futures; seasonal band = prior years indexed to 100 on first trading day"}


ENERGY_HUBS = {"fujairah": "Fujairah anchorage (oil storage / bunkering hub)",
               "hormuz_narrows": "Strait of Hormuz narrows",
               "houston_channel": "Houston Ship Channel (refinery / export row)"}
NAME_RULES = [(r"\bLNG\b|METHANE|FUELNG", "LNG carrier"), (r"\bLPG\b|\bGAS\b", "LPG / gas carrier")]


def build_energy_ships():
    """Vessels we can call energy carriers with a stated basis: the name (LNG/LPG/gas
    carriers) or presence at an energy-only AIS box. AIS here carries no ship-type field."""
    import re
    seen, hubs = {}, {}
    for line in open(EM / "ais_snapshots.jsonl"):
        snap = json.loads(line)
        for v in snap["vessels"]:
            hubs.setdefault(v["mmsi"], set()).add(snap["hub"])
            if v["mmsi"] not in seen or v["ts"] >= seen[v["mmsi"]]["ts"]:
                seen[v["mmsi"]] = {**v, "hub": snap["hub"]}
    from datetime import datetime, timezone
    now, out = datetime.now(timezone.utc), []
    for m, v in seen.items():
        name = v.get("name") or ""
        kind = next((k for rx, k in NAME_RULES if re.search(rx, name, re.I)), None)
        basis = "vessel name" if kind else None
        eh = sorted(h for h in hubs[m] if h in ENERGY_HUBS)
        if not kind and eh:
            kind, basis = "Energy-route vessel (type unconfirmed)", "seen at " + ", ".join(ENERGY_HUBS[h] for h in eh)
        age = (now - datetime.fromisoformat(v["ts"].replace("Z", "+00:00"))).days
        if kind and age <= (30 if basis == "vessel name" else 14):
            out.append({**v, "kind": kind, "basis": basis, "hubs": sorted(hubs[m])})
    out.sort(key=lambda v: v["ts"], reverse=True)
    return {"vessels": out, "note": "Classification from name or energy-hub presence; AIS feed has no ship-type field"}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    def w(n, o):
        (OUT / n).write_text(json.dumps(o, separators=(",", ":")))
        print("wrote", n, (OUT / n).stat().st_size, "bytes")
    if "--no-fetch" not in sys.argv:
        try:
            w("climate.json", build_climate())
        except Exception as e:  # quota/outage: keep yesterday's climate, refresh the rest
            print("climate fetch failed, keeping existing climate.json:", e)
    w("energy.json", build_energy())
    w("chips.json", json.load(open(EM / "chip_trade.json")))
    w("ais.json", {"daily": json.load(open(EM / "ais_daily.json")),
                   "note": "VesselAPI free tier, terrestrial AIS; full check every other day, Hormuz daily; full pagination at 50 vessels/page (fixed 2026-12-27; earlier counts capped at 20, then 50)"})
    w("energy_ships.json", build_energy_ships())
    build_ships.main()


if __name__ == "__main__":
    main()
