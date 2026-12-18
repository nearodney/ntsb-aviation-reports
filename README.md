# Flight Record: NTSB aviation accident reports

A Python demo website with three prebuilt report queries over the NTSB aviation
accident database, 1965–present. The homepage presents the three reports as tabs:

1. **Make & Model** (`/reports/make-model/`): accident count grouped by `acft_make`
   and `acft_model`, with make and model pulldowns, a `MAKE:MODEL` search
   (e.g. `AIRBUS:A380`, `BOEING:737-200`), a year range, a per-year chart and a sortable table.
2. **Airport Map** (`/reports/airport-map/`): an interactive map of every accident and
   incident at KATL, KJFK, KDEN, KLAX and KSEA, with filters for airport, investigation type,
   years and fatal-only, plus a decade chart and a records table.
3. **Injury : Damage** (`/reports/severity/`): each investigation type (`ev_type`) broken
   down by highest injury level (`ev_highest_injury`) against aircraft damage level (`damage`),
   as a heatmap, a ranked `INJURY:DAMAGE` list and the raw query result.

Filtered views write their state to the URL, so you can share a link to a specific view.

## Data

The NTSB publishes the database as Microsoft Access files at <https://data.ntsb.gov/avdata>.
`avall.zip` only covers 2008 onward, so all three releases are combined:

| File          | Years used  | Schema                                   |
|---------------|-------------|------------------------------------------|
| `avall.zip`   | 2008–present | `events` + `aircraft` (codman.pdf)      |
| `Pre2008.zip` | 1982–2007   | same as avall                            |
| `PRE1982.zip` | 1965–1981   | flat `tblFirstHalf`, older code set      |

Code meanings come from the data dictionary tables inside the MDB files
(`eADMSPUB_DataDictionary`, `ct_Pre1982`), which match codman.pdf. The current `avall.zip`
contains only `avall.mdb`, without the `doc/codman.pdf` file.

## Technologies

- **Python 3.13**: ETL and site generation
- **access-parser**: pure-Python reader for `.mdb` files (no ODBC/mdbtools needed)
- **Jinja2**: renders the pages at build time
- Vanilla JavaScript for filtering in the browser, and **Leaflet** with CARTO/OpenStreetMap tiles for the map
- **Netlify**: runs `python build.py` on deploy and serves the static output

## Project layout

```
ntsb_reports/   Python package: etl.py (MDB → data/*.json), site.py (render), codes, airports, normalize
templates/      Jinja2 templates (base, index, reports/*)
static/         CSS, JS, favicon
data/           Generated report datasets (committed)
build.py        Netlify build entrypoint → public/
```

## Running locally

```bash
pip install -r requirements.txt
python build.py
python -m http.server -d public 8000   # open http://localhost:8000
```

## Refreshing the data

The NTSB updates `avall.zip` monthly. To rebuild the datasets (about 290 MB of downloads, about a minute to process):

```bash
pip install -r requirements-etl.txt
python -m ntsb_reports.etl --download --workdir /tmp/ntsb
```

This rewrites `data/*.json`. Commit the result and the next deploy picks it up.
