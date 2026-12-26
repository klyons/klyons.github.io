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

# Impact estimates if event occurs: (asset, low%, high%, mechanism). Illustrative
# ranges, not forecasts. Oil via supply-loss / elasticity 0.05-0.15 (oil model);
# chips/metals via production share; shipping via route share rerouted.
# "also" = qualitative disruptions, listed not barred.
IMPACTS = {
 "us-invade-cuba": dict(bars=[
   ("Sugar",5,15,"Cuba once a top exporter; now small share, regional tightness"),
   ("Nickel",3,10,"Cuba holds large nickel reserves, modest output"),
   ("Caribbean tourism",-15,-5,"Regional travel shock, cruise rerouting"),
   ("Oil (Brent)",1,3,"Risk premium only; Cuba produces ~0.05 Mbbl/d"),
   ("U.S. equities",-3,-1,"Risk-off, sanctions escalation"),
   ("Defense stocks",2,5,"Spending expectations"),
   ("Florida Straits shipping",2,6,"Freight/insurance near conflict zone")],
  also=["Migration surge toward Florida","Remittances to Cuba cut","Cigars/rum trade halted","Russia/China diplomatic retaliation","Caribbean insurance rates up"]),
 "us-strike-cuba": dict(bars=[
   ("Oil (Brent)",0.5,2,"Risk premium, no supply loss"),
   ("Sugar",2,6,"Export disruption risk"),
   ("Caribbean tourism",-8,-2,"Headline shock, shorter-lived"),
   ("U.S. equities",-2,-0.5,"Risk-off"),
   ("Defense stocks",1,3,"Spending expectations")],
  also=["Migration pressure","Remittances disrupted","Airspace closures","Diplomatic rupture"]),
 "us-invade-latam": dict(bars=[
   ("Oil (Brent)",10,30,"Venezuela ~1 Mbbl/d at risk plus regional premium; elasticity 0.05-0.15"),
   ("U.S. equities",-6,-2,"Risk-off, energy shock"),
   ("Shipping (Caribbean)",5,15,"Rerouting, insurance"),
   ("Coffee/cocoa",3,10,"Regional export disruption"),
   ("Defense stocks",3,8,"Spending expectations"),
   ("USD",1,3,"Safe haven")],
  also=["Migration surge","Remittances disrupted","Regional bond spreads widen","Tourism collapse in theater","Sanctions/counter-sanctions"]),
 "us-panama-canal": dict(bars=[
   ("Container shipping rates",50,150,"~5% of world trade transits; reroute via Suez/Cape adds weeks"),
   ("U.S. equities",-8,-3,"Supply-chain shock"),
   ("Oil (Brent)",3,8,"Tanker rerouting, product flows"),
   ("Food prices",2,6,"Grain/fertilizer transit delays"),
   ("Autos/electronics",3,8,"Component delays, price pass-through")],
  also=["LNG transit disrupted","Insurance rates spike","Port congestion U.S. West Coast","Treaty rupture, regional backlash"]),
 "us-strike-mexico": dict(bars=[
   ("Mexican equities",-12,-5,"Direct shock"),
   ("USD/MXN",3,8,"Peso selloff"),
   ("Oil (Brent)",2,6,"Mexico ~1.6 Mbbl/d exports at risk"),
   ("Autos (U.S. prices)",2,6,"Integrated supply chains"),
   ("Food (produce)",3,10,"Avocado/produce imports disrupted"),
   ("U.S. equities",-4,-1,"Trade shock")],
  also=["Remittances (~$60B/yr) disrupted","Migration surge","Border trade halted","Cartel retaliation risk"]),
 "sudan-ceasefire": dict(bars=[
   ("Gum arabic",-30,-10,"Sudan ~70% of world supply; ceasefire restores exports"),
   ("Red Sea shipping",-15,-5,"Safer transit, insurance down"),
   ("Gold",-3,-1,"Sudan artisanal gold flows normalize, risk premium out"),
   ("Oil (Brent)",-2,-0.5,"Regional risk premium out"),
   ("Food (regional)",-10,-3,"Aid and trade resume")],
  also=["Refugee return begins","Remittances resume","Port Sudan trade revives","Note: low ceasefire prob = war continues"]),
 "rsf-khartoum": dict(bars=[
   ("Gum arabic",20,50,"Export collapse from main supplier"),
   ("Gold",2,5,"Artisanal flows captured/disrupted"),
   ("Food (regional)",5,15,"Famine deepens, aid blocked"),
   ("Red Sea shipping",3,10,"Port Sudan risk")],
  also=["Mass displacement/migration","Remittances cut","Humanitarian catastrophe","Regional spillover Chad/South Sudan/Egypt"]),
 "eritrea-ethiopia": dict(bars=[
   ("Coffee (arabica)",5,15,"Ethiopia is a top arabica origin"),
   ("Red Sea shipping",10,40,"Bab el-Mandeb/Assab risk, rerouting"),
   ("Oil (Brent)",3,10,"Tanker risk premium"),
   ("Food (regional)",5,15,"Wheat/fuel imports via Djibouti threatened"),
   ("Gold",1,4,"Regional risk")],
  also=["Refugee flows","Airspace closures","Djibouti port congestion","Insurance rates spike"]),
 "ethiopia-eritrea": dict(bars=[
   ("Coffee (arabica)",5,15,"Export disruption"),
   ("Red Sea shipping",10,40,"Assab/Massawa and Bab el-Mandeb risk"),
   ("Oil (Brent)",3,10,"Tanker risk premium"),
   ("Food (regional)",5,15,"Import corridor threatened"),
   ("Gold",1,4,"Regional risk")],
  also=["Refugee flows","Ethiopia sea-access seizure attempt","Insurance spike","Regional war widening"]),
 "drc-rwanda": dict(bars=[
   ("Cobalt",20,60,"DRC ~70% of world cobalt"),
   ("Copper",5,15,"DRC a top producer"),
   ("Tantalum/coltan",10,30,"Eastern DRC supply"),
   ("Gold",2,6,"Artisanal flows"),
   ("Batteries/EV costs",3,10,"Cobalt pass-through")],
  also=["Refugee flows","Aid operations halted","Regional spillover Uganda/Burundi","Mining insurance/withdrawal"]),
 "sahel": dict(bars=[
   ("Uranium",10,30,"Niger a major producer"),
   ("Gold",2,6,"Mali/Burkina output at risk"),
   ("Food (regional)",5,15,"Trade corridors cut"),
   ("Oil (Brent)",0.5,2,"Minor direct, risk premium")],
  also=["Migration toward Europe","Remittances disrupted","Jihadist expansion","French/Western asset seizures","Livestock/agriculture collapse"]),
 "somalia": dict(bars=[
   ("Red Sea/Gulf of Aden shipping",10,30,"Bab el-Mandeb piracy/attack risk returns"),
   ("Oil (Brent)",2,6,"Tanker risk premium"),
   ("Shipping insurance",20,60,"War-risk premiums"),
   ("Food (regional)",5,12,"Aid/import disruption")],
  also=["Remittances (~$2B/yr lifeline) disrupted","Refugee flows to Kenya/Ethiopia","Piracy resurgence","Humanitarian crisis"]),
 "china-taiwan": dict(bars=[
   ("Advanced chips",100,300,"Taiwan ~90% of leading-edge logic; no substitute at scale"),
   ("Global equities",-40,-20,"Supply shock plus war risk"),
   ("Container shipping",100,300,"Taiwan Strait closure, rerouting"),
   ("Oil (Brent)",30,80,"Shipping/energy shock, sanctions"),
   ("Autos/electronics prices",10,30,"Chip shortage pass-through"),
   ("Defense stocks",10,25,"Re-armament"),
   ("USD",3,8,"Safe haven (with sanctions chaos)"),
   ("Food prices",10,25,"Fertilizer/shipping shock")],
  also=["U.S.-China trade halted","Sanctions/freezes on reserves","Migration/refugee crisis","Undersea cables cut","Insurance market seizure","Rates: flight to Treasuries then supply shock"]),
 "us-greenland": dict(bars=[
   ("Rare earths",20,60,"Large undeveloped deposits; China retaliation risk"),
   ("Defense stocks",5,15,"Arctic militarization"),
   ("Global equities",-6,-2,"NATO rupture shock"),
   ("Arctic shipping",5,15,"Route control/insurance repricing"),
   ("Zinc/lead",3,10,"Greenland deposits"),
   ("USD",-5,-2,"Alliance credibility shock")],
  also=["NATO fracture","Fisheries/tourism disrupted","Indigenous rights crisis","Russia/China Arctic response","EU sanctions on U.S."],
 ),
}

# Physical tinker shock if the event happens: supply/demand % of world
# consumption per tracked input (corn/wheat/oil/chips), declared
# approximations consistent with the impact bars above (oil price via
# elasticity 0.05-0.15, so e.g. oil supply -0.5% -> price +3% to +10%).
# The tinker dropdown surfaces the top 1-2 events by market probability
# as simulations, so this mapping is what "running" an event means.
EVENT_SHOCKS = {
 "us-strike-cuba":    dict(set=dict(oil_supply=-0.1),
   detail="Strikes/blockade, no supply loss: oil delivered -0.1% of world (risk premium, rerouting). Sugar/tourism hit is not a tracked input."),
 "ethiopia-eritrea":  dict(set=dict(oil_supply=-0.5, corn_supply=-0.5, wheat_supply=-1),
   detail="Red Sea/Bab el-Mandeb risk: oil delivered -0.5% of world, regional food corridor corn -0.5%, wheat -1% (declared approximations)."),
 "eritrea-ethiopia":  dict(set=dict(oil_supply=-0.5, corn_supply=-0.5, wheat_supply=-1),
   detail="Red Sea/Bab el-Mandeb risk: oil delivered -0.5% of world, regional food corridor corn -0.5%, wheat -1% (declared approximations)."),
 "us-invade-latam":   dict(set=dict(oil_supply=-1.5, corn_supply=-1, chips_supply=-1),
   detail="Venezuela ~1 Mbbl/d at risk plus regional premium: oil delivered -1.5% of world, corn -1%, chips -1% (declared approximations)."),
 "us-invade-cuba":    dict(set=dict(oil_supply=-0.2, corn_supply=-0.5),
   detail="Risk premium only for oil (-0.2% delivered); sugar/nickel/tourism are not tracked inputs, corn -0.5% for regional shipping (declared approximations)."),
 "us-strike-mexico":  dict(set=dict(oil_supply=-0.4, corn_supply=-1.5, wheat_supply=-0.5, chips_supply=-1),
   detail="Mexico exports at risk: oil delivered -0.4% of world, produce/food corn -1.5%, wheat -0.5%, autos/chips -1% (declared approximations)."),
 "sudan-ceasefire":   dict(set=dict(oil_supply=0.1, corn_supply=0.5, wheat_supply=1),
   detail="Ceasefire loosens: Red Sea transit and regional food trade resume — oil delivered +0.1% of world, corn +0.5%, wheat +1% (declared approximations)."),
 "us-panama-canal":   dict(set=dict(oil_supply=-0.5, corn_supply=-1, wheat_supply=-0.5, chips_supply=-2),
   detail="Canal seized/disrupted: rerouting cuts delivered oil -0.5% of world, corn -1%, wheat -0.5%, chips -2% (declared approximations)."),
 "china-taiwan":      dict(set=dict(chips_supply=-25, oil_supply=-3),
   detail="Same shock as the static War in Taiwan simulation; excluded from the dynamic top-2 to avoid a duplicate."),
 "us-greenland":      dict(set=dict(oil_supply=-0.5, chips_supply=-2),
   detail="Arctic route/insurance repricing and rare-earth retaliation proxy: oil delivered -0.5% of world, chips -2% (declared approximations)."),
}
# Static dropdown already carries this shock; don't duplicate it dynamically.
TOP_SIM_EXCLUDE = {"china-taiwan"}

def top_simulations(events, n=2):
    """Highest-probability market events mapped to physical shocks.
    Events are already sorted by probability desc; headline-only events
    (no market) never qualify — no invented probability."""
    out = []
    for e in events:
        m = e.get("market")
        shock = EVENT_SHOCKS.get(e["id"])
        if not m or m.get("prob") is None or not shock: continue
        if e["id"] in TOP_SIM_EXCLUDE: continue
        out.append(dict(id=e["id"], title=e["title"], prob=m["prob"],
                        set=shock["set"], detail=shock["detail"]))
        if len(out) >= n: break
    return out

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
        imp = IMPACTS.get(spec["id"], dict(bars=[], also=[]))
        e["impacts"] = [dict(asset=a, low=lo, high=hi, mid=round((lo+hi)/2,1),
                             expected=(round(m["prob"]*(lo+hi)/2,2) if m else None),
                             mechanism=mech) for a,lo,hi,mech in imp["bars"]]
        e["also"] = imp["also"]
        events.append(e)
        print(spec["id"], (round(m["prob"]*100,1) if m else None), "headlines", count, "hist", len(series))
    events.sort(key=lambda e: -(e["market"]["prob"] if e["market"] else -1))
    for e in events:
        e["shock"] = EVENT_SHOCKS.get(e["id"])
    # Top 1-2 by probability -> tinker dropdown simulations; rebuilt on
    # every daily refresh, so the dropdown keeps abreast automatically.
    top = top_simulations(events)
    print("top simulations:", [(t["id"], round(t["prob"]*100, 1)) for t in top])
    OUT.write_text(json.dumps(dict(generated=now.isoformat(), events=events,
                                   top_simulations=top), indent=1))
    HIST.write_text(json.dumps(hist))
    print("wrote", OUT, HIST)

if __name__ == "__main__":
    main()
