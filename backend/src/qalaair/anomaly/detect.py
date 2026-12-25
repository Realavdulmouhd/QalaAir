"""Anomaly detection over stored observations and backtest forecasts.

Four kinds, never merged:
  environmental  unusual level confirmed by independent nearby sensors in the same hour
  measurement    pattern that points at the instrument: stuck output, or a drifting ratio to
                 the reference monitor
  model          backtest forecast missed far outside its own interval
  data_quality   gaps, and unusual readings we cannot attribute: no neighbours reporting, or a
                 spike neighbours did not see (local source or fault; the data cannot tell)

A spike with no neighbour data is NOT called pollution and NOT called a fault: it is a
data_quality item for a person to check.
"""

from collections import defaultdict

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sqlalchemy import delete, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from qalaair.models import Anomaly

SPIKE_Z = 6.0
SPIKE_MIN = 50.0  # ug/m3; ignore "spikes" from 2 to 9 in clean air
NEIGHBOUR_KM = 5.0
STUCK_RUN = {"reference": 12, "low_cost": 6}
GAP_HOURS = 6


def _load(s: Session) -> tuple[pd.DataFrame, pd.DataFrame]:
    obs = pd.read_sql(
        text(
            """
            select m.sensor_id, date_trunc('hour', m.measured_at) as hour, avg(m.value) as value
            from measurement m join sensor se on se.id = m.sensor_id
            where se.parameter = 'pm25' and m.quality_flag <> 'invalid'
            group by 1, 2
            """
        ),
        s.connection(),
    )
    sensors = pd.read_sql(
        text(
            """
            select se.id as sensor_id, st.sensor_class, st.source_station_id, st.lat, st.lon
            from sensor se join station st on st.id = se.station_id where se.parameter = 'pm25'
            """
        ),
        s.connection(),
    )
    obs["hour"] = pd.to_datetime(obs["hour"], utc=True)
    return obs, sensors


def _haversine_km(lat1, lon1, lat2, lon2):
    p1, p2 = np.radians(lat1), np.radians(lat2)
    dphi, dl = p2 - p1, np.radians(lon2 - lon1)
    a = np.sin(dphi / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
    return 6371.0 * 2 * np.arcsin(np.sqrt(a))


def neighbours(sensors: pd.DataFrame, km: float = NEIGHBOUR_KM) -> dict[int, list[int]]:
    near = defaultdict(list)
    rows = sensors.to_dict("records")
    for a in rows:
        for b in rows:
            if a["sensor_id"] != b["sensor_id"] and _haversine_km(a["lat"], a["lon"], b["lat"], b["lon"]) <= km:
                near[a["sensor_id"]].append(b["sensor_id"])
    return near


def mad_z(series: pd.Series, window: str = "72h") -> pd.Series:
    """Causal z-score from the median and MAD: compares each hour with the trailing window only."""
    prior = series.shift(1)
    med = prior.rolling(window, min_periods=24).median()
    mad = (prior - med).abs().rolling(window, min_periods=24).median()
    return (series - med) / (1.4826 * mad + 1.0)


def stuck_runs(series: pd.Series, min_run: int) -> list[tuple[pd.Timestamp, int, float]]:
    """Runs of identical non-zero values on consecutive hours."""
    s = series.dropna()
    if s.empty:
        return []
    consecutive = s.index.to_series().diff().ne(pd.Timedelta("1h"))
    changed = s.ne(s.shift()) | consecutive
    grp = changed.cumsum()
    runs = []
    for _, g in s.groupby(grp):
        if len(g) >= min_run and g.iloc[0] > 0:
            runs.append((g.index[0], len(g), float(g.iloc[0])))
    return runs


def gaps(series: pd.Series, min_hours: int = GAP_HOURS) -> list[tuple[pd.Timestamp, int]]:
    idx = series.dropna().index
    if len(idx) < 2:
        return []
    d = idx.to_series().diff().dt.total_seconds().div(3600)
    return [(idx[i - 1], int(h) - 1) for i, h in enumerate(d) if i > 0 and h - 1 >= min_hours]


def classify_spike(value: float, hour, neigh_values: list[float]) -> tuple[str, dict]:
    vals = [v for v in neigh_values if v is not None and not np.isnan(v)]
    if not vals:
        return "data_quality", {"reason": "uncorroborated_spike", "neighbours_reporting": 0}
    med = float(np.median(vals))
    detail = {"neighbours_reporting": len(vals), "neighbour_median": round(med, 1)}
    if med >= 0.5 * value:
        return "environmental", {**detail, "reason": "corroborated_by_neighbours"}
    # Neighbours did not see it: a very local source (a stove, a fire, traffic) or a sensor fault.
    # The data cannot tell which, so it goes to a person to check rather than being called either.
    return "data_quality", {**detail, "reason": "isolated_spike_local_source_or_fault"}


def run_detection(s: Session) -> dict:
    obs, sensors = _load(s)
    wide = obs.pivot_table(index="hour", columns="sensor_id", values="value")
    wide = wide.asfreq("1h")
    cls = sensors.set_index("sensor_id")["sensor_class"].to_dict()
    neigh = neighbours(sensors)
    found: list[dict] = []

    for sid in wide.columns:
        x = wide[sid]
        z = mad_z(x)
        for hour in z[(z > SPIKE_Z) & (x > SPIKE_MIN)].index:
            kind, detail = classify_spike(x[hour], hour, [wide.at[hour, n] for n in neigh.get(sid, []) if n in wide])
            found.append(
                dict(
                    sensor_id=int(sid),
                    measured_at=hour,
                    kind=kind,
                    method="mad_z_spike",
                    score=float(z[hour]),
                    detail={**detail, "value": round(float(x[hour]), 1)},
                )
            )
        for start, n, v in stuck_runs(x, STUCK_RUN.get(cls.get(sid), 6)):
            found.append(
                dict(
                    sensor_id=int(sid),
                    measured_at=start,
                    kind="measurement",
                    method="stuck_value",
                    score=float(n),
                    detail={"run_hours": n, "value": v},
                )
            )
        for start, n in gaps(x):
            found.append(
                dict(
                    sensor_id=int(sid),
                    measured_at=start,
                    kind="data_quality",
                    method="gap",
                    score=float(n),
                    detail={"missing_hours": n},
                )
            )

    found += _ratio_drift(wide, sensors)
    found += _isolation_forest(wide, sensors)
    found += _model_misses(s)

    s.execute(delete(Anomaly))
    for i in range(0, len(found), 5000):
        s.execute(insert(Anomaly).values(found[i : i + 5000]).on_conflict_do_nothing())
    s.commit()
    summary = defaultdict(int)
    for f in found:
        summary[f"{f['kind']}:{f['method']}"] += 1
    return dict(sorted(summary.items()))


def _ratio_drift(wide: pd.DataFrame, sensors: pd.DataFrame) -> list[dict]:
    """Monthly median ratio low-cost / reference. A month far from the sensor's usual ratio
    suggests calibration drift or a changed environment around the sensor."""
    ref = sensors[sensors.sensor_class == "reference"].sensor_id.tolist()
    if not ref or ref[0] not in wide:
        return []
    r = wide[ref[0]]
    drifts = []
    for sid in sensors[sensors.sensor_class == "low_cost"].sensor_id:
        if sid not in wide:
            continue
        both = pd.DataFrame({"lc": wide[sid], "ref": r}).dropna()
        both = both[both.ref >= 10]  # ratios are meaningless near zero
        if len(both) < 200:
            continue
        monthly = (both.lc / both.ref).groupby(both.index.tz_convert(None).to_period("M")).agg(["median", "count"])
        monthly = monthly[monthly["count"] >= 72]
        if len(monthly) < 4:
            continue
        typical = monthly["median"].median()
        for period, row in monthly.iterrows():
            dev = row["median"] / typical
            if dev > 1.5 or dev < 1 / 1.5:
                drifts.append(
                    dict(
                        sensor_id=int(sid),
                        measured_at=period.to_timestamp().tz_localize("UTC"),
                        kind="measurement",
                        method="ratio_drift",
                        score=float(dev),
                        detail={
                            "month": str(period),
                            "ratio_to_reference": round(row["median"], 2),
                            "typical_ratio": round(typical, 2),
                            "hours": int(row["count"]),
                        },
                    )
                )
    return drifts


def _isolation_forest(wide: pd.DataFrame, sensors: pd.DataFrame) -> list[dict]:
    """Multivariate screen on the low-cost network: value, hourly change, ratio to network median.
    Output is a list to check by hand (data_quality), not a verdict."""
    lc = [c for c in sensors[sensors.sensor_class == "low_cost"].sensor_id if c in wide]
    if len(lc) < 5:
        return []
    net_med = wide[lc].median(axis=1)
    frames = []
    for sid in lc:
        x = wide[sid]
        f = pd.DataFrame(
            {
                "v": np.log1p(x.clip(lower=0)),
                "dv": x.diff(),
                "rel": np.log1p(x.clip(lower=0)) - np.log1p(net_med.clip(lower=0)),
            }
        )
        f["sensor_id"] = sid
        frames.append(f.dropna())
    screened = pd.concat(frames)
    if len(screened) < 1000:
        return []
    X = screened[["v", "dv", "rel"]]
    iso = IsolationForest(n_estimators=200, contamination=0.001, random_state=7).fit(X)
    screened = screened.assign(score=-iso.score_samples(X), flag=iso.predict(X))
    return [
        dict(
            sensor_id=int(r.sensor_id),
            measured_at=ts,
            kind="data_quality",
            method="isolation_forest",
            score=float(r.score),
            detail={"log_value": round(r.v, 2), "change": round(r.dv, 1), "log_ratio_to_network": round(r.rel, 2)},
        )
        for ts, r in screened[screened.flag == -1].iterrows()
    ]


def _model_misses(s: Session) -> list[dict]:
    """Backtest days where the observation fell outside the interval by more than its width."""
    rows = s.execute(
        text(
            """
            select f.target_day, f.horizon, f.value, f.lower, f.upper, f.observed, se.id as sensor_id
            from forecast f
            join model_version mv on mv.id = f.model_version_id
            join sensor se on se.station_id = f.station_id and se.parameter = f.parameter
            where f.kind = 'backtest' and mv.name = 'lightgbm' and f.horizon = 1
              and mv.id = (select max(id) from model_version where name = 'lightgbm')
            """
        )
    ).all()
    misses = []
    for r in rows:
        width = r.upper - r.lower
        miss = max(r.lower - r.observed, r.observed - r.upper, 0)
        if width > 0 and miss > width:
            misses.append(
                dict(
                    sensor_id=r.sensor_id,
                    measured_at=r.target_day,
                    kind="model",
                    method="interval_miss_h1",
                    score=float(miss / width),
                    detail={
                        "forecast": round(r.value, 1),
                        "observed": round(r.observed, 1),
                        "interval": [round(r.lower, 1), round(r.upper, 1)],
                    },
                )
            )
    return misses
