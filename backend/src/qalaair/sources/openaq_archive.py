"""OpenAQ open data archive on AWS (s3://openaq-data-archive).

Layout: records/csv.gz/locationid={id}/year={yyyy}/month={mm}/location-{id}-{yyyymmdd}.csv.gz
Columns: location_id, sensors_id, location, datetime, lat, lon, parameter, units, value

The archive is a mirror of what OpenAQ ingested, written in daily batches. It lags the live API,
and a day's file can be rewritten when late data arrives, so a re-ingest must be idempotent.
"""

import gzip
import io
import math
from dataclasses import dataclass
from datetime import UTC, date, datetime

import pandas as pd

from qalaair.sources.http import get_bytes, s3_list

SOURCE_ID = "openaq-archive"

# Canonical units per pollutant. Conversions that need temperature and pressure
# (mass <-> mixing ratio) are deliberately not done.
CANONICAL_UNIT = {
    "pm25": "ug/m3",
    "pm10": "ug/m3",
    "no2": "ppb",
    "o3": "ppb",
    "so2": "ppb",
    "co": "ppm",
}
_UNIT_ALIASES = {"µg/m³": "ug/m3", "μg/m³": "ug/m3", "ug/m3": "ug/m3", "ppm": "ppm", "ppb": "ppb"}
_SCALE = {("ppm", "ppb"): 1000.0, ("ppb", "ppm"): 0.001}


@dataclass(frozen=True)
class ParsedRow:
    location_id: str
    sensor_id: str
    location_name: str
    lat: float | None
    lon: float | None
    parameter: str
    measured_at: datetime | None  # UTC
    value: float | None  # in canonical unit
    unit: str
    raw_value: str
    raw_unit: str
    raw_timestamp: str
    reject_reason: str | None  # set when the row cannot be used at all


def normalise_unit(parameter: str, raw_unit: str, raw_value: str) -> tuple[float | None, str, str | None]:
    target = CANONICAL_UNIT[parameter]
    unit = _UNIT_ALIASES.get(raw_unit.strip())
    try:
        v = float(raw_value)
    except (TypeError, ValueError):
        return None, target, "unparseable_value"
    if not math.isfinite(v):  # float() accepts "nan" and "inf"; no instrument reports them
        return None, target, "unparseable_value"
    if unit is None:
        return None, target, "unknown_unit"
    if unit == target:
        return v, target, None
    if (unit, target) in _SCALE:
        converted = v * _SCALE[(unit, target)]
        if not math.isfinite(converted):  # a value near the float limit overflows when scaled
            return None, target, "unparseable_value"
        return converted, target, None
    return None, target, "unit_unconvertible"


def parse_timestamp(raw: str) -> datetime | None:
    """ISO-8601 with an explicit offset -> aware UTC. Naive timestamps are refused, not guessed."""
    try:
        ts = datetime.fromisoformat(raw.strip())
    except ValueError:
        return None
    if ts.tzinfo is None:
        return None
    return ts.astimezone(UTC)


# A day of one location is a few kilobytes. Anything this large is not a real file.
MAX_DECOMPRESSED_BYTES = 32 * 1024 * 1024


class FileTooLarge(ValueError):
    pass


def _gunzip(content: bytes) -> bytes:
    with gzip.GzipFile(fileobj=io.BytesIO(content)) as f:
        body = f.read(MAX_DECOMPRESSED_BYTES + 1)
    if len(body) > MAX_DECOMPRESSED_BYTES:
        raise FileTooLarge(f"decompressed file is over {MAX_DECOMPRESSED_BYTES} bytes")
    return body


def parse_file(content: bytes) -> list[ParsedRow]:
    df = pd.read_csv(io.BytesIO(_gunzip(content)), dtype=str, keep_default_na=False)
    rows: list[ParsedRow] = []
    for r in df.itertuples(index=False):
        param = r.parameter.strip().lower()
        if param not in CANONICAL_UNIT:
            continue  # not a pollutant we model; not an error
        ts = parse_timestamp(r.datetime)
        value, unit, reason = normalise_unit(param, r.units, r.value)
        if ts is None:
            reason = "bad_timestamp"
        try:
            lat, lon = float(r.lat), float(r.lon)
        except ValueError:
            lat = lon = None
        rows.append(
            ParsedRow(
                location_id=str(r.location_id),
                sensor_id=str(r.sensors_id),
                location_name=r.location,
                lat=lat,
                lon=lon,
                parameter=param,
                measured_at=ts,
                value=value,
                unit=unit,
                raw_value=r.value,
                raw_unit=r.units,
                raw_timestamp=r.datetime,
                reject_reason=reason,
            )
        )
    return rows


def file_key(location_id: int, day: date) -> str:
    return (
        f"records/csv.gz/locationid={location_id}/year={day.year}/month={day.month:02d}/"
        f"location-{location_id}-{day:%Y%m%d}.csv.gz"
    )


def list_files(client, base: str, location_id: int, start: date, end: date) -> list[str]:
    """Keys for files in [start, end]. Lists per year so we only touch relevant prefixes."""
    keys = []
    for year in range(start.year, end.year + 1):
        prefix = f"records/csv.gz/locationid={location_id}/year={year}/"
        for key, *_ in s3_list(client, base, prefix):
            if key == "prefix":
                continue
            stamp = key.rsplit("-", 1)[-1].removesuffix(".csv.gz")
            try:
                d = datetime.strptime(stamp, "%Y%m%d").date()
            except ValueError:
                continue
            if start <= d <= end:
                keys.append(key)
    return sorted(keys)


def fetch_file(client, base: str, key: str) -> list[ParsedRow]:
    """Keys come from the bucket's own listing, so a 403 or 404 here is a failure, not a gap."""
    return parse_file(get_bytes(client, f"{base}/{key}"))
