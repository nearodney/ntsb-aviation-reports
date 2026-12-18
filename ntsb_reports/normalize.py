"""Light normalisation of the free-text acft_make / acft_model columns.

The raw columns are typed in by investigators, so the same manufacturer shows
up as e.g. ``Cessna``, ``CESSNA`` and ``CESSNA AIRCRAFT CO``. We upper-case,
collapse whitespace, strip corporate suffixes and apply a short alias list so
that the make:model pulldown is usable. Models are only upper-cased and
trimmed, so model variants (737-2H4 vs 737-200) stay as recorded.
"""

import re

_SUFFIXES = {
    "INC", "CO", "CORP", "CORPORATION", "COMPANY", "LTD", "LLC", "LIMITED",
    "AIRCRAFT", "AIRCRAFTS", "ACFT", "AIRPLANE", "AIRPLANES", "HELICOPTER", "HELICOPTERS",
    "INDUSTRIES", "INDUSTRIE", "MFG", "MANUFACTURING", "GMBH", "SA", "SAS", "AG",
    "SPA", "S.A.", "S.P.A.", "DESIGN", "INTERNATIONAL", "INTL", "OF", "USA",
    "AVIATION", "&",
}

_ALIASES = {
    "BEECHCRAFT": "BEECH",
    "RAYTHEON BEECH": "BEECH",
    "HAWKER BEECHCRAFT": "BEECH",
    "MC DONNELL DOUGLAS": "MCDONNELL DOUGLAS",
    "MCDONNELL-DOUGLAS": "MCDONNELL DOUGLAS",
    "DEHAVILLAND": "DE HAVILLAND",
    "DE HAVILAND": "DE HAVILLAND",
    "BOEING COMMERCIAL": "BOEING",
    "BOEING COMMERCIAL AIRPLANE GRO": "BOEING",
    "BOEING COMMERCIAL AIRPLANE GROUP": "BOEING",
    "THE BOEING": "BOEING",
    "AIRBUS INDUSTRIES": "AIRBUS",
    "CIRRUS": "CIRRUS",
    "ROBINSON HELICOPTER": "ROBINSON",
    "BELL HELICOPTER TEXTRON": "BELL",
    "BELL HELICOPTER": "BELL",
    "BELL TEXTRON": "BELL",
    "PIPER AIRCRAFT": "PIPER",
    "CESSNA AIRCRAFT": "CESSNA",
    "MOONEY AIRPLANE": "MOONEY",
    "GRUMMAN AMERICAN": "GRUMMAN AMERICAN",
    "EMBRAER-EMPRESA BRASILEIRA DE": "EMBRAER",
    "EMBRAER S A": "EMBRAER",
    "BOMBARDIER INC": "BOMBARDIER",
    "AERO COMDR": "AERO COMMANDER",
    "ROCKWELL COMMANDER": "ROCKWELL",
}

_WS = re.compile(r"\s+")


def norm_make(raw):
    if not raw:
        return None
    s = _WS.sub(" ", str(raw).upper().replace(",", " ").replace(".", " ")).strip(" -/")
    if not s:
        return None
    if s.startswith("THE "):
        s = s[4:]
    words = s.split(" ")
    while len(words) > 1 and words[-1] in _SUFFIXES:
        words.pop()
    s = " ".join(words)
    return _ALIASES.get(s, s)


def norm_model(raw):
    if not raw:
        return None
    s = _WS.sub(" ", str(raw).upper()).strip()
    return s or None
