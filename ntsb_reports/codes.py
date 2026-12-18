"""Code tables used by the reports.

Meanings come from the NTSB data dictionary shipped inside the MDB files
(table ``eADMSPUB_DataDictionary`` for 1982-present, ``ct_Pre1982`` for
1962-1981). These are the same definitions documented in ``codman.pdf``.
"""

# events.ev_type  (InvestigationType)
EVENT_TYPES = {
    "ACC": "Accident",
    "INC": "Incident",
}

# events.ev_highest_injury - ordered most to least severe
INJURY_LEVELS = {
    "FATL": "Fatal",
    "SERS": "Serious",
    "MINR": "Minor",
    "NONE": "None",
    "UNK": "Unknown",
}

# aircraft.damage - ordered most to least severe
DAMAGE_LEVELS = {
    "DEST": "Destroyed",
    "SUBS": "Substantial",
    "MINR": "Minor",
    "NONE": "None",
    "UNK": "Unknown",
}

INJURY_ORDER = list(INJURY_LEVELS)
DAMAGE_ORDER = list(DAMAGE_LEVELS)

# ---------------------------------------------------------------------------
# Pre-1982 (tblFirstHalf) code translations onto the modern codes
# ---------------------------------------------------------------------------

# ACC_INC_CLASS: A/B/F/G are accidents, C/D/E/H/I/J are incidents
PRE1982_EVENT_TYPE = {
    "A": "ACC", "B": "ACC", "F": "ACC", "G": "ACC",
    "C": "INC", "D": "INC", "E": "INC", "H": "INC", "I": "INC", "J": "INC",
}

# INJURY_INDEX
PRE1982_INJURY = {"F": "FATL", "C": "SERS", "M": "MINR", "N": "NONE", "Z": "UNK"}

# ACFT_ADAMG
PRE1982_DAMAGE = {"D": "DEST", "S": "SUBS", "M": "MINR", "N": "NONE", "Z": "UNK"}


def worst_damage(codes):
    """Return the most severe damage code among the aircraft in one event."""
    best = None
    for code in codes:
        code = code if code in DAMAGE_LEVELS else "UNK"
        if best is None or DAMAGE_ORDER.index(code) < DAMAGE_ORDER.index(best):
            best = code
    return best or "UNK"
