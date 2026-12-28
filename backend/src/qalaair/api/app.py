"""Public read-only API. Every response that carries data also carries its source and age."""

import csv
import io
import json
import time
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated, Literal

import pandas as pd
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from sqlalchemy import text
from sqlalchemy.orm import Session

from qalaair.analysis.aqi import WHO_2021, nowcast_pm, pm25_aqi
from qalaair.analysis.weather import associations
from qalaair.api.security import RateLimit, SecurityHeaders
from qalaair.config import get_settings
from qalaair.db import make_sessions
from qalaair.forecast.features import MIN_HOURS_PER_DAY, daily_means, load_hourly, load_weather_daily
from qalaair.sources.openaq_archive import CANONICAL_UNIT

settings = get_settings()
app = FastAPI(
    title="QalaAir API",
    version="0.1.0",
    description="Air-quality observations, quality flags and forecast evaluation for Almaty. "
    "Independent project; not an official monitoring service.",
    docs_url=None,  # Swagger UI loads scripts from a CDN, which the API CSP forbids
    openapi_url="/api/openapi.json",
    redoc_url=None,
)
# Starlette runs the last-added middleware first. Security headers go last so that they also wrap
# the limiter's 429 replies.
app.add_middleware(
    RateLimit, per_minute=settings.rate_limit_per_minute, exempt_networks=settings.rate_limit_exempt_networks
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET"],
    allow_headers=[],
    allow_credentials=False,
)
app.add_middleware(SecurityHeaders)

REFERENCE_STATION = "8876"
# Freshness of a reading: live under 2 hours, delayed from 2 to 6 hours, stale after that. The
# methodology page reads these through /api/v1/meta, so the site states the same numbers.
LIVE_H, DELAYED_H = 2, 6
FORECAST_MAX_INPUT_AGE_H = 36
CSV_MAX_DAYS = 400
DIURNAL_MIN_HOURS = 20
# A spreadsheet runs a cell that starts with one of these as a formula (OWASP "CSV injection").
CSV_FORMULA_START = ("=", "+", "-", "@", "\t", "\r")


def db() -> Iterator[Session]:
    s = make_sessions()()
    try:
        yield s
    finally:
        s.close()


DB = Annotated[Session, Depends(db)]


def now_utc() -> datetime:
    return datetime.now(UTC)


Now = Annotated[datetime, Depends(now_utc)]


def utc_iso(ts: datetime | None) -> str | None:
    """ISO text in UTC. psycopg returns timestamptz in the connection's time zone, so never trust it."""
    return ts.astimezone(UTC).isoformat() if ts else None


def freshness(last: datetime | None, now: datetime) -> dict:
    if last is None:
        return {"status": "no_data", "last_observation_utc": None, "age_hours": None}
    age = (now - last).total_seconds() / 3600
    status = "live" if age < LIVE_H else "delayed" if age <= DELAYED_H else "stale"
    return {"status": status, "last_observation_utc": utc_iso(last), "age_hours": round(age, 1)}


_cache: dict[str, tuple[float, object]] = {}


def cached(key: str, ttl: float, fn):
    hit = _cache.get(key)
    if hit and time.monotonic() - hit[0] < ttl:
        return hit[1]
    val = fn()
    _cache[key] = (time.monotonic(), val)
    return val


@app.get("/api/v1/health")
def health(s: DB, now: Now):
    try:
        s.execute(text("select 1"))
        db_ok = True
    except Exception:  # noqa: BLE001
        db_ok = False
    runs = (
        s.execute(
            text(
                """select distinct on (source_id) source_id, status, started_at, finished_at, rows_inserted,
                  rows_rejected, files_failed, error is not null as has_error
           from ingestion_run order by source_id, started_at desc"""
            )
        )
        .mappings()
        .all()
        if db_ok
        else []
    )
    return {
        "database": "ok" if db_ok else "unavailable",
        "checked_at": now.isoformat(),
        "last_ingestion": [
            {**dict(r), "started_at": utc_iso(r["started_at"]), "finished_at": utc_iso(r["finished_at"])} for r in runs
        ],
    }


@app.get("/api/v1/sources")
def sources(s: DB, now: Now):
    rows = (
        s.execute(
            text(
                """select ds.*, (select max(ss.last_valid_at) from sensor_stats ss
                         join sensor se on se.id = ss.sensor_id
                         join station st on st.id = se.station_id where st.source_id = ds.id) as last_aq,
                        (select max(w.observed_at) from weather_observation w join station st on st.id = w.station_id
                         where st.source_id = ds.id) as last_wx
           from data_source ds order by ds.id"""
            )
        )
        .mappings()
        .all()
    )
    register = []
    for r in rows:
        last = r["last_aq"] or r["last_wx"]
        d = {k: r[k] for k in ("id", "name", "provider", "url", "license", "attribution", "notes")}
        d["freshness"] = freshness(last, now)
        register.append(d)
    return register


@app.get("/api/v1/stations")
def stations(s: DB, now: Now, sensor_class: Literal["reference", "low_cost", "weather"] | None = None):
    """GeoJSON of real stations only. Coordinates are as reported by the source."""
    rows = (
        s.execute(
            text(
                """
        select st.id, st.source_id, st.source_station_id, st.name, st.provider, st.sensor_class,
               st.elevation_m, st.meta, ST_X(st.geom) as lon, ST_Y(st.geom) as lat,
               coalesce(lm.measured_at, lw.observed_at) as last_at, lm.value as last_value,
               lm.last_reading_at,
               coalesce(lm.n, lw.n, 0) as n_obs, coalesce(lm.first_at, lw.first_at) as first_at
        from station st
        left join lateral (
            select max(ss.last_valid_at) as measured_at, max(ss.last_at) as last_reading_at,
                   min(ss.first_at) as first_at, sum(ss.n)::bigint as n,
                   (select m.value from measurement m
                    where m.sensor_id = any(array_agg(se.id)) and m.quality_flag <> 'invalid'
                      and m.measured_at = max(ss.last_valid_at) limit 1) as value
            from sensor se join sensor_stats ss on ss.sensor_id = se.id
            where se.station_id = st.id and se.parameter = 'pm25') lm on st.sensor_class <> 'weather'
        left join lateral (
            select max(observed_at) as observed_at, min(observed_at) as first_at, count(*) as n
            from weather_observation w where w.station_id = st.id) lw on st.sensor_class = 'weather'
        where (cast(:cls as text) is null or st.sensor_class = :cls)
        order by st.sensor_class, st.id
        """
            ),
            {"cls": sensor_class},
        )
        .mappings()
        .all()
    )
    feats = []
    for r in rows:
        feats.append(
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [r["lon"], r["lat"]]},
                "properties": {
                    "id": r["id"],
                    "source": r["source_id"],
                    "source_station_id": r["source_station_id"],
                    "name": r["name"],
                    "provider": r["provider"],
                    "sensor_class": r["sensor_class"],
                    "provider_verified": (r["meta"] or {}).get("provider_verified", r["sensor_class"] == "weather"),
                    "elevation_m": r["elevation_m"],
                    "observations": r["n_obs"],
                    "first_observation_utc": utc_iso(r["first_at"]),
                    "last_value": r["last_value"],
                    "freshness": freshness(r["last_at"], now),
                    "last_reading_utc": utc_iso(r["last_reading_at"]),
                },
            }
        )
    return {"type": "FeatureCollection", "features": feats}


@app.get("/api/v1/stations/{station_id}/series")
def station_series(
    s: DB,
    station_id: int,
    start: datetime | None = None,
    end: datetime | None = None,
    resolution: Literal["hour", "day"] = "hour",
    parameter: Literal["pm25", "pm10", "no2", "o3", "so2", "co"] = "pm25",
):
    end = end or s.scalar(
        text(
            "select max(m.measured_at) from measurement m join sensor se on se.id=m.sensor_id where se.station_id=:id"
        ),
        {"id": station_id},
    )
    if end is None:
        raise HTTPException(404, "no observations for this station")
    end = end if end.tzinfo else end.replace(tzinfo=UTC)
    start = start or end - timedelta(days=14 if resolution == "hour" else 365)
    start = start if start.tzinfo else start.replace(tzinfo=UTC)
    limit = timedelta(days=62 if resolution == "hour" else 3 * 366)
    if end - start > limit or start >= end:
        raise HTTPException(422, f"range must be positive and at most {limit.days} days for {resolution}")
    bucket = "hour" if resolution == "hour" else "day"
    rows = (
        s.execute(
            text(
                """
        select date_trunc(:bucket, m.measured_at at time zone 'Asia/Almaty') as t_local,
               avg(m.value) filter (where m.quality_flag <> 'invalid') as value,
               count(*) filter (where m.quality_flag <> 'invalid') as n_valid,
               count(*) filter (where m.quality_flag = 'suspect') as n_suspect,
               count(*) filter (where m.quality_flag = 'invalid') as n_invalid
        from measurement m join sensor se on se.id = m.sensor_id
        where se.station_id = :id and se.parameter = :p and m.measured_at > :a and m.measured_at <= :b
        group by 1 order by 1
        """
            ),
            {"id": station_id, "p": parameter, "a": start, "b": end, "bucket": bucket},
        )
        .mappings()
        .all()
    )
    return {
        "station_id": station_id,
        "parameter": parameter,
        "unit": CANONICAL_UNIT[parameter],
        "resolution": resolution,
        "timezone": "Asia/Almaty",
        "start_utc": start.isoformat(),
        "end_utc": end.isoformat(),
        "note": "Missing periods are absent, not zero. Daily values here are plain means of what exists; "
        "the forecast uses only days with at least 18 valid hours.",
        "points": [
            {
                "t": r["t_local"].isoformat(),
                "value": None if r["value"] is None else round(r["value"], 1),
                "n_valid": r["n_valid"],
                "n_suspect": r["n_suspect"],
                "n_invalid": r["n_invalid"],
            }
            for r in rows
        ],
    }


@app.get("/api/v1/stations/{station_id}/completeness")
def station_completeness(s: DB, station_id: int):
    rows = (
        s.execute(
            text(
                """
        select to_char(date_trunc('month', m.measured_at at time zone 'Asia/Almaty'), 'YYYY-MM') as month,
               count(distinct date_trunc('hour', m.measured_at)) as hours_with_data
        from measurement m join sensor se on se.id = m.sensor_id
        where se.station_id = :id and se.parameter = 'pm25' and m.quality_flag <> 'invalid'
        group by 1 order by 1
        """
            ),
            {"id": station_id},
        )
        .mappings()
        .all()
    )
    months = []
    for r in rows:
        y, mth = map(int, r["month"].split("-"))
        days = pd.Period(year=y, month=mth, freq="M").days_in_month
        months.append(
            {
                "month": r["month"],
                "hours_with_data": r["hours_with_data"],
                "completeness": round(r["hours_with_data"] / (days * 24), 3),
            }
        )
    return months


@app.get("/api/v1/overview")
def overview(s: DB, now: Now):
    ref = (
        s.execute(
            text("""select st.id, st.name, st.provider from station st where st.source_station_id = :sid"""),
            {"sid": REFERENCE_STATION},
        )
        .mappings()
        .first()
    )
    if ref is None:
        return {"reference": None, "network": None, "guidelines": WHO_2021}
    hours = s.execute(
        text(
            """
        select date_trunc('hour', m.measured_at) as h, avg(m.value) as v
        from measurement m join sensor se on se.id = m.sensor_id
        where se.station_id = :id and se.parameter = 'pm25' and m.quality_flag <> 'invalid'
          and m.measured_at > (select max(ss.last_valid_at) from sensor_stats ss join sensor s2 on s2.id = ss.sensor_id
                               where s2.station_id = :id) - interval '48 hours'
        group by 1 order by 1 desc
        """
        ),
        {"id": ref["id"]},
    ).all()
    last_at = hours[0][0] if hours else None
    series = {h: v for h, v in hours}
    newest_first = [series.get(last_at - timedelta(hours=i)) for i in range(12)] if last_at else []
    nc = nowcast_pm([None if v is None else max(v, 0.0) for v in newest_first]) if newest_first else None
    aqi = pm25_aqi(nc)
    fresh = freshness(last_at, now)
    net = (
        s.execute(
            text(
                """
        select count(*) as stations,
               count(*) filter (where last_at > :now - make_interval(hours => :live)) as live,
               count(*) filter (where last_at > :now - interval '48 hours') as within_48h,
               max(last_at) as newest
        from (select st.id, max(ss.last_valid_at) as last_at
              from station st join sensor se on se.station_id = st.id join sensor_stats ss on ss.sensor_id = se.id
              where st.sensor_class = 'low_cost' group by st.id) x
        """
            ),
            {"now": now, "live": LIVE_H},
        )
        .mappings()
        .first()
    )
    return {
        "reference": {
            "station_id": ref["id"],
            "name": ref["name"],
            "provider": ref["provider"],
            "freshness": fresh,
            "nowcast_pm25": nc,
            "aqi": aqi.__dict__ if aqi else None,
            "aqi_scale": "US EPA AQI for PM2.5, 2024 breakpoints (NowCast for the latest hour)",
            "is_current": fresh["status"] == "live",
            "last_48h": [{"t_utc": utc_iso(h), "value": round(v, 1)} for h, v in reversed(hours)],
        },
        "network": {**dict(net), "newest": utc_iso(net["newest"])},
        "guidelines": {"who_2021": WHO_2021},
    }


def _report(station: str) -> dict | None:
    p = Path(settings.artifacts_dir) / f"forecast_report_{station}.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


@app.get("/api/v1/forecast/evaluation")
def forecast_evaluation():
    rep = cached("eval", 300, lambda: _report(REFERENCE_STATION))
    if rep is None:
        raise HTTPException(404, "no evaluation has been run yet")
    return rep


def _local_day(ts: datetime) -> str:
    """Forecast days are stored as local midnight; report the local calendar date, not the UTC one."""
    return ts.astimezone(settings.tz).date().isoformat()


@app.get("/api/v1/forecast/backtest")
def forecast_backtest(
    s: DB,
    model: Literal[
        "persistence",
        "seasonal_naive_7d",
        "climatology",
        "log_ridge",
        "random_forest",
        "lightgbm",
        "lightgbm_no_weather",
    ] = "lightgbm",
    horizon: Annotated[int, Query(ge=1, le=3)] = 1,
):
    rows = (
        s.execute(
            text(
                """
        select f.issued_for, f.target_day, f.value, f.lower, f.upper, f.observed, f.interval_level
        from forecast f join model_version mv on mv.id = f.model_version_id
        join station st on st.id = f.station_id
        where f.kind = 'backtest' and mv.name = :m and f.horizon = :h and st.source_station_id = :sid
          and mv.id = (select max(id) from model_version where name = :m)
        order by f.target_day
        """
            ),
            {"m": model, "h": horizon, "sid": REFERENCE_STATION},
        )
        .mappings()
        .all()
    )
    return {
        "model": model,
        "horizon_days": horizon,
        "kind": "backtest",
        "note": "Hindcast on held-out data: each value was produced using only data up to its issue day.",
        "points": [
            {
                "issued_for": _local_day(r["issued_for"]),
                "target_day": _local_day(r["target_day"]),
                "forecast": round(r["value"], 1),
                "lower": round(r["lower"], 1),
                "upper": round(r["upper"], 1),
                "observed": None if r["observed"] is None else round(r["observed"], 1),
            }
            for r in rows
        ],
    }


@app.get("/api/v1/forecast/latest")
def forecast_latest(s: DB, now: Now):
    """The newest operational forecast, only while its inputs are current. Otherwise say why."""
    last = s.scalar(
        text(
            """select max(ss.last_valid_at) from sensor_stats ss join sensor se on se.id = ss.sensor_id
           join station st on st.id = se.station_id where st.source_station_id = :sid"""
        ),
        {"sid": REFERENCE_STATION},
    )
    fresh = freshness(last, now)
    if fresh["age_hours"] is None or fresh["age_hours"] >= FORECAST_MAX_INPUT_AGE_H:
        return {
            "status": "unavailable",
            "reason": f"The reference monitor's newest valid reading is more than {FORECAST_MAX_INPUT_AGE_H} hours "
            "old, so no forecast is issued from it.",
            "max_input_age_hours": FORECAST_MAX_INPUT_AGE_H,
            "freshness": fresh,
            "forecasts": [],
        }
    rows = (
        s.execute(
            text(
                """
        select f.issued_for, f.target_day, f.horizon, f.value, f.lower, f.upper, f.interval_level,
               mv.name as model, mv.id as model_version_id, mv.fingerprint
        from forecast f join model_version mv on mv.id = f.model_version_id
        join station st on st.id = f.station_id
        where f.kind = 'operational' and st.source_station_id = :sid
          and f.issued_for = (select max(f2.issued_for) from forecast f2 where f2.kind = 'operational'
                              and f2.station_id = f.station_id)
        order by f.horizon
        """
            ),
            {"sid": REFERENCE_STATION},
        )
        .mappings()
        .all()
    )
    return {
        "status": "issued" if rows else "not_issued",
        "kind": "operational",
        "max_input_age_hours": FORECAST_MAX_INPUT_AGE_H,
        "freshness": fresh,
        "forecasts": [
            {
                "issued_for": _local_day(r["issued_for"]),
                "target_day": _local_day(r["target_day"]),
                "horizon_days": r["horizon"],
                "forecast": round(r["value"], 1),
                "lower": round(r["lower"], 1),
                "upper": round(r["upper"], 1),
                "interval_level": r["interval_level"],
                "model": r["model"],
                "model_version_id": r["model_version_id"],
                "model_fingerprint": r["fingerprint"],
            }
            for r in rows
        ],
    }


def _plain(value: object) -> str:
    return str(value).translate({ord(","): ";", ord('"'): "'", ord("\r"): " ", ord("\n"): " "})


def csv_cell(value: object) -> str:
    cell = "" if value is None else str(value)
    return "'" + cell if cell.startswith(CSV_FORMULA_START) else cell


@app.get("/api/v1/stations/{station_id}/readings.csv")
def station_readings_csv(
    s: DB,
    station_id: int,
    start: datetime,
    end: datetime,
    parameter: Literal["pm25", "pm10", "no2", "o3", "so2", "co"] = "pm25",
):
    start = start if start.tzinfo else start.replace(tzinfo=UTC)
    end = end if end.tzinfo else end.replace(tzinfo=UTC)
    if start >= end or end - start > timedelta(days=CSV_MAX_DAYS):
        raise HTTPException(422, f"range must be positive and at most {CSV_MAX_DAYS} days")
    station = (
        s.execute(
            text(
                """select st.id, st.name, st.provider, st.source_station_id, ds.name as source, ds.url, ds.license,
                          ds.attribution
                   from station st join data_source ds on ds.id = st.source_id where st.id = :id"""
            ),
            {"id": station_id},
        )
        .mappings()
        .first()
    )
    if station is None:
        raise HTTPException(404, "unknown station")
    rows = s.execute(
        text(
            """
        select m.measured_at, m.value, m.unit, m.raw_value, m.raw_unit, m.raw_timestamp, m.quality_flag,
               m.quality_reasons, r.source_id
        from measurement m join sensor se on se.id = m.sensor_id join ingestion_run r on r.id = m.ingestion_run_id
        where se.station_id = :id and se.parameter = :p and m.measured_at > :a and m.measured_at <= :b
        order by m.measured_at
        """
        ),
        {"id": station_id, "p": parameter, "a": start, "b": end},
    ).all()
    buf = io.StringIO()
    # Header lines start with "#" so pandas (comment="#") and R skip them. They hold no comma or
    # quote, so no reader splits them into cells.
    for line in (
        f"# QalaAir readings: station {_plain(station['name'])} (QalaAir id {station['id']}; "
        f"source id {_plain(station['source_station_id'])}); provider {_plain(station['provider'])}",
        f"# Source: {_plain(station['source'])} {_plain(station['url'])} - {_plain(station['attribution'])}",
        f"# Licence: {_plain(station['license'])}",
        f"# Units: value in {CANONICAL_UNIT[parameter]} after normalisation; raw_value in raw_unit as the "
        "source sent it",
        "# Times: measured_at_utc is UTC; raw_timestamp is as the source sent it",
        f"# Range: {start.isoformat()} to {end.isoformat()}; missing hours have no row",
    ):
        buf.write(line + "\n")
    out = csv.writer(buf, lineterminator="\n")
    out.writerow(
        [
            "measured_at_utc",
            "parameter",
            "value",
            "unit",
            "raw_value",
            "raw_unit",
            "raw_timestamp",
            "quality_flag",
            "quality_reasons",
            "ingested_from",
        ]
    )
    for r in rows:
        out.writerow(
            csv_cell(v)
            for v in (
                utc_iso(r.measured_at),
                parameter,
                r.value,
                r.unit,
                r.raw_value,
                r.raw_unit,
                r.raw_timestamp,
                r.quality_flag,
                ";".join(r.quality_reasons or []),
                r.source_id,
            )
        )
    name = f"qalaair-station-{station_id}-{parameter}-{start.date()}-{end.date()}.csv"
    return Response(
        buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )


@app.get("/api/v1/history/daily")
def history_daily(s: DB):
    """Every local day of the reference record, with its mean only where the day is complete enough."""

    def compute():
        daily = daily_means(load_hourly(s, REFERENCE_STATION))
        return {
            "station": REFERENCE_STATION,
            "unit": "ug/m3",
            "min_valid_hours": MIN_HOURS_PER_DAY,
            "timezone": "Asia/Almaty",
            "days": [
                {
                    "day": d.date().isoformat(),
                    "mean": None if pd.isna(r.y) else round(float(r.y), 1),
                    "valid_hours": int(r.n_hours),
                }
                for d, r in daily.iterrows()
            ],
        }

    return cached("history_daily", 600, compute)


@app.get("/api/v1/history/hour-by-month")
def history_hour_by_month(s: DB):
    """Median PM2.5 for each calendar month and local hour, across all years of the reference record."""

    def compute():
        rows = (
            s.execute(
                text(
                    """
            select extract(month from m.measured_at at time zone 'Asia/Almaty')::int as month,
                   extract(hour from m.measured_at at time zone 'Asia/Almaty')::int as hour,
                   percentile_cont(0.5) within group (order by greatest(m.value, 0)) as median,
                   count(*) as n
            from measurement m join sensor se on se.id = m.sensor_id join station st on st.id = se.station_id
            where st.source_station_id = :sid and se.parameter = 'pm25' and m.quality_flag <> 'invalid'
            group by 1, 2 order by 1, 2
            """
                ),
                {"sid": REFERENCE_STATION},
            )
            .mappings()
            .all()
        )
        found = {(r["month"], r["hour"]): r for r in rows}
        cells = []
        for month in range(1, 13):
            for hour in range(24):
                r = found.get((month, hour))
                n = int(r["n"]) if r else 0
                cells.append(
                    {
                        "month": month,
                        "hour": hour,
                        "valid_hours": n,
                        "median": round(float(r["median"]), 1) if r and n >= DIURNAL_MIN_HOURS else None,
                    }
                )
        return {
            "station": REFERENCE_STATION,
            "unit": "ug/m3",
            "timezone": "Asia/Almaty",
            "min_valid_hours": DIURNAL_MIN_HOURS,
            "cells": cells,
        }

    return cached("history_hour_by_month", 600, compute)


@app.get("/api/v1/analysis/weather")
def weather_analysis(s: DB):
    def compute():
        daily = daily_means(load_hourly(s, REFERENCE_STATION))
        wx = load_weather_daily(s)
        if wx.empty or daily.empty:
            return {"associations": [], "days": 0}
        return {
            "method": "Spearman rank correlation of daily mean PM2.5 (days with >=18 valid hours) "
            "against same-day weather at the Almaty city weather station (WMO 36870, GHCNh "
            "KZM00036870). 90% interval from a 7-day block bootstrap.",
            "caveat": "Cold, calm, high-pressure days also bring more "
            "heating emissions, so weather and emissions are entangled.",
            "associations": associations(daily["y"].dropna(), wx),
        }

    return cached("weather", 3600, compute)


@app.get("/api/v1/anomalies")
def anomalies(
    s: DB,
    kind: Literal["environmental", "measurement", "model", "data_quality"] | None = None,
    method: str | None = Query(None, pattern=r"^[a-z0-9_]{1,32}$"),
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
):
    summary = (
        s.execute(text("select kind, method, count(*) as n from anomaly group by 1, 2 order by 1, 2")).mappings().all()
    )
    rows = (
        s.execute(
            text(
                """
        select a.kind, a.method, a.measured_at, a.score, a.detail, st.id as station_id, st.name, st.sensor_class
        from anomaly a join sensor se on se.id = a.sensor_id join station st on st.id = se.station_id
        where (cast(:k as text) is null or a.kind = :k) and (cast(:m as text) is null or a.method = :m)
        order by a.measured_at desc limit :lim
        """
            ),
            {"k": kind, "m": method, "lim": limit},
        )
        .mappings()
        .all()
    )
    return {
        "summary": [dict(r) for r in summary],
        "items": [{**dict(r), "measured_at": utc_iso(r["measured_at"])} for r in rows],
    }


@app.get("/api/v1/quality")
def quality(s: DB, now: Now):
    flags = (
        s.execute(
            text(
                """
        select st.id as station_id, st.name, st.sensor_class,
               sum(ss.n)::bigint as readings, sum(ss.n_valid)::bigint as valid,
               sum(ss.n_suspect)::bigint as suspect, sum(ss.n_invalid)::bigint as invalid,
               sum(ss.hours_with_data)::bigint as hours_with_data,
               min(ss.first_at) as first_at, max(ss.last_at) as last_at, max(ss.last_valid_at) as last_valid_at
        from sensor_stats ss join sensor se on se.id = ss.sensor_id join station st on st.id = se.station_id
        group by st.id order by st.sensor_class desc, st.id
        """
            )
        )
        .mappings()
        .all()
    )
    runs = (
        s.execute(
            text(
                """select id, source_id, status, started_at, finished_at, files_seen, files_failed, rows_read,
                  rows_inserted, rows_duplicate, rows_revised, rows_rejected
           from ingestion_run order by id desc limit 20"""
            )
        )
        .mappings()
        .all()
    )
    stations_out = []
    for r in flags:
        span_h = max((r["last_at"] - r["first_at"]).total_seconds() / 3600 + 1, 1)
        stations_out.append(
            {
                **{
                    k: r[k]
                    for k in (
                        "station_id",
                        "name",
                        "sensor_class",
                        "readings",
                        "valid",
                        "suspect",
                        "invalid",
                        "hours_with_data",
                    )
                },
                "first_utc": utc_iso(r["first_at"]),
                "last_utc": utc_iso(r["last_at"]),
                "hourly_completeness": round(r["hours_with_data"] / span_h, 3),
                "freshness": freshness(r["last_valid_at"], now),
            }
        )
    return {
        "stations": stations_out,
        "runs": [
            {
                **dict(r),
                "started_at": utc_iso(r["started_at"]),
                "finished_at": utc_iso(r["finished_at"]),
            }
            for r in runs
        ],
    }


# The dashboard endpoints register themselves on `app`; imported last because they use it.
import qalaair.api.dashboard  # noqa: E402, F401
