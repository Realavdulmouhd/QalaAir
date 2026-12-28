"""Relational model.

Rules the schema enforces:
- Observations (`measurement`, `weather_observation`) and model output (`forecast`) live in
  separate tables. Nothing model-made is ever written to an observation table.
- Every observation keeps the value, unit and timestamp exactly as the source sent them next to
  the normalised copy, plus the ingestion run that wrote it.
- All timestamps are `timestamptz` in UTC. Local time is a presentation concern.
- A missing hour is the absence of a row. Zero is a real reading. Invalid readings are kept and
  flagged, never deleted or replaced.
"""

from datetime import datetime
from typing import Any

from geoalchemy2 import Geometry
from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

QUALITY_FLAGS = ("valid", "suspect", "invalid")
SENSOR_CLASSES = ("reference", "low_cost", "weather")
ANOMALY_KINDS = ("environmental", "measurement", "model", "data_quality")
FORECAST_KINDS = ("backtest", "operational")
FLAG_RULES = ("spike", "flatline", "impossible", "divergence")


class Base(DeclarativeBase):
    type_annotation_map = {dict[str, Any]: JSONB, datetime: DateTime(timezone=True)}


class DataSource(Base):
    __tablename__ = "data_source"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    provider: Mapped[str] = mapped_column(String(200))
    url: Mapped[str] = mapped_column(Text)
    license: Mapped[str] = mapped_column(Text)
    attribution: Mapped[str] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)


class IngestionRun(Base):
    __tablename__ = "ingestion_run"
    __table_args__ = (CheckConstraint("status in ('running','succeeded','partial','failed')", name="status_ck"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    source_id: Mapped[str] = mapped_column(ForeignKey("data_source.id"))
    started_at: Mapped[datetime] = mapped_column(server_default=func.now())
    finished_at: Mapped[datetime | None]
    status: Mapped[str] = mapped_column(String(16), default="running")
    params: Mapped[dict[str, Any]] = mapped_column(default=dict)
    files_seen: Mapped[int] = mapped_column(default=0)
    files_failed: Mapped[int] = mapped_column(default=0)
    rows_read: Mapped[int] = mapped_column(default=0)
    rows_inserted: Mapped[int] = mapped_column(default=0)
    rows_duplicate: Mapped[int] = mapped_column(default=0)
    rows_revised: Mapped[int] = mapped_column(default=0)
    rows_rejected: Mapped[int] = mapped_column(default=0)
    error: Mapped[str | None] = mapped_column(Text)


class Station(Base):
    """A place that measures something: an air-quality location or a weather station."""

    __tablename__ = "station"
    __table_args__ = (
        UniqueConstraint("source_id", "source_station_id"),
        CheckConstraint(f"sensor_class in {SENSOR_CLASSES}", name="sensor_class_ck"),
        CheckConstraint("lat between -90 and 90 and lon between -180 and 180", name="coord_ck"),
        Index("ix_station_geom", "geom", postgresql_using="gist"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    source_id: Mapped[str] = mapped_column(ForeignKey("data_source.id"))
    source_station_id: Mapped[str] = mapped_column(String(64))
    name: Mapped[str] = mapped_column(String(200))
    provider: Mapped[str] = mapped_column(String(100))
    sensor_class: Mapped[str] = mapped_column(String(16))
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    elevation_m: Mapped[float | None] = mapped_column(Float)
    geom = mapped_column(Geometry("POINT", srid=4326, spatial_index=False), nullable=False)
    meta: Mapped[dict[str, Any]] = mapped_column(default=dict)

    sensors: Mapped[list["Sensor"]] = relationship(back_populates="station")


class Sensor(Base):
    __tablename__ = "sensor"
    __table_args__ = (UniqueConstraint("station_id", "source_sensor_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    station_id: Mapped[int] = mapped_column(ForeignKey("station.id"))
    source_sensor_id: Mapped[str] = mapped_column(String(64))
    parameter: Mapped[str] = mapped_column(String(16))
    unit: Mapped[str] = mapped_column(String(16))

    station: Mapped[Station] = relationship(back_populates="sensors")


class Measurement(Base):
    """One pollutant observation. `measured_at` is the source timestamp converted to UTC."""

    __tablename__ = "measurement"
    __table_args__ = (
        UniqueConstraint("sensor_id", "measured_at"),
        CheckConstraint(f"quality_flag in {QUALITY_FLAGS}", name="quality_flag_ck"),
        Index("ix_measurement_time", "measured_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    sensor_id: Mapped[int] = mapped_column(ForeignKey("sensor.id"))
    measured_at: Mapped[datetime]
    value: Mapped[float | None] = mapped_column(Float)
    unit: Mapped[str] = mapped_column(String(16))
    raw_value: Mapped[str] = mapped_column(String(64))
    raw_unit: Mapped[str] = mapped_column(String(32))
    raw_timestamp: Mapped[str] = mapped_column(String(40))
    quality_flag: Mapped[str] = mapped_column(String(8))
    quality_reasons: Mapped[list[str]] = mapped_column(ARRAY(String(32)), default=list)
    ingestion_run_id: Mapped[int] = mapped_column(ForeignKey("ingestion_run.id"))
    ingested_at: Mapped[datetime] = mapped_column(server_default=func.now())


class WeatherObservation(Base):
    __tablename__ = "weather_observation"
    __table_args__ = (UniqueConstraint("station_id", "observed_at"),)

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    station_id: Mapped[int] = mapped_column(ForeignKey("station.id"))
    observed_at: Mapped[datetime]
    temperature_c: Mapped[float | None]
    dew_point_c: Mapped[float | None]
    relative_humidity: Mapped[float | None]
    wind_speed_ms: Mapped[float | None]
    wind_direction_deg: Mapped[float | None]
    pressure_hpa: Mapped[float | None]
    precipitation_mm: Mapped[float | None]
    snow_depth_mm: Mapped[float | None]
    raw: Mapped[dict[str, Any]] = mapped_column(default=dict)
    ingestion_run_id: Mapped[int] = mapped_column(ForeignKey("ingestion_run.id"))
    ingested_at: Mapped[datetime] = mapped_column(server_default=func.now())


class ModelVersion(Base):
    __tablename__ = "model_version"
    __table_args__ = (UniqueConstraint("name", "fingerprint"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(64))
    target: Mapped[str] = mapped_column(String(64))
    fingerprint: Mapped[str] = mapped_column(String(64))
    params: Mapped[dict[str, Any]] = mapped_column(default=dict)
    train_start: Mapped[datetime]
    train_end: Mapped[datetime]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Forecast(Base):
    """Model output. Kept apart from observations by table, and by `kind` within the table."""

    __tablename__ = "forecast"
    __table_args__ = (
        UniqueConstraint("model_version_id", "station_id", "parameter", "issued_for", "horizon"),
        CheckConstraint(f"kind in {FORECAST_KINDS}", name="kind_ck"),
        CheckConstraint("lower <= value and value <= upper", name="interval_ck"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    model_version_id: Mapped[int] = mapped_column(ForeignKey("model_version.id"))
    station_id: Mapped[int] = mapped_column(ForeignKey("station.id"))
    parameter: Mapped[str] = mapped_column(String(16))
    kind: Mapped[str] = mapped_column(String(16))
    # Local calendar day of the last data used, and the local day being forecast.
    issued_for: Mapped[datetime]
    target_day: Mapped[datetime]
    horizon: Mapped[int] = mapped_column(SmallInteger)
    value: Mapped[float]
    lower: Mapped[float]
    upper: Mapped[float]
    interval_level: Mapped[float]
    observed: Mapped[float | None]


class Evaluation(Base):
    __tablename__ = "evaluation"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    model_version_id: Mapped[int] = mapped_column(ForeignKey("model_version.id"))
    split: Mapped[str] = mapped_column(String(16))
    horizon: Mapped[int] = mapped_column(SmallInteger)
    segment: Mapped[str] = mapped_column(String(32), default="all")
    n: Mapped[int]
    metrics: Mapped[dict[str, Any]] = mapped_column(default=dict)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Anomaly(Base):
    __tablename__ = "anomaly"
    __table_args__ = (
        UniqueConstraint("sensor_id", "measured_at", "method"),
        CheckConstraint(f"kind in {ANOMALY_KINDS}", name="kind_ck"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    sensor_id: Mapped[int] = mapped_column(ForeignKey("sensor.id"))
    measured_at: Mapped[datetime]
    kind: Mapped[str] = mapped_column(String(16))
    method: Mapped[str] = mapped_column(String(32))
    score: Mapped[float]
    detail: Mapped[dict[str, Any]] = mapped_column(default=dict)
    detected_at: Mapped[datetime] = mapped_column(server_default=func.now())


class DataFlag(Base):
    """One rule firing on one sensor-hour. A flag points at data; it never changes it."""

    __tablename__ = "data_flag"
    __table_args__ = (
        UniqueConstraint("sensor_id", "hour", "rule"),
        CheckConstraint(f"rule in {FLAG_RULES}", name="rule_ck"),
        Index("ix_data_flag_hour", "hour"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    sensor_id: Mapped[int] = mapped_column(ForeignKey("sensor.id"))
    hour: Mapped[datetime]
    rule: Mapped[str] = mapped_column(String(16))
    value: Mapped[float | None]
    score: Mapped[float | None]
    detail: Mapped[dict[str, Any]] = mapped_column(default=dict)
    detected_at: Mapped[datetime] = mapped_column(server_default=func.now())
