"""Fill an empty database with a small synthetic data set for the browser tests.

The readings are made up, so the script refuses any database whose name does not end in
_test or _e2e. It shapes the data to reach the states the browser tests check: a reference
monitor whose last hourly reading is 0.0, an isolated measured day, a two-day run that leaves a
single-day forecast band, 34 low-cost sensors (six of them also report PM10, and one has a
single spike for the flag rules) and one weather station.

Usage: QALAAIR_DATABASE_URL=postgresql+psycopg://.../qalaair_e2e uv run python scripts/seed_e2e.py
"""

import sys
from pathlib import Path

import numpy as np
import pandas as pd
from alembic import command
from alembic.config import Config
from sqlalchemy import func, make_url, text

from qalaair.anomaly.detect import run_detection
from qalaair.anomaly.flags import run_flags
from qalaair.config import get_settings
from qalaair.db import db_scope
from qalaair.forecast.run import run_forecast
from qalaair.ingest.pipeline import refresh_stats, seed_sources
from qalaair.models import IngestionRun, Sensor, Station, WeatherObservation

BACKEND = Path(__file__).resolve().parents[1]
FIRST, LAST = "2022-01-01", "2025-06-30 23:00"
# Local days left without data, so 2025-02-10 stands alone and 2025-02-20/21 form a pair.
GAPS = [("2025-02-05", "2025-02-09"), ("2025-02-11", "2025-02-19"), ("2025-02-22", "2025-02-26")]
LOW_COST_SENSORS = 34
PM10_SENSORS = 6
SPIKE_SENSOR = 3
INSERT = text(
    "insert into measurement (sensor_id, measured_at, value, unit, raw_value, raw_unit, raw_timestamp, "
    "quality_flag, quality_reasons, ingestion_run_id) values (:sensor_id, :measured_at, :value, 'ug/m3', "
    ":raw_value, 'µg/m³', :raw_timestamp, 'valid', '{}', :run_id)"
)


def _station(s, sid, name, cls, lat, lon, source="openaq-archive", provider="Synthetic test data", elevation=None):
    st = Station(
        source_id=source,
        source_station_id=sid,
        name=name,
        provider=provider,
        sensor_class=cls,
        lat=lat,
        lon=lon,
        elevation_m=elevation,
        geom=func.ST_SetSRID(func.ST_MakePoint(lon, lat), 4326),
        meta={},
    )
    s.add(st)
    s.flush()
    return st


def _sensor(s, st, parameter="pm25"):
    suffix = "" if parameter == "pm25" else f"-{parameter}"
    se = Sensor(
        station_id=st.id, source_sensor_id=f"e2e-{st.source_station_id}{suffix}", parameter=parameter, unit="ug/m3"
    )
    s.add(se)
    s.flush()
    return se


def _write(s, sensor_id, run_id, index, values):
    rows = [
        dict(
            sensor_id=sensor_id,
            measured_at=t,
            value=float(v),
            raw_value=f"{v:.1f}",
            raw_timestamp=t.isoformat(),
            run_id=run_id,
        )
        for t, v in zip(index, values, strict=True)
    ]
    for i in range(0, len(rows), 5000):
        s.execute(INSERT, rows[i : i + 5000])


def reference_hours(rng) -> tuple[pd.DatetimeIndex, np.ndarray]:
    idx = pd.date_range(FIRST, LAST, freq="h", tz="UTC")
    local_day = idx.tz_convert("Asia/Almaty").normalize().tz_localize(None)
    keep = np.ones(len(idx), dtype=bool)
    for a, b in GAPS:
        keep &= ~((local_day >= pd.Timestamp(a)) & (local_day <= pd.Timestamp(b)))
    idx = idx[keep]
    doy = idx.day_of_year.to_numpy()
    values = np.round(np.clip(25 + 30 * np.cos(2 * np.pi * (doy - 15) / 365) + rng.normal(0, 6, len(idx)), 0, None), 1)
    values[-1] = 0.0
    return idx, values


def seed(s) -> None:
    rng = np.random.default_rng(11)
    seed_sources(s)
    run = IngestionRun(source_id="openaq-archive", status="succeeded", params={"seed": "e2e"})
    s.add(run)
    s.flush()

    ref = _station(
        s,
        "8876",
        "Almaty-8876",
        "reference",
        43.252855,
        76.93118,
        provider="U.S. Department of State, synthetic test data",
    )
    idx, ref_values = reference_hours(rng)
    _write(s, _sensor(s, ref).id, run.id, idx, ref_values)

    recent = idx[-60 * 24 :]
    # A grid west of the reference monitor, at least 4 km away, so map markers never overlap it.
    for n in range(LOW_COST_SENSORS):
        lat = 43.20 + 0.017 * (n // 6)
        lon = 76.78 + 0.02 * (n % 6)
        st = _station(s, f"9{n:03d}", f"Test sensor {n + 1:02d}", "low_cost", lat, lon)
        values = np.round(np.clip(ref_values[-len(recent) :] * 1.3 + rng.normal(0, 2, len(recent)), 0, None), 1)
        if n == SPIKE_SENSOR:
            # One hour far above the same hour on the previous week, for the spike rule.
            values[-30] = values[-30] + 400
        _write(s, _sensor(s, st).id, run.id, recent, values)
        if n < PM10_SENSORS:
            # PM10 above PM2.5 by a margin, so the impossible-value rule stays quiet.
            pm10 = np.round(values * 1.6 + 5 + rng.normal(0, 2, len(recent)).clip(0), 1)
            _write(s, _sensor(s, st, "pm10").id, run.id, recent, pm10)

    wx = _station(
        s,
        "KZM00036870",
        "Almaty",
        "weather",
        43.2333,
        76.9333,
        source="noaa-ghcnh",
        provider="NOAA NCEI (synthetic test data)",
        elevation=851.0,
    )
    widx = pd.date_range("2022-01-01", "2025-06-30", freq="3h", tz="UTC")
    wd = widx.day_of_year.to_numpy()
    s.add_all(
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
    s.commit()


def main() -> int:
    url = get_settings().database_url.get_secret_value()
    name = make_url(url).database or ""
    if not name.endswith(("_test", "_e2e")):
        print(f"Refusing to write synthetic data into '{name}': the name must end in _test or _e2e.", file=sys.stderr)
        return 1
    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "migrations"))
    cfg.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    command.upgrade(cfg, "head")
    with db_scope() as s:
        s.execute(text("truncate data_source, ingestion_run, station, model_version restart identity cascade"))
        seed(s)
        refresh_stats(s)
        run_forecast(s, "8876")
        run_detection(s)
        run_flags(s)
    print(f"Seeded {name}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
