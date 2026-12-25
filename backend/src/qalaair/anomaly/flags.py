"""Data flags on hourly PM values: spike, flatline, impossible and divergence.

Each rule has its own flag and its own threshold, published on the methodology page. A flag marks
an hour for a person to check. It never edits, drops or replaces a value: every function here
reads its input and returns new objects.

The MAD z score uses the median and the median absolute deviation (MAD), scaled by 1.4826 so that it
matches the standard deviation for normal data. One µg/m³ is added to the scale so that a week
of near-identical readings does not turn a small change into a large z.
"""

import numpy as np
import pandas as pd

SPIKE_Z = 5.0
SPIKE_DAYS = 7
SPIKE_MIN_DAYS = 4
FLATLINE_HOURS = 6
DIVERGENCE_Z = 3.0
DIVERGENCE_HOURS = 3
DIVERGENCE_MIN_STATIONS = 3
# Two instruments, or two channels of one, disagree by a few µg/m³ in clean air. PM2.5 is part of
# PM10, so PM2.5 above PM10 by more than this cannot be real.
PM_NOISE_UGM3 = 5.0
MAD_SCALE = 1.4826
SCALE_FLOOR_UGM3 = 1.0

ONE_HOUR = pd.Timedelta("1h")


def _mad_scale(mad):
    return MAD_SCALE * mad + SCALE_FLOOR_UGM3


def _runs(mask: pd.Series, min_len: int) -> pd.Series:
    """True for every hour inside a run of at least min_len consecutive True hours.

    A run breaks wherever the mask changes and wherever an hour is missing from the index.
    """
    m = mask.fillna(False).astype(bool)
    if m.empty:
        return m
    breaks = m.index.to_series().diff().ne(ONE_HOUR) | m.ne(m.shift(fill_value=False))
    length = m.groupby(breaks.cumsum()).transform("size")
    return (m & (length >= min_len)).rename(mask.name)


def spike(x: pd.Series) -> tuple[pd.Series, pd.Series]:
    """Hours whose value sits more than SPIKE_Z MAD z score above the same hour on the previous 7 days.

    Needs at least 4 of those 7 hours. Looks backwards only, so a flag never depends on later data.
    Returns (flag, z); z is NaN where the week is too thin to judge.
    """
    past = pd.concat(
        {d: x.reindex(x.index - pd.Timedelta(days=d)).set_axis(x.index) for d in range(1, SPIKE_DAYS + 1)},
        axis=1,
    )
    enough = past.notna().sum(axis=1) >= SPIKE_MIN_DAYS
    med = past.median(axis=1, skipna=True)
    mad = past.sub(med, axis=0).abs().median(axis=1, skipna=True)
    z = ((x - med) / _mad_scale(mad)).where(enough & x.notna())
    return (z > SPIKE_Z).rename(x.name), z.rename(x.name)


def flatline(x: pd.Series) -> pd.Series:
    """Every hour inside a run of FLATLINE_HOURS or more consecutive hours with the same value."""
    present = x.notna()
    same_as_previous = x.eq(x.shift()) & x.index.to_series().diff().eq(ONE_HOUR)
    # A run starts at a value that differs from the one before; equal neighbours continue it.
    starts = ~same_as_previous
    run_id = starts.cumsum()
    length = present.groupby(run_id).transform("sum")
    return (present & (length >= FLATLINE_HOURS)).rename(x.name)


def impossible(pm25: pd.Series, pm10: pd.Series | None = None) -> pd.DataFrame:
    """Per hour of pm25: reason 'negative', 'pm25_above_pm10', or None.

    Also works on a PM10 series alone, for negatives. `excess` is how far PM2.5 sits above PM10.
    """
    reason = pd.Series([None] * len(pm25), index=pm25.index, dtype="object")
    excess = pd.Series(np.nan, index=pm25.index)
    if pm10 is not None:
        paired = pm10.reindex(pm25.index)
        excess = pm25 - paired
        reason[excess > PM_NOISE_UGM3] = "pm25_above_pm10"
    reason[pm25 < 0] = "negative"
    return pd.DataFrame({"reason": reason, "excess": excess})


def divergence(wide: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Stations more than DIVERGENCE_Z MAD z score from the network median for DIVERGENCE_HOURS or more hours.

    `wide` has one column per station and one row per hour. An hour needs at least three stations
    reporting. Returns (flag, z), both shaped like `wide`.
    """
    reporting = wide.notna().sum(axis=1)
    med = wide.median(axis=1, skipna=True)
    mad = wide.sub(med, axis=0).abs().median(axis=1, skipna=True)
    z = wide.sub(med, axis=0).div(_mad_scale(mad), axis=0)
    z = z.where(reporting.ge(DIVERGENCE_MIN_STATIONS), axis=0)
    far = z.abs() > DIVERGENCE_Z
    flags = pd.DataFrame({c: _runs(far[c], DIVERGENCE_HOURS) for c in wide.columns}, index=wide.index)
    return flags[wide.columns], z


def _load_hourly(s) -> tuple[pd.DataFrame, pd.DataFrame]:
    from sqlalchemy import text

    obs = pd.read_sql(
        text(
            """
            select m.sensor_id, date_trunc('hour', m.measured_at) as hour, avg(m.value) as value
            from measurement m join sensor se on se.id = m.sensor_id
            where se.parameter in ('pm25', 'pm10') and m.value is not null and m.value <> 'NaN'::float
              and m.quality_flag <> 'invalid'
            group by 1, 2
            """
        ),
        s.connection(),
    )
    sensors = pd.read_sql(
        text(
            """
            select se.id as sensor_id, se.station_id, se.parameter from sensor se
            join station st on st.id = se.station_id
            where se.parameter in ('pm25', 'pm10') and st.sensor_class <> 'weather'
            """
        ),
        s.connection(),
    )
    obs["hour"] = pd.to_datetime(obs["hour"], utc=True)
    return obs, sensors


def run_flags(s) -> dict[str, int]:
    """Recompute every flag from the stored readings. Readings marked invalid on ingest are left out:
    the quality rules have already said why."""
    from sqlalchemy import delete
    from sqlalchemy.dialects.postgresql import insert

    from qalaair.models import DataFlag

    obs, sensors = _load_hourly(s)
    found: list[dict] = []
    series = {sid: g.set_index("hour")["value"].sort_index() for sid, g in obs.groupby("sensor_id")}
    param = sensors.set_index("sensor_id")["parameter"].to_dict()

    for sid, x in series.items():
        flags, z = spike(x)
        found += [
            dict(sensor_id=int(sid), hour=t, rule="spike", value=float(x[t]), score=float(z[t]), detail={})
            for t in flags[flags].index
        ]
        flat = flatline(x)
        found += [
            dict(sensor_id=int(sid), hour=t, rule="flatline", value=float(x[t]), score=None, detail={})
            for t in flat[flat].index
        ]

    for _, group in sensors.groupby("station_id"):
        by_param = dict(zip(group.parameter, group.sensor_id, strict=False))
        pm25_id, pm10_id = by_param.get("pm25"), by_param.get("pm10")
        for sid in (pm25_id, pm10_id):
            if sid is None or sid not in series:
                continue
            paired = series.get(pm10_id) if sid == pm25_id and pm10_id is not None else None
            imp = impossible(series[sid], paired)
            hits = imp[imp.reason.notna()]
            found += [
                dict(
                    sensor_id=int(sid),
                    hour=t,
                    rule="impossible",
                    value=float(series[sid][t]),
                    score=None if np.isnan(r.excess) else round(float(r.excess), 2),
                    detail={"reason": r.reason},
                )
                for t, r in hits.iterrows()
            ]

    pm25_ids = [sid for sid in series if param.get(sid) == "pm25"]
    if pm25_ids:
        wide = pd.DataFrame({sid: series[sid] for sid in pm25_ids}).sort_index()
        wide = wide.asfreq("1h")
        flags, z = divergence(wide)
        med = wide.median(axis=1, skipna=True)
        for sid in pm25_ids:
            col = flags[sid]
            found += [
                dict(
                    sensor_id=int(sid),
                    hour=t,
                    rule="divergence",
                    value=float(wide.at[t, sid]),
                    score=round(float(z.at[t, sid]), 2),
                    detail={"network_median": round(float(med[t]), 1)},
                )
                for t in col[col].index
            ]

    s.execute(delete(DataFlag))
    for i in range(0, len(found), 5000):
        s.execute(insert(DataFlag).values(found[i : i + 5000]).on_conflict_do_nothing())
    s.commit()
    counts = {rule: 0 for rule in ("spike", "flatline", "impossible", "divergence")}
    for f in found:
        counts[f["rule"]] += 1
    return counts
