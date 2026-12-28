#!/usr/bin/env python3
"""Monthly chip SALES by region (WSTS Historical Billings, free XLSX).

WSTS reports semiconductor sales by region of delivery (Americas, Europe,
Japan, Asia Pacific) -- sales, not production/fab location. Monthly actuals
(not 3MMA), values in the file are 1000 US$. On any fetch/parse failure the
last-good JSON is kept untouched.
"""
import io, json, os, re, sys, urllib.request, datetime

BASE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(BASE, "monitors/data/chips_monthly.json")
PAGE = "https://www.wsts.org/67/Historical-Billings-Report"
REGIONS = [("Americas", "#7fe0d4"), ("Europe", "#a9b8ff"),
           ("Japan", "#9fb0ff"), ("Asia Pacific", "#4aa8ff")]

def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    return urllib.request.urlopen(req, timeout=60).read()

def main():
    html = fetch(PAGE).decode("utf-8", "ignore")
    m = re.search(r'href="(https://www\.wsts\.org/[^"]*Historical-Billings-Report[^"]*\.xlsx)"', html)
    if not m:
        raise RuntimeError("WSTS XLSX link not found")
    import openpyxl
    wb = openpyxl.load_workbook(io.BytesIO(fetch(m.group(1))), data_only=True)
    ws = wb["Monthly Data"]
    series = {name: {} for name, _ in REGIONS}
    year = None
    for row in ws.iter_rows(values_only=True):
        if isinstance(row[0], (int, float)) and 1986 <= row[0] <= 2100:
            year = int(row[0]); continue
        if year and row[0] in series:
            for month in range(1, 13):
                v = row[month]
                if isinstance(v, (int, float)) and v > 0:
                    series[row[0]][f"{year}-{month:02d}"] = round(v / 1e6, 2)  # $B
    months = sorted(set.intersection(*[set(s) for s in series.values()]))
    if len(months) < 12:
        raise RuntimeError(f"too few complete months: {len(months)}")
    keep = months[-24:]
    out = {
        "source": "WSTS Historical Billings Report (monthly actuals, sales by region of delivery, not production)",
        "source_url": PAGE,
        "unit": "$B/mo sales",
        "generated": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "latest_month": keep[-1],
        "regions": [{"name": n, "color": c} for n, c in REGIONS],
        "months": keep,
        "values": {n: [series[n][mo] for mo in keep] for n, _ in REGIONS},
        "world_latest_b": round(sum(series[n][keep[-1]] for n, _ in REGIONS), 1),
    }
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1)
    print(f"chips_monthly: {keep[0]}..{keep[-1]} world latest ${out['world_latest_b']}B/mo")

if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"build_chips_monthly failed, keeping last-good: {e}", file=sys.stderr)
        sys.exit(0 if os.path.exists(OUT) else 1)
