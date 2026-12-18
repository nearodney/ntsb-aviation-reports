# AGENTS.md

## What this is
A static demo site, written in Python, with three NTSB aviation accident reports (make/model counts,
an airport accident map, and injury:damage by investigation type). There is no server at runtime:
Netlify runs `pip install -r requirements.txt && python build.py`, which renders Jinja2 templates
into `public/`. Interactivity (filters, map) runs in the browser over prebuilt JSON in `data/`.

## Architecture
- `ntsb_reports/etl.py`: offline ETL. Reads `avall.mdb`, `Pre2008.mdb` (same eADMS schema: `events`
  + `aircraft` tables) and `PRE1982.MDB` (flat `tblFirstHalf`) with `access-parser`. Normalises all
  three onto one event dict, keeps years >= 1965, and writes `data/make_model.json`,
  `data/airport_map.json`, `data/severity.json` and `data/meta.json`. It is **not** run on deploy,
  because the downloads total about 290 MB.
- `ntsb_reports/site.py`: build-time renderer. Computes each report's first view in Python (so pages
  have real numbers without JS), renders the templates, and copies `static/` and `data/` into `public/`.
  Asset URLs get content-hash `?v=` query strings through the `asset()`/`dataset()` globals.
- `ntsb_reports/codes.py`: NTSB code tables and pre-1982 → modern code mappings.
- `ntsb_reports/airports.py`: the five target airports, ID and name matching rules, and reference points
  (including Stapleton for DEN before 1995-02-28).
- `ntsb_reports/normalize.py`: `acft_make` cleanup (upper-case, strip corporate suffixes, aliases).
  Models are only trimmed and upper-cased.
- `static/js/common.js`: shared helpers (`window.NTSBUI`). Each report has its own script, which reads
  its dataset URL from `window.NTSB.dataset` set inline by the template.

## Data encodings (keep in sync between etl.py and the JS)
- `make_model.json` rows: `[make, model, accidents, fatal_accidents, y]`, where `y` is a flat list of
  `[year - first_year, accidents, fatal]` triples. Only `ev_type = 'ACC'` is counted, once per event per make:model.
- `airport_map.json` points have `coord: "event" | "airport"`. Records without usable coordinates, or
  with coordinates more than 25 km from the airport, use the airport reference point, and the client lays
  them out in a sunflower ring around it. `match: "id" | "name"` (pre-1982 records match on name only).
- `severity.json` cells: `[ev_type, injury, damage, year, count]`. Damage is the worst across the event's aircraft.

## Conventions
- No JS build step and no npm. Plain ES2019+ in IIFEs. CSS lives in `static/css/app.css` with variables at the top.
- Templates use Jinja2 with autoescape on. Shared macros are in `templates/_macros.html`.
- Add a new report by adding an entry to `REPORTS` in `site.py`, a `build_*` function in `etl.py`,
  a template under `templates/reports/` and a script under `static/js/`.
- Do not commit raw `.mdb`/`.zip` files (they are git-ignored). Commit regenerated `data/*.json`.
