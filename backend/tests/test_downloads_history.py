"""CSV export and the history endpoints, through the API against the test database."""

import csv
import io
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from qalaair.api import app as appmod
from qalaair.api.security import RateLimit
from qalaair.ingest.pipeline import refresh_stats
from tests.test_api import _seed, client  # noqa: F401

pytestmark = pytest.mark.db
RANGE = {"start": "2025-01-14T00:00:00Z", "end": "2025-01-16T00:00:00Z"}


def _station_id(c) -> int:
    return c.get("/api/v1/stations").json()["features"][0]["properties"]["id"]


def _table(body: str) -> tuple[list[str], list[dict]]:
    lines = body.split("\n")
    meta = [line for line in lines if line.startswith("#")]
    rows = list(csv.DictReader(io.StringIO("\n".join(line for line in lines if not line.startswith("#")))))
    return meta, rows


def test_readings_csv_starts_with_source_licence_and_units(client, session):  # noqa: F811
    _seed(session, values=[20, 0, -999])
    r = client.get(f"/api/v1/stations/{_station_id(client)}/readings.csv", params=RANGE)
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/csv")
    assert r.headers["content-disposition"].startswith('attachment; filename="qalaair-station-')
    meta, rows = _table(r.text)
    assert meta[0] == "# QalaAir readings: station Almaty-8876 (QalaAir id 1; source id 8876); provider AirNow"
    assert meta[1].startswith("# Source: OpenAQ open data archive (AWS) https://registry.opendata.aws/openaq/")
    assert meta[2].startswith("# Licence: Varies by upstream provider")
    assert meta[3].startswith("# Units: value in ug/m3 after normalisation")
    assert all("," not in line and '"' not in line for line in meta)
    assert [(x["value"], x["raw_value"], x["quality_flag"]) for x in rows] == [
        ("20.0", "20", "valid"),
        ("0.0", "0", "valid"),
        ("'-999.0", "'-999", "invalid"),
    ]
    assert rows[0]["measured_at_utc"] == "2025-01-14T19:00:00+00:00"
    assert rows[0]["ingested_from"] == "openaq-archive"


@pytest.mark.parametrize("lead", ["=", "+", "-", "@", "\t", "\r"])
def test_readings_csv_defuses_formula_cells(client, session, lead):  # noqa: F811
    _seed(session, values=[20])
    payload = f"{lead}HYPERLINK(1)"
    session.execute(text("update measurement set raw_value = :v, raw_unit = :v"), {"v": payload})
    session.commit()
    r = client.get(f"/api/v1/stations/{_station_id(client)}/readings.csv", params=RANGE)
    _, rows = _table(r.text)
    assert rows[0]["raw_value"] == "'" + payload
    assert rows[0]["raw_unit"] == "'" + payload


def test_readings_csv_refuses_long_or_empty_ranges(client, session):  # noqa: F811
    _seed(session)
    sid = _station_id(client)
    too_long = {"start": "2024-01-01T00:00:00Z", "end": "2025-02-05T00:00:00Z"}
    assert client.get(f"/api/v1/stations/{sid}/readings.csv", params=too_long).status_code == 422
    backwards = {"start": RANGE["end"], "end": RANGE["start"]}
    assert client.get(f"/api/v1/stations/{sid}/readings.csv", params=backwards).status_code == 422
    assert client.get("/api/v1/stations/999999/readings.csv", params=RANGE).status_code == 404
    assert client.get(f"/api/v1/stations/{sid}/readings.csv").status_code == 422


def test_readings_csv_is_rate_limited_like_the_rest(client, session):  # noqa: F811
    _seed(session)
    sid = _station_id(client)
    limiter = next(m for m in appmod.app.user_middleware if m.cls is RateLimit)
    original = limiter.kwargs["per_minute"]
    limiter.kwargs["per_minute"] = 2
    appmod.app.middleware_stack = None
    try:
        c = TestClient(appmod.app)
        codes = [c.get(f"/api/v1/stations/{sid}/readings.csv", params=RANGE).status_code for _ in range(3)]
    finally:
        limiter.kwargs["per_minute"] = original
        appmod.app.middleware_stack = None
    assert codes == [200, 200, 429]


def test_history_daily_keeps_short_days_without_a_mean(client, session):  # noqa: F811
    _seed(session, hours=20)
    days = client.get("/api/v1/history/daily").json()
    assert days["min_valid_hours"] == 18
    # 00:00 to 19:00 local on 15 Jan: 20 valid hours on one local day.
    assert days["days"] == [{"day": "2025-01-15", "mean": 29.5, "valid_hours": 20}]

    appmod._cache.clear()
    session.execute(text("delete from measurement where raw_timestamp >= '2025-01-15T03:00'"))
    session.commit()
    short = client.get("/api/v1/history/daily").json()["days"]
    assert short == [{"day": "2025-01-15", "mean": None, "valid_hours": 3}]


def test_hour_by_month_blanks_cells_under_twenty_hours(client, session):  # noqa: F811
    _seed(session, hours=6)
    # Copy the 6 local hours of 15 Jan onto the other 30 January days: 31 valid readings per hour.
    session.execute(
        text(
            """insert into measurement (sensor_id, measured_at, value, unit, raw_value, raw_unit, raw_timestamp,
                   quality_flag, quality_reasons, ingestion_run_id)
               select sensor_id, measured_at - make_interval(days => d), value + d, unit, raw_value, raw_unit,
                      raw_timestamp, quality_flag, quality_reasons, ingestion_run_id
               from measurement, generate_series(-16, 14) d where d <> 0"""
        )
    )
    # Leave local 05:00 with 19 readings, one short of the threshold.
    session.execute(text("delete from measurement where raw_timestamp like '%T05:%' and measured_at < '2025-01-13'"))
    session.commit()
    refresh_stats(session)
    grid = client.get("/api/v1/history/hour-by-month").json()
    assert grid["min_valid_hours"] == 20 and len(grid["cells"]) == 12 * 24
    cell = {(c["month"], c["hour"]): c for c in grid["cells"]}
    assert cell[(1, 0)]["valid_hours"] == 31 and cell[(1, 0)]["median"] == 19.0
    assert cell[(1, 5)]["valid_hours"] == 19 and cell[(1, 5)]["median"] is None
    assert cell[(7, 12)] == {"month": 7, "hour": 12, "valid_hours": 0, "median": None}


def test_freshness_window_for_a_forecast_is_thirty_six_hours(client, session):  # noqa: F811
    _seed(session, hours=12)
    refresh_stats(session)
    last = datetime(2025, 1, 15, 6, tzinfo=UTC)  # 11:00 local, the last seeded hour
    appmod.app.dependency_overrides[appmod.now_utc] = lambda: last.replace(day=16, hour=17)
    fresh = client.get("/api/v1/forecast/latest").json()
    assert fresh["status"] == "not_issued" and fresh["max_input_age_hours"] == 36
    appmod.app.dependency_overrides[appmod.now_utc] = lambda: last.replace(day=16, hour=18)
    stale = client.get("/api/v1/forecast/latest").json()
    assert stale["status"] == "unavailable" and stale["forecasts"] == []
