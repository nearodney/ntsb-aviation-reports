"""Reference data for the airport accident map (report 2)."""

import math
import re

# ICAO -> reference point and the patterns used to recognise the airport.
# ``ids``   : values seen in events.ev_nr_apt_id (FAA 3-letter or ICAO form)
# ``names`` : regex applied to the airport name when no identifier is recorded
#             (always the case for 1962-1981 records)
# ``cities``: regex the event city/location must match for a name-based match
AIRPORTS = {
    "KATL": {
        "name": "Hartsfield-Jackson Atlanta International",
        "city": "Atlanta, GA",
        "lat": 33.6367, "lon": -84.4281,
        "ids": {"ATL", "KATL"},
        "names": r"HARTSFIELD|^ATLANTA( MUNI(CIPAL)?| INTL| INTERNATIONAL)?$",
        "cities": r"ATLANTA.*(GA|GEORGIA)|^ATLANTA$",
    },
    "KJFK": {
        "name": "John F. Kennedy International",
        "city": "New York, NY",
        "lat": 40.6398, "lon": -73.7789,
        "ids": {"JFK", "KJFK"},
        "names": r"KENNEDY|\bJ\.? ?F\.? ?K\b|J\.F\.K|IDLEWILD|NEW YORK INTL",
        "cities": r"JAMAICA|NEW YORK|QUEENS",
    },
    "KDEN": {
        "name": "Denver International",
        "city": "Denver, CO",
        "lat": 39.8617, "lon": -104.6731,
        "ids": {"DEN", "KDEN"},
        "names": r"STAPLETON|STAPELTON|DENVER INT",
        "cities": r"DENVER.*(CO|COLO)",
        # Stapleton International carried the DEN identifier until it closed
        # on 1995-02-28, when Denver International opened.
        "historic": {"before": "1995-02-28", "name": "Stapleton International (former DEN)",
                     "lat": 39.7744, "lon": -104.8792},
    },
    "KLAX": {
        "name": "Los Angeles International",
        "city": "Los Angeles, CA",
        "lat": 33.9425, "lon": -118.4081,
        "ids": {"LAX", "KLAX"},
        "names": r"LOS ?ANGELES INT|^LOS ANGELES$",
        "cities": r"LOS ANGELES",
    },
    "KSEA": {
        "name": "Seattle-Tacoma International",
        "city": "Seattle, WA",
        "lat": 47.4490, "lon": -122.3093,
        "ids": {"SEA", "KSEA"},
        "names": r"SEATTLE[- ]?TACOMA|SEA[- ]?TAC",
        "cities": r"SEATTLE|TACOMA|SEATAC|SEA-TAC",
    },
}

ICAO_LIST = list(AIRPORTS)

# An event coordinate further than this from the airport reference point is
# treated as a data-entry error and the event is drawn at the airport instead.
MAX_SNAP_KM = 25.0

_ID_TO_ICAO = {i: icao for icao, a in AIRPORTS.items() for i in a["ids"]}
_NAME_RE = {icao: re.compile(a["names"]) for icao, a in AIRPORTS.items()}
_CITY_RE = {icao: re.compile(a["cities"]) for icao, a in AIRPORTS.items()}


def match_airport(apt_id, apt_name, city, country=None):
    """Return the ICAO code of a target airport this event belongs to, or None."""
    if apt_id:
        key = apt_id.strip().upper()
        icao = _ID_TO_ICAO.get(key)
        if icao and (len(key) == 4 or country in (None, "", "USA")):
            return icao
        if key not in ("", "NONE", "N/A", "NA", "PVT", "UNK"):
            return None  # a real, different identifier was recorded
    if apt_name and city:
        name = " ".join(apt_name.upper().split())
        city = city.upper()
        for icao, pattern in _NAME_RE.items():
            if pattern.search(name) and _CITY_RE[icao].search(city):
                return icao
    return None


def reference_point(icao, date_iso):
    """Reference lat/lon for an airport on a given date (handles old DEN)."""
    a = AIRPORTS[icao]
    hist = a.get("historic")
    if hist and date_iso and date_iso < hist["before"]:
        return hist["lat"], hist["lon"]
    return a["lat"], a["lon"]


def haversine_km(lat1, lon1, lat2, lon2):
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def parse_dms(value, is_lon):
    """Parse NTSB 'DDMMSSN' / 'DDDMMSSW' strings into decimal degrees."""
    if not value:
        return None
    s = str(value).strip().upper()
    m = re.fullmatch(r"(\d+)([NSEW])", s)
    if not m:
        return None
    digits, hemi = m.groups()
    width = 3 if is_lon else 2
    digits = digits.zfill(width + 4)
    try:
        deg = int(digits[:-4]); mins = int(digits[-4:-2]); secs = int(digits[-2:])
    except ValueError:
        return None
    if mins >= 60 or secs >= 60:
        return None
    val = deg + mins / 60 + secs / 3600
    return -val if hemi in "SW" else val
