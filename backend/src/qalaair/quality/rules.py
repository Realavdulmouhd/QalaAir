"""Per-reading quality rules, applied at ingestion.

Flags: valid / suspect / invalid. Suspect readings stay in every query; invalid readings are
stored (with the raw value) but excluded from statistics and model training.

These rules look at one reading at a time. Rules that need context (stuck sensors, spikes,
disagreement with neighbours) run later in `qalaair.anomaly`, because they need history.
"""

from dataclasses import dataclass

# Upper bounds well above anything reported for Almaty, chosen to catch unit or decoding faults,
# not pollution. The worst Almaty winter hours reach a few hundred ug/m3 PM2.5.
PHYSICAL_MAX = {"pm25": 1000.0, "pm10": 2000.0, "no2": 2000.0, "o3": 500.0, "so2": 2000.0, "co": 100.0}
# OpenAQ / AirNow use -999 and similar as "no data". Treat any large negative as a sentinel.
SENTINEL_BELOW = -90.0
# Small negatives occur legitimately in some reference methods near zero (instrument noise).
NOISE_FLOOR = {"pm25": -5.0, "pm10": -5.0}


@dataclass(frozen=True)
class QualityResult:
    flag: str
    reasons: tuple[str, ...]


def assess(parameter: str, value: float | None, reject_reason: str | None = None) -> QualityResult:
    if reject_reason:
        return QualityResult("invalid", (reject_reason,))
    if value is None:
        return QualityResult("invalid", ("missing_value",))
    if value <= SENTINEL_BELOW:
        return QualityResult("invalid", ("sentinel_value",))
    if value < NOISE_FLOOR.get(parameter, 0.0):
        return QualityResult("invalid", ("negative",))
    if value < 0:
        return QualityResult("suspect", ("negative_noise",))
    if value > PHYSICAL_MAX[parameter]:
        return QualityResult("invalid", ("above_physical_max",))
    return QualityResult("valid", ())
