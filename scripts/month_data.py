"""Locate a TLC source month and its browser assets."""
import argparse
from calendar import monthrange
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT.parent / "data"
SHARED = ROOT / "public" / "data"


def month_config():
    parser = argparse.ArgumentParser()
    parser.add_argument("--month", choices=["2024-07", "2026-09"], default="2024-07")
    key = parser.parse_args().month
    start = datetime.strptime(key, "%Y-%m")
    end = start + timedelta(days=monthrange(start.year, start.month)[1])
    out = SHARED if key == "2024-07" else SHARED / key
    out.mkdir(parents=True, exist_ok=True)
    return key, start, end, out
