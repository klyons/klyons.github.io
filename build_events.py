#!/usr/bin/env python3
"""Events page data: tail-event probabilities from prediction markets
(Polymarket public Gamma/CLOB APIs) + headline intensity (Google News RSS).
History seeded from Polymarket price history, then appended daily.
Watchlist events without a clean market carry headlines only — no invented
probability. Run daily in homepage refresh after build_oil_model.py.
"""
import json, re, urllib.parse, urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).parent
OUT = ROOT / "monitors/data/events.json"
HIST = ROOT / "monitors/data/events_history.json"
UA = {"User-Agent": "Mozilla/5.0 (Our Connected World events tracker)"}

# slug=None -> headline-only watchlist (no clean market found Dec 25, 2026)
EVENTS = [
 dict(id="us-invade-cuba", title="U.S. invades Cuba", region="Caribbean",
      slug="will-the-us-invade-cuba-in-2026", query="US invade Cuba",
      base="No U.S. invasion of Cuba since 1898; 1961 Bay of Pigs was a proxy landing. Rhetoric is not a base rate."),
 dict(id="us-strike-cuba", title="U.S. military action against Cuba", region="Caribbean",
      slug="us-strike-on-cuba-by", query="US strikes Cuba military",
      base="Broader than invasion: strikes, blockade enforcement, or special operations all count in the market rules."),
 dict(id="us-invade-latam", title="U.S. invades a Latin American country", region="Latin America",
      slug="will-the-us-invade-a-latin-american-country-in-2026", query="US invasion Latin America Venezuela Cuba",
      base="U.S. ground interventions in the hemisphere: Panama 1989, Grenada 1983. Rare, not impossible."),
 dict(id="us-panama-canal", title="U.S. takes the Panama Canal", region="Latin America",
      slug="us-takes-panama-canal-before-2027", query="US Panama Canal take control",
      base="Canal handed to Panama in 1999 under treaty. Rhetoric about retaking it is new; action would be a treaty rupture."),
 dict(id="us-strike-mexico", title="U.S. strike on Mexico", region="Latin America",
      slug="us-strike-on-mexico-by", query="US strike Mexico cartels",
      base="Cross-border strikes on cartels have been proposed politically; none have occurred."),
 dict(id="sudan-ceasefire", title="Sudan civil war ceasefire", region="Africa",
      slug="sudan-civil-war-ceasefire-by", query="Sudan RSF army ceasefire war",
      base="War since April 2023 between army and RSF; multiple ceasefires announced and broken. Low ceasefire probability = war continues."),
 dict(id="rsf-khartoum", title="RSF captures Khartoum", region="Africa",
      slug=None, query="RSF capture Khartoum Sudan",
      base="Market expired June 2026; headline intensity only. Khartoum has changed hands in this war; capital control is the war's center of gravity."),
 dict(id="eritrea-ethiopia", title="Eritrea invades Ethiopia", region="Africa",
      slug="eritrea-invades-ethiopia-byptptpt", query="Eritrea Ethiopia war invasion",
      base="1998-2000 war killed ~100k; 2018 peace, then Tigray war with Eritrean forces inside Ethiopia. Tensions rebuilt since."),
 dict(id="ethiopia-eritrea", title="Ethiopia targets Eritrea", region="Africa",
      slug="ethiopia-targets-eritrea-by", query="Ethiopia Eritrea attack port Assab",
      base="Ethiopia is landlocked and wants sea access; Eritrea holds the coast. Thin market — treat price cautiously."),
 dict(id="drc-rwanda", title="DRC–Rwanda war escalation", region="Africa",
      slug=None, query="DRC Rwanda M23 war escalation",
      base="No clean market found. M23 (Rwanda-backed) holds territory in eastern DRC; headline intensity only."),
 dict(id="sahel", title="Sahel coup / insurgency escalation", region="Africa",
      slug=None, query="Mali Burkina Faso Niger coup",
      base="No clean market found. Three juntas, jihadist insurgencies expanding; headline intensity only."),
 dict(id="somalia", title="Somalia: al-Shabaab advance", region="Africa",
      slug=None, query="al-Shabaab Mogadishu advance Somalia",
      base="No clean market found. Al-Shabaab periodically threatens Mogadishu; headline intensity only."),
 dict(id="china-taiwan", title="China invades Taiwan", region="Asia",
      slug="will-china-invade-taiwan-before-2027", query="China invade Taiwan",
      base="No invasion since 1949 split; blockade/quarantine scenarios are usually judged more likely than full invasion."),
 dict(id="us-greenland", title="U.S. invades Greenland", region="Arctic",
      slug="will-the-us-invade-greenland-in-2026", query="US invade Greenland acquire",
      base="Greenland is Danish territory and NATO. Acquisition talk is not invasion; market separates the two."),
]

def get(url, timeout=25):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "ignore")

def get_json(url):
    return json.loads(get(url))

def parse_list(v):
    if isinstance(v, list): return v
    try: return json.loads(v)
    except Exception: return []

def market_for(slug, now):
    """Active market with latest end date (then volume) in the event."""
    data = get_json("https://gamma-api.polymarket.com/events?slug=" + slug)
    if not data: return None
    ev = data[0]
    cands = []
    for m in ev.get("markets", []):
        if m.get("closed"): continue
        end = m.get("endDate") or ""
        try:
            end_dt = datetime.fromisoformat(end.replace("Z", "+00:00"))
        except Exception:
            continue
        if end_dt <= now: continue
        prices = parse_list(m.get("outcomePrices"))
        if not prices: continue
        cands.append((end_dt, float(m.get("volume") or 0), m, float(prices[0])))
    if not cands: return None
    cands.sort(key=lambda x: (x[0], x[1]))
    end_dt, vol, m, prob = cands[-1]
    return dict(question=m.get("question"), prob=prob, end=end_dt.date().isoformat(),
                volume=round(vol), liquidity=round(float(m.get("liquidity") or 0)),
                token=(parse_list(m.get("clobTokenIds")) or [None])[0],
                url="https://polymarket.com/event/" + slug)

def seed_history(token):
    """Daily price history from Polymarket CLOB (public)."""
    if not token: return []
    try:
        d = get_json("https://clob.polymarket.com/prices-history?market=%s&interval=max&fidelity=1440" % token)
        pts = {}
        for h in d.get("history", []):
            day = datetime.fromtimestamp(h["t"], timezone.utc).date().isoformat()
            pts[day] = round(float(h["p"]), 4)
        return [{"date": k, "prob": v} for k, v in sorted(pts.items())]
    except Exception as e:
        print("history seed failed:", e); return []

def headlines(query):
    url = ("https://news.google.com/rss/search?q=" + urllib.parse.quote(query + " when:7d")
           + "&hl=en-US&gl=US&ceid=US:en")
    try:
        t = get(url)
    except Exception as e:
        print("headlines failed", query, e); return 0, []
    items = re.findall(r"<item>(.*?)</item>", t, re.S)
    tops = []
    for it in items[:3]:
        title = re.search(r"<title>(.*?)</title>", it, re.S)
        link = re.search(r"<link>(.*?)</link>", it, re.S)
        if title:
            tops.append(dict(title=re.sub(r"<.*?>", "", title.group(1)).strip()[:140],
                             url=(link.group(1).strip() if link else "")))
    return len(items), tops

def main():
    now = datetime.now(timezone.utc)
    today = now.date().isoformat()
    hist = {}
    if HIST.exists():
        try: hist = json.loads(HIST.read_text())
        except Exception: hist = {}
    events = []
    for spec in EVENTS:
        e = dict(spec); e.pop("slug", None); e.pop("query", None)
        m = None
        if spec["slug"]:
            try: m = market_for(spec["slug"], now)
            except Exception as ex: print(spec["id"], "market failed", ex)
        e["market"] = m
        count, tops = headlines(spec["query"])
        e["headline_count_7d"] = count
        e["headlines"] = tops
        # history: seed once from CLOB, append today
        series = hist.get(spec["id"], [])
        if m and len(series) < 5:
            seeded = seed_history(m["token"])
            if len(seeded) > len(series): series = seeded
        if m:
            series = [p for p in series if p["date"] != today] + [{"date": today, "prob": round(m["prob"], 4)}]
            series.sort(key=lambda p: p["date"])
        hist[spec["id"]] = series
        e["history"] = series[-365:]
        def ago(days):
            target = (now.timestamp() - days * 86400)
            past = [p for p in series if datetime.fromisoformat(p["date"]).replace(tzinfo=timezone.utc).timestamp() <= target + 86400]
            return past[-1]["prob"] if past and m else None
        e["change_7d"] = round(m["prob"] - ago(7), 4) if m and ago(7) is not None else None
        e["change_30d"] = round(m["prob"] - ago(30), 4) if m and ago(30) is not None else None
        events.append(e)
        print(spec["id"], (round(m["prob"]*100,1) if m else None), "headlines", count, "hist", len(series))
    events.sort(key=lambda e: -(e["market"]["prob"] if e["market"] else -1))
    OUT.write_text(json.dumps(dict(generated=now.isoformat(), events=events), indent=1))
    HIST.write_text(json.dumps(hist))
    print("wrote", OUT, HIST)

if __name__ == "__main__":
    main()
