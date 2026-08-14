"""Ingestion runs: fetch -> validate -> upsert, with counts recorded per run.

Idempotent: re-running a range inserts nothing new. If the source has changed a value or its unit
since the last run (archive files get rewritten), the row is updated and counted as `revised`, and
the new raw value replaces the old one. The ingestion_run row records which run did it.
"""

from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime

import structlog
from sqlalchemy import func, literal_column, select, text, tuple_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from qalaair.config import get_settings
from qalaair.ingest.registry import SOURCES, StationCandidate, in_study_area
from qalaair.models import (
    DataSource,
    IngestionRun,
    Measurement,
    Sensor,
    Station,
    WeatherObservation,
)
from qalaair.quality.context import flag_fault_days
from qalaair.quality.rules import assess
from qalaair.sources import ghcnh, openaq_archive
from qalaair.sources.http import make_client

log = structlog.get_logger()

WEATHER_COLUMNS = ("raw", *ghcnh.FIELDS.values())


def seed_sources(s: Session) -> None:
    for src in SOURCES:
        s.merge(DataSource(**src))
    s.flush()


def _start_run(s: Session, source_id: str, params: dict) -> IngestionRun:
    run = IngestionRun(source_id=source_id, params=params, status="running")
    s.add(run)
    s.flush()
    return run


def _finish(run: IngestionRun, error: str | None = None) -> None:
    run.finished_at = datetime.now(UTC)
    if error:
        run.status, run.error = "failed", error[:2000]
    elif run.files_failed:
        run.status = "partial"
    else:
        run.status = "succeeded"


def _get_or_create_station(s: Session, **kw) -> Station:
    st = s.scalar(
        select(Station).where(
            Station.source_id == kw["source_id"], Station.source_station_id == kw["source_station_id"]
        )
    )
    if st is None:
        st = Station(**kw, geom=func.ST_SetSRID(func.ST_MakePoint(kw["lon"], kw["lat"]), 4326))
        s.add(st)
        s.flush()
    return st


def _get_or_create_sensor(s: Session, station: Station, sensor_id: str, parameter: str, unit: str) -> Sensor:
    se = s.scalar(select(Sensor).where(Sensor.station_id == station.id, Sensor.source_sensor_id == sensor_id))
    if se is None:
        se = Sensor(station_id=station.id, source_sensor_id=sensor_id, parameter=parameter, unit=unit)
        s.add(se)
        s.flush()
    return se


def upsert_measurements(s: Session, rows: list[dict], run: IngestionRun) -> None:
    """Insert rows; update only when the source value changed. Counts go onto `run`."""
    if not rows:
        return
    # A single statement may not touch one row twice: keep the last copy of each key.
    unique = {(r["sensor_id"], r["measured_at"]): r for r in rows}
    run.rows_duplicate += len(rows) - len(unique)
    stmt = insert(Measurement).values(list(unique.values()))
    stmt = stmt.on_conflict_do_update(
        index_elements=["sensor_id", "measured_at"],
        set_={
            c: stmt.excluded[c]
            for c in (
                "value",
                "unit",
                "raw_value",
                "raw_unit",
                "raw_timestamp",
                "quality_flag",
                "quality_reasons",
                "ingestion_run_id",
            )
        },
        where=tuple_(Measurement.raw_value, Measurement.raw_unit).is_distinct_from(
            tuple_(stmt.excluded.raw_value, stmt.excluded.raw_unit)
        ),
    ).returning(literal_column("(xmax = 0)").label("inserted"))
    written = [r.inserted for r in s.execute(stmt)]
    inserted = sum(written)
    run.rows_inserted += inserted
    run.rows_revised += len(written) - inserted
    run.rows_duplicate += len(unique) - len(written)


def ingest_openaq_archive(s: Session, candidates: Iterable[StationCandidate], start: date, end: date) -> IngestionRun:
    cfg = get_settings()
    seed_sources(s)
    cands = list(candidates)
    run = _start_run(
        s,
        openaq_archive.SOURCE_ID,
        {"start": str(start), "end": str(end), "locations": [c.location_id for c in cands]},
    )
    s.commit()
    try:
        with make_client() as client:
            for cand in cands:
                keys = openaq_archive.list_files(client, cfg.openaq_archive_base, cand.location_id, start, end)
                run.files_seen += len(keys)
                with ThreadPoolExecutor(cfg.http_concurrency) as ex:
                    parsed = list(ex.map(lambda k: _safe_fetch(client, cfg.openaq_archive_base, k), keys))
                _store_openaq(s, cand, parsed, run)
                s.commit()
                log.info("location_done", location=cand.location_id, files=len(keys), inserted=run.rows_inserted)
        _finish(run)
    except Exception as e:  # noqa: BLE001 - record any failure on the run row, then continue
        s.rollback()
        _finish(run, repr(e))
        s.add(run)
    s.commit()
    flagged = flag_fault_days(s)
    log.info("fault_days_flagged", readings=flagged)
    refresh_stats(s)
    return run


def refresh_stats(s: Session) -> None:
    """Rebuild the per-sensor summary behind the station and quality listings."""
    s.execute(text("refresh materialized view concurrently sensor_stats"))
    s.commit()


def _safe_fetch(client, base, key):
    try:
        return openaq_archive.fetch_file(client, base, key)
    except Exception as e:  # noqa: BLE001 - one bad file must not stop the run
        log.warning("file_failed", key=key, error=repr(e))
        return "failed"


def _store_openaq(s: Session, cand: StationCandidate, parsed: list, run: IngestionRun) -> None:
    station: Station | None = None
    sensors: dict[str, Sensor] = {}
    batch: list[dict] = []
    for item in parsed:
        if item == "failed":
            run.files_failed += 1
            continue
        for row in item:
            run.rows_read += 1
            if not in_study_area(row.lat, row.lon):
                run.rows_rejected += 1
                continue
            if row.measured_at is None:
                run.rows_rejected += 1
                continue
            if station is None:
                station = _get_or_create_station(
                    s,
                    source_id=openaq_archive.SOURCE_ID,
                    source_station_id=row.location_id,
                    name=row.location_name,
                    provider=cand.provider_claimed,
                    sensor_class=cand.sensor_class,
                    lat=row.lat,
                    lon=row.lon,
                    elevation_m=None,
                    meta={"provider_verified": False, "note": cand.note},
                )
            sensor = sensors.get(row.sensor_id)
            if sensor is None:
                sensor = sensors[row.sensor_id] = _get_or_create_sensor(
                    s, station, row.sensor_id, row.parameter, row.unit
                )
            q = assess(row.parameter, row.value, row.reject_reason)
            batch.append(
                dict(
                    sensor_id=sensor.id,
                    measured_at=row.measured_at,
                    value=row.value,
                    unit=row.unit,
                    raw_value=row.raw_value[:64],
                    raw_unit=row.raw_unit[:32],
                    raw_timestamp=row.raw_timestamp[:40],
                    quality_flag=q.flag,
                    quality_reasons=list(q.reasons),
                    ingestion_run_id=run.id,
                )
            )
            if len(batch) >= 5000:
                upsert_measurements(s, batch, run)
                batch = []
    upsert_measurements(s, batch, run)


def ingest_ghcnh(s: Session, station_code: str, years: Iterable[int]) -> IngestionRun:
    cfg = get_settings()
    seed_sources(s)
    years = list(years)
    run = _start_run(s, ghcnh.SOURCE_ID, {"station": station_code, "years": years})
    s.commit()
    try:
        with make_client() as client:
            for year in years:
                run.files_seen += 1
                meta, rows = ghcnh.fetch_year(client, cfg.ghcnh_base, station_code, year)
                if meta is None:
                    continue
                if not in_study_area(meta.lat, meta.lon):
                    run.rows_rejected += len(rows)
                    continue
                st = _get_or_create_station(
                    s,
                    source_id=ghcnh.SOURCE_ID,
                    source_station_id=meta.station_id,
                    name=meta.name.title(),
                    provider="NOAA NCEI / Kazhydromet synoptic report",
                    sensor_class="weather",
                    lat=meta.lat,
                    lon=meta.lon,
                    elevation_m=meta.elevation_m,
                    meta={"wmo": "36870"},
                )
                run.rows_read += len(rows)
                payload = {
                    (r.observed_at): dict(
                        station_id=st.id,
                        observed_at=r.observed_at,
                        raw=r.raw,
                        ingestion_run_id=run.id,
                        **r.values,
                    )
                    for r in rows
                }
                run.rows_duplicate += len(rows) - len(payload)
                vals = list(payload.values())
                for i in range(0, len(vals), 2000):
                    chunk = vals[i : i + 2000]
                    stmt = insert(WeatherObservation).values(chunk)
                    stmt = stmt.on_conflict_do_update(
                        index_elements=["station_id", "observed_at"],
                        set_={k: stmt.excluded[k] for k in chunk[0] if k not in ("station_id", "observed_at")},
                        # Also rewrite when a cleaning rule changed the normalised value.
                        where=tuple_(*(getattr(WeatherObservation, c) for c in WEATHER_COLUMNS)).is_distinct_from(
                            tuple_(*(stmt.excluded[c] for c in WEATHER_COLUMNS))
                        ),
                    ).returning(literal_column("(xmax = 0)").label("inserted"))
                    written = [r.inserted for r in s.execute(stmt)]
                    run.rows_inserted += sum(written)
                    run.rows_revised += len(written) - sum(written)
                    run.rows_duplicate += len(chunk) - len(written)
                s.commit()
        _finish(run)
    except Exception as e:  # noqa: BLE001 - record any failure on the run row, then continue
        s.rollback()
        _finish(run, repr(e))
        s.add(run)
    s.commit()
    return run
