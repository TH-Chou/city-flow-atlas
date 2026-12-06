"""Aggregate TLC trips and preserve source zone geometry in geographic coordinates."""
from array import array
from collections import Counter, defaultdict
from datetime import timedelta
import csv
import gzip
import json
import sys

from month_data import DATA, SHARED, month_config
import pyarrow.parquet as pq

MONTH, MONTH_START, MONTH_END, OUT = month_config()
BASE = 266
BOROUGHS = {"Bronx", "Brooklyn", "Manhattan", "Queens", "Staten Island"}


def write_json(name, obj):
    (OUT / name).write_text(json.dumps(obj, separators=(",", ":")), encoding="utf8")


def prepare():
    with (DATA / "taxi_zone_lookup.csv").open() as f:
        zones = {int(z["LocationID"]): {"name": z["Zone"], "borough": z["Borough"]}
                 for z in csv.DictReader(f) if z["Borough"] in BOROUGHS}
    if OUT == SHARED:
        prepare_geography(zones)
    aggregate(zones)


def prepare_geography(zones):
    geometry = defaultdict(list)
    for feature in json.loads((DATA / "nyc_taxi_zones.geojson").read_text())["features"]:
        zid = int(feature["properties"]["locationid"])
        if zid in zones:
            for polygon in feature["geometry"]["coordinates"]:
                geometry[zid].append([[[round(x, 5), round(y, 5)] for x, y in ring] for ring in polygon])
    write_json("zones.json", {"type": "FeatureCollection", "features": [
        {"type":"Feature", "id":z, "properties":zones[z], "geometry":{"type":"MultiPolygon","coordinates":coords}}
        for z, coords in geometry.items()]})
    with (DATA / "Minard.troops.csv").open() as f:
        write_json("minard.json", [[float(r["long"]), float(r["lat"]), int(r["survivors"]),
                                     r["direction"], int(r["group"])] for r in csv.DictReader(f)])


def aggregate(zones):
    source = pq.ParquetFile(DATA / f"yellow_tripdata_{MONTH}.parquet")
    clocks = {"pickup": Counter(), "dropoff": Counter()}
    kept = 0
    for batch in source.iter_batches(batch_size=65536, columns=["tpep_pickup_datetime", "tpep_dropoff_datetime",
                                              "PULocationID", "DOLocationID", "trip_distance", "fare_amount"]):
        for start, end, o, d, dist, fare in zip(*(c.to_pylist() for c in batch.columns)):
            if (start is None or not MONTH_START <= start < MONTH_END or o not in zones or d not in zones
                    or end is None or not timedelta(0) < end-start <= timedelta(days=1)
                    or dist is None or not dist > 0 or fare is None or not fare > 0):
                continue
            kept += 1
            for clock, dt in (("pickup", start), ("dropoff", end)):
                if dt < MONTH_END:
                    hour = (dt.day-1)*24 + dt.hour
                    clocks[clock][(hour*BASE+o)*BASE+d] += 1
    counts = {}
    for clock, groups in clocks.items():
        pairs = array("I")
        assert pairs.itemsize == 4
        for key in sorted(groups):
            pairs.extend((key, groups[key]))
        if sys.byteorder != "little":
            pairs.byteswap()
        (OUT / (clock+".bin.gz")).write_bytes(gzip.compress(pairs.tobytes(), compresslevel=6, mtime=0))
        counts[clock] = sum(groups.values())
        print(clock, len(groups), counts[clock])
    assert counts["pickup"] == kept > 0
    write_json("manifest.json", {"raw":source.metadata.num_rows, "retained":kept, "counts":counts,
                                 "base":BASE, "zones":zones, "month":MONTH, "hours":(MONTH_END-MONTH_START).days * 24})


if __name__ == "__main__":
    prepare()
