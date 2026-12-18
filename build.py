"""Netlify build entrypoint: render the static NTSB report site into public/."""

from ntsb_reports.site import build

if __name__ == "__main__":
    build()
