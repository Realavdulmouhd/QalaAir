from datetime import UTC, date, datetime

import httpx
import pytest
import respx
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import sessionmaker

from qalaair.api import app as appmod
from qalaair.ingest.pipeline import ingest_openaq_archive
from qalaair.ingest.registry import StationCandidate
from tests.conftest import make_csv_gz
from tests.test_ingest_db import BASE, K1, _listing

pytestmark = pytest.mark.db


@pytest.fixture
def client(session, engine, monkeypatch):
    from sqlalchemy.orm import sessionmaker

    factory = sessionmaker(bind=engine)

    def _db():
        s = factory()
        try:
            yield s
        finally:
            s.close()

    appmod.app.dependency_overrides[appmod.db] = _db
    appmod.app.dependency_overrides[appmod.now_utc] = lambda: datetime(2025, 1, 15, 3, tzinfo=UTC)
    appmod._cache.clear()
    yield TestClient(appmod.app)
    appmod.app.dependency_overrides.clear()


ROW = '8876,25903,"Almaty-8876","2025-01-15T{h:02d}:00:00+05:00","43.252855","76.93118","pm25","µg/m³","{v}"'


def _seed(session, hours=12, values=None):
    values = values or [20 + h for h in range(hours)]
    rows = [ROW.format(h=h, v=v) for h, v in enumerate(values)]
    with respx.mock(assert_all_called=False) as r:
        r.get(url__regex=rf"{BASE}/\?.*").mock(return_value=httpx.Response(200, text=_listing([K1])))
        r.get(f"{BASE}/{K1}").mock(return_value=httpx.Response(200, content=make_csv_gz(rows)))
        ingest_openaq_archive(
            session, [StationCandidate(8876, "AirNow", "reference", "t")], date(2025, 1, 15), date(2025, 1, 15)
        )


def test_health_and_headers(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200 and r.json()["database"] == "ok"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"


def test_stations_geojson_and_freshness(client, session):
    _seed(session)
    fc = client.get("/api/v1/stations").json()
    assert fc["type"] == "FeatureCollection" and len(fc["features"]) == 1
    p = fc["features"][0]["properties"]
    assert fc["features"][0]["geometry"]["coordinates"] == [76.93118, 43.252855]
    # last obs 2025-01-15T11:00+05 = 06:00Z; "now" is 03:00Z -> negative age -> live
    assert p["freshness"]["status"] == "live"
    assert p["provider_verified"] is False


def test_overview_nowcast_and_scale_label(client, session):
    _seed(session)
    o = client.get("/api/v1/overview").json()
    assert o["reference"]["aqi_scale"].startswith("US EPA AQI")
    assert o["reference"]["nowcast_pm25"] is not None
    assert o["reference"]["aqi"]["category"] == "moderate"


def test_series_validates_range(client, session):
    _seed(session)
    sid = client.get("/api/v1/stations").json()["features"][0]["properties"]["id"]
    ok = client.get(f"/api/v1/stations/{sid}/series", params={"resolution": "hour"})
    assert ok.status_code == 200 and len(ok.json()["points"]) == 12
    bad = client.get(
        f"/api/v1/stations/{sid}/series", params={"start": "2020-01-01T00:00:00Z", "end": "2025-01-01T00:00:00Z"}
    )
    assert bad.status_code == 422
    assert client.get(f"/api/v1/stations/{sid}/series", params={"parameter": "x"}).status_code == 422
    assert client.get("/api/v1/stations/999999/series").status_code == 404


def test_latest_forecast_refuses_stale_inputs(client, session, monkeypatch):
    _seed(session)
    appmod.app.dependency_overrides[appmod.now_utc] = lambda: datetime(2026, 12, 17, tzinfo=UTC)
    r = client.get("/api/v1/forecast/latest").json()
    assert r["status"] == "unavailable" and r["forecasts"] == []
    assert r["freshness"]["status"] == "stale"


def test_anomaly_filter_validation(client):
    assert client.get("/api/v1/anomalies", params={"method": "x; drop table"}).status_code == 422
    assert client.get("/api/v1/anomalies", params={"limit": 10_000}).status_code == 422


def test_rate_limit(client):
    from qalaair.api.security import RateLimit

    app = appmod.FastAPI()
    app.add_middleware(RateLimit, per_minute=3)
    app.get("/x")(lambda: {"ok": True})
    c = TestClient(app)
    codes = [c.get("/x").status_code for _ in range(5)]
    assert codes[:3] == [200, 200, 200] and codes[-1] == 429

    trusted = appmod.FastAPI()
    trusted.add_middleware(RateLimit, per_minute=3, exempt_networks=["10.1.0.0/16"])
    trusted.get("/x")(lambda: {"ok": True})
    tc = TestClient(trusted, client=("10.1.2.3", 5000))
    assert {tc.get("/x").status_code for _ in range(6)} == {200}


def test_quality_and_status_listings(client, session):
    _seed(session, hours=6)
    q = client.get("/api/v1/quality")
    assert q.status_code == 200
    st = q.json()["stations"][0]
    assert st["readings"] == 6 and st["valid"] == 6 and st["hourly_completeness"] == 1.0
    assert q.json()["runs"][0]["status"] == "succeeded"
    fc = client.get("/api/v1/stations").json()
    assert fc["features"][0]["properties"]["observations"] == 6
    assert fc["features"][0]["properties"]["last_value"] == 25.0
    assert client.get("/api/v1/sources").status_code == 200


def test_rate_limit_still_applies_outside_exempt_network():
    from qalaair.api.security import RateLimit

    app = appmod.FastAPI()
    app.add_middleware(RateLimit, per_minute=2, exempt_networks=["10.1.0.0/16"])
    app.get("/x")(lambda: {"ok": True})
    c = TestClient(app, client=("192.0.2.7", 5000))
    assert [c.get("/x").status_code for _ in range(3)][-1] == 429


def test_non_finite_readings_do_not_break_the_api(client, session):
    _seed(session, values=[20, "nan", 22, "inf", 24, "-inf", 26])
    sid = client.get("/api/v1/stations").json()["features"][0]["properties"]["id"]
    for path in (
        "/api/v1/stations",
        f"/api/v1/stations/{sid}/series",
        f"/api/v1/stations/{sid}/completeness",
        "/api/v1/overview",
        "/api/v1/quality",
    ):
        assert client.get(path).status_code == 200, path
    points = client.get(f"/api/v1/stations/{sid}/series").json()["points"]
    assert [p["value"] for p in points] == [20.0, None, 22.0, None, 24.0, None, 26.0]
    q = client.get("/api/v1/quality").json()["stations"][0]
    assert (q["valid"], q["invalid"]) == (4, 3)


def test_freshness_ignores_a_newest_reading_that_is_invalid(client, session):
    # 00:00 to 03:00 local are valid; 04:00 local (2025-01-14T23:00Z) is a -999 sentinel, so invalid.
    _seed(session, values=[20, 21, 22, 23, -999])
    appmod.app.dependency_overrides[appmod.now_utc] = lambda: datetime(2025, 1, 14, 23, 30, tzinfo=UTC)
    station = client.get("/api/v1/stations").json()["features"][0]["properties"]
    assert station["freshness"]["last_observation_utc"] == "2025-01-14T22:00:00+00:00"
    assert station["last_value"] == 23.0
    assert station["last_reading_utc"] == "2025-01-14T23:00:00+00:00"
    overview = client.get("/api/v1/overview").json()
    assert overview["reference"]["freshness"]["last_observation_utc"] == "2025-01-14T22:00:00+00:00"
    quality = client.get("/api/v1/quality").json()["stations"][0]
    assert quality["freshness"]["last_observation_utc"] == "2025-01-14T22:00:00+00:00"


def test_api_times_are_utc_whatever_the_connection_time_zone(client, session):
    _seed(session, values=[20, 21, 22, 23, -999])
    factory = sessionmaker(bind=session.get_bind())

    def _db_in_almaty_time():
        s = factory()
        s.execute(text("set time zone 'Asia/Almaty'"))
        try:
            yield s
        finally:
            s.execute(text("set time zone 'UTC'"))
            s.close()

    appmod.app.dependency_overrides[appmod.db] = _db_in_almaty_time
    station = client.get("/api/v1/stations").json()["features"][0]["properties"]
    overview = client.get("/api/v1/overview").json()
    quality = client.get("/api/v1/quality").json()
    health = client.get("/api/v1/health").json()
    stamps = [
        station["freshness"]["last_observation_utc"],
        station["first_observation_utc"],
        station["last_reading_utc"],
        overview["reference"]["freshness"]["last_observation_utc"],
        *(p["t_utc"] for p in overview["reference"]["last_48h"]),
        quality["stations"][0]["freshness"]["last_observation_utc"],
        *(r["started_at"] for r in health["last_ingestion"]),
    ]
    assert stamps and all(t.endswith("+00:00") for t in stamps), stamps
    assert station["freshness"]["last_observation_utc"] == "2025-01-14T22:00:00+00:00"


def test_rate_limited_reply_keeps_security_headers(client):
    from qalaair.api.security import RateLimit

    limiter = next(m for m in appmod.app.user_middleware if m.cls is RateLimit)
    original = limiter.kwargs["per_minute"]
    limiter.kwargs["per_minute"] = 1
    appmod.app.middleware_stack = None  # rebuild with the low limit
    try:
        c = TestClient(appmod.app)
        replies = [c.get("/api/v1/sources") for _ in range(3)]
    finally:
        limiter.kwargs["per_minute"] = original
        appmod.app.middleware_stack = None
    limited = replies[-1]
    assert limited.status_code == 429
    assert limited.headers["X-Content-Type-Options"] == "nosniff"
    assert limited.headers["Cache-Control"] == "no-store"


def test_health_and_errors_are_not_cacheable(client, session):
    assert client.get("/api/v1/health").headers["Cache-Control"] == "no-store"
    assert client.get("/api/v1/stations/999999/series").headers["Cache-Control"] == "no-store"
    assert client.get("/api/v1/sources").headers["Cache-Control"] == "public, max-age=60"
