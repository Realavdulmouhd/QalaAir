"""Live readings from the OpenAQ API v3, with every HTTP call mocked by respx."""

import logging
from datetime import UTC, date, datetime

import httpx
import pytest
import respx
from sqlalchemy import func, select

from qalaair.config import get_settings
from qalaair.ingest.pipeline import ingest_openaq_archive, ingest_openaq_live
from qalaair.ingest.registry import StationCandidate
from qalaair.models import Measurement, Station
from qalaair.sources import openaq_api
from tests.conftest import make_csv_gz

API = "https://api.openaq.org/v3"
KEY = "test-key-7f3a9c41d2"
NOW = datetime(2025, 1, 16, 6, 0, tzinfo=UTC)
CAND = StationCandidate(8876, "AirNow (claimed)", "reference", "test")

LOCATION = {
    "id": 8876,
    "name": "Almaty",
    "timezone": "Asia/Almaty",
    "provider": {"id": 119, "name": "AirNow"},
    "owner": {"id": 4, "name": "Unknown Governmental Organization"},
    "isMonitor": True,
    "isMobile": False,
    "coordinates": {"latitude": 43.252855, "longitude": 76.93118},
    "sensors": [{"id": 25903, "name": "pm25 µg/m³", "parameter": {"id": 2, "name": "pm25", "units": "µg/m³"}}],
    "datetimeLast": {"utc": "2025-01-16T05:00:00Z", "local": "2025-01-16T10:00:00+05:00"},
}


def _reading(value, local_end: str | None) -> dict:
    period = {"label": "raw", "interval": "01:00:00"}
    if local_end is not None:
        period["datetimeTo"] = {"local": local_end}
    return {
        "value": value,
        "flagInfo": {"hasFlags": False},
        "parameter": {"name": "pm25", "units": "µg/m³"},
        "period": period,
    }


READINGS = [
    _reading(31.0, "2025-01-16T08:00:00+05:00"),
    _reading(0.0, "2025-01-16T09:00:00+05:00"),
    _reading(None, "2025-01-16T10:00:00+05:00"),
    _reading(12.0, None),
]


@pytest.fixture
def api_key(monkeypatch):
    monkeypatch.setenv("QALAAIR_OPENAQ_API_KEY", KEY)
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def _mock(router, location=LOCATION, readings=READINGS, measurement_responses=None):
    router.get(f"{API}/locations/8876").mock(return_value=httpx.Response(200, json={"results": [location]}))
    route = router.get(url__regex=rf"{API}/sensors/25903/measurements.*")
    if measurement_responses is not None:
        route.mock(side_effect=measurement_responses)
    else:
        route.mock(return_value=httpx.Response(200, json={"results": readings}))
    return route


def test_parse_location_refuses_a_response_missing_fields():
    broken = {k: v for k, v in LOCATION.items() if k != "provider"}
    with pytest.raises(openaq_api.MissingField):
        openaq_api.parse_location(broken)


def test_parse_measurement_matches_the_archive_row_for_the_same_hour():
    loc = openaq_api.parse_location(LOCATION)
    row = openaq_api.parse_measurement(_reading(27.0, "2025-11-14T16:00:00+05:00"), loc, loc.sensors[0])
    assert row.raw_value == "27.0" and row.raw_unit == "µg/m³"
    assert row.raw_timestamp == "2025-11-14T16:00:00+05:00"
    assert row.measured_at == datetime(2025, 11, 14, 11, tzinfo=UTC)
    assert row.value == 27.0 and row.unit == "ug/m3" and row.reject_reason is None


@pytest.mark.db
def test_live_rows_are_stored_like_archive_rows_and_rerun_adds_nothing(session, api_key):
    with respx.mock(assert_all_called=False) as r:
        route = _mock(r)
        run = ingest_openaq_live(session, [CAND], now=NOW, sleep=lambda s: None)
    assert run.status == "succeeded" and run.source_id == "openaq-api"
    assert run.rows_read == 4 and run.rows_inserted == 3 and run.rows_rejected == 1
    sent = route.calls[0].request
    assert sent.headers["X-API-Key"] == KEY and KEY not in str(sent.url)

    rows = {
        m.raw_timestamp: (m.value, m.raw_value, m.quality_flag, m.quality_reasons)
        for m in session.scalars(select(Measurement))
    }
    assert rows == {
        "2025-01-16T08:00:00+05:00": (31.0, "31.0", "valid", []),
        "2025-01-16T09:00:00+05:00": (0.0, "0.0", "valid", []),
        "2025-01-16T10:00:00+05:00": (None, "", "invalid", ["unparseable_value"]),
    }
    st = session.scalar(select(Station))
    assert st.provider == "AirNow" and st.sensor_class == "reference"
    assert st.meta["provider_verified"] is True and st.meta["provider_claimed"] == "AirNow (claimed)"
    assert st.meta["owner"] == "Unknown Governmental Organization"

    with respx.mock(assert_all_called=False) as r:
        _mock(r)
        rerun = ingest_openaq_live(session, [CAND], now=NOW, sleep=lambda s: None)
    assert rerun.rows_inserted == 0 and rerun.rows_revised == 0
    assert session.scalar(select(func.count()).select_from(Measurement)) == 3


@pytest.mark.db
def test_live_and_archive_share_one_station_and_one_row_per_hour(session, api_key):
    archive_row = '8876,25903,"Almaty-8876","2025-01-16T08:00:00+05:00","43.252855","76.93118","pm25","µg/m³","31.0"'
    base = "https://openaq-data-archive.s3.amazonaws.com"
    key = "records/csv.gz/locationid=8876/year=2025/month=01/location-8876-20250116.csv.gz"
    listing = (
        '<?xml version="1.0"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">'
        f"<Contents><Key>{key}</Key><Size>1</Size><LastModified>x</LastModified></Contents>"
        "<IsTruncated>false</IsTruncated></ListBucketResult>"
    )
    with respx.mock(assert_all_called=False) as r:
        r.get(url__regex=rf"{base}/\?.*").mock(return_value=httpx.Response(200, text=listing))
        r.get(f"{base}/{key}").mock(return_value=httpx.Response(200, content=make_csv_gz([archive_row])))
        ingest_openaq_archive(session, [CAND], date(2025, 1, 16), date(2025, 1, 16))
    with respx.mock(assert_all_called=False) as r:
        _mock(r, readings=READINGS[:2])
        run = ingest_openaq_live(session, [CAND], now=NOW, sleep=lambda s: None)
    assert session.scalar(select(func.count()).select_from(Station)) == 1
    assert run.rows_inserted == 1 and run.rows_revised == 0
    assert session.scalar(select(func.count()).select_from(Measurement)) == 2


@pytest.mark.db
def test_a_429_is_waited_out_for_the_time_the_api_gives(session, api_key):
    waits = []
    limited = httpx.Response(429, headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": "7"})
    with respx.mock(assert_all_called=False) as r:
        _mock(r, measurement_responses=[limited, httpx.Response(200, json={"results": READINGS[:1]})])
        run = ingest_openaq_live(session, [CAND], now=NOW, sleep=waits.append)
    assert waits == [7.0]
    assert run.status == "succeeded" and run.rows_inserted == 1


@pytest.mark.db
def test_a_location_still_limited_after_every_attempt_makes_the_run_partial(session, api_key):
    with respx.mock(assert_all_called=False) as r:
        _mock(r, measurement_responses=[httpx.Response(429, headers={"x-ratelimit-reset": "60"})] * 5)
        run = ingest_openaq_live(session, [CAND], now=NOW, sleep=lambda s: None)
    assert run.status == "partial" and run.files_failed == 1


@pytest.mark.db
def test_a_location_response_missing_fields_makes_the_run_partial(session, api_key):
    broken = {k: v for k, v in LOCATION.items() if k != "coordinates"}
    with respx.mock(assert_all_called=False) as r:
        _mock(r, location=broken)
        run = ingest_openaq_live(session, [CAND], now=NOW, sleep=lambda s: None)
    assert run.status == "partial" and run.files_failed == 1 and run.rows_read == 0


@pytest.mark.db
def test_a_run_without_a_key_fails_and_says_which_setting(session, monkeypatch):
    monkeypatch.delenv("QALAAIR_OPENAQ_API_KEY", raising=False)
    get_settings.cache_clear()
    run = ingest_openaq_live(session, [CAND], now=NOW, sleep=lambda s: None)
    assert run.status == "failed" and "QALAAIR_OPENAQ_API_KEY" in run.error


@pytest.mark.db
def test_the_key_never_appears_in_logs_errors_or_urls(session, api_key, caplog, capsys):
    caplog.set_level(logging.DEBUG)
    logging.getLogger("httpx").setLevel(logging.DEBUG)
    logging.getLogger("httpcore").setLevel(logging.DEBUG)
    with respx.mock(assert_all_called=False) as r:
        _mock(r, measurement_responses=[httpx.Response(429, headers={"x-ratelimit-reset": "1"}), httpx.Response(404)])
        partial = ingest_openaq_live(session, [CAND], now=NOW, sleep=lambda s: None)
    with respx.mock(assert_all_called=False) as r:
        r.get(f"{API}/locations/8876").mock(return_value=httpx.Response(401, json={"detail": "Invalid credentials"}))
        refused = ingest_openaq_live(session, [CAND], now=NOW, sleep=lambda s: None)
    assert partial.status == "partial" and refused.status == "failed"
    assert "401" in refused.error
    captured = capsys.readouterr()
    for text in (caplog.text, captured.out, captured.err, partial.error or "", refused.error, repr(get_settings())):
        assert KEY not in text
