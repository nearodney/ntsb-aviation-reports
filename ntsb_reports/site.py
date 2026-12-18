"""Render the static demo website.

Netlify runs ``python build.py`` at deploy time, which calls :func:`build`.
It reads the pre-aggregated datasets in ``data/``, renders the Jinja2
templates in ``templates/`` (each report's first view is computed here in
Python so the page is meaningful before any JavaScript runs) and copies the
static assets and datasets into ``public/``.
"""

from __future__ import annotations

import collections
import hashlib
import json
import shutil
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape

from .codes import DAMAGE_LEVELS, DAMAGE_ORDER, EVENT_TYPES, INJURY_LEVELS, INJURY_ORDER

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TEMPLATES = ROOT / "templates"
STATIC = ROOT / "static"

SOURCE_COVERAGE = {
    "avall.zip": "2008 – present",
    "Pre2008.zip": "1982 – 2007",
    "PRE1982.zip": "1965 – 1981",
}

REPORTS = [
    {
        "slug": "make-model",
        "number": "01",
        "tab": "Make & Model",
        "title": "Accidents by aircraft make and model",
        "summary": "Accident counts grouped by acft_make and acft_model, with a "
                   "make:model pulldown such as AIRBUS:A380 or BOEING:737-200.",
        "query": """SELECT a.acft_make,
       a.acft_model,
       COUNT(DISTINCT e.ev_id)                AS accidents,
       COUNT(DISTINCT CASE WHEN e.ev_highest_injury = 'FATL'
                           THEN e.ev_id END)  AS fatal_accidents
  FROM events e
  JOIN aircraft a ON a.ev_id = e.ev_id
 WHERE e.ev_type = 'ACC'
   AND e.ev_year BETWEEN :from_year AND :to_year
   AND a.acft_make  = :make       -- e.g. 'AIRBUS'
   AND a.acft_model = :model      -- e.g. 'A380'
 GROUP BY a.acft_make, a.acft_model
 ORDER BY accidents DESC;""",
    },
    {
        "slug": "airport-map",
        "number": "02",
        "tab": "Airport Map",
        "title": "Accident map: KATL, KJFK, KDEN, KLAX, KSEA",
        "summary": "Every accident and incident recorded at five major US hubs, "
                   "plotted on a map and filterable by airport, year and type.",
        "query": """SELECT e.ev_id, e.ntsb_no, e.ev_date, e.ev_type,
       e.ev_nr_apt_id, e.ev_highest_injury,
       e.dec_latitude, e.dec_longitude
  FROM events e
 WHERE e.ev_nr_apt_id IN ('KATL','KJFK','KDEN','KLAX','KSEA')
    OR e.ev_nr_apt_id IN ('ATL','JFK','DEN','LAX','SEA') -- FAA form
 ORDER BY e.ev_date DESC;""",
    },
    {
        "slug": "severity",
        "number": "03",
        "tab": "Injury : Damage",
        "title": "Investigation type by highest injury : aircraft damage",
        "summary": "Each investigation type (accident, incident) broken down by "
                   "highest injury level against aircraft damage level.",
        "query": """SELECT e.ev_type                        AS investigation_type,
       e.ev_highest_injury || ':' ||
       worst(a.damage)                  AS injury_damage,
       COUNT(DISTINCT e.ev_id)          AS events
  FROM events e
  JOIN aircraft a ON a.ev_id = e.ev_id
 WHERE e.ev_year BETWEEN :from_year AND :to_year
 GROUP BY e.ev_type, e.ev_highest_injury, worst(a.damage)
 ORDER BY investigation_type, events DESC;""",
    },
]


def _load(name):
    with open(DATA / name, encoding="utf-8") as fh:
        return json.load(fh)


def _asset_versions():
    """Content hashes for cache-busting static asset URLs."""
    versions = {}
    for path in STATIC.rglob("*"):
        if path.is_file():
            rel = path.relative_to(STATIC).as_posix()
            versions[rel] = hashlib.sha1(path.read_bytes()).hexdigest()[:10]
    for path in DATA.glob("*.json"):
        versions["data/" + path.name] = hashlib.sha1(path.read_bytes()).hexdigest()[:10]
    return versions


# ---------------------------------------------------------------------------
# Server-side first views of each report
# ---------------------------------------------------------------------------

def make_model_view(mm, limit=25):
    rows = mm["rows"]
    makes = collections.Counter()
    for make, _model, n, _f, _y in rows:
        makes[make] += n
    top = [
        {"make": r[0], "model": r[1], "n": r[2], "f": r[3]}
        for r in rows[:limit]
    ]
    return {
        "top": top,
        "row_count": len(rows),
        "make_count": len(makes),
        "total": sum(r[2] for r in rows),
        "fatal": sum(r[3] for r in rows),
        "top_makes": makes.most_common(6),
        "max": rows[0][2] if rows else 1,
    }


def airport_view(am):
    stats = {
        icao: {"total": 0, "ACC": 0, "INC": 0, "fatal_events": 0, "fatalities": 0, "latest": None}
        for icao in am["airports"]
    }
    for p in am["points"]:
        s = stats[p["icao"]]
        s["total"] += 1
        if p["type"] in ("ACC", "INC"):
            s[p["type"]] += 1
        if p["injury"] == "FATL":
            s["fatal_events"] += 1
        s["fatalities"] += p["fatal"] or 0
        if p["date"] and (not s["latest"] or p["date"] > s["latest"]):
            s["latest"] = p["date"]
    cards = [dict(am["airports"][icao], **stats[icao]) for icao in am["airports"]]
    return {"cards": cards, "total": len(am["points"])}


def severity_view(sev):
    grid = {t: collections.Counter() for t in EVENT_TYPES}
    for t, inj, dmg, _year, n in sev["cells"]:
        if t in grid:
            grid[t][(inj, dmg)] += n
    out = {}
    for t, counter in grid.items():
        total = sum(counter.values())
        peak = max(counter.values()) if counter else 1
        matrix = []
        for inj in INJURY_ORDER:
            cells = [{"dmg": d, "n": counter[(inj, d)], "share": counter[(inj, d)] / peak if peak else 0}
                     for d in DAMAGE_ORDER]
            matrix.append({"inj": inj, "cells": cells, "total": sum(c["n"] for c in cells)})
        col_totals = [sum(counter[(i, d)] for i in INJURY_ORDER) for d in DAMAGE_ORDER]
        ranked = [
            {"combo": f"{i}:{d}", "inj": i, "dmg": d, "n": n, "pct": n / total * 100 if total else 0}
            for (i, d), n in counter.most_common()
        ]
        out[t] = {"total": total, "matrix": matrix, "col_totals": col_totals, "ranked": ranked}
    return out


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------

def build(out_dir: Path | None = None) -> Path:
    out = Path(out_dir) if out_dir else ROOT / "public"
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)

    meta = _load("meta.json")
    for src in meta["sources"]:
        src["coverage"] = SOURCE_COVERAGE.get(src["file"], "")
    mm = _load("make_model.json")
    am = _load("airport_map.json")
    sev = _load("severity.json")

    env = Environment(
        loader=FileSystemLoader(str(TEMPLATES)),
        autoescape=select_autoescape(["html"]),
        trim_blocks=True,
        lstrip_blocks=True,
    )
    versions = _asset_versions()
    env.globals.update(
        meta=meta,
        reports=REPORTS,
        injury_levels=INJURY_LEVELS,
        damage_levels=DAMAGE_LEVELS,
        event_types=EVENT_TYPES,
        injury_order=INJURY_ORDER,
        damage_order=DAMAGE_ORDER,
        asset=lambda rel: f"/static/{rel}?v={versions.get(rel, '0')}",
        dataset=lambda name: f"/data/{name}?v={versions.get('data/' + name, '0')}",
    )
    env.filters["num"] = lambda v: f"{v:,}"
    env.filters["pct"] = lambda v, d=1: f"{v:.{d}f}%"

    by_slug = {r["slug"]: r for r in REPORTS}
    mm_view = make_model_view(mm)
    ap_view = airport_view(am)
    sev_view = severity_view(sev)

    pages = {
        "index.html": ("index.html", {"mm": mm_view, "ap": ap_view, "sev": sev_view}),
        "reports/make-model/index.html": (
            "reports/make_model.html", {"report": by_slug["make-model"], "view": mm_view}),
        "reports/airport-map/index.html": (
            "reports/airport_map.html", {"report": by_slug["airport-map"], "view": ap_view}),
        "reports/severity/index.html": (
            "reports/severity.html", {"report": by_slug["severity"], "view": sev_view}),
        "404.html": ("404.html", {}),
    }
    for target, (template, ctx) in pages.items():
        dest = out / target
        dest.parent.mkdir(parents=True, exist_ok=True)
        html = env.get_template(template).render(page=target, **ctx)
        dest.write_text(html, encoding="utf-8")
        print(f"rendered /{target}")

    shutil.copytree(STATIC, out / "static")
    shutil.copytree(DATA, out / "data")
    print(f"site written to {out}")
    return out
