"""Endpoints behind the homepage and the dashboard sections.

Same rules as the rest of the API: values come from stored observations only, a missing hour is
absent rather than zero, every block carries its unit and the time of its newest reading, and
low-cost sensors are never mixed into a reference figure.
"""

from datetime import datetime, timedelta
from typing import Annotated, Literal

import numpy as np
import pandas as pd
from fastapi import HTTPException, Query
from sqlalchemy import text

from qalaair.analysis.aqi import PM25_BREAKPOINTS, WHO_2021
from qalaair.anomaly import flags as flag_rules
from qalaair.api.app import (
    DB,
    DELAYED_H,
    DIURNAL_MIN_HOURS,
    FORECAST_MAX_INPUT_AGE_H,
    LIVE_H,
    REFERENCE_STATION,
    Now,
    app,
    cached,
    freshness,
    utc_iso,
)
from qalaair.forecast.features import MIN_HOURS_PER_DAY, daily_means, heating_season, load_hourly, season_of

Parameter = Literal["pm25", "pm10"]
UNIT = "ug/m3"
SECTORS = 16
CALM_MS = 0.5
# PM2.5 classes for the wind rose, at the US EPA 24-hour category edges.
ROSE_EDGES = [0.0, 9.1, 35.5, 55.5, 125.5, float("inf")]
NO_UPPER_AIR = (
    "QalaAir holds surface weather only (GHCNh, WMO 36870). It has no upper-air soundings, so it "
    "cannot measure the depth or strength of temperature inversions and makes no claim about them."
)


@app.get("/api/v1/meta")
def meta():
    """Thresholds the site states on its methodology page. One source for the API and the pages."""
    return {
        "freshness_hours": {"live_below": LIVE_H, "delayed_below": DELAYED_H},
        "forecast_max_input_age_hours": FORECAST_MAX_INPUT_AGE_H,
        "reference_station": REFERENCE_STATION,
        "timezone": "Asia/Almaty",
        "utc_offset": "+05:00",
        "who_2021": WHO_2021,
        "epa_pm25_breakpoints": [{"low": lo, "high": hi, "category": cat} for lo, hi, _, _, cat in PM25_BREAKPOINTS],
        "daily_mean_min_hours": MIN_HOURS_PER_DAY,
        "flags": {
            "spike": {
                "mad_z_above": flag_rules.SPIKE_Z,
                "window_days": flag_rules.SPIKE_DAYS,
                "min_days": flag_rules.SPIKE_MIN_DAYS,
            },
            "flatline": {"same_value_hours": flag_rules.FLATLINE_HOURS},
            "impossible": {"pm25_above_pm10_by_more_than": flag_rules.PM_NOISE_UGM3},
            "divergence": {
                "mad_z_above": flag_rules.DIVERGENCE_Z,
                "min_hours": flag_rules.DIVERGENCE_HOURS,
                "min_stations": flag_rules.DIVERGENCE_MIN_STATIONS,
            },
        },
    }


def _reading(value, at, now) -> dict | None:
    if at is None:
        return None
    return {
        "value": None if value is None else round(float(value), 1),
        "measured_at_utc": utc_iso(at),
        "freshness": freshness(at, now),
    }


@app.get("/api/v1/latest")
def latest(s: DB, now: Now):
    """Newest valid PM2.5 and PM10 reading per monitoring station. A station that has never
    reported a pollutant has null there and reports_<p> false, so a page can say so in words."""
    rows = (
        s.execute(
            text(
                """
        select st.id, st.name, st.provider, st.sensor_class, st.source_id, st.source_station_id,
               ST_X(st.geom) as lon, ST_Y(st.geom) as lat, se.parameter, ss.last_valid_at,
               (select m.value from measurement m where m.sensor_id = se.id and m.quality_flag <> 'invalid'
                  and m.measured_at = ss.last_valid_at limit 1) as value
        from station st
        left join sensor se on se.station_id = st.id and se.parameter in ('pm25', 'pm10')
        left join sensor_stats ss on ss.sensor_id = se.id
        where st.sensor_class <> 'weather'
        order by st.sensor_class desc, st.id
        """
            )
        )
        .mappings()
        .all()
    )
    out: dict[int, dict] = {}
    for r in rows:
        st = out.setdefault(
            r["id"],
            {
                "station_id": r["id"],
                "name": r["name"],
                "provider": r["provider"],
                "sensor_class": r["sensor_class"],
                "corrected": False,
                "source": r["source_id"],
                "source_station_id": r["source_station_id"],
                "coordinates": [r["lon"], r["lat"]],
                "pm25": None,
                "pm10": None,
                "reports_pm25": False,
                "reports_pm10": False,
            },
        )
        if r["parameter"]:
            st[f"reports_{r['parameter']}"] = True
            st[r["parameter"]] = _reading(r["value"], r["last_valid_at"], now)
    return {"unit": UNIT, "stations": list(out.values())}


def _hourly_frame(s, parameter: str, start: datetime, end: datetime) -> pd.DataFrame:
    return pd.read_sql(
        text(
            """
        select st.id as station_id, st.sensor_class, date_trunc('hour', m.measured_at) as hour,
               avg(greatest(m.value, 0)) as value
        from measurement m join sensor se on se.id = m.sensor_id join station st on st.id = se.station_id
        where se.parameter = :p and m.quality_flag <> 'invalid' and m.measured_at > :a and m.measured_at <= :b
          and st.sensor_class <> 'weather'
        group by 1, 2, 3
        """
        ),
        s.connection(),
        params={"p": parameter, "a": start, "b": end},
    )


def _newest(s, parameter: str) -> datetime | None:
    return s.scalar(
        text(
            """select max(ss.last_valid_at) from sensor_stats ss join sensor se on se.id = ss.sensor_id
           where se.parameter = :p"""
        ),
        {"p": parameter},
    )


@app.get("/api/v1/recent")
def recent(s: DB, now: Now, parameter: Parameter = "pm25", hours: Annotated[int, Query(ge=24, le=168)] = 72):
    """The last `hours` before the newest reading of this pollutant: the reference monitor's own
    line, and the hourly median of the low-cost sensors with how many reported."""
    end = _newest(s, parameter)
    if end is None:
        return {
            "parameter": parameter,
            "unit": UNIT,
            "end_utc": None,
            "freshness": freshness(None, now),
            "reference": None,
            "low_cost_median": [],
            "low_cost_stations": 0,
        }
    end = end.replace(minute=0, second=0, microsecond=0)
    df = _hourly_frame(s, parameter, end - timedelta(hours=hours), end + timedelta(hours=1))
    ref = df[df.sensor_class == "reference"].sort_values("hour")
    lc = df[df.sensor_class == "low_cost"]
    med = lc.groupby("hour")["value"].agg(["median", "count"]).sort_index()
    return {
        "parameter": parameter,
        "unit": UNIT,
        "end_utc": utc_iso(end),
        "hours": hours,
        "freshness": freshness(end, now),
        "reference": None
        if ref.empty
        else {
            "station_id": int(ref.station_id.iloc[0]),
            "points": [
                {"t_utc": utc_iso(t), "value": round(float(v), 1)} for t, v in zip(ref.hour, ref.value, strict=True)
            ],
        },
        "low_cost_median": [
            {"t_utc": utc_iso(t), "value": round(float(r["median"]), 1), "n": int(r["count"])}
            for t, r in med.iterrows()
        ],
        "low_cost_stations": int(lc.station_id.nunique()),
        "note": "Low-cost values are uncorrected and are never used for the headline reading.",
    }


@app.get("/api/v1/network/timeline")
def network_timeline(s: DB, now: Now, hours: Annotated[int, Query(ge=6, le=168)] = 72, parameter: Parameter = "pm25"):
    """Hourly value per station for the map's timeline, ending at the newest reading. A station's
    missing hour is null; nothing is filled in or interpolated."""
    end = _newest(s, parameter)
    if end is None:
        return {
            "parameter": parameter,
            "unit": UNIT,
            "hours_utc": [],
            "stations": [],
            "freshness": freshness(None, now),
        }
    end = end.replace(minute=0, second=0, microsecond=0)
    start = end - timedelta(hours=hours - 1)
    df = _hourly_frame(s, parameter, start - timedelta(hours=1), end + timedelta(hours=1))
    df["hour"] = pd.to_datetime(df["hour"], utc=True)
    grid = pd.date_range(pd.Timestamp(start).tz_convert("UTC"), pd.Timestamp(end).tz_convert("UTC"), freq="1h")
    stations = []
    for sid, g in df.groupby("station_id"):
        values = g.set_index("hour")["value"].reindex(grid)
        stations.append(
            {
                "station_id": int(sid),
                "sensor_class": g.sensor_class.iloc[0],
                "values": [None if pd.isna(v) else round(float(v), 1) for v in values],
            }
        )
    return {
        "parameter": parameter,
        "unit": UNIT,
        "hours_utc": [t.isoformat() for t in grid],
        "freshness": freshness(end, now),
        "stations": stations,
    }


def _ref_daily(s) -> pd.DataFrame:
    hourly = load_hourly(s, REFERENCE_STATION)
    return pd.DataFrame(columns=["y", "n_hours"]) if hourly.empty else daily_means(hourly)


def _box(values: pd.Series) -> dict | None:
    v = values.dropna()
    if v.empty:
        return None
    q = v.quantile([0, 0.25, 0.5, 0.75, 1]).round(1).tolist()
    return {
        "n": int(len(v)),
        "min": q[0],
        "q1": q[1],
        "median": q[2],
        "q3": q[3],
        "max": q[4],
        "mean": round(float(v.mean()), 1),
    }


@app.get("/api/v1/history/weekday-hour")
def history_weekday_hour(s: DB):
    """Median PM2.5 by local day of week (0 = Monday) and local hour, reference monitor, all years."""

    def compute():
        rows = (
            s.execute(
                text(
                    """
            select (extract(isodow from m.measured_at at time zone 'Asia/Almaty')::int - 1) as weekday,
                   extract(hour from m.measured_at at time zone 'Asia/Almaty')::int as hour,
                   percentile_cont(0.5) within group (order by greatest(m.value, 0)) as median, count(*) as n
            from measurement m join sensor se on se.id = m.sensor_id join station st on st.id = se.station_id
            where st.source_station_id = :sid and se.parameter = 'pm25' and m.quality_flag <> 'invalid'
            group by 1, 2
            """
                ),
                {"sid": REFERENCE_STATION},
            )
            .mappings()
            .all()
        )
        found = {(r["weekday"], r["hour"]): r for r in rows}
        cells = []
        for wd in range(7):
            for h in range(24):
                r = found.get((wd, h))
                n = int(r["n"]) if r else 0
                cells.append(
                    {
                        "weekday": wd,
                        "hour": h,
                        "valid_hours": n,
                        "median": round(float(r["median"]), 1) if r and n >= DIURNAL_MIN_HOURS else None,
                    }
                )
        return {
            "station": REFERENCE_STATION,
            "unit": UNIT,
            "timezone": "Asia/Almaty",
            "min_valid_hours": DIURNAL_MIN_HOURS,
            "cells": cells,
        }

    return cached("history_weekday_hour", 600, compute)


@app.get("/api/v1/history/monthly")
def history_monthly(s: DB):
    """Daily means of the reference monitor, summarised per calendar month across years (box plot)
    and per year and month (year on year). Only days with enough valid hours count."""

    def compute():
        d = _ref_daily(s)
        if d.empty:
            return {"station": REFERENCE_STATION, "unit": UNIT, "by_month": [], "by_year_month": []}
        y = d["y"]
        by_month = [{"month": m, **(_box(y[y.index.month == m]) or {"n": 0})} for m in range(1, 13)]
        by_year_month = []
        for (yr, m), part in y.groupby([y.index.year, y.index.month]):
            box = _box(part)
            by_year_month.append(
                {"year": int(yr), "month": int(m), "days_in_record": int(len(part)), **(box or {"n": 0})}
            )
        return {
            "station": REFERENCE_STATION,
            "unit": UNIT,
            "min_valid_hours": MIN_HOURS_PER_DAY,
            "by_month": by_month,
            "by_year_month": by_year_month,
        }

    return cached("history_monthly", 600, compute)


def _daily_by_station(s, parameter: str) -> pd.DataFrame:
    return pd.read_sql(
        text(
            """
        select se.station_id, (m.measured_at at time zone 'Asia/Almaty')::date as day,
               avg(greatest(m.value, 0)) as mean,
               count(distinct date_trunc('hour', m.measured_at)) as hours
        from measurement m join sensor se on se.id = m.sensor_id
        where se.parameter = :p and m.quality_flag <> 'invalid'
          and se.station_id in (select station_id from sensor where parameter = 'pm10')
        group by 1, 2
        """
        ),
        s.connection(),
        params={"p": parameter},
    )


@app.get("/api/v1/analysis/pollution")
def pollution_analysis(s: DB):
    """PM2.5 at the reference monitor against the WHO 2021 24-hour guideline, its spread by season,
    and PM2.5 beside PM10 at every station that reports both."""

    def compute():
        d = _ref_daily(s)
        y = d["y"].dropna() if not d.empty else pd.Series(dtype=float)
        guide25, guide10 = WHO_2021["pm25"]["24h"], WHO_2021["pm10"]["24h"]
        exceed = []
        for yr, part in y.groupby(y.index.year):
            exceed.append(
                {"year": int(yr), "days_with_mean": int(len(part)), "days_above": int((part > guide25).sum())}
            )
        exceed_month = []
        for (yr, m), part in y.groupby([y.index.year, y.index.month]):
            exceed_month.append(
                {
                    "year": int(yr),
                    "month": int(m),
                    "days_with_mean": int(len(part)),
                    "days_above": int((part > guide25).sum()),
                }
            )
        seasons = season_of(pd.Series(y.index, index=y.index)) if len(y) else pd.Series(dtype=str)
        by_season = [{"season": sn, **(_box(y[seasons == sn]) or {"n": 0})} for sn in ("DJF", "MAM", "JJA", "SON")]

        p25 = _daily_by_station(s, "pm25")
        p10 = _daily_by_station(s, "pm10")
        paired = []
        if not p25.empty and not p10.empty:
            both = p25.merge(p10, on=["station_id", "day"], suffixes=("_25", "_10"))
            both = both[(both.hours_25 >= MIN_HOURS_PER_DAY) & (both.hours_10 >= MIN_HOURS_PER_DAY)]
            names = dict(s.execute(text("select id, name from station")).all())
            classes = dict(s.execute(text("select id, sensor_class from station")).all())
            for sid, g in both.groupby("station_id"):
                g = g.sort_values("day")
                ratio = (g.mean_25 / g.mean_10).where(g.mean_10 >= 1)
                paired.append(
                    {
                        "station_id": int(sid),
                        "name": names.get(sid),
                        "sensor_class": classes.get(sid),
                        "days": [
                            {
                                "day": str(r.day),
                                "pm25": round(float(r.mean_25), 1),
                                "pm10": round(float(r.mean_10), 1),
                                "ratio": None if pd.isna(q) else round(float(q), 2),
                            }
                            for r, q in zip(g.itertuples(), ratio, strict=True)
                        ],
                        "ratio": _box(ratio),
                        "pm10_days_above_guideline": int((g.mean_10 > guide10).sum()),
                    }
                )
        return {
            "unit": UNIT,
            "station": REFERENCE_STATION,
            "guideline": {"source": "WHO 2021 air quality guideline, 24-hour mean", "pm25": guide25, "pm10": guide10},
            "min_valid_hours": MIN_HOURS_PER_DAY,
            "exceedance_by_year": exceed,
            "exceedance_by_month": exceed_month,
            "by_season": by_season,
            "pm25_pm10_pairs": paired,
            "reference_reports_pm10": bool(
                s.scalar(
                    text(
                        """select count(*) from sensor se join station st on st.id = se.station_id
                       where st.source_station_id = :sid and se.parameter = 'pm10'"""
                    ),
                    {"sid": REFERENCE_STATION},
                )
            ),
        }

    return cached("pollution", 600, compute)


def _sector(deg: np.ndarray) -> np.ndarray:
    width = 360 / SECTORS
    return (np.floor(((deg % 360) + width / 2) / width) % SECTORS).astype(int)


@app.get("/api/v1/analysis/wind")
def wind_analysis(s: DB, season: Literal["all", "heating", "non_heating"] = "all"):
    """Wind rose of hourly PM2.5 at the reference monitor against surface wind at the city weather
    station, and daily PM2.5 beside temperature, humidity and wind speed, split by heating season."""

    def compute():
        hours = pd.read_sql(
            text(
                """
            with wx as (
                select distinct on (date_trunc('hour', w.observed_at)) date_trunc('hour', w.observed_at) as hour,
                       w.wind_speed_ms, w.wind_direction_deg
                from weather_observation w order by date_trunc('hour', w.observed_at), w.observed_at
            ), pm as (
                select date_trunc('hour', m.measured_at) as hour, avg(greatest(m.value, 0)) as pm25
                from measurement m join sensor se on se.id = m.sensor_id join station st on st.id = se.station_id
                where st.source_station_id = :sid and se.parameter = 'pm25' and m.quality_flag <> 'invalid'
                group by 1
            )
            select pm.hour, pm.pm25, wx.wind_speed_ms, wx.wind_direction_deg from pm join wx using (hour)
            """
            ),
            s.connection(),
            params={"sid": REFERENCE_STATION},
        )
        hours["hour"] = pd.to_datetime(hours["hour"], utc=True)
        local_days = pd.DatetimeIndex(hours["hour"].dt.tz_convert("Asia/Almaty").dt.normalize().dt.tz_localize(None))
        hours["heating"] = heating_season(local_days) if len(hours) else []
        if season != "all":
            hours = hours[hours.heating == (season == "heating")]
        known = hours.dropna(subset=["wind_speed_ms"])
        calm = known[known.wind_speed_ms < CALM_MS]
        moving = known[(known.wind_speed_ms >= CALM_MS) & known.wind_direction_deg.notna()]
        sectors = _sector(moving.wind_direction_deg.to_numpy())
        classes = np.digitize(moving.pm25.to_numpy(), ROSE_EDGES[1:-1])
        counts = np.zeros((SECTORS, len(ROSE_EDGES) - 1), dtype=int)
        np.add.at(counts, (sectors, classes), 1)

        d = _ref_daily(s)
        from qalaair.forecast.features import load_weather_daily

        wx = load_weather_daily(s)
        days = []
        if not d.empty and not wx.empty:
            joined = wx.join(d["y"].rename("pm25"), how="inner").dropna(subset=["pm25"])
            joined["heating"] = heating_season(pd.DatetimeIndex(joined.index))
            if season != "all":
                joined = joined[joined.heating == (season == "heating")]
            for day, r in joined.iterrows():
                days.append(
                    {
                        "day": day.date().isoformat(),
                        "pm25": round(float(r.pm25), 1),
                        "t_mean": None if pd.isna(r.get("t_mean")) else round(float(r.t_mean), 1),
                        "rh_mean": None if pd.isna(r.get("rh_mean")) else round(float(r.rh_mean), 1),
                        "wind_mean": None if pd.isna(r.get("wind_mean")) else round(float(r.wind_mean), 2),
                        "heating": bool(r.heating),
                    }
                )
        return {
            "season": season,
            "unit": UNIT,
            "weather_source": "NOAA GHCNh, Almaty city station WMO 36870 (KZM00036870), surface reports",
            "upper_air": NO_UPPER_AIR,
            "rose": {
                "sectors": SECTORS,
                "calm_below_ms": CALM_MS,
                "pm25_classes": [
                    [lo, None if hi == float("inf") else hi] for lo, hi in zip(ROSE_EDGES, ROSE_EDGES[1:], strict=False)
                ],
                "counts": counts.tolist(),
                "calm_hours": int(len(calm)),
                "hours": int(len(known)),
                "hours_without_direction": int(len(known) - len(calm) - len(moving)),
            },
            "daily": days,
            "heating_season": "15 Oct to 15 Apr, a calendar proxy for the district heating season",
        }

    return cached(f"wind_{season}", 3600, compute)


@app.get("/api/v1/flags")
def data_flags(
    s: DB,
    rule: Literal["spike", "flatline", "impossible", "divergence"] | None = None,
    station_id: int | None = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
):
    """Flags raised by the four rules. Flags point at data for a person to check; the readings
    themselves are unchanged and still appear everywhere else."""
    summary = (
        s.execute(
            text(
                """select f.rule, st.sensor_class, count(*) as n, count(distinct se.station_id) as stations,
                      min(f.hour) as first_utc, max(f.hour) as last_utc
               from data_flag f join sensor se on se.id = f.sensor_id join station st on st.id = se.station_id
               group by 1, 2 order by 1, 2"""
            )
        )
        .mappings()
        .all()
    )
    items = (
        s.execute(
            text(
                """
        select f.rule, f.hour, f.value, f.score, f.detail, se.parameter, st.id as station_id, st.name, st.sensor_class
        from data_flag f join sensor se on se.id = f.sensor_id join station st on st.id = se.station_id
        where (cast(:r as text) is null or f.rule = :r) and (cast(:sid as int) is null or st.id = :sid)
        order by f.hour desc, st.id limit :lim
        """
            ),
            {"r": rule, "sid": station_id, "lim": limit},
        )
        .mappings()
        .all()
    )
    by_day = (
        s.execute(
            text(
                """select (f.hour at time zone 'Asia/Almaty')::date as day, f.rule, count(*) as n from data_flag f
               where f.hour > (select max(hour) from data_flag) - interval '90 days'
               group by 1, 2 order by 1, 2"""
            )
        )
        .mappings()
        .all()
    )
    return {
        "unit": UNIT,
        "thresholds": meta()["flags"],
        "summary": [
            {**dict(r), "first_utc": utc_iso(r["first_utc"]), "last_utc": utc_iso(r["last_utc"])} for r in summary
        ],
        "last_90_days": [{"day": str(r["day"]), "rule": r["rule"], "n": r["n"]} for r in by_day],
        "items": [{**dict(r), "hour": utc_iso(r["hour"])} for r in items],
    }


@app.get("/api/v1/quality/missingness")
def quality_missingness(s: DB, now: Now, days: Annotated[int, Query(ge=7, le=90)] = 30):
    """Valid hours per station per local day, for the last `days` days before the newest reading.
    A day with no row had no valid hour at all."""
    end = _newest(s, "pm25")
    if end is None:
        return {"days": [], "stations": [], "freshness": freshness(None, now)}
    rows = (
        s.execute(
            text(
                """
        select st.id as station_id, st.name, st.sensor_class,
               (m.measured_at at time zone 'Asia/Almaty')::date as day,
               count(distinct date_trunc('hour', m.measured_at)) as hours
        from measurement m join sensor se on se.id = m.sensor_id join station st on st.id = se.station_id
        where se.parameter = 'pm25' and m.quality_flag <> 'invalid' and m.measured_at > :a and m.measured_at <= :b
        group by 1, 2, 3, 4
        """
            ),
            {"a": end - timedelta(days=days), "b": end},
        )
        .mappings()
        .all()
    )
    last_day = pd.Timestamp(end).tz_convert("Asia/Almaty").date()
    grid = [(last_day - timedelta(days=i)).isoformat() for i in range(days - 1, -1, -1)]
    stations: dict[int, dict] = {}
    for r in rows:
        st = stations.setdefault(
            r["station_id"],
            {"station_id": r["station_id"], "name": r["name"], "sensor_class": r["sensor_class"], "hours": {}},
        )
        st["hours"][str(r["day"])] = int(r["hours"])
    listed = s.execute(
        text(
            """select st.id, st.name, st.sensor_class from station st
           where exists (select 1 from sensor se where se.station_id = st.id and se.parameter = 'pm25')
           order by st.sensor_class desc, st.id"""
        )
    ).all()
    out = []
    for sid, name, cls in listed:
        hrs = stations.get(sid, {"hours": {}})["hours"]
        out.append({"station_id": sid, "name": name, "sensor_class": cls, "valid_hours": [hrs.get(d, 0) for d in grid]})
    return {"days": grid, "end_utc": utc_iso(end), "freshness": freshness(end, now), "stations": out}


@app.get("/api/v1/quality/rejected")
def quality_rejected(s: DB):
    """Readings kept but marked invalid or suspect on ingest, counted by reason and month."""
    rows = (
        s.execute(
            text(
                """
        select m.quality_flag as flag, reason, se.parameter,
               to_char(date_trunc('month', m.measured_at at time zone 'Asia/Almaty'), 'YYYY-MM') as month,
               count(*) as n
        from measurement m join sensor se on se.id = m.sensor_id, unnest(m.quality_reasons) as reason
        where m.quality_flag <> 'valid'
        group by 1, 2, 3, 4 order by 4, 1, 2
        """
            )
        )
        .mappings()
        .all()
    )
    totals: dict[tuple, int] = {}
    for r in rows:
        k = (r["flag"], r["reason"], r["parameter"])
        totals[k] = totals.get(k, 0) + r["n"]
    return {
        "note": "Invalid readings are kept with their reason and left out of every mean, chart and forecast. "
        "Suspect readings are kept and used.",
        "by_reason": [{"flag": f, "reason": rs, "parameter": p, "n": n} for (f, rs, p), n in sorted(totals.items())],
        "by_month": [dict(r) for r in rows],
    }


@app.get("/api/v1/quality/coverage")
def quality_coverage(s: DB):
    """Stations reporting PM2.5 in each month, by class, and the share of station-hours present."""

    def compute():
        rows = (
            s.execute(
                text(
                    """
            select to_char(date_trunc('month', m.measured_at at time zone 'Asia/Almaty'), 'YYYY-MM') as month,
                   st.sensor_class, count(distinct st.id) as stations,
                   count(distinct (st.id, date_trunc('hour', m.measured_at))) as station_hours
            from measurement m join sensor se on se.id = m.sensor_id join station st on st.id = se.station_id
            where se.parameter = 'pm25' and m.quality_flag <> 'invalid'
            group by 1, 2 order by 1, 2
            """
                )
            )
            .mappings()
            .all()
        )
        out = []
        for r in rows:
            yr, mo = map(int, r["month"].split("-"))
            hours = pd.Period(year=yr, month=mo, freq="M").days_in_month * 24
            out.append(
                {
                    **dict(r),
                    "hours_in_month": hours,
                    "share_of_station_hours": round(r["station_hours"] / (hours * max(r["stations"], 1)), 3),
                }
            )
        return {"months": out}

    return cached("coverage", 600, compute)


@app.get("/api/v1/forecast/model")
def forecast_model(s: DB, now: Now):
    """What the forecast is, how it was trained and where its test data stops."""
    from qalaair.api.app import _report

    rep = cached("eval", 300, lambda: _report(REFERENCE_STATION))
    if rep is None:
        raise HTTPException(404, "no evaluation has been run yet")
    test = (
        s.execute(
            text(
                """
        select min(f.issued_for) as first_issue, max(f.issued_for) as last_issue, max(f.target_day) as last_target
        from forecast f join model_version mv on mv.id = f.model_version_id
        join station st on st.id = f.station_id
        where f.kind = 'backtest' and st.source_station_id = :sid and f.observed is not null
          and mv.id = (select max(id) from model_version where name = 'persistence')
        """
            ),
            {"sid": REFERENCE_STATION},
        )
        .mappings()
        .first()
    )
    versions = (
        s.execute(
            text(
                """select distinct on (name) id, name, fingerprint, train_start, train_end, created_at
               from model_version order by name, id desc"""
            )
        )
        .mappings()
        .all()
    )
    from qalaair.api.app import _local_day

    def day(ts):
        return None if ts is None else _local_day(ts)

    return {
        "target": "Daily mean PM2.5 at the reference monitor, local calendar day (Asia/Almaty)",
        "horizons": [{"days": h, "hours": 24 * h} for h in (1, 2, 3)],
        "interval_level": rep.get("interval_level"),
        "chosen_on_validation": rep.get("chosen_on_validation"),
        "trained_at_utc": rep.get("generated_at"),
        "data_ends_utc": rep.get("data", {}).get("last_hour_utc"),
        "splits": rep.get("data", {}).get("date_ranges"),
        "test_period": {
            "first_issue_day": day(test["first_issue"]) if test else None,
            "last_issue_day": day(test["last_issue"]) if test else None,
            "last_target_day": day(test["last_target"]) if test else None,
        },
        "versions": [
            {
                "model_version_id": v["id"],
                "name": v["name"],
                "fingerprint": v["fingerprint"],
                "train_start": day(v["train_start"]),
                "train_end": day(v["train_end"]),
                "created_at_utc": utc_iso(v["created_at"]),
            }
            for v in versions
        ],
        "max_input_age_hours": FORECAST_MAX_INPUT_AGE_H,
    }
