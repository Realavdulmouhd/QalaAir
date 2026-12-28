"""Exit codes are what Task Scheduler, cron and systemd act on."""

from contextlib import contextmanager
from types import SimpleNamespace

import pytest

from qalaair import cli


def _run(status: str) -> SimpleNamespace:
    return SimpleNamespace(
        id=1,
        status=status,
        files_seen=1,
        files_failed=int(status != "succeeded"),
        rows_read=0,
        rows_inserted=0,
        rows_duplicate=0,
        rows_revised=0,
        rows_rejected=0,
        error=None,
    )


@pytest.fixture
def no_database(monkeypatch):
    @contextmanager
    def fake_scope():
        yield object()

    monkeypatch.setattr("qalaair.db.db_scope", fake_scope)


@pytest.mark.parametrize(("status", "code"), [("succeeded", 0), ("failed", 1), ("partial", 2)])
def test_weather_ingest_exit_code_follows_run_status(no_database, monkeypatch, status, code):
    monkeypatch.setattr("qalaair.ingest.pipeline.ingest_ghcnh", lambda s, station, years: _run(status))
    with pytest.raises(SystemExit) as exc:
        cli.main(["ingest-weather", "--years", "2025"])
    assert exc.value.code == code


@pytest.mark.parametrize(("status", "code"), [("failed", 1), ("partial", 2)])
def test_archive_ingest_exit_code_follows_run_status(no_database, monkeypatch, status, code):
    monkeypatch.setattr("qalaair.ingest.pipeline.ingest_openaq_archive", lambda s, c, a, b: _run(status))
    with pytest.raises(SystemExit) as exc:
        cli.main(["ingest-openaq", "--start", "2025-01-01", "--end", "2025-01-02", "--location", "8876"])
    assert exc.value.code == code


@pytest.mark.parametrize(("status", "code"), [("succeeded", 0), ("failed", 1), ("partial", 2)])
def test_live_ingest_exit_code_follows_run_status(no_database, monkeypatch, status, code):
    monkeypatch.setattr("qalaair.ingest.pipeline.ingest_openaq_live", lambda s, c: _run(status))
    with pytest.raises(SystemExit) as exc:
        cli.main(["ingest-live", "--location", "8876"])
    assert exc.value.code == code
