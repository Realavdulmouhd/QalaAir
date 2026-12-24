"""OpenAQ API v3 (https://api.openaq.org/v3): readings newer than the archive.

The key travels only in the `X-API-Key` header. It is never put in a URL, a log line or an error
message, because all three end up in run records and terminal scrollback.

The API allows 60 requests a minute per key by default. Every answer carries `x-ratelimit-remaining`
and `x-ratelimit-reset` (seconds until the window resets); a 429 carries the same headers. The
client waits out the window instead of retrying into it.
"""

import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime

import httpx
import structlog
from pydantic import SecretStr

from qalaair.sources.openaq_archive import ParsedRow, normalise_unit, parse_timestamp

SOURCE_ID = "openaq-api"
MAX_ATTEMPTS = 5
PAGE_LIMIT = 1000
_PARAMETERS = {"pm25", "pm10", "no2", "o3", "so2", "co"}

log = structlog.get_logger()


class KeyRefused(Exception):
    """The API answered 401: the key is missing, wrong or revoked."""


class RateLimited(Exception):
    """Still limited after every allowed attempt."""


class MissingField(Exception):
    """A response lacked a field the parser needs."""


@dataclass(frozen=True)
class LiveSensor:
    sensor_id: str
    parameter: str


@dataclass(frozen=True)
class LiveLocation:
    location_id: str
    name: str
    provider: str
    owner: str
    is_monitor: bool
    lat: float
    lon: float
    sensors: tuple[LiveSensor, ...]
    last_utc: datetime | None


def _reset_seconds(r: httpx.Response) -> float:
    try:
        return min(max(float(r.headers.get("x-ratelimit-reset", "60")), 1.0), 60.0)
    except ValueError:
        return 60.0


class OpenAQClient:
    def __init__(
        self, client: httpx.Client, base: str, key: SecretStr, sleep: Callable[[float], None] | None = None
    ) -> None:
        self._client = client
        self._base = base.rstrip("/")
        self._key = key
        self._sleep = sleep or time.sleep

    def get(self, path: str, params: dict | None = None) -> dict:
        for attempt in range(MAX_ATTEMPTS):
            try:
                r = self._client.get(
                    self._base + path, params=params, headers={"X-API-Key": self._key.get_secret_value()}
                )
            except httpx.TransportError as e:
                log.warning("openaq_api_transport_error", path=path, error=type(e).__name__)
                self._sleep(2**attempt)
                continue
            if r.status_code == 401:
                raise KeyRefused(f"OpenAQ API refused the key for {path} (HTTP 401)")
            if r.status_code == 429:
                wait = _reset_seconds(r)
                log.info("openaq_api_rate_limited", path=path, wait_s=wait)
                self._sleep(wait)
                continue
            if r.status_code >= 500:
                self._sleep(2**attempt)
                continue
            r.raise_for_status()
            if r.headers.get("x-ratelimit-remaining") == "0":
                self._sleep(_reset_seconds(r))
            return r.json()
        raise RateLimited(f"OpenAQ API still limited or failing after {MAX_ATTEMPTS} attempts for {path}")

    def location(self, location_id: int) -> LiveLocation:
        results = self.get(f"/locations/{location_id}").get("results") or []
        if not results:
            raise MissingField(f"location {location_id}: no results")
        return parse_location(results[0])

    def measurements(self, sensor_id: str, since: datetime, until: datetime) -> list[dict]:
        found: list[dict] = []
        page = 1
        while True:
            body = self.get(
                f"/sensors/{sensor_id}/measurements",
                {
                    "datetime_from": since.isoformat(),
                    "datetime_to": until.isoformat(),
                    "limit": PAGE_LIMIT,
                    "page": page,
                },
            )
            results = body.get("results") or []
            found.extend(results)
            if len(results) < PAGE_LIMIT:
                return found
            page += 1


def parse_location(item: dict) -> LiveLocation:
    try:
        last = (item.get("datetimeLast") or {}).get("utc")
        return LiveLocation(
            location_id=str(item["id"]),
            name=item.get("name") or str(item["id"]),
            provider=item["provider"]["name"],
            owner=item["owner"]["name"],
            is_monitor=bool(item["isMonitor"]),
            lat=float(item["coordinates"]["latitude"]),
            lon=float(item["coordinates"]["longitude"]),
            sensors=tuple(
                LiveSensor(str(se["id"]), se["parameter"]["name"])
                for se in item["sensors"]
                if se["parameter"]["name"] in _PARAMETERS
            ),
            last_utc=parse_timestamp(last) if last else None,
        )
    except (KeyError, TypeError, ValueError) as e:
        raise MissingField(f"location {item.get('id')}: {type(e).__name__} {e}") from e


def parse_measurement(item: dict, loc: LiveLocation, sensor: LiveSensor) -> ParsedRow:
    """One API measurement as an archive-shaped row, so both paths share the quality rules.

    The archive stamps each hourly value with the end of its hour in local time; `period.datetimeTo`
    is that same instant, so a reading seen by both paths lands on the same row.
    """
    end = (item.get("period") or {}).get("datetimeTo") or {}
    raw_ts = end.get("local") or end.get("utc") or ""
    raw_value = "" if item.get("value") is None else str(item["value"])
    raw_unit = ((item.get("parameter") or {}).get("units")) or ""
    value, unit, reason = normalise_unit(sensor.parameter, raw_unit, raw_value)
    measured_at = parse_timestamp(raw_ts) if raw_ts else None
    if measured_at is None:
        reason = "bad_timestamp"
    return ParsedRow(
        location_id=loc.location_id,
        sensor_id=sensor.sensor_id,
        location_name=loc.name,
        lat=loc.lat,
        lon=loc.lon,
        parameter=sensor.parameter,
        measured_at=measured_at,
        value=value,
        unit=unit,
        raw_value=raw_value,
        raw_unit=raw_unit,
        raw_timestamp=raw_ts,
        reject_reason=reason,
    )
