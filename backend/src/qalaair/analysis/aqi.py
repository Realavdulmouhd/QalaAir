"""Air-quality categories. One scale, stated explicitly: US EPA AQI for PM2.5 (2024 revision).

Why this scale: the only reference-grade PM2.5 feed we hold is a U.S. Department of State monitor
that AirNow already reports on this scale, so users comparing with AirNow see the same category.
Kazakhstan's national hygienic standards (Order KR DSM-70, 2022, amended 2025) set maximum
permissible concentrations rather than a public index; they are shown as reference lines only
once their PM2.5 values are confirmed from the official text. WHO 2021 guideline levels are
shown as reference lines, never as categories. Scales are not mixed.

EPA AQI categories apply to 24-hour averages. For a single recent hour we use the EPA NowCast,
which is how AirNow reports "current" PM2.5.
"""

import math
from collections.abc import Sequence
from dataclasses import dataclass

# (C_low, C_high, I_low, I_high, category). Truncate concentration to 0.1 ug/m3 first.
PM25_BREAKPOINTS = [
    (0.0, 9.0, 0, 50, "good"),
    (9.1, 35.4, 51, 100, "moderate"),
    (35.5, 55.4, 101, 150, "unhealthy_sensitive"),
    (55.5, 125.4, 151, 200, "unhealthy"),
    (125.5, 225.4, 201, 300, "very_unhealthy"),
    (225.5, 325.4, 301, 500, "hazardous"),
]
CATEGORY_LABEL = {
    "good": "Good",
    "moderate": "Moderate",
    "unhealthy_sensitive": "Unhealthy for sensitive groups",
    "unhealthy": "Unhealthy",
    "very_unhealthy": "Very unhealthy",
    "hazardous": "Hazardous",
}
WHO_2021 = {"pm25": {"24h": 15.0, "annual": 5.0}, "pm10": {"24h": 45.0, "annual": 15.0}}


@dataclass(frozen=True)
class AqiResult:
    index: int
    category: str
    label: str
    concentration: float


def pm25_aqi(conc: float | None) -> AqiResult | None:
    if conc is None or conc < 0:
        return None
    c = math.floor(conc * 10 + 1e-9) / 10  # EPA: truncate to one decimal (epsilon: 35.4*10 < 354)
    for c_lo, c_hi, i_lo, i_hi, cat in PM25_BREAKPOINTS:
        if c <= c_hi:
            idx = round((i_hi - i_lo) / (c_hi - c_lo) * (c - c_lo) + i_lo)
            return AqiResult(idx, cat, CATEGORY_LABEL[cat], c)
    # Above the top breakpoint: index is capped at 500, category stays hazardous.
    return AqiResult(500, "hazardous", CATEGORY_LABEL["hazardous"], c)


def nowcast_pm(hourly_newest_first: Sequence[float | None]) -> float | None:
    """EPA NowCast for PM. Input: up to 12 hourly means, most recent first; None for missing.
    Needs at least 2 of the 3 most recent hours."""
    h = list(hourly_newest_first[:12]) + [None] * (12 - len(hourly_newest_first[:12]))
    if sum(v is not None for v in h[:3]) < 2:
        return None
    vals = [v for v in h if v is not None]
    cmin, cmax = min(vals), max(vals)
    w = 1.0 if cmax <= 0 else max(cmin / cmax, 0.5)
    num = den = 0.0
    for i, v in enumerate(h):
        if v is not None:
            num += (w**i) * v
            den += w**i
    return round(num / den, 1)
