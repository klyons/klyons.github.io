#!/usr/bin/env python3
"""Ship analysis per strait/hub -> monitors/data/ship_analysis.json

    python3 build_ships.py      (also run by build_data.py)

Reads the AIS snapshot log and computes, per hub: usual presence, dark days, who is there
now, and a cargo guess. Limits that shape the wording:
  * historical snapshots capped at 20, then 50 (pagination bug fixed 2026-12-27:
    nextToken is top-level); a hub at either cap has an average that is a FLOOR
  * a snapshot is presence at one moment, never transits per day
  * movement (Kelly 2026-12-27): vessel IDs (MMSI) diffed between
    consecutive snapshots -> arrivals/departures/stayed/net. Only valid
    when NEITHER snapshot was capped/truncated (a capped sample invents
    arrivals/departures). Aliasing: checks are ~48h apart (Hormuz 24h),
    a strait transit takes hours, so most transiting ships arrive AND
    leave between checks and are never seen; arrivals/departures are a
    lower bound dominated by anchored/queued/slow ships, and "stayed"
    means dwell >= the interval, not that traffic stopped.
  * zero vessels means no signal received, not no ships
  * AIS here has no ship type, so cargo is inferred from the vessel name or operator
NORMAL holds approximate 2025 figures from general public knowledge, not from this feed.
"""
import json, re
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).parent
OUT = HERE / "monitors" / "data" / "ship_analysis.json"
SNAPS = Path.home() / "workspace/energy-monitor/output/interim/ais_snapshots.jsonl"
CAP = 50
CAP_HITS = {19, 20, 49, 50}  # exact page-cap counts (19/49 = one duplicate row)

CLASSES = {"tanker": "Tanker (oil, fuel, chemicals)", "gas": "Gas carrier", "container": "Container ship",
           "bulk": "Dry bulk", "other": "Ro-ro, cars, breakbulk", "service": "Tug, pilot, ferry, service",
           "unknown": "Not identifiable"}
# First match wins. Only names that point clearly to an operator or trade; the rest stay unknown.
RULES = [(k, re.compile(rx)) for k, rx in [
    ("gas", r"\bLNG\b|\bLPG\b|\bGAS\b|METHANE|^FUELNG|^NAVIGATOR |^ASTOMOS|^HOEGH GANDRIA|^INEOS (INDEP|MARLIN)"),
    ("service", r"^(VB|TB|TB\.|SVITZER|RPA|KRVE|RVE|DWS|INVOTIS|PILOT|PEELOT|WAVEMASTER|WINDCAT|BOKA|BRITOIL|MPA|SCDF|"
                r"HEBO-CAT|MULTI-SURVEY|SEAFOX|WATERBOOT|KNRM|SAAM|SAS|LCT|IDO|CERRO|BATAMFAST|MAJESTIC|SINDO|KURTARMA|"
                r"KIYI EMNIYETI|CRANE BARGE|CLEAN SEAS|TCSG\d*|SMIT|FAIRPLAY|TENDER|BARGE|M/TUG|MARINA)(?=[ \d.-]|$)"
                r"|^(RPA|KRVE)\d|^SH-|PILOTS?( VESSEL)?\)|OF MAJESTIC$|^NOBLE .*TG ?\d|^R/V|^HNLMS"),
    ("tanker", r"COSULICH$|^(HAFNIA|TORM|STI|NAVIG8|STOLT|BOW|ELANDRA|SEAWAYS|OVERSEAS|PVT|CHEMROAD|GINGA|MT|PYXIS|"
               r"CLEAROCEAN|HISTRIA|MONJASA|LUBOIL|FURE|MINERVA|NS|MARLIN|CLEANSEAS)[ .]|ESSBERGER$|^MT\.|"
               r"^(MAERSK TAHITI|WAFRA|ATHENS SPIRIT|HERON SPIRIT|KRITI ENERGY|OLYMPIC LUNA)$"),
    ("container", r"^(MSC|CMA CGM|CC|COSCO|ONE|OOCL|HMM|YM|KOTA|WAN HAI|X-PRESS|ZIM|SEASPAN|INTERASIA|NYK) |\bMAERSK\b|"
                  r"^EVER (?!BRAVE|BRIGHT|JOYCE|OUTWIT|VICT)|^(HANOVER|SANTA MARTA|AIN SNAN|WILHELMSHAVEN) EXPRES"),
    ("bulk", r"^(ULTRA|BERGE|WINNING|MINERAL|ORE|NAVIOS|GENCO|LOWLANDS|FEDERAL|TOMINI) |OLDENDORFF$|^STAR (BORNEO|SIENNA|RENEE)$"),
    ("other", r"^(STENA (HOLL|TRANS|FORE)|AAL|BBC|BIGROLL|CHIPOL|GLOVIS|GRANDE|MORNING C|RUBY ACE)|HIGHWAY$|SEAWAYS$"),
]]


def classify(name):
    n = re.sub(r"\s+", " ", (name or "").strip().upper())
    return next((k for k, rx in RULES if rx.search(n)), "unknown") if n else "unknown"


def day(ts):
    d = datetime.fromisoformat(ts)
    return f"{d:%b} {d.day}"


def read_hormuz(s):
    lead = (f"No signal for {s['streak']} straight days. " if s["streak"] > 1 else "") + f"Silent on {s['zero']} of {s['n']} days."
    return lead + (" Silence means AIS is off or unheard, not that the strait is empty. It does fit the 2026 war: a late-October "
                   "security report put transits near 34 a day, about a quarter of normal.")


def read_malacca(s):
    if s["streak"] > 1:
        return (f"Nothing received since {s['last_seen']}. Singapore, on the same shipping lane, stayed full, "
                "which points to a receiver gap and not a trade stoppage.")
    return "Coverage is thin: a handful of ships seen in the world's busiest strait says more about receivers than trade."


def read_singapore(s):
    return (f"At or near the feed's limit on {s['near_cap']} of {s['n']} days, with no gap. No sign of disruption on Asia's main lane. "
            "The cap hides any growth; only a sharp drop would show.")


def read_rotterdam(s):
    return (f"Steady, at or near the feed's limit on {s['near_cap']} of {s['n']} days. At least {s['hist_mix']['service']}% of sightings are "
            "tugs, pilots and other service craft: a sign of a busy port, not a count of cargo.")


def read_panama(s):
    if len(s["counts"]) >= 4 and all(c in CAP_HITS for c in s["counts"][-3:]):
        return ("Jumped from single digits in October to the feed's limit in recent checks. Canal slots cannot rise that fast, "
                "so better coverage is the likelier cause.")
    return "Counts swing with receiver coverage. Read them as a check that ships are moving, not as canal volume."


def read_bosporus(s):
    return (f"At or near the limit in {s['near_cap']} of {s['n']} checks, but at least {s['hist_mix']['service']}% of sightings are ferries, tugs and rescue craft. "
            "The strait is busy; the feed cannot say how much Black Sea grain or oil is moving.")


def read_cape(s):
    return (f"The cleanest count here: never capped, never dark, {s['uw_pct']}% under way. Container lines keep showing up, "
            "which fits Asia–Europe trade still taking the long way round the Red Sea.")


def read_fujairah(s):
    return (f"Silent on {s['zero']} of {s['n']} checks, and never more than {s['max']} ships. Far too few for one of the world's largest "
            "anchorages, so this is weak coverage. Do not read it as low exports.")


def read_houston(s):
    return (f"Swings from 0 to {s['max']} between checks, which is the receiver and not the port. On days with signal, "
            "tankers and gas carriers lead the ships that can be identified, which fits US fuel and gas exports.")


# normal: approximate 2025 level. value/unit are the card's figure; note is the context line.
HUBS = {
    "hormuz_narrows": ("Strait of Hormuz", "Gulf crude, LNG and LPG outbound; food and goods inbound. Many vessels heard here look like small local craft.",
                       read_hormuz, "~138", "transits/day", "About a fifth of the world's oil and of its LNG passed here before the 2026 war."),
    "malacca_approach": ("Strait of Malacca", "Crude and LNG to China, Japan and Korea; containers both ways.",
                         read_malacca, "~260–280", "transits/day", "The busiest strait by ship count, carrying roughly 23M barrels of oil a day."),
    "singapore_lane": ("Singapore Strait", "Fuel for other ships, containers, crude passing east. Chips fly mostly by air; electronics move by box.",
                       read_singapore, "~260–280", "transits/day", "The same stream as Malacca, plus port callers. World's largest ship-fuelling port."),
    "fujairah": ("Fujairah", "UAE crude piped around Hormuz, fuel oil and ship fuel.",
                 read_fujairah, "~1.5M", "barrels/day", "An anchorage, so oil loaded is the better yardstick. It is the main Gulf oil outlet beyond Hormuz."),
    "houston_channel": ("Houston Ship Channel", "Crude, fuels, LPG and chemicals outbound; some containers.",
                        read_houston, "~20–25", "ship arrivals/day", "The largest US petrochemical port complex. Ships wait offshore at Galveston, inside this box."),
    "rotterdam_approach": ("Rotterdam approach", "Crude and fuels, containers, ore and coal for Germany.",
                           read_rotterdam, "~75–80", "ship calls/day", "Europe's largest port, and where its fuel prices are set."),
    "bosporus": ("Bosporus", "Russian, Ukrainian and Romanian grain; Russian and Kazakh oil.",
                 read_bosporus, "~110", "transits/day", "The only sea route out of the Black Sea, roughly a quarter of world wheat exports."),
    "panama_canal": ("Panama Canal", "Containers, US LPG to Asia, grain, cars.",
                     read_panama, "~37", "transits/day", "Back near full capacity after the 2023–24 drought cut it to the low 20s."),
    "cape_of_good_hope": ("Cape of Good Hope", "Iron ore and bauxite to China, crude, Asia–Europe containers.",
                          read_cape, "~75–90", "transits/day", "Up from about 50 before Red Sea attacks began in late 2023. Adds 10–14 days against Suez."),
}


# Direction axis per hub: (field, positive label, negative label).
# Displacement of stayed vessels along the axis; COG buckets as backup.
AXIS = {
    "hormuz_narrows": ("lon", "eastbound (out of the Gulf)", "westbound (into the Gulf)"),
    "singapore_lane": ("lon", "eastbound", "westbound"),
    "malacca_approach": ("lon", "southeast-bound (toward Singapore)", "northwest-bound"),
    "bosporus": ("lat", "northbound (to the Black Sea)", "southbound"),
    "panama_canal": ("lon", "toward the Atlantic side", "toward the Pacific side"),
    "rotterdam_approach": ("lon", "toward port (east)", "toward sea (west)"),
    "houston_channel": ("lat", "toward port (north)", "toward sea (south)"),
    "fujairah": ("lon", "eastbound", "westbound"),
    "cape_of_good_hope": ("lon", "eastbound", "westbound"),
}
UNDERWAY_NAV = {0, 8}      # underway / sailing
STATIONARY_NAV = {1, 5}    # anchored / moored


def _split(vessels):
    """Underway vs anchored/moored vs other, by nav status + speed."""
    uw = st = other = 0
    speeds = []
    for v in vessels:
        sog = v.get("sog")
        if v.get("nav_status") in STATIONARY_NAV or (sog is not None and sog < 0.5):
            st += 1
        elif v.get("nav_status") in UNDERWAY_NAV or (sog is not None and sog >= 0.5):
            uw += 1
            if sog is not None:
                speeds.append(sog)
        else:
            other += 1
    speeds.sort()
    return {"underway": uw, "stationary": st, "other": other,
            "median_sog_kn": round(speeds[len(speeds) // 2], 1) if speeds else None}


def movement(hub, snaps):
    """Arrivals/departures between the latest valid consecutive pair,
    plus the latest snapshot's underway/stationary split."""
    out = {"split": _split(snaps[-1]["vessels"]) if snaps else None,
           "interval": None}
    # Latest pair only: an older uncapped pair would read as current.
    for prev, cur in list(zip(snaps[:-1], snaps[1:]))[-1:]:
        capped = (prev["count"] in CAP_HITS or cur["count"] in CAP_HITS
                  or prev.get("truncated") or cur.get("truncated"))
        if capped:
            out["interval"] = {"capped": True, "to": cur["ts"][:10]}
            break
        p = {v["mmsi"]: v for v in prev["vessels"]}
        c = {v["mmsi"]: v for v in cur["vessels"]}
        stayed = set(p) & set(c)
        field, pos, neg = AXIS.get(hub, ("lon", "eastbound", "westbound"))
        moved_pos = moved_neg = still = 0
        for m in stayed:
            a, b = p[m].get(field), c[m].get(field)
            if a is None or b is None or abs(b - a) < 0.02:  # ~2 km
                still += 1
            elif b > a:
                moved_pos += 1
            else:
                moved_neg += 1
        cog = Counter()
        for v in cur["vessels"]:
            if v.get("cog") is not None and (v.get("sog") or 0) >= 0.5:
                cog[["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
                    [round(v["cog"] / 45) % 8]] += 1
        dt_h = (datetime.fromisoformat(cur["ts"])
                - datetime.fromisoformat(prev["ts"])).total_seconds() / 3600
        out["interval"] = {
            "from": prev["ts"][:10], "to": cur["ts"][:10],
            "hours": round(dt_h), "arrivals": len(set(c) - set(p)),
            "departures": len(set(p) - set(c)), "stayed": len(stayed),
            "net": len(c) - len(p),
            "moved": {pos: moved_pos, neg: moved_neg, "barely moved": still},
            "cog_underway": dict(cog.most_common()),
        }
        break
    return out


def build():
    by = defaultdict(list)
    for line in open(SNAPS):
        if line.strip():
            r = json.loads(line)
            by[r["hub"]].append(r)
    hubs = {}
    for hub, (title, cargo, read, nval, nunit, note) in HUBS.items():
        snaps = sorted(by.get(hub, []), key=lambda r: r["ts"])
        if not snaps:
            continue
        counts = [r["count"] for r in snaps]
        seen = [r for r in snaps if r["count"]]
        last = seen[-1] if seen else snaps[-1]
        mix = Counter(classify(v["name"]) for r in snaps for v in r["vessels"])
        sightings = sum(mix.values()) or 1
        near = sum(c in CAP_HITS for c in counts)
        streak = next((i for i, c in enumerate(reversed(counts)) if c), len(counts))
        s = {"title": title, "n": len(snaps), "counts": counts, "dates": [r["ts"][:10] for r in snaps],
             "avg": round(sum(counts) / len(counts), 1),
             "avg_seen": round(sum(counts) / len(seen), 1) if seen else None,
             "floor": any(c in CAP_HITS for c in counts), "near_cap": near, "zero": counts.count(0), "streak": streak, "max": max(counts),
             "now": counts[-1], "now_date": day(snaps[-1]["ts"]), "last_seen": day(last["ts"]),
             "uw_pct": round(100 * sum(r["underway"] for r in snaps) / (sum(counts) or 1)),
             "hist_mix": {k: round(100 * mix[k] / sightings) for k in CLASSES},
             "vessels": [{"name": v["name"] or "Unnamed", "mmsi": v["mmsi"], "class": classify(v["name"])} for v in last["vessels"]],
             "cargo": cargo, "normal": nval, "normal_unit": nunit, "note": note,
             "movement": movement(hub, snaps)}
        s["read"] = read(s)
        hubs[hub] = s
    return {"cap": CAP, "classes": CLASSES, "first": min(r[0]["ts"] for r in by.values())[:10],
            "last": max(r["ts"] for v in by.values() for r in v)[:10], "hubs": hubs}


def main():
    OUT.write_text(json.dumps(build(), separators=(",", ":"), ensure_ascii=False))
    print("wrote", OUT.name, OUT.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
