"""Extract the NTSB aviation accident MDB files into report datasets.

Usage (from the repository root)::

    pip install -r requirements-etl.txt
    python -m ntsb_reports.etl --download --workdir /tmp/ntsb

The NTSB publishes the database in three Microsoft Access files:

=============  ==========  ====================================================
File           Years       Schema
=============  ==========  ====================================================
avall.zip      2008-now    ``events`` + ``aircraft`` (eADMS schema, codman.pdf)
Pre2008.zip    1982-2007   same eADMS schema as avall
PRE1982.zip    1962-1981   flat ``tblFirstHalf`` table, one row per aircraft
=============  ==========  ====================================================

All three are normalised onto one event model and filtered to the demo's
1965-present window, then aggregated into ``data/*.json``. The MDB files are
read with ``access-parser`` (pure Python, no mdbtools/ODBC driver needed).
"""

from __future__ import annotations

import argparse
import collections
import datetime as dt
import json
import sys
import urllib.request
import zipfile
from pathlib import Path

from . import airports as ap
from .codes import (
    DAMAGE_LEVELS,
    EVENT_TYPES,
    INJURY_LEVELS,
    PRE1982_DAMAGE,
    PRE1982_EVENT_TYPE,
    PRE1982_INJURY,
    worst_damage,
)
from .normalize import norm_make, norm_model

DOWNLOAD_URL = "https://data.ntsb.gov/avdata/FileDirectory/DownloadFile?fileID={}"
SOURCES = [
    # (zip name, mdb name inside the zip, schema)
    ("avall.zip", "avall.mdb", "eadms"),
    ("Pre2008.zip", "Pre2008.mdb", "eadms"),
    ("PRE1982.zip", "PRE1982.MDB", "pre1982"),
]
FIRST_YEAR = 1965
REPO_ROOT = Path(__file__).resolve().parent.parent


# ---------------------------------------------------------------------------
# Download / unzip
# ---------------------------------------------------------------------------

def download(workdir: Path) -> None:
    workdir.mkdir(parents=True, exist_ok=True)
    for zip_name, mdb_name, _ in SOURCES:
        zpath = workdir / zip_name
        if not zpath.exists():
            print(f"downloading {zip_name} ...", flush=True)
            req = urllib.request.Request(
                DOWNLOAD_URL.format(zip_name), headers={"User-Agent": "Mozilla/5.0"}
            )
            with urllib.request.urlopen(req) as resp, open(zpath, "wb") as out:
                while chunk := resp.read(1 << 20):
                    out.write(chunk)
        if not (workdir / mdb_name).exists():
            print(f"unzipping {zip_name} ...", flush=True)
            with zipfile.ZipFile(zpath) as zf:
                member = next(n for n in zf.namelist() if n.lower().endswith(".mdb"))
                with zf.open(member) as src, open(workdir / mdb_name, "wb") as dst:
                    while chunk := src.read(1 << 20):
                        dst.write(chunk)


# ---------------------------------------------------------------------------
# Readers -> unified events
# ---------------------------------------------------------------------------

def _rows(table: dict):
    cols = list(table)
    for i in range(len(table[cols[0]]) if cols else 0):
        yield {c: table[c][i] for c in cols}


def _date(value) -> str | None:
    if not value:
        return None
    if isinstance(value, (dt.date, dt.datetime)):
        return value.strftime("%Y-%m-%d")
    s = str(value)[:10]
    return s if len(s) == 10 and s[4] == "-" else None


def _int(value) -> int:
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


def _clean(value) -> str:
    return " ".join(str(value).split()) if value else ""


def _derive_injury(f, s, m, n) -> str:
    if f:
        return "FATL"
    if s:
        return "SERS"
    if m:
        return "MINR"
    if n:
        return "NONE"
    return "UNK"


def read_eadms(path: Path, era: str) -> list[dict]:
    """Read events + aircraft from avall.mdb / Pre2008.mdb."""
    from access_parser import AccessParser

    db = AccessParser(str(path))
    events = db.parse_table("events")
    aircraft = db.parse_table("aircraft")

    by_event = collections.defaultdict(list)
    for a in _rows(aircraft):
        by_event[a["ev_id"]].append(a)

    out = []
    for e in _rows(events):
        date = _date(e["ev_date"])
        year = int(date[:4]) if date else _int(e["ev_year"])
        acft = by_event.get(e["ev_id"], [])
        inj = e["ev_highest_injury"]
        if inj not in INJURY_LEVELS:
            inj = _derive_injury(
                _int(e["inj_tot_f"]), _int(e["inj_tot_s"]), _int(e["inj_tot_m"]), _int(e["inj_tot_n"])
            )
        lat = e.get("dec_latitude")
        lon = e.get("dec_longitude")
        if lat in (None, 0) or lon in (None, 0):
            lat, lon = ap.parse_dms(e["latitude"], False), ap.parse_dms(e["longitude"], True)
        out.append(
            {
                "id": e["ev_id"],
                "ntsb_no": _clean(e["ntsb_no"]),
                "era": era,
                "date": date,
                "year": year,
                "type": e["ev_type"] if e["ev_type"] in EVENT_TYPES else None,
                "injury": inj,
                "damage": worst_damage(a["damage"] for a in acft) if acft else "UNK",
                "fatal": _int(e["inj_tot_f"]),
                "city": _clean(e["ev_city"]),
                "state": _clean(e["ev_state"]),
                "country": _clean(e["ev_country"]),
                "apt_id": _clean(e["ev_nr_apt_id"]),
                "apt_name": _clean(e["apt_name"]),
                "lat": lat,
                "lon": lon,
                "aircraft": [
                    (norm_make(a["acft_make"]), norm_model(a["acft_model"])) for a in acft
                ],
            }
        )
    return out


def read_pre1982(path: Path) -> list[dict]:
    """Read the flat 1962-1981 table (one row per aircraft involved)."""
    from access_parser import AccessParser

    db = AccessParser(str(path))
    table = db.parse_table("tblFirstHalf")
    out = []
    for r in _rows(table):
        date = _date(r["DATE_OCCURRENCE"])
        if not date:
            continue
        loc = _clean(r["LOCATION"])
        out.append(
            {
                "id": f"PRE82-{r['RecNum']}",
                "ntsb_no": _clean(r["DOCKET_NO"]),
                "era": "pre1982",
                "date": date,
                "year": int(date[:4]),
                "type": PRE1982_EVENT_TYPE.get((r["ACC_INC_CLASS"] or "").strip()),
                "injury": PRE1982_INJURY.get((r["INJURY_INDEX"] or "").strip(), "UNK"),
                "damage": PRE1982_DAMAGE.get((r["ACFT_ADAMG"] or "").strip(), "UNK"),
                "fatal": _int(r["GRAND_TOTAL_FATAL"]),
                "city": loc,
                "state": "",
                "country": "USA",
                "apt_id": "",
                "apt_name": _clean(r["AIRPORT_NAME"]),
                "lat": None,
                "lon": None,
                "aircraft": [(norm_make(r["ACFT_MAKE"]), norm_model(r["ACFT_MODEL"]))],
            }
        )
    return out


# ---------------------------------------------------------------------------
# Reports
# ---------------------------------------------------------------------------

def build_make_model(events, years):
    """Report 1: accident count grouped by acft_make, acft_model."""
    y0 = years[0]
    per = collections.defaultdict(lambda: collections.defaultdict(lambda: [0, 0]))
    for e in events:
        if e["type"] != "ACC":
            continue
        for make, model in set(e["aircraft"]):  # count an event once per make/model
            cell = per[(make or "(UNKNOWN)", model or "(UNKNOWN)")][e["year"]]
            cell[0] += 1
            if e["injury"] == "FATL":
                cell[1] += 1

    rows = []
    for (make, model), by_year in per.items():
        flat = []
        for year in sorted(by_year):
            c, f = by_year[year]
            flat += [year - y0, c, f]
        rows.append(
            {
                "k": [make, model],
                "n": sum(v[0] for v in by_year.values()),
                "f": sum(v[1] for v in by_year.values()),
                "y": flat,
            }
        )
    rows.sort(key=lambda r: (-r["n"], r["k"]))
    return {
        "first_year": y0,
        "last_year": years[-1],
        "columns": ["acft_make", "acft_model"],
        "note": "y = flattened [year offset from first_year, accidents, fatal accidents] triples",
        "rows": [[r["k"][0], r["k"][1], r["n"], r["f"], r["y"]] for r in rows],
    }


def build_airport_map(events):
    """Report 2: accidents/incidents at KATL, KJFK, KDEN, KLAX, KSEA."""
    points = []
    for e in events:
        icao = ap.match_airport(e["apt_id"], e["apt_name"], e["city"], e["country"])
        if not icao:
            continue
        ref_lat, ref_lon = ap.reference_point(icao, e["date"])
        lat, lon, src = e["lat"], e["lon"], "event"
        if lat is None or lon is None or ap.haversine_km(lat, lon, ref_lat, ref_lon) > ap.MAX_SNAP_KM:
            lat, lon, src = ref_lat, ref_lon, "airport"
        makes = "; ".join(
            f"{mk or '?'} {md or ''}".strip() for mk, md in dict.fromkeys(e["aircraft"])
        )
        points.append(
            {
                "icao": icao,
                "id": e["id"],
                "ntsb_no": e["ntsb_no"],
                "date": e["date"],
                "year": e["year"],
                "type": e["type"],
                "injury": e["injury"],
                "damage": e["damage"],
                "fatal": e["fatal"],
                "lat": round(lat, 5),
                "lon": round(lon, 5),
                "coord": src,
                "match": "id" if e["apt_id"] else "name",
                "aircraft": makes,
                "city": e["city"] + (f", {e['state']}" if e["state"] else ""),
            }
        )
    points.sort(key=lambda p: p["date"] or "", reverse=True)
    airports = {
        icao: {
            "icao": icao,
            "name": a["name"],
            "city": a["city"],
            "lat": a["lat"],
            "lon": a["lon"],
            "historic": a.get("historic"),
        }
        for icao, a in ap.AIRPORTS.items()
    }
    return {"airports": airports, "points": points}


def build_severity(events):
    """Report 3: ev_type x ev_highest_injury x aircraft damage, by year."""
    counts = collections.Counter()
    for e in events:
        if not e["type"]:
            continue
        counts[(e["type"], e["injury"], e["damage"], e["year"])] += 1
    cells = [[t, i, d, y, n] for (t, i, d, y), n in sorted(counts.items())]
    return {
        "event_types": EVENT_TYPES,
        "injury_levels": INJURY_LEVELS,
        "damage_levels": DAMAGE_LEVELS,
        "columns": ["ev_type", "ev_highest_injury", "damage", "year", "events"],
        "cells": cells,
    }


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def run(workdir: Path, outdir: Path) -> None:
    events: dict[str, dict] = {}
    source_meta = []
    # Newest file first so a record present in two files keeps its newest copy.
    for zip_name, mdb_name, schema in SOURCES:
        path = workdir / mdb_name
        print(f"reading {path.name} ...", flush=True)
        rows = read_eadms(path, zip_name.split(".")[0]) if schema == "eadms" else read_pre1982(path)
        kept = 0
        for e in rows:
            if not e["year"] or e["year"] < FIRST_YEAR or e["id"] in events:
                continue
            events[e["id"]] = e
            kept += 1
        yrs = [e["year"] for e in rows if e["year"] and e["year"] >= FIRST_YEAR]
        source_meta.append(
            {
                "file": zip_name,
                "mdb": mdb_name,
                "records": kept,
                "first_year": min(yrs) if yrs else None,
                "last_year": max(yrs) if yrs else None,
                "modified": dt.datetime.fromtimestamp(path.stat().st_mtime).strftime("%Y-%m-%d"),
            }
        )
        print(f"  kept {kept} events", flush=True)

    all_events = list(events.values())
    years = list(range(FIRST_YEAR, max(e["year"] for e in all_events) + 1))
    latest = max(e["date"] for e in all_events if e["date"])

    outdir.mkdir(parents=True, exist_ok=True)
    datasets = {
        "make_model.json": build_make_model(all_events, years),
        "airport_map.json": build_airport_map(all_events),
        "severity.json": build_severity(all_events),
    }
    type_counts = collections.Counter(e["type"] or "UNK" for e in all_events)
    datasets["meta.json"] = {
        "generated": dt.date.today().isoformat(),
        "first_year": years[0],
        "last_year": years[-1],
        "latest_event_date": latest,
        "total_events": len(all_events),
        "accidents": type_counts["ACC"],
        "incidents": type_counts["INC"],
        "fatal_events": sum(1 for e in all_events if e["injury"] == "FATL"),
        "sources": source_meta,
    }
    for name, payload in datasets.items():
        with open(outdir / name, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, separators=(",", ":"), ensure_ascii=False)
        print(f"wrote {name} ({(outdir / name).stat().st_size // 1024} KB)")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--workdir", type=Path, default=Path("/tmp/ntsb"),
                        help="directory holding (or receiving) the NTSB zip/mdb files")
    parser.add_argument("--out", type=Path, default=REPO_ROOT / "data",
                        help="where to write the report JSON files")
    parser.add_argument("--download", action="store_true",
                        help="download and unzip any missing NTSB files first")
    args = parser.parse_args(argv)
    if args.download:
        download(args.workdir)
    run(args.workdir, args.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
