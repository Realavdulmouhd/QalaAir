import gzip
import io
import os

import pandas as pd
import pytest
from sqlalchemy import create_engine, text

TEST_DB = os.environ.get(
    "QALAAIR_TEST_DATABASE_URL", "postgresql+psycopg://qalaair:qalaair_dev@localhost:5432/qalaair_test"
)


def make_csv_gz(rows: list[str]) -> bytes:
    header = '"location_id","sensors_id","location","datetime","lat","lon","parameter","units","value"'
    return gzip.compress(("\n".join([header, *rows]) + "\n").encode())


def make_ghcnh_parquet(rows: list[dict]) -> bytes:
    station = {
        "STATION": "KZM00036870",
        "Station_name": "ALMATY",
        "LATITUDE": 43.233,
        "LONGITUDE": 76.933,
        "ELEVATION": 847.0,
    }
    buf = io.BytesIO()
    pd.DataFrame([{**station, **r} for r in rows]).to_parquet(buf)
    return buf.getvalue()


@pytest.fixture(scope="session")
def engine():
    from alembic import command
    from alembic.config import Config

    eng = create_engine(TEST_DB)
    try:
        with eng.connect() as c:
            c.execute(text("select 1"))
    except Exception as e:  # noqa: BLE001
        # Locally a missing database skips the database tests. In CI it must fail the run.
        if os.environ.get("CI"):
            pytest.fail(f"test database unavailable: {e}")
        pytest.skip(f"test database unavailable: {e}")
    cfg = Config(os.path.join(os.path.dirname(__file__), "..", "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(os.path.dirname(__file__), "..", "migrations"))
    cfg.set_main_option("sqlalchemy.url", TEST_DB)
    command.upgrade(cfg, "head")
    yield eng
    eng.dispose()


@pytest.fixture
def session(engine):
    from sqlalchemy.orm import sessionmaker

    with engine.begin() as c:
        c.execute(
            text(
                "truncate data_flag, anomaly, forecast, evaluation, model_version, measurement, weather_observation, "
                "sensor, station, ingestion_run, data_source restart identity cascade"
            )
        )
    s = sessionmaker(bind=engine, expire_on_commit=False)()
    yield s
    s.close()
