"""Data-source and station registry.

Station candidates are NOT trusted as ground truth. Each one is checked against the coordinates
inside the source files before it is created, and anything that falls outside the study area is
refused. Provider names for OpenAQ locations come from a third-party list until a live run reads
them from the OpenAQ v3 API, which sets `provider_verified` to true.
"""

import json
from dataclasses import dataclass
from importlib import resources

# Almaty city and the immediate foothills. Wide enough for suburbs, too narrow for other cities.
STUDY_AREA = {"name": "Almaty", "min_lat": 43.05, "max_lat": 43.45, "min_lon": 76.65, "max_lon": 77.15}

SOURCES = [
    {
        "id": "openaq-archive",
        "name": "OpenAQ open data archive (AWS)",
        "provider": "OpenAQ, mirroring upstream providers (AirNow, Clarity, AirGradient and others)",
        "url": "https://registry.opendata.aws/openaq/",
        "license": "Varies by upstream provider; see OpenAQ terms and each provider's licence",
        "attribution": "Air quality data from OpenAQ (openaq.org) and its upstream providers",
        "notes": "Daily csv.gz per location. Lags the live API. Files can be rewritten.",
    },
    {
        "id": "openaq-api",
        "name": "OpenAQ API v3",
        "provider": "OpenAQ, relaying upstream providers (AirNow, Clarity, AirGradient and others)",
        "url": "https://api.openaq.org/v3",
        "license": "Varies by upstream provider; the API states each location's licence",
        "attribution": "Air quality data from OpenAQ (openaq.org) and its upstream providers",
        "notes": "Hourly readings newer than the archive. Needs an API key; 60 requests a minute.",
    },
    {
        "id": "noaa-ghcnh",
        "name": "NOAA Global Historical Climatology Network hourly (GHCNh)",
        "provider": "NOAA National Centers for Environmental Information",
        "url": "https://registry.opendata.aws/noaa-ghcnh/",
        "license": "US Government work; no restrictions (NOAA open data)",
        "attribution": "Weather observations: NOAA NCEI GHCNh, station KZM00036870 (Almaty)",
        "notes": "3-hourly synoptic reports for Almaty. Precipitation rarely reported.",
    },
]


@dataclass(frozen=True)
class StationCandidate:
    location_id: int
    provider_claimed: str
    sensor_class: str
    note: str


def in_study_area(lat: float | None, lon: float | None) -> bool:
    if lat is None or lon is None:
        return False
    a = STUDY_AREA
    return a["min_lat"] <= lat <= a["max_lat"] and a["min_lon"] <= lon <= a["max_lon"]


def load_candidates() -> list[StationCandidate]:
    raw = json.loads(resources.files("qalaair.ingest").joinpath("almaty_candidates.json").read_text(encoding="utf-8"))
    return [StationCandidate(**c) for c in raw["candidates"]]
