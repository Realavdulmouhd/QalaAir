"""Ingestion against a real PostGIS test database, with the S3 bucket mocked by respx."""

from datetime import date

import httpx
import pytest
import respx
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from qalaair.ingest.pipeline import ingest_ghcnh, ingest_openaq_archive
from qalaair.ingest.registry import StationCandidate
from qalaair.models import Measurement, Station, WeatherObservation
from qalaair.sources import ghcnh
from tests.conftest import make_csv_gz, make_ghcnh_parquet

pytestmark = pytest.mark.db
BASE = "https://openaq-data-archive.s3.amazonaws.com"
CAND = StationCandidate(8876, "AirNow", "reference", "test")


def _listing(keys):
    items = "".join(f"<Contents><Key>{k}</Key><Size>1</Size><LastModified>x</LastModified></Contents>" for k in keys)
    return (
        f'<?xml version="1.0"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">'
        f"{items}<IsTruncated>false</IsTruncated></ListBucketResult>"
    )


K1 = "records/csv.gz/locationid=8876/year=2025/month=01/location-8876-20250115.csv.gz"
K2 = "records/csv.gz/locationid=8876/year=2025/month=01/location-8876-20250116.csv.gz"
ROW = '8876,25903,"Almaty-8876","2025-01-15T{h}:00:00+05:00","43.252855","76.93118","pm25","µg/m³","{v}"'


def _mock(router, day1_values, day2_status=None, unit="µg/m³"):
    """List K1, and K2 too when day2_status is given; K2 then answers with that status."""
    keys = [K1] if day2_status is None else [K1, K2]
    router.get(url__regex=rf"{BASE}/\?.*").mock(return_value=httpx.Response(200, text=_listing(keys)))
    rows = [ROW.format(h=f"{i:02d}", v=v) for i, v in enumerate(day1_values, 1)]
    rows = [r.replace('"µg/m³"', f'"{unit}"') for r in rows]
    body = make_csv_gz([*rows, rows[0]])  # in-file duplicate
    router.get(f"{BASE}/{K1}").mock(return_value=httpx.Response(200, content=body))
    if day2_status is not None:
        router.get(f"{BASE}/{K2}").mock(return_value=httpx.Response(day2_status))


def test_ingest_is_idempotent_and_tracks_revisions(session):
    with respx.mock(assert_all_called=False) as r:
        _mock(r, [10, 0, -2, -999])
        run1 = ingest_openaq_archive(session, [CAND], date(2025, 1, 15), date(2025, 1, 16))
    assert run1.status == "succeeded"
    assert run1.rows_inserted == 4 and run1.rows_duplicate == 1
    flags = dict(session.execute(text("select raw_value, quality_flag from measurement")).all())
    assert flags == {"10": "valid", "0": "valid", "-2": "suspect", "-999": "invalid"}

    with respx.mock(assert_all_called=False) as r:
        _mock(r, [10, 0, -2, -999])
        run2 = ingest_openaq_archive(session, [CAND], date(2025, 1, 15), date(2025, 1, 16))
    assert run2.rows_inserted == 0 and run2.rows_revised == 0
    assert session.scalar(select(func.count()).select_from(Measurement)) == 4

    with respx.mock(assert_all_called=False) as r:
        _mock(r, [12, 0, -2, -999])  # source rewrote one hour
        run3 = ingest_openaq_archive(session, [CAND], date(2025, 1, 15), date(2025, 1, 16))
    assert run3.rows_revised == 1 and run3.rows_inserted == 0
    m = session.scalar(select(Measurement).where(Measurement.raw_value == "12"))
    assert m.ingestion_run_id == run3.id


def test_station_geometry_and_utc_storage(session):
    with respx.mock(assert_all_called=False) as r:
        _mock(r, [10])
        ingest_openaq_archive(session, [CAND], date(2025, 1, 15), date(2025, 1, 15))
    st = session.scalar(select(Station))
    assert st.meta["provider_verified"] is False
    lon, lat = session.execute(text("select ST_X(geom), ST_Y(geom) from station")).one()
    assert (round(lat, 4), round(lon, 4)) == (43.2529, 76.9312)
    ts = session.scalar(text("select measured_at at time zone 'UTC' from measurement"))
    assert ts.isoformat() == "2025-01-14T20:00:00"


def test_outside_study_area_rejected(session):
    far = '9,1,"Astana","2025-01-15T01:00:00+05:00","51.16","71.47","pm25","µg/m³","10"'
    with respx.mock(assert_all_called=False) as r:
        r.get(url__regex=rf"{BASE}/\?.*").mock(return_value=httpx.Response(200, text=_listing([K1])))
        r.get(f"{BASE}/{K1}").mock(return_value=httpx.Response(200, content=make_csv_gz([far])))
        run = ingest_openaq_archive(session, [CAND], date(2025, 1, 15), date(2025, 1, 15))
    assert run.rows_rejected == 1
    assert session.scalar(select(func.count()).select_from(Station)) == 0


def test_server_errors_retry_then_mark_run_partial(session, monkeypatch):
    import tenacity

    from qalaair.sources import http as h

    monkeypatch.setattr(h.get_bytes.retry, "wait", tenacity.wait_none())
    with respx.mock(assert_all_called=False) as r:
        _mock(r, [10], day2_status=503)
        run = ingest_openaq_archive(session, [CAND], date(2025, 1, 15), date(2025, 1, 16))
        assert r.calls.call_count >= 1 + 1 + 5  # listing, good file, 5 attempts on the bad one
    assert run.status == "partial" and run.files_failed == 1 and run.rows_inserted == 1


def test_fault_day_marks_rest_of_day_invalid_and_clears_on_revision(session):
    # 1 impossible hour in 4 (25% >= 10% threshold): the plausible hours that day become invalid.
    with respx.mock(assert_all_called=False) as r:
        _mock(r, [20, 1500, 30, 40])
        ingest_openaq_archive(session, [CAND], date(2025, 1, 15), date(2025, 1, 16))
    rows = {
        r: (f, q)
        for r, f, q in session.execute(text("select raw_value, quality_flag, quality_reasons from measurement")).all()
    }
    assert rows == {
        "20": ("invalid", ["fault_day"]),
        "1500": ("invalid", ["above_physical_max"]),
        "30": ("invalid", ["fault_day"]),
        "40": ("invalid", ["fault_day"]),
    }

    with respx.mock(assert_all_called=False) as r:
        _mock(r, [20, 15, 30, 40])  # source corrected the bad hour
        ingest_openaq_archive(session, [CAND], date(2025, 1, 15), date(2025, 1, 16))
    flags = set(session.scalars(text("select quality_flag from measurement")).all())
    assert flags == {"valid"}


@pytest.mark.parametrize("status", [403, 404])
def test_listed_file_that_is_refused_or_missing_fails_the_run(session, status):
    # The key came from the bucket's own listing, so a refusal is a lost file, not an absent day.
    with respx.mock(assert_all_called=False) as r:
        _mock(r, [10], day2_status=status)
        run = ingest_openaq_archive(session, [CAND], date(2025, 1, 15), date(2025, 1, 16))
    assert run.files_seen == 2
    assert run.files_failed == 1
    assert run.status == "partial"


def test_changed_unit_counts_as_revision(session):
    with respx.mock(assert_all_called=False) as r:
        _mock(r, [10])
        ingest_openaq_archive(session, [CAND], date(2025, 1, 15), date(2025, 1, 15))
    with respx.mock(assert_all_called=False) as r:
        _mock(r, [10], unit="ppm")  # same number, source corrected the unit
        run = ingest_openaq_archive(session, [CAND], date(2025, 1, 15), date(2025, 1, 15))
    assert run.rows_revised == 1
    m = session.scalar(select(Measurement))
    assert m.raw_unit == "ppm"
    assert (m.quality_flag, m.quality_reasons) == ("invalid", ["unit_unconvertible"])


@pytest.mark.parametrize("raw", ["nan", "NaN", "inf", "-inf", "Infinity"])
def test_non_finite_values_are_stored_invalid_without_a_value(session, raw):
    with respx.mock(assert_all_called=False) as r:
        _mock(r, [raw])
        ingest_openaq_archive(session, [CAND], date(2025, 1, 15), date(2025, 1, 15))
    m = session.scalar(select(Measurement))
    assert m.value is None
    assert (m.quality_flag, m.quality_reasons) == ("invalid", ["unparseable_value"])


def test_fault_days_use_utc_days_whatever_the_connection_time_zone(session):
    from qalaair.quality.context import flag_fault_days

    # 19:30 and 20:30 UTC on 14 Jan fall on 15 Jan in Almaty (UTC+5). Only the UTC day 14 Jan
    # holds the impossible reading, so the 20:30 reading is on the same UTC day and turns
    # invalid, while 15 Jan 02:00 UTC stays valid.
    with respx.mock(assert_all_called=False) as r:
        rows = [
            ROW.replace("2025-01-15T{h}:00:00+05:00", "2025-01-15T00:30:00+05:00").format(h="", v=1500),
            ROW.replace("2025-01-15T{h}:00:00+05:00", "2025-01-15T01:30:00+05:00").format(h="", v=20),
            ROW.replace("2025-01-15T{h}:00:00+05:00", "2025-01-15T07:00:00+05:00").format(h="", v=25),
        ]
        r.get(url__regex=rf"{BASE}/\?.*").mock(return_value=httpx.Response(200, text=_listing([K1])))
        r.get(f"{BASE}/{K1}").mock(return_value=httpx.Response(200, content=make_csv_gz(rows)))
        ingest_openaq_archive(session, [CAND], date(2025, 1, 15), date(2025, 1, 15))
    # flag_fault_days commits, so a zone change outlives its transaction. Run on a connection of
    # its own and throw it away, so no pooled connection is left on Almaty time.
    conn = session.get_bind().connect()
    zoned = Session(bind=conn)
    try:
        for zone in ("UTC", "Asia/Almaty"):
            zoned.execute(text(f"set time zone '{zone}'"))
            flag_fault_days(zoned)
            flags = dict(zoned.execute(text("select raw_value, quality_flag from measurement")).all())
            assert flags == {"1500": "invalid", "20": "invalid", "25": "valid"}, zone
    finally:
        zoned.close()
        conn.invalidate()


def test_weather_reingest_rewrites_rows_when_a_cleaning_rule_changes(session, monkeypatch):
    content = make_ghcnh_parquet(
        [{"DATE": "2025-01-15T00:00:00", "temperature": -3.0, "temperature_Quality_Code": "1"}]
    )
    with respx.mock(assert_all_called=False) as router:
        router.get(url__regex=r".*/by-year/2025/parquet/.*").mock(return_value=httpx.Response(200, content=content))
        first = ingest_ghcnh(session, "KZM00036870", [2025])
        assert (first.status, first.rows_inserted) == ("succeeded", 1)
        assert session.scalar(select(WeatherObservation.temperature_c)) == -3.0

        monkeypatch.setitem(ghcnh.PLAUSIBLE, "temperature_c", (-50.0, -10.0))
        second = ingest_ghcnh(session, "KZM00036870", [2025])
    assert (second.rows_inserted, second.rows_revised) == (0, 1)
    session.expire_all()
    assert session.scalar(select(WeatherObservation.temperature_c)) is None
    assert session.scalar(select(WeatherObservation.raw))["temperature"] == "-3.0"
