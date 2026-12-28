"""Operational forecast: issued from current data only, stored apart from backtests."""

from datetime import UTC, datetime

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from qalaair.api import app as appmod
from qalaair.forecast.operational import issue_operational
from qalaair.forecast.run import run_forecast
from qalaair.ingest.pipeline import refresh_stats
from qalaair.models import Forecast, ModelVersion
from tests.test_pipeline_db import seeded  # noqa: F401

pytestmark = pytest.mark.db
# The seeded record ends 2025-06-30 23:00 UTC.
FRESH = datetime(2025, 7, 1, 12, tzinfo=UTC)
AT_LIMIT = datetime(2025, 7, 2, 11, tzinfo=UTC)


def _operational(s):
    return s.scalars(select(Forecast).where(Forecast.kind == "operational").order_by(Forecast.horizon)).all()


def test_current_data_gives_one_stored_forecast_per_lead(seeded):  # noqa: F811
    s = seeded
    backtest = run_forecast(s, "8876")
    out = issue_operational(s, "8876", now=FRESH)
    assert out["status"] == "issued" and out["issued_for"] == "2025-06-30"
    rows = _operational(s)
    assert [r.horizon for r in rows] == [1, 2, 3]
    for r, h in zip(rows, (1, 2, 3), strict=True):
        assert r.lower <= r.value <= r.upper and r.interval_level == 0.8 and r.observed is None
        assert r.issued_for == pd.Timestamp("2025-06-30", tz="Asia/Almaty")
        assert r.target_day == pd.Timestamp("2025-06-30", tz="Asia/Almaty") + pd.Timedelta(days=h)
        mv = s.get(ModelVersion, r.model_version_id)
        assert mv.name == backtest["chosen_on_validation"][str(h)]
        assert mv.train_end <= pd.Timestamp("2023-06-30", tz="Asia/Almaty")

    issue_operational(s, "8876", now=FRESH)
    assert len(_operational(s)) == 3


def test_data_thirty_six_hours_old_gives_no_forecast(seeded):  # noqa: F811
    out = issue_operational(seeded, "8876", now=AT_LIMIT)
    assert out["status"] == "stale" and out["forecasts"] == []
    assert out["last_valid_utc"] == "2025-06-30T23:00:00+00:00"
    assert _operational(seeded) == []


def test_api_shows_the_operational_forecast_only_while_inputs_are_current(seeded, engine):  # noqa: F811
    from sqlalchemy.orm import sessionmaker

    s = seeded
    issue_operational(s, "8876", now=FRESH)
    refresh_stats(s)
    factory = sessionmaker(bind=engine)

    def _db():
        with factory() as db:
            yield db

    appmod.app.dependency_overrides[appmod.db] = _db
    appmod._cache.clear()
    try:
        c = TestClient(appmod.app)
        appmod.app.dependency_overrides[appmod.now_utc] = lambda: FRESH
        issued = c.get("/api/v1/forecast/latest").json()
        appmod.app.dependency_overrides[appmod.now_utc] = lambda: AT_LIMIT
        stale = c.get("/api/v1/forecast/latest").json()
    finally:
        appmod.app.dependency_overrides.clear()
    assert issued["status"] == "issued" and issued["kind"] == "operational"
    assert [f["horizon_days"] for f in issued["forecasts"]] == [1, 2, 3]
    first = issued["forecasts"][0]
    assert first["issued_for"] == "2025-06-30" and first["target_day"] == "2025-07-01"
    assert first["lower"] <= first["forecast"] <= first["upper"] and first["model"] and first["model_fingerprint"]
    assert stale["status"] == "unavailable" and stale["forecasts"] == []
