"""NTSB aviation accident demo reports.

The package has two halves:

* ``ntsb_reports.etl``  - reads the raw NTSB Microsoft Access (.mdb) files and
  writes small, pre-aggregated JSON report datasets into ``data/``.
* ``ntsb_reports.site`` - renders the static demo website from ``templates/``
  and ``data/`` into ``public/`` (run at Netlify build time via ``build.py``).
"""

__version__ = "1.0.0"
