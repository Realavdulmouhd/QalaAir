"""NOAA Global Historical Climatology Network hourly (GHCNh), public on AWS.

Path: hourly/access/by-year/{yyyy}/parquet/GHCNh_{station}_{yyyy}.parquet
Times are UTC. Almaty (WMO 36870, GHCNh KZM00036870) reports 3-hourly synoptic observations.

Quality codes follow the legacy ISD scheme carried into GHCNh: 2/6 suspect, 3/7 erroneous.
Suspect and erroneous values become NULL in the normalised columns; the raw value and code stay
in `raw`.
"""

import io
from dataclasses import dataclass, field
from datetime import UTC, datetime

import numpy as np
import pandas as pd

from qalaair.sources.http import NotFound, get_bytes

SOURCE_ID = "noaa-ghcnh"
ALMATY_STATION = "KZM00036870"

REJECTED_CODES = {"2", "3", "6", "7"}  # 2/6 suspect, 3/7 erroneous

FIELDS = {
    "temperature": "temperature_c",
    "dew_point_temperature": "dew_point_c",
    "relative_humidity": "relative_humidity",
    "wind_speed": "wind_speed_ms",
    "wind_direction": "wind_direction_deg",
    "station_level_pressure": "pressure_hpa",
    "precipitation": "precipitation_mm",
    "snow_depth": "snow_depth_mm",
}

PLAUSIBLE = {
    "temperature_c": (-50, 50),
    "dew_point_c": (-60, 40),
    "relative_humidity": (0, 100),
    "wind_speed_ms": (0, 75),
    "wind_direction_deg": (0, 360),
    "pressure_hpa": (800, 1000),  # station level at ~850 m elevation
    "precipitation_mm": (0, 300),
    "snow_depth_mm": (0, 3000),
}


@dataclass
class WeatherRow:
    observed_at: datetime
    values: dict[str, float | None]
    raw: dict[str, str | None] = field(default_factory=dict)


@dataclass
class StationMeta:
    station_id: str
    name: str
    lat: float
    lon: float
    elevation_m: float | None


def key_for(station: str, year: int) -> str:
    return f"hourly/access/by-year/{year}/parquet/GHCNh_{station}_{year}.parquet"


def _clean(name: str, value, code) -> float | None:
    if value is None or (isinstance(value, float) and np.isnan(value)):
        return None
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    code = None if code is None or (isinstance(code, float) and np.isnan(code)) else str(code).strip()
    if code in REJECTED_CODES:
        return None
    if name == "wind_direction_deg" and v == 999:  # variable/undetermined, not a bearing
        return None
    lo, hi = PLAUSIBLE[name]
    if not lo <= v <= hi:
        return None
    return v


def parse(content: bytes) -> tuple[StationMeta | None, list[WeatherRow]]:
    df = pd.read_parquet(io.BytesIO(content))
    if df.empty:
        return None, []
    first = df.iloc[0]
    meta = StationMeta(
        station_id=str(first["STATION"]),
        name=str(first["Station_name"]),
        lat=float(first["LATITUDE"]),
        lon=float(first["LONGITUDE"]),
        elevation_m=float(first["ELEVATION"]) if pd.notna(first["ELEVATION"]) else None,
    )
    rows: list[WeatherRow] = []
    for _, r in df.iterrows():
        ts = datetime.fromisoformat(str(r["DATE"])).replace(tzinfo=UTC)
        values, raw = {}, {"DATE": str(r["DATE"])}
        for src, dst in FIELDS.items():
            code = r.get(f"{src}_Quality_Code")
            raw[src] = None if pd.isna(r.get(src)) else str(r.get(src))
            if code is not None and not pd.isna(code):
                raw[f"{src}_qc"] = str(code)
            values[dst] = _clean(dst, r.get(src), code)
        rows.append(WeatherRow(observed_at=ts, values=values, raw=raw))
    return meta, rows


def fetch_year(client, base: str, station: str, year: int):
    try:
        return parse(get_bytes(client, f"{base}/{key_for(station, year)}"))
    except NotFound:
        return None, []
