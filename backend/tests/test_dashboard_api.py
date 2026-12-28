"""Endpoints behind the homepage and dashboard, against the test database."""

from datetime import UTC, date, datetime

import httpx
import pytest
import respx
from sqlalchemy import text

from qalaair.anomaly.flags import run_flags
from qalaair.api import app as appmod
from qalaair.ingest.pipeline import ingest_openaq_archive, refresh_stats
from qalaair.ingest.registry import StationCandidate
from tests.conftest import make_csv_gz
from tests.test_api import client  # noqa: F401
from tests.test_ingest_db import BASE

pytestmark = pytest.mark.db

STATIONS = {
    8876: ("reference", 43.252855, 76.93118),
    9001: ("low_cost", 43.24, 76.90),
    9002: ("low_cost", 43.26, 76.95),
    9003: ("low_cost", 43.22, 76.88),
}


def _key(loc: int) -> str:
    return f"records/csv.gz/locationid={loc}/year=2025/month=01/location-{loc}-20250115.csv.gz"


def _row(loc: int, sensor: int, hour: int, parameter: str, value: float) -> str:
    _, lat, lon = STATIONS[loc]
    when = f"2025-01-15T{hour:02d}:00:00+05:00"
    return f'{loc},{sensor},"Almaty-{loc}","{when}","{lat}","{lon}","{parameter}","µg/m³","{value}"'


def _ingest(session, rows_by_loc: dict[int, list[str]]):
    def listing(request):
        prefix = request.url.params.get("prefix", "")
        keys = [_key(loc) for loc in rows_by_loc if f"locationid={loc}/" in prefix]
        items = "".join(
            f"<Contents><Key>{k}</Key><Size>1</Size><LastModified>x</LastModified></Contents>" for k in keys
        )
        return httpx.Response(
            200,
            text=f'<?xml version="1.0"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">'
            f"{items}<IsTruncated>false</IsTruncated></ListBucketResult>",
        )

    with respx.mock(assert_all_called=False) as r:
        r.get(url__regex=rf"{BASE}/\?.*").mock(side_effect=listing)
        for loc, rows in rows_by_loc.items():
            r.get(f"{BASE}/{_key(loc)}").mock(return_value=httpx.Response(200, content=make_csv_gz(rows)))
        ingest_openaq_archive(
            session,
            [StationCandidate(loc, "test", STATIONS[loc][0], "t") for loc in rows_by_loc],
            date(2025, 1, 15),
            date(2025, 1, 15),
        )
    refresh_stats(session)


def _network(session, hours: int = 12):
    rows = {
        8876: [_row(8876, 1, h, "pm25", 20 + h) for h in range(hours)],
        9001: [_row(9001, 11, h, "pm25", 30 + h) for h in range(hours)]
        + [_row(9001, 12, h, "pm10", 50 + h) for h in range(hours)],
        9002: [_row(9002, 21, h, "pm25", 32 + h) for h in range(hours)],
        9003: [_row(9003, 31, h, "pm25", 34 + h) for h in range(hours)],
    }
    _ingest(session, rows)


def test_meta_states_the_published_thresholds(client):  # noqa: F811
    m = client.get("/api/v1/meta").json()
    assert m["freshness_hours"] == {"live_below": 2, "delayed_below": 6}
    assert m["forecast_max_input_age_hours"] == 36
    assert m["flags"]["spike"]["mad_z_above"] == 5.0
    assert m["flags"]["flatline"]["same_value_hours"] == 6
    assert m["flags"]["divergence"] == {"mad_z_above": 3.0, "min_hours": 3, "min_stations": 3}
    assert m["who_2021"]["pm25"]["24h"] == 15.0 and m["who_2021"]["pm10"]["24h"] == 45.0


@pytest.mark.parametrize(
    ("hours_after", "status"),
    [(0, "live"), (1.9, "live"), (2.0, "delayed"), (6.0, "delayed"), (6.1, "stale")],
)
def test_freshness_boundaries_are_two_and_six_hours(hours_after, status):
    last = datetime(2025, 1, 15, 6, tzinfo=UTC)
    now = last + appmod.timedelta(hours=hours_after)
    assert appmod.freshness(last, now)["status"] == status
    assert appmod.freshness(None, now)["status"] == "no_data"


def test_latest_says_which_stations_report_pm10(client, session):  # noqa: F811
    _network(session)
    out = client.get("/api/v1/latest").json()
    by_id = {s["source_station_id"]: s for s in out["stations"]}
    assert out["stations"][0]["sensor_class"] == "reference"
    ref = by_id["8876"]
    assert ref["reports_pm10"] is False and ref["pm10"] is None
    assert ref["pm25"]["value"] == 31.0
    assert ref["pm25"]["measured_at_utc"] == "2025-01-15T06:00:00+00:00"
    lc = by_id["9001"]
    assert lc["reports_pm10"] is True and lc["pm10"]["value"] == 61.0
    assert lc["sensor_class"] == "low_cost" and lc["corrected"] is False


def test_recent_keeps_the_reference_apart_from_the_low_cost_median(client, session):  # noqa: F811
    _network(session)
    out = client.get("/api/v1/recent?parameter=pm25&hours=24").json()
    assert out["end_utc"] == "2025-01-15T06:00:00+00:00"
    assert [p["value"] for p in out["reference"]["points"]] == [20.0 + h for h in range(12)]
    assert out["low_cost_median"][0] == {"t_utc": "2025-01-14T19:00:00+00:00", "value": 32.0, "n": 3}
    assert out["low_cost_stations"] == 3
    pm10 = client.get("/api/v1/recent?parameter=pm10").json()
    assert pm10["reference"] is None and pm10["low_cost_stations"] == 1


def test_recent_with_no_data_says_so(client, session):  # noqa: F811
    out = client.get("/api/v1/recent").json()
    assert out["end_utc"] is None and out["freshness"]["status"] == "no_data"
    assert out["reference"] is None and out["low_cost_median"] == []


def test_timeline_leaves_missing_hours_empty(client, session):  # noqa: F811
    _network(session)
    session.execute(text("delete from measurement where raw_timestamp = '2025-01-15T05:00:00+05:00'"))
    session.commit()
    refresh_stats(session)
    out = client.get("/api/v1/network/timeline?hours=12").json()
    assert len(out["hours_utc"]) == 12 and out["hours_utc"][-1] == "2025-01-15T06:00:00+00:00"
    for station in out["stations"]:
        assert len(station["values"]) == 12
        assert station["values"][-7] is None  # 05:00 local is 00:00 UTC, seventh from the end
    assert client.get("/api/v1/network/timeline?hours=500").status_code == 422


def test_weekday_hour_has_every_cell_and_blanks_thin_ones(client, session):  # noqa: F811
    _network(session)
    grid = client.get("/api/v1/history/weekday-hour").json()
    assert len(grid["cells"]) == 7 * 24
    wed = [c for c in grid["cells"] if c["weekday"] == 2 and c["hour"] == 3][0]
    # 15 Jan 2025 was a Wednesday. One reading per cell is far under the 20 needed for a median.
    assert wed == {"weekday": 2, "hour": 3, "valid_hours": 1, "median": None}


def test_monthly_summary_uses_only_complete_days(client, session):  # noqa: F811
    _network(session, hours=20)
    out = client.get("/api/v1/history/monthly").json()
    jan = out["by_month"][0]
    assert jan["month"] == 1 and jan["n"] == 1 and jan["median"] == 29.5
    appmod._cache.clear()
    session.execute(text("delete from measurement where raw_timestamp >= '2025-01-15T05:00'"))
    session.commit()
    thin = client.get("/api/v1/history/monthly").json()
    assert thin["by_month"][0] == {"month": 1, "n": 0}


def test_pollution_pairs_pm25_with_pm10_and_counts_guideline_days(client, session):  # noqa: F811
    _network(session, hours=20)
    out = client.get("/api/v1/analysis/pollution").json()
    assert out["guideline"]["pm25"] == 15.0
    assert out["exceedance_by_year"] == [{"year": 2025, "days_with_mean": 1, "days_above": 1}]
    assert out["reference_reports_pm10"] is False
    [pair] = out["pm25_pm10_pairs"]
    day = pair["days"][0]
    assert (day["pm25"], day["pm10"], day["ratio"]) == (39.5, 59.5, 0.66)
    assert pair["pm10_days_above_guideline"] == 1


def test_wind_analysis_says_there_is_no_upper_air_data(client, session):  # noqa: F811
    out = client.get("/api/v1/analysis/wind").json()
    assert "no upper-air soundings" in out["upper_air"]
    assert "makes no claim" in out["upper_air"]
    assert out["rose"]["sectors"] == 16 and out["rose"]["hours"] == 0
    assert client.get("/api/v1/analysis/wind?season=summer").status_code == 422


def test_flags_are_stored_without_touching_measurements(client, session):  # noqa: F811
    _network(session)
    # Make 9002 report one value for eight hours, and 9003 sit far above the network for four.
    session.execute(
        text(
            """update measurement set value = 7 where sensor_id in (select se.id from sensor se
               join station st on st.id = se.station_id where st.source_station_id = '9002')
               and raw_timestamp < '2025-01-15T08:00'"""
        )
    )
    session.commit()
    before = session.execute(text("select id, value, quality_flag from measurement order by id")).all()
    counts = run_flags(session)
    after = session.execute(text("select id, value, quality_flag from measurement order by id")).all()
    assert before == after
    assert counts["flatline"] == 8
    out = client.get("/api/v1/flags?rule=flatline").json()
    assert {i["name"] for i in out["items"]} == {"Almaty-9002"}
    assert out["thresholds"]["flatline"]["same_value_hours"] == 6
    assert client.get("/api/v1/flags?rule=guess").status_code == 422


def test_missingness_counts_valid_hours_per_station_and_day(client, session):  # noqa: F811
    _network(session)
    out = client.get("/api/v1/quality/missingness?days=7").json()
    assert out["days"][-1] == "2025-01-15" and len(out["days"]) == 7
    ref = [s for s in out["stations"] if s["name"] == "Almaty-8876"][0]
    assert ref["valid_hours"] == [0, 0, 0, 0, 0, 0, 12]


def test_rejected_readings_are_counted_by_reason(client, session):  # noqa: F811
    rows = {8876: [_row(8876, 1, 0, "pm25", 10), _row(8876, 1, 1, "pm25", -999), _row(8876, 1, 2, "pm25", -2)]}
    _ingest(session, rows)
    out = client.get("/api/v1/quality/rejected").json()
    reasons = {(r["flag"], r["reason"]): r["n"] for r in out["by_reason"]}
    assert reasons == {("invalid", "sentinel_value"): 1, ("suspect", "negative_noise"): 1}


def test_coverage_counts_stations_per_month_by_class(client, session):  # noqa: F811
    _network(session)
    months = client.get("/api/v1/quality/coverage").json()["months"]
    by_class = {m["sensor_class"]: m for m in months}
    assert by_class["low_cost"]["stations"] == 3 and by_class["reference"]["stations"] == 1
    assert by_class["reference"]["station_hours"] == 12 and by_class["reference"]["hours_in_month"] == 744


def test_pm10_rows_are_stored_as_their_own_sensor_with_their_own_unit(session):
    _ingest(session, {9001: [_row(9001, 12, h, "pm10", 40 + h) for h in range(3)] + [_row(9001, 11, 0, "pm25", 9)]})
    sensors = session.execute(
        text(
            """select se.parameter, se.unit, count(m.id) from sensor se join measurement m on m.sensor_id = se.id
               group by 1, 2 order by 1"""
        )
    ).all()
    assert sensors == [("pm10", "ug/m3", 3), ("pm25", "ug/m3", 1)]
