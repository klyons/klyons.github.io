#!/usr/bin/env python3
"""Inflation & rates for G20: yield curves, CPI, policy rates, drivers.
Free official sources only. Each source is best-effort: failures keep the
previous good value (marked stale) instead of inventing data.
Output: monitors/data/inflation.json
Daily refresh: add `python3 build_inflation.py` after build_events.py.
"""
import csv, io, json, os, re, sys, xml.etree.ElementTree as ET
from datetime import datetime, timezone
import requests

H = {"User-Agent": "Mozilla/5.0 (OurConnectedWorld inflation page)"}
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "monitors/data/inflation.json")
G20 = ["United States","United Kingdom","France","Germany","Italy","European Union",
 "Japan","Canada","Australia","China","India","Brazil","Mexico","South Korea",
 "Indonesia","Turkey","Saudi Arabia","South Africa","Argentina","Russia"]
ISO3 = {"United States":"USA","United Kingdom":"GBR","France":"FRA","Germany":"DEU",
 "Italy":"ITA","European Union":"EUU","Japan":"JPN","Canada":"CAN","Australia":"AUS",
 "China":"CHN","India":"IND","Brazil":"BRA","Mexico":"MEX","South Korea":"KOR",
 "Indonesia":"IDN","Turkey":"TUR","Saudi Arabia":"SAU","South Africa":"ZAF",
 "Argentina":"ARG","Russia":"RUS"}

def get(url, timeout=35, **kw):
    r = requests.get(url, timeout=timeout, headers={**H, **kw.pop("headers", {})}, **kw)
    r.raise_for_status(); return r

def blank(name):
    return {"country": name, "curve": [], "curve_date": None, "curve_source": None,
            "cpi_yoy": None, "cpi_date": None, "cpi_source": None, "cpi_hist": [],
            "core_yoy": None, "policy": None, "policy_date": None, "policy_source": None,
            "real10": None, "breakeven10": None, "ten_y": None, "gaps": []}

C = {n: blank(n) for n in G20}
log = []
def note(src, ok, msg=""):
    log.append(f"{src}: {'ok' if ok else 'FAIL'} {msg}"); print(log[-1], flush=True)

# ---------- US Treasury par curve ----------
try:
    root = ET.fromstring(get("https://home.treasury.gov/sites/default/files/interest-rates/yield.xml").content)
    days = []
    for d in root.iter("G_NEW_DATE"):
        rec = {c.tag: (c.text or "").strip() for c in d.iter() if c.text and c.text.strip()}
        days.append(rec)
    last = days[-1]
    tenors = [("BC_1MONTH",1/12),("BC_3MONTH",.25),("BC_6MONTH",.5),("BC_1YEAR",1),
              ("BC_2YEAR",2),("BC_3YEAR",3),("BC_5YEAR",5),("BC_7YEAR",7),
              ("BC_10YEAR",10),("BC_20YEAR",20),("BC_30YEAR",30)]
    C["United States"]["curve"] = [[t, float(last[k])] for k,t in tenors if k in last]
    C["United States"]["curve_date"] = last.get("BID_CURVE_DATE")
    C["United States"]["curve_source"] = "US Treasury daily par yield curve"
    # 10y history sparkline (this month file) + policy proxy = 3m bill, labelled
    C["United States"]["ten_y_hist"] = [float(d["BC_10YEAR"]) for d in days if "BC_10YEAR" in d]
    note("US Treasury curve", True, C["United States"]["curve_date"])
except Exception as e: note("US Treasury curve", False, str(e)[:100])

# US CPI via BLS public API (best effort; busy-page tolerant)
try:
    try:
        r = get("https://api.bls.gov/publicAPI/v2/timeseries/data/CUUR0000SA0,CUUR0000SA0L1E"
                "?startyear=2023&endyear=2026", timeout=30)
    except Exception:
        import time; time.sleep(20)
        r = get("https://api.bls.gov/publicAPI/v2/timeseries/data/CUUR0000SA0,CUUR0000SA0L1E"
                "?startyear=2023&endyear=2026", timeout=30)
    series = {s["seriesID"]: s["data"] for s in r.json()["Results"]["series"]}
    def yoy(data):
        pts = [(d["year"], d["period"], float(d["value"])) for d in data if d["period"].startswith("M")]
        pts.sort(); (y,p,v), (y0,p0,v0) = pts[-1], pts[-13]
        hist = [round((pts[i][2]/pts[i-12][2]-1)*100,2) for i in range(12,len(pts))]
        return round((v/v0-1)*100,2), f"{y}-{p[1:]}", hist
    c = C["United States"]
    c["cpi_yoy"], c["cpi_date"], c["cpi_hist"] = yoy(series["CUUR0000SA0"])
    c["core_yoy"], _, _ = yoy(series["CUUR0000SA0L1E"])
    c["cpi_source"] = "BLS CPI-U / core (all items less food & energy)"
    note("US BLS CPI", True, str(c["cpi_yoy"]))
except Exception as e: note("US BLS CPI", False, str(e)[:100])

# ---------- UK Bank of England ----------
def boe(codes, days_back="01/Jan/2025"):
    url = ("https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp"
           f"?csv.x=yes&Datefrom={days_back}&Dateto=31/Dec/2026&SeriesCodes={','.join(codes)}"
           "&CSVF=TN&UsingCodes=Y&VPD=Y")
    rows = list(csv.DictReader(io.StringIO(get(url, timeout=45).text)))
    return rows
try:  # nominal par yields: 5y/10y/20y (IUDSNPY/IUDMNPY/IUDLNPY), Bank Rate IUDBEDR
    rows = boe(["IUDSNPY","IUDMNPY","IUDLNPY","IUDBEDR"], "01/Nov/2026")
    last = [r for r in rows if r.get("IUDMNPY")][-1]
    c = C["United Kingdom"]
    c["curve"] = [[t, float(last[k])] for k,t in [("IUDSNPY",5),("IUDMNPY",10),("IUDLNPY",20)] if last.get(k)]
    c["curve_date"] = last["DATE"]; c["curve_source"] = "Bank of England nominal par yields (5/10/20y)"
    c["policy"] = float(last["IUDBEDR"]); c["policy_date"] = last["DATE"]
    c["policy_source"] = "Bank of England Bank Rate"
    c["ten_y_hist"] = [float(r["IUDMNPY"]) for r in rows if r.get("IUDMNPY")]
    note("UK BoE", True, last["DATE"])
except Exception as e: note("UK BoE", False, str(e)[:100])

# ---------- Eurostat HICP (FR/DE/IT/EA), headline + core-ish ----------
def eurostat(coicop):
    url = ("https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_minr"
           f"?format=JSON&lang=EN&coicop18={coicop}&unit=RCH_A"
           "&geo=FR&geo=DE&geo=IT&geo=EA20&sinceTimePeriod=2024-01")
    d = get(url, headers={"Accept":"application/json"}).json()
    dims = d["dimension"]; geos = list(dims["geo"]["category"]["index"])
    times = list(dims["time"]["category"]["index"]); vals = d["value"]
    out = {}
    for gi,g in enumerate(geos):
        pts = [(times[ti], vals[str(gi*len(times)+ti)]) for ti in range(len(times))
               if str(gi*len(times)+ti) in vals]
        if pts: out[g] = pts
    return out
try:
    head = eurostat("TOTAL")
    for geo,name in [("FR","France"),("DE","Germany"),("IT","Italy"),("EA20","European Union")]:
        if geo in head:
            pts = head[geo]; c = C[name]
            c["cpi_yoy"], c["cpi_date"] = pts[-1][1], pts[-1][0]
            c["cpi_hist"] = [p[1] for p in pts]; c["cpi_source"] = "Eurostat HICP annual rate"
    note("Eurostat HICP", True, str({k:v[-1] for k,v in head.items()}))
except Exception as e: note("Eurostat HICP", False, str(e)[:100])
try:
    core = eurostat("TOT_X_NRG_FOOD")  # all items excl. energy & unprocessed food approx core
    for geo,name in [("FR","France"),("DE","Germany"),("IT","Italy"),("EA20","European Union")]:
        if geo in core and core[geo][-1][0] >= "2026": C[name]["core_yoy"] = core[geo][-1][1]
    note("Eurostat core", True)
except Exception as e: note("Eurostat core", False, str(e)[:80])



# ---------- ECB: euro-area spot curve + national 10y (IRS) + deposit facility ----------
try:
    pts = []
    for t in [1,2,3,5,7,10,15,20,30]:
        u = (f"https://data-api.ecb.europa.eu/service/data/YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_{t}Y"
             "?format=csvdata&lastNObservations=1")
        rows = list(csv.DictReader(io.StringIO(get(u, timeout=40).text)))
        if rows: pts.append([t, float(rows[-1]["OBS_VALUE"])]); date = rows[-1]["TIME_PERIOD"]
    c = C["European Union"]; c["curve"] = pts; c["curve_date"] = date
    c["curve_source"] = "ECB euro-area spot curve, all bonds (Svensson)"
    note("ECB euro curve", True, f"{len(pts)} tenors {date}")
except Exception as e: note("ECB euro curve", False, str(e)[:100])
for code,name in [("FR","France"),("DE","Germany"),("IT","Italy")]:
    try:
        u = (f"https://data-api.ecb.europa.eu/service/data/IRS/M.{code}.L.L40.CI.0000.EUR.N.Z"
             "?format=csvdata&lastNObservations=13")
        rows = list(csv.DictReader(io.StringIO(get(u, timeout=40).text)))
        c = C[name]
        c["curve"] = [[10, float(rows[-1]["OBS_VALUE"])]]; c["curve_date"] = rows[-1]["TIME_PERIOD"]
        c["curve_source"] = "ECB long-term government bond yield, 10y (monthly)"
        c["ten_y_hist"] = [float(r["OBS_VALUE"]) for r in rows]
        note(f"ECB IRS {code}", True, rows[-1]["TIME_PERIOD"])
    except Exception as e: note(f"ECB IRS {code}", False, str(e)[:80])
try:  # ECB deposit facility rate
    u = "https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.DFR.LEV?format=csvdata&lastNObservations=1"
    rows = list(csv.DictReader(io.StringIO(get(u, timeout=40).text)))
    for name in ["France","Germany","Italy","European Union"]:
        C[name]["policy"] = float(rows[-1]["OBS_VALUE"])
        C[name]["policy_date"] = rows[-1]["TIME_PERIOD"]
        C[name]["policy_source"] = "ECB deposit facility rate"
    note("ECB DFR", True, rows[-1]["OBS_VALUE"])
except Exception as e: note("ECB DFR", False, str(e)[:80])

# Germany full curve via Bundesbank Svensson tenors (best effort, 2/5/10/30)
try:
    pts = []
    for t in [2,3,5,7,10,15,20,30]:
        code = f"BBSIS.D.I.ZST.ZI.EUR.S1311.B.A604.R{t:02d}XX.R.A.A._Z._Z.A"
        u = f"https://api.statistiken.bundesbank.de/rest/data/{code}?format=csv&lang=en"
        try: txt = get(u, timeout=30).text
        except Exception: continue
        vals = re.findall(r'"(\d{4}-\d{2}-\d{2})","?(-?\d+\.\d+)', txt)
        if vals: pts.append([t, float(vals[-1][1])]); date = vals[-1][0]
    if len(pts) >= 4:
        C["Germany"]["curve"] = pts; C["Germany"]["curve_date"] = date
        C["Germany"]["curve_source"] = "Bundesbank term structure, federal securities (Svensson)"
    note("Bundesbank curve", len(pts) >= 4, f"{len(pts)} tenors")
except Exception as e: note("Bundesbank curve", False, str(e)[:80])

# ---------- Japan MoF JGB curve ----------
try:
    txt = get("https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/jgbcme.csv").text
    rows = [r for r in csv.reader(io.StringIO(txt)) if r and re.match(r"\d{4}/", r[0])]
    hdr = [r for r in csv.reader(io.StringIO(txt)) if r and r[0] == "Date"][0]
    last = rows[-1]; pts = []
    for h,v in zip(hdr[1:], last[1:]):
        if v.strip(): pts.append([float(h.rstrip("Y")), float(v)])
    c = C["Japan"]; c["curve"] = pts; c["curve_date"] = last[0]
    c["curve_source"] = "Japan Ministry of Finance JGB yields"
    i10 = hdr.index("10Y"); c["ten_y_hist"] = [float(r[i10]) for r in rows if r[i10].strip()]
    note("Japan MoF", True, last[0])
except Exception as e: note("Japan MoF", False, str(e)[:100])

# ---------- Canada BoC benchmark yields ----------
try:
    d = get("https://www.bankofcanada.ca/valet/observations/group/bond_yields_benchmark/json?recent=30").json()
    obs = d["observations"]; detail = d.get("seriesDetail", {})
    last = max(obs, key=lambda o: o["d"]); pts = []
    for code, meta in detail.items():
        m = re.search(r"(\d+)[-\s]*year", meta.get("label",""), re.I)
        if m and code in last: pts.append([int(m.group(1)), float(last[code]["v"])])
    pts.sort(); c = C["Canada"]; c["curve"] = pts; c["curve_date"] = last["d"]
    c["curve_source"] = "Bank of Canada benchmark bond yields"
    note("Canada BoC", bool(pts), f"{len(pts)} tenors {last['d']}")
except Exception as e: note("Canada BoC", False, str(e)[:100])

# ---------- Australia RBA F2 ----------
try:
    txt = get("https://www.rba.gov.au/statistics/tables/csv/f2-data.csv").text
    lines = txt.splitlines()
    hdr_i = next(i for i,l in enumerate(lines) if l.startswith("Title,"))
    rows = [r for r in csv.reader(io.StringIO("\n".join(lines[hdr_i+10:]))) if r and r[0].strip() and any(c.strip() for c in r[1:])]
    hdr = next(csv.reader(io.StringIO(lines[hdr_i])))
    last = rows[-1]; pts = []
    for h,v in zip(hdr, last):
        m = re.search(r"(\d+)[-\s]*year", h, re.I)
        if m and v.strip():
            try: pts.append([int(m.group(1)), float(v)])
            except ValueError: pass
    c = C["Australia"]; c["curve"] = sorted(pts); c["curve_date"] = last[0]
    c["curve_source"] = "RBA capital market yields, Australian Government bonds"
    note("Australia RBA", bool(pts), f"{len(pts)} tenors {last[0]}")
except Exception as e: note("Australia RBA", False, str(e)[:100])

# ---------- World Bank annual CPI for everyone missing monthly ----------
try:
    codes = ";".join(ISO3.values())
    d = get(f"https://api.worldbank.org/v2/country/{codes}/indicator/FP.CPI.TOTL.ZG"
            "?format=json&per_page=300&date=2020:2026", timeout=40).json()[1]
    by = {}
    for r in d:
        if r["value"] is not None: by.setdefault(r["countryiso3code"], []).append((r["date"], round(r["value"],2)))
    for name, iso in ISO3.items():
        if iso in by and C[name]["cpi_yoy"] is None:
            pts = sorted(by[iso]); c = C[name]
            c["cpi_yoy"], c["cpi_date"] = pts[-1][1], pts[-1][0] + " (annual)"
            c["cpi_hist"] = [p[1] for p in pts]
            c["cpi_source"] = "World Bank annual CPI inflation (monthly series not freely available)"
    note("World Bank CPI", True, f"{len(by)} countries")
except Exception as e: note("World Bank CPI", False, str(e)[:100])

# ---------- derived, gaps, drivers ----------
# Illustrative CPI sensitivity: pp change in YoY CPI for a sustained +10% shock
# (energy/food/FX) or +1pp wage growth, from CPI basket weights & pass-through
# ranges in central-bank literature. Ranges, not forecasts.
# Re-estimated Dec 2026 from basket weights x pass-through literature:
# oil: IMF WP/17/196 panel +10% oil -> ~+0.4pp headline on impact, fading ~2y;
# direct US arithmetic gasoline 2.9% weight. Currency: Gopinath (2015) US
# 10% depreciation -> +0.4-0.7pp CPI over 2y (input-output import content);
# Boston Fed ~0.27pp per 10%. Food/shelter: weight x price change (US food
# 13.7%, shelter 35.6% Dec 2025 BLS relative importance), retail pass-through
# partial for commodity shocks. Chips: direct IT hardware/services weight
# only 1.71% (computers 0.29%), so direct effect tiny; indirect via
# electricity (2.49% weight), cloud/software, construction, metals.
DRIVERS = {
 "default": [("Oil +10%",0.2,0.4,"IMF panel ~0.4pp on impact; direct fuel weight + transport/food pass-through"),
             ("Food prices +10%",0.7,1.4,"retail food weight ~14-20% x partial pass-through"),
             ("Currency −10%",0.3,0.7,"Gopinath input-output 0.4-0.7pp US over 2y; dollar invoicing dampens"),
             ("Wage growth +1pp",0.2,0.5,"labour share of services costs, lagged, productivity offsets"),
             ("Shelter/rents +1pp",0.15,0.36,"shelter weight up to 35.6% (US Dec 2025), slow-moving"),
             ("Chip prices +10%",0.01,0.05,"direct IT weight 1.7% is tiny; indirect electricity/cloud/metals")],
 "emerging": [("Oil +10%",0.25,0.6,"fuel subsidies cushion or amplify by country"),
             ("Food prices +10%",1.2,2.5,"food is 25-45% of CPI basket"),
             ("Currency −10%",0.8,2.0,"high import pass-through, dollarised inputs (Gopinath: Turkey 1.7-2.0pp)"),
             ("Wage growth +1pp",0.2,0.5,"formal-sector share smaller; indexation matters"),
             ("Shelter/rents +1pp",0.05,0.2,"smaller measured shelter weight"),
             ("Chip prices +10%",0.01,0.06,"small direct weight; imported electronics + electricity")],
 "Japan": [("Oil +10%",0.2,0.4,"near-total energy import dependence"),
           ("Food prices +10%",0.8,1.6,"food ~26% of basket, imported inputs"),
           ("Yen −10%",0.3,0.6,"import prices, energy in yen; high invoicing pass-through"),
           ("Wage growth +1pp",0.2,0.4,"services pass-through after decades of flat wages"),
           ("Shelter/rents +1pp",0.1,0.2,"imputed rent weight moderate"),
           ("Chip prices +10%",0.01,0.05,"direct weight small; electricity/imported electronics")],
}
EM = {"China","India","Brazil","Mexico","Indonesia","Turkey","Saudi Arabia",
      "South Africa","Argentina","Russia","South Korea"}
for name, c in C.items():
    if c["curve"]:
        c["ten_y"] = next((v for t,v in c["curve"] if t == 10), None)
        if c["ten_y"] is not None and c["cpi_yoy"] is not None:
            c["real10"] = round(c["ten_y"] - c["cpi_yoy"], 2)  # ex-post, labelled
    if not c["curve"]: c["gaps"].append("no free official yield curve found")
    elif len(c["curve"]) < 4: c["gaps"].append(f"curve only {len(c['curve'])} tenor(s)")
    if c["cpi_yoy"] is None: c["gaps"].append("no CPI")
    elif "annual" in (c["cpi_date"] or ""): c["gaps"].append("CPI annual only")
    if c["policy"] is None: c["gaps"].append("policy rate not wired")
    key = name if name in DRIVERS else ("emerging" if name in EM else "default")
    c["drivers"] = [{"input": a, "lo": lo, "hi": hi, "mechanism": m}
                    for a, lo, hi, m in DRIVERS[key]]

# keep last-good values for anything that failed this run
if os.path.exists(OUT):
    try:
        prev = {x["country"]: x for x in json.load(open(OUT))["countries"]}
        for name, c in C.items():
            p = prev.get(name, {})
            for k in ["curve","curve_date","curve_source","cpi_yoy","cpi_date","cpi_source",
                      "cpi_hist","core_yoy","policy","policy_date","policy_source","ten_y_hist"]:
                if not c.get(k) and p.get(k):
                    c[k] = p[k]; c.setdefault("stale", []).append(k)
            if c["curve"] and c["ten_y"] is None:
                c["ten_y"] = next((v for t,v in c["curve"] if t == 10), None)
    except Exception as e: print("prev merge fail", e)

for name, c in C.items():
    c["gaps"] = []
    if not c["curve"]: c["gaps"].append("no free official yield curve found")
    elif len(c["curve"]) < 4: c["gaps"].append(f"curve only {len(c['curve'])} tenor(s)")
    if c["cpi_yoy"] is None: c["gaps"].append("no CPI")
    elif "annual" in (c["cpi_date"] or ""): c["gaps"].append("CPI annual only")
    if c["policy"] is None: c["gaps"].append("policy rate not wired")
    if c.get("stale"): c["gaps"].append("stale (source failed, last good kept): " + ",".join(sorted(set(c["stale"]))))
    if c["ten_y"] is not None and c["cpi_yoy"] is not None:
        c["real10"] = round(c["ten_y"] - c["cpi_yoy"], 2)

# ---------- US CPI decomposition (BLS weights, FRED component indexes) ----------
# Partition of CPI-U (Dec 2025 relative importance, 2024 weights): food 13.698,
# energy 6.383, core goods 19.176, core services 60.744 of which shelter
# 35.625 (so core services ex shelter 25.119). Contribution = weight x YoY.
# Approximation: weights drift with relative prices and indexes are SA while
# relative importance is NSA-based, so contributions need not sum exactly to
# headline; the residual is shown, and its history is the calibration check.
DECOMP = None
try:
    comp = [("Food",13.698,"CPIFABSL"),("Energy",6.383,"CPIENGSL"),
            ("Core goods",19.176,"CUSR0000SACL1E"),("Shelter",35.625,"CUSR0000SAH1"),
            ("Core services ex shelter",25.119,"CUSR0000SASLE")]
    # core services ex shelter YoY derived from SASLE and shelter (weight-avg)
    # curl sequential: parallel/requests to FRED time out through the proxy
    import subprocess
    series={}
    for sid in ["CPIAUCSL","CPILFESL"]+[c[2] for c in comp]+["CUSR0000SEHF01","CUSR0000SEEE","CUSR0000SEEE01"]:
        txt=""
        for attempt in range(3):
            r=subprocess.run(["curl","-s","--max-time","30",
              f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={sid}&cosd=2019-01-01"],
              capture_output=True,text=True)
            if sid in r.stdout: txt=r.stdout; break
            import time; time.sleep(3)
        if not txt: raise RuntimeError(f"FRED {sid} empty")
        rows=list(csv.DictReader(io.StringIO(txt)))
        series[sid]={r["observation_date"][:7]:float(r[sid]) for r in rows if r.get(sid) not in ("",".")}
    months = sorted(set.intersection(*[set(series[c[2]]) for c in comp], set(series["CPIAUCSL"])))
    def yoy(sid,m):
        y,mo = int(m[:4]),int(m[5:7]); prev=f"{y-1}-{mo:02d}"
        return (series[sid][m]/series[sid][prev]-1)*100 if prev in series[sid] else None
    hist=[]
    for m in months:
        if yoy("CPIAUCSL",m) is None: continue
        # BLS updated relative importance: Dec-2025 weight scaled by relative
        # price change since Dec 2025 (for earlier months, Dec-2025 weights
        # are an approximation; residual history shows the cost)
        def uw(w,sid):
            if m<="2025-12" or "2025-12" not in series[sid]: return w
            return w*(series[sid][m]/series[sid]["2025-12"])/(series["CPIAUCSL"][m]/series["CPIAUCSL"]["2025-12"])
        parts={}
        for name,w,sid in comp:
            if name=="Core services ex shelter":
                cs,sh = yoy(sid,m),yoy("CUSR0000SAH1",m)
                yy = (60.744*cs-35.625*sh)/25.119
                wu = uw(60.744,sid)-uw(35.625,"CUSR0000SAH1")
            else: yy = yoy(sid,m); wu=uw(w,sid)
            parts[name]=round(wu*yy/100,3)
        head=round(yoy("CPIAUCSL",m),3)
        hist.append({"month":m,"headline":head,"parts":parts,
                     "residual":round(head-sum(parts.values()),3)})
    last=hist[-1]; m=last["month"]
    rows=[]
    for name,w,sid in comp:
        if name=="Core services ex shelter":
            yy=(60.744*yoy(sid,m)-35.625*yoy("CUSR0000SAH1",m))/25.119
        else: yy=yoy(sid,m)
        wu = (uw(60.744,sid)-uw(35.625,"CUSR0000SAH1")) if name=="Core services ex shelter" else uw(w,sid)
        rows.append({"component":name,"weight":round(wu,2),"yoy":round(yy,2),
                     "contribution":round(wu*yy/100,3)})
    res=[abs(h["residual"]) for h in hist[-60:]]
    # AI/chip channels: measured sub-index contributions + declared indirect
    ai=[]
    for name,w,sid,note_ in [
        ("Computers & peripherals (direct chips in devices)",0.293,"CUSR0000SEEE01","BLS weight Dec 2025; hedonic quality adjustment"),
        ("IT hardware & services (incl. internet/software)",1.714,"CUSR0000SEEE","broader direct digital basket"),
        ("Electricity (data-centre demand channel)",2.489,"CUSR0000SEHF01","all electricity inflation, not AI-attributed")]:
        yy=yoy(sid,m)
        ai.append({"channel":name,"weight":w,"yoy":round(yy,2) if yy is not None else None,
                   "contribution":round(w*yy/100,3) if yy is not None else None,"note":note_})
    DECOMP={"month":m,"headline_yoy":last["headline"],"core_yoy":round(yoy("CPILFESL",m),2),
      "rows":rows,"residual":last["residual"],"history":hist[-48:],"ai_channels":ai,
      "calibration":{"months":len(res),"mean_abs_residual_pp":round(sum(res)/len(res),3),
        "max_abs_residual_pp":round(max(res),3),
        "note":"contributions (BLS updated weights x component YoY) vs realized headline, last 60m; pre-2026 months use Dec-2025 weights as approximation; residual = weight approximation + SA/NSA mismatch, not a forecast error"},
      "weights_source":"BLS relative importance Dec 2025 (2024 weights)",
      "index_source":"BLS CPI-U component indexes via FRED (SA)"}
    # also fix US card CPI from FRED if BLS API failed
    us=C["United States"]
    if us["cpi_yoy"] is None or "annual" in (us["cpi_date"] or ""):
        us["cpi_yoy"]=round(last["headline"],2); us["cpi_date"]=m
        us["core_yoy"]=DECOMP["core_yoy"]
        us["cpi_hist"]=[h["headline"] for h in hist[-36:]]
        us["cpi_source"]="BLS CPI-U via FRED (monthly, SA)"
        us["gaps"]=[g for g in us["gaps"] if "CPI annual" not in g]
    note("US decomposition",True,f"{m} headline {last['headline']} residual {last['residual']}")
except Exception as e: note("US decomposition",False,str(e)[:120])
if DECOMP is None and os.path.exists(OUT):
    try: DECOMP=json.load(open(OUT)).get("us_decomposition")
    except Exception: pass

data = {"generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "countries": [C[n] for n in G20], "source_log": log, "us_decomposition": DECOMP}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(data, open(OUT, "w"), indent=1)
print("wrote", OUT)
for c in data["countries"]:
    print(c["country"], "| curve", len(c["curve"]), c["curve_date"], "| CPI", c["cpi_yoy"], c["cpi_date"],
          "| policy", c["policy"], "| gaps", "; ".join(c["gaps"]))
