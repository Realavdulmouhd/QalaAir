import pytest

from qalaair.analysis.aqi import nowcast_pm, pm25_aqi
from qalaair.quality.rules import assess


@pytest.mark.parametrize(
    ("value", "flag", "reason"),
    [
        (0.0, "valid", ()),
        (12.0, "valid", ()),
        (-2.0, "suspect", ("negative_noise",)),
        (-7.0, "invalid", ("negative",)),
        (-999.0, "invalid", ("sentinel_value",)),
        (5000.0, "invalid", ("above_physical_max",)),
        (None, "invalid", ("missing_value",)),
    ],
)
def test_quality_rules_pm25(value, flag, reason):
    r = assess("pm25", value)
    assert (r.flag, r.reasons) == (flag, reason)


def test_reject_reason_wins():
    assert assess("pm25", 10.0, "bad_timestamp").flag == "invalid"


@pytest.mark.parametrize(
    ("conc", "index", "cat"),
    [
        (0.0, 0, "good"),
        (9.0, 50, "good"),
        (9.1, 51, "moderate"),
        (9.19, 51, "moderate"),  # truncated to 9.1
        (35.4, 100, "moderate"),  # float 35.4*10 < 354: must not drop to 35.3
        (35.5, 101, "unhealthy_sensitive"),
        (55.5, 151, "unhealthy"),
        (125.4, 200, "unhealthy"),
        (225.5, 301, "hazardous"),
        (325.4, 500, "hazardous"),
        (600.0, 500, "hazardous"),
    ],
)
def test_epa_2024_pm25_breakpoints(conc, index, cat):
    r = pm25_aqi(conc)
    assert (r.index, r.category) == (index, cat)


def test_aqi_refuses_negative_or_missing():
    assert pm25_aqi(None) is None
    assert pm25_aqi(-1) is None


def test_nowcast_steady_is_the_level():
    assert nowcast_pm([20.0] * 12) == 20.0


def test_nowcast_weights_recent_hours_when_changing():
    # Rapid rise: NowCast sits between the latest hour and the 12-hour mean.
    vals = [100.0, 80, 60, 40, 30, 20, 20, 20, 20, 20, 20, 20]
    nc = nowcast_pm(vals)
    assert sum(vals) / 12 < nc < 100


def test_nowcast_needs_two_of_three_recent_hours():
    assert nowcast_pm([None, None, 10.0, 10, 10]) is None
    assert nowcast_pm([10.0, None, 10.0]) == 10.0
