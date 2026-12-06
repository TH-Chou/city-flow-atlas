"""Build aligned fare and duration sums, an hourly city reference and a printable figure."""
import gzip
import json
from month_data import DATA, SHARED, month_config

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

MONTH, START, END, OUT = month_config()


def read_trips(manifest):
    pu, do = "tpep_pickup_datetime", "tpep_dropoff_datetime"
    df = pd.read_parquet(DATA / f"yellow_tripdata_{MONTH}.parquet", columns=[
        pu, do, "PULocationID", "DOLocationID", "trip_distance", "fare_amount"])
    seconds = (df[do] - df[pu]).dt.total_seconds()
    zones = list(map(int, manifest["zones"]))
    keep = (df[pu].between(START, END, inclusive="left")
            & df.PULocationID.isin(zones) & df.DOLocationID.isin(zones)
            & seconds.between(0, 86400, inclusive="right")
            & df.trip_distance.gt(0) & df.fare_amount.gt(0))
    clean = df.loc[keep, [pu, do, "PULocationID", "DOLocationID"]].copy()
    clean["seconds"] = seconds[keep].round().astype("int64")
    clean["cents"] = (df.loc[keep, "fare_amount"] * 100).round().astype("int64")
    assert len(clean) == manifest["retained"]
    return clean


def reference_chart(ref, label, destination):
    plt.rcParams.update({"font.family": "DejaVu Serif", "svg.fonttype": "none",
                          "axes.spines.top": False, "axes.spines.right": False,
                          "axes.spines.left": False, "axes.edgecolor": "#adb8b6",
                          "text.color": "#203239", "axes.labelcolor": "#203239"})
    fig, axes = plt.subplots(2, 1, figsize=(9, 5.4), sharex=True)
    fig.subplots_adjust(left=.095, right=.97, top=.8, bottom=.15, hspace=.38)
    fig.text(.095, .90, "The city by the hour", fontsize=24)
    fig.text(.095, .84, f"New York yellow taxis   /   {label}   /   All five boroughs", fontsize=10)
    for clock, color, style in [("pickup", "#ad4627", "-"), ("dropoff", "#32616b", "--")]:
        df = pd.DataFrame(ref[clock])
        axes[0].plot(df.index, 100 * df.trips / df.trips.sum(), style, color=color, label=clock.title())
        axes[1].plot(df.index, df.seconds / df.trips / 60, style, color=color)
    for ax, title in zip(axes, ["Share of trips (%)", "Mean trip duration (min)"]):
        ax.set_title(title, loc="left", fontsize=11)
        ax.grid(axis="y", color="#e2e6e3")
        ax.tick_params(length=0, colors="#3f555b", labelsize=9)
        ax.set_ylim(bottom=0)
        ax.set_xlim(0, 23)
    axes[0].legend(frameon=False, loc="upper left", ncols=2)
    ticks = [0, 3, 6, 9, 12, 15, 18, 21, 23]
    axes[1].set_xticks(ticks, [f"{h:02d}:00" for h in ticks])
    fig.text(.095, .05, "NYC TLC trip records. Hour follows the selected clock, New York local time.", fontsize=9)
    fig.savefig(destination, metadata={"Date": None})
    plt.close(fig)


def build():
    manifest = json.loads((OUT / "manifest.json").read_text())
    clean = read_trips(manifest)
    base = manifest["base"]
    ref = {}
    for clock, stamp in [("pickup", "tpep_pickup_datetime"), ("dropoff", "tpep_dropoff_datetime")]:
        df = clean.loc[clean[stamp] < END].copy()
        hour = (df[stamp].dt.day.astype("int64") - 1) * 24 + df[stamp].dt.hour
        key = (hour * base + df.PULocationID) * base + df.DOLocationID
        sums = df.groupby(key, sort=True).agg(trips=("cents", "size"), cents=("cents", "sum"), seconds=("seconds", "sum"))
        counts = np.frombuffer(gzip.decompress((OUT / f"{clock}.bin.gz").read_bytes()), "<u4").reshape(-1, 2)
        np.testing.assert_array_equal(sums.index, counts[:, 0])
        np.testing.assert_array_equal(sums.trips, counts[:, 1])
        measures = sums[["cents", "seconds"]].to_numpy()
        assert measures.min() >= 0 and measures.max() <= np.iinfo("uint32").max
        (OUT / f"{clock}-metrics.bin.gz").write_bytes(gzip.compress(measures.astype("<u4").tobytes(), compresslevel=6, mtime=0))
        reference = df.groupby(hour % 24).agg(trips=("cents", "size"), cents=("cents", "sum"), seconds=("seconds", "sum"))
        ref[clock] = reference.to_dict("records")
        print(clock, len(df), "cents", int(df.cents.sum()), "seconds", int(df.seconds.sum()))
        if clock == "pickup" and MONTH == "2024-07":
            chelsea = df.loc[(df.PULocationID == 246) & hour.between(94, 95)]
            print("July 4 West Chelsea", len(chelsea), "cents", int(chelsea.cents.sum()), "seconds", int(chelsea.seconds.sum()))
    (OUT / "hourly-reference.json").write_text(json.dumps(ref, separators=(",", ":")))
    filename = "july-hourly-reference.svg" if MONTH == "2024-07" else "hourly-reference.svg"
    reference_chart(ref, START.strftime("%B %Y"), OUT / filename)
    paths = [SHARED / "hourly-reference.json", SHARED / "2026-09" / "hourly-reference.json"]
    if all(path.exists() for path in paths):
        first, second = (json.loads(path.read_text()) for path in paths)
        pooled = {clock: [{k: a[k] + b[k] for k in a} for a, b in zip(first[clock], second[clock])]
                  for clock in first}
        reference_chart(pooled, "July 2024 + September 2026", SHARED / "combined-hourly-reference.svg")


if __name__ == "__main__":
    build()
