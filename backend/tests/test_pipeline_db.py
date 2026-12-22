"""End-to-end: stored observations -> features -> backtest -> stored forecasts -> anomalies.

Synthetic data with a seasonal cycle is written straight into the test database. It exercises the
pipeline; it is never mixed with real data (separate database) and never shown to users.
"""

import numpy as np
import pandas as pd
import pytest
from sqlalchemy import func, select, text

from qalaair.anomaly.detect import run_detection
from qalaair.forecast.report import render
from qalaair.forecast.run import run_forecast
from qalaair.ingest.pipeline import seed_sources
from qalaair.models import (
    Anomaly,
    Evaluation,
    Forecast,
    IngestionRun,
    ModelVersion,
    Sensor,
    Station,
    WeatherObservation,
)

pytestmark = pytest.mark.db
SNAP = (
    "select mv.name || f.horizon || f.target_day, f.value "
    "from forecast f join model_version mv on mv.id = f.model_version_id"
)


def _station(s, sid, cls, lat, lon, source="openaq-archive"):
    st = Station(
        source_id=source,
        source_station_id=sid,
        name=f"test-{sid}",
        provider="test",
        sensor_class=cls,
        lat=lat,
        lon=lon,
        geom=func.ST_SetSRID(func.ST_MakePoint(lon, lat), 4326),
        meta={},
    )
    s.add(st)
    s.flush()
    return st


@pytest.fixture
def seeded(session, tmp_path, monkeypatch):
    monkeypatch.setenv("QALAAIR_ARTIFACTS_DIR", str(tmp_path))
    from qalaair.config import get_settings

    get_settings.cache_clear()
    seed_sources(session)
    run = IngestionRun(source_id="openaq-archive", status="succeeded", params={})
    session.add(run)
    session.flush()
    ref = _station(session, "8876", "reference", 43.2529, 76.9312)
    nb = _station(session, "1", "low_cost", 43.2535, 76.9454)
    wx = _station(session, "W", "weather", 43.2333, 76.9333, source="noaa-ghcnh")
    sensors = []
    for st in (ref, nb):
        se = Sensor(station_id=st.id, source_sensor_id=f"s{st.id}", parameter="pm25", unit="ug/m3")
        session.add(se)
        sensors.append(se)
    session.flush()

    rng = np.random.default_rng(3)
    idx = pd.date_range("2022-01-01", "2025-06-30 23:00", freq="h", tz="UTC")
    doy = idx.day_of_year.to_numpy()
    level = 25 + 30 * np.cos(2 * np.pi * (doy - 15) / 365)
    ref_vals = np.clip(level + rng.normal(0, 6, len(idx)), 0, None)
    ref_vals[5000:5003] = 400  # corroborated episode: neighbour sees it too
    nb_vals = ref_vals * 1.3 + rng.normal(0, 2, len(idx))
    nb_vals[9000:9010] = 77.7  # stuck sensor
    for se, vals in zip(sensors, (ref_vals, nb_vals), strict=True):
        rows = [
            dict(
                sensor_id=se.id,
                measured_at=t,
                value=float(v),
                unit="ug/m3",
                raw_value=f"{v:.1f}",
                raw_unit="µg/m³",
                raw_timestamp=t.isoformat(),
                quality_flag="valid",
                quality_reasons=[],
                ingestion_run_id=run.id,
            )
            for t, v in zip(idx, vals, strict=True)
        ]
        for i in range(0, len(rows), 5000):
            session.execute(
                text(
                    "insert into measurement (sensor_id, measured_at, value, unit, raw_value, raw_unit, raw_timestamp, "
                    "quality_flag, quality_reasons, ingestion_run_id) values (:sensor_id, :measured_at, :value, :unit, "
                    ":raw_value, :raw_unit, :raw_timestamp, :quality_flag, :quality_reasons, :ingestion_run_id)"
                ),
                rows[i : i + 5000],
            )
    widx = pd.date_range("2022-01-01", "2025-06-30", freq="3h", tz="UTC")
    wd = widx.day_of_year.to_numpy()
    session.add_all(
        [
            WeatherObservation(
                station_id=wx.id,
                observed_at=t,
                temperature_c=float(10 - 15 * np.cos(2 * np.pi * (d - 15) / 365)),
                dew_point_c=0.0,
                relative_humidity=60.0,
                wind_speed_ms=1.5,
                wind_direction_deg=180.0,
                pressure_hpa=925.0,
                precipitation_mm=None,
                snow_depth_mm=None,
                raw={},
                ingestion_run_id=run.id,
            )
            for t, d in zip(widx, wd, strict=True)
        ]
    )
    session.commit()
    yield session
    get_settings.cache_clear()


def test_forecast_pipeline_end_to_end_and_reproducible(seeded):
    s = seeded
    out1 = run_forecast(s, "8876")
    assert set(out1["test"]) >= {"persistence", "climatology", "lightgbm", "log_ridge"}
    n_fc = s.scalar(select(func.count()).select_from(Forecast))
    assert n_fc > 0
    assert s.scalar(select(func.count()).select_from(Forecast).where(Forecast.kind != "backtest")) == 0
    assert s.scalar(text("select count(*) from forecast where not (lower <= value and value <= upper)")) == 0
    # no backtest forecast targets a day inside the training period
    assert s.scalar(text("select min(issued_for) from forecast")) > pd.Timestamp("2024-06-30", tz="Asia/Almaty")
    assert s.scalar(select(func.count()).select_from(Evaluation)) > 0
    assert set(out1["chosen_on_validation"]) == {"1", "2", "3"}
    assert "lightgbm_no_weather" not in out1["chosen_on_validation"].values()
    assert s.scalar(select(func.count()).select_from(Evaluation).where(Evaluation.split == "validation")) > 0

    # The API must report local calendar days, not the UTC date of local midnight.
    from qalaair.api.app import _local_day

    first_issue = s.scalar(text("select min(issued_for) from forecast"))
    assert _local_day(first_issue) == "2024-07-01"

    first = dict(s.execute(text(SNAP)).all())
    run_forecast(s, "8876")
    second = dict(s.execute(text(SNAP)).all())
    # Bit-identical except multi-threaded tree sums, which may differ in the last few ulps.
    assert first.keys() == second.keys()
    assert all(second[k] == pytest.approx(v, rel=1e-9) for k, v in first.items())
    assert s.scalar(select(func.count()).select_from(Forecast)) == n_fc  # re-run replaces, never duplicates


def test_anomaly_pipeline_classifies_by_evidence(seeded):
    s = seeded
    summary = run_detection(s)
    assert summary.get("measurement:stuck_value", 0) >= 1
    env = s.scalars(select(Anomaly).where(Anomaly.kind == "environmental")).all()
    assert any(a.detail.get("reason") == "corroborated_by_neighbours" for a in env)
    stuck = s.scalars(select(Anomaly).where(Anomaly.method == "stuck_value")).all()
    assert all(a.kind == "measurement" for a in stuck)


def test_weather_associations_shape(seeded):
    from qalaair.analysis.weather import associations
    from qalaair.forecast.features import daily_means, load_hourly, load_weather_daily

    rows = associations(daily_means(load_hourly(seeded, "8876"))["y"].dropna(), load_weather_daily(seeded))
    t = [r for r in rows if r["variable"] == "t_mean"]
    assert len(t) == 2 and all(r["rho"] is not None and r["rho"] < 0 for r in t)  # synthetic: colder -> higher
    assert all(-1 <= r["ci90"][0] <= r["rho"] <= r["ci90"][1] <= 1 for r in t)


def test_model_anomalies_come_from_the_latest_lightgbm_version_only(seeded):
    s = seeded
    ref = s.scalar(select(Station).where(Station.source_station_id == "8876"))
    old = ModelVersion(
        name="lightgbm",
        target="pm25_daily_mean",
        fingerprint="superseded",
        params={},
        train_start=pd.Timestamp("2022-01-01", tz="UTC"),
        train_end=pd.Timestamp("2023-06-30", tz="UTC"),
    )
    s.add(old)
    s.flush()
    stale_day = pd.Timestamp("2024-09-10", tz="Asia/Almaty")
    s.add(
        Forecast(
            model_version_id=old.id,
            station_id=ref.id,
            parameter="pm25",
            kind="backtest",
            issued_for=stale_day - pd.Timedelta(days=1),
            target_day=stale_day,
            horizon=1,
            value=1.0,
            lower=0.5,
            upper=1.5,
            interval_level=0.8,
            observed=300.0,
        )
    )
    s.commit()
    run_forecast(s, "8876")
    run_detection(s)
    stale = s.scalars(select(Anomaly).where(Anomaly.kind == "model", Anomaly.measured_at == stale_day)).all()
    assert stale == []
    assert s.scalar(select(func.count()).select_from(Anomaly).where(Anomaly.kind == "model")) > 0


def test_report_lists_validation_scores_and_choice(seeded, tmp_path):
    run_forecast(seeded, "8876")
    import json

    text_md = render(json.loads((tmp_path / "forecast_report_8876.json").read_text(encoding="utf-8")))
    assert "## Validation results (model choice)" in text_md
    assert "Chosen: 1 day: " in text_md
