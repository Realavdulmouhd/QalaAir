"""The four data flags: spike, flatline, impossible and divergence.

A flag marks an hour for a person to check. It never edits, drops or replaces a value, so every
test here also checks that the input comes back unchanged.
"""

import numpy as np
import pandas as pd
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from qalaair.anomaly.flags import (
    DIVERGENCE_HOURS,
    DIVERGENCE_Z,
    FLATLINE_HOURS,
    PM_NOISE_UGM3,
    SPIKE_Z,
    divergence,
    flatline,
    impossible,
    spike,
)

START = pd.Timestamp("2025-01-01", tz="UTC")


def hourly(values) -> pd.Series:
    return pd.Series(values, index=pd.date_range(START, periods=len(values), freq="1h"), dtype="float64")


def noisy(days: int, seed: int = 1, level: float = 30.0) -> pd.Series:
    rng = np.random.default_rng(seed)
    hours = np.arange(days * 24)
    daily_cycle = 8 * np.sin(2 * np.pi * (hours % 24) / 24)
    return hourly(level + daily_cycle + rng.normal(0, 2, len(hours)))


def test_the_thresholds_are_the_published_ones():
    assert (SPIKE_Z, FLATLINE_HOURS, DIVERGENCE_Z, DIVERGENCE_HOURS) == (5.0, 6, 3.0, 3)


# spike: MAD z score above 5 against the same hour of day over the previous 7 days


def test_a_jump_far_above_the_same_hour_last_week_is_a_spike():
    x = noisy(10)
    t = x.index[9 * 24 + 7]
    x[t] = 400.0
    flags, z = spike(x)
    assert flags[t] and z[t] > SPIKE_Z
    assert flags.sum() == 1


def test_a_spike_needs_four_of_the_seven_previous_same_hours():
    x = noisy(10)
    t = x.index[9 * 24 + 7]
    x[t] = 400.0
    for day in range(1, 5):
        x[t - pd.Timedelta(days=day)] = np.nan
    flags, z = spike(x)
    assert not flags[t] and np.isnan(z[t])


def test_a_level_that_is_normal_for_that_hour_is_not_a_spike():
    # Every evening is 150 and every morning is 20: the evening is high, but not unusual.
    x = hourly([150.0 if h % 24 == 19 else 20.0 for h in range(24 * 10)])
    x += np.random.default_rng(2).normal(0, 1, len(x))
    flags, _ = spike(x)
    assert not flags.any()


@settings(max_examples=60, deadline=None)
@given(
    seed=st.integers(0, 10_000),
    cut=st.integers(8 * 24, 10 * 24 - 1),
    future=st.floats(-50, 5000, allow_nan=False),
)
def test_a_spike_flag_never_depends_on_later_hours(seed, cut, future):
    x = noisy(10, seed)
    before, _ = spike(x)
    changed = x.copy()
    changed.iloc[cut + 1 :] = future
    after, _ = spike(changed)
    pd.testing.assert_series_equal(before.iloc[: cut + 1], after.iloc[: cut + 1])


# flatline: the same value for 6 or more hours in a row


def test_six_equal_hours_are_flagged_and_five_are_not():
    x = hourly([1, 2, 7, 7, 7, 7, 7, 3, 9, 9, 9, 9, 9, 9, 4])
    flags = flatline(x)
    assert flags.tolist() == [False] * 8 + [True] * 6 + [False]


def test_a_gap_breaks_a_flatline():
    x = hourly([5, 5, 5, np.nan, 5, 5, 5])
    assert not flatline(x).any()
    with_hole = pd.Series([5.0] * 6, index=START + pd.to_timedelta([0, 1, 2, 4, 5, 6], unit="h"))
    assert not flatline(with_hole).any()


@settings(max_examples=100, deadline=None)
@given(st.lists(st.integers(0, 3), min_size=1, max_size=80))
def test_flatline_marks_exactly_the_runs_of_six_or_more(values):
    x = hourly(values)
    flags = flatline(x)
    expected = []
    i = 0
    while i < len(values):
        j = i
        while j < len(values) and values[j] == values[i]:
            j += 1
        expected += [j - i >= FLATLINE_HOURS] * (j - i)
        i = j
    assert flags.tolist() == expected


# impossible: a negative value, or PM2.5 above PM10 at the same station and hour beyond noise


def test_negative_values_are_impossible():
    pm25 = hourly([3.0, -0.1, 0.0, 12.0])
    flags = impossible(pm25)
    assert flags["reason"].tolist() == [None, "negative", None, None]


def test_pm25_above_pm10_beyond_noise_is_impossible():
    pm25 = hourly([20.0, 30.0, 30.0, 10.0])
    pm10 = hourly([40.0, 30.0 - PM_NOISE_UGM3 + 0.1, 30.0 - PM_NOISE_UGM3 - 0.1, np.nan])
    flags = impossible(pm25, pm10)
    assert flags["reason"].tolist() == [None, None, "pm25_above_pm10", None]


@settings(max_examples=100, deadline=None)
@given(
    st.lists(st.tuples(st.floats(0, 900, allow_nan=False), st.floats(0, 900, allow_nan=False)), min_size=1, max_size=60)
)
def test_pm25_at_or_below_pm10_is_never_impossible(pairs):
    pm25 = hourly([min(a, b) for a, b in pairs])
    pm10 = hourly([max(a, b) for a, b in pairs])
    assert impossible(pm25, pm10)["reason"].isna().all()


# divergence: more than 3 MAD z score from the network median for 3 or more hours


def network(hours: int = 48, stations: int = 12, seed: int = 3) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    base = 40 + 10 * np.sin(np.arange(hours) / 5)
    data = {f"s{i}": base + rng.normal(0, 1, hours) for i in range(stations)}
    return pd.DataFrame(data, index=pd.date_range(START, periods=hours, freq="1h"))


def test_a_station_far_from_the_network_for_three_hours_diverges():
    wide = network()
    wide.iloc[10:13, 0] += 200
    wide.iloc[30:32, 1] += 200  # two hours only
    flags, z = divergence(wide)
    assert flags["s0"].iloc[10:13].all() and flags["s0"].sum() == 3
    assert not flags["s1"].any()
    assert (z["s0"].iloc[10:13] > DIVERGENCE_Z).all()


def test_divergence_needs_three_stations_reporting():
    wide = network(stations=2)
    wide.iloc[10:20, 0] += 500
    flags, z = divergence(wide)
    assert not flags.to_numpy().any() and z.isna().all().all()


@settings(max_examples=40, deadline=None)
@given(seed=st.integers(0, 10_000), order=st.permutations(list(range(6))))
def test_divergence_follows_the_station_not_its_column_position(seed, order):
    wide = network(stations=6, seed=seed)
    wide.iloc[5:9, 2] += 150
    flags, _ = divergence(wide)
    shuffled = wide.iloc[:, list(order)]
    flags_shuffled, _ = divergence(shuffled)
    pd.testing.assert_frame_equal(flags_shuffled, flags[shuffled.columns])


# flags never change data


@pytest.mark.parametrize("seed", [1, 2, 3])
def test_no_flag_function_changes_its_input(seed):
    x = noisy(9, seed)
    x.iloc[100] = -4.0
    x.iloc[150:160] = 12.0
    pm10 = x * 0.5
    wide = network(seed=seed)
    copies = (x.copy(), pm10.copy(), wide.copy())
    spike(x)
    flatline(x)
    impossible(x, pm10)
    divergence(wide)
    pd.testing.assert_series_equal(x, copies[0])
    pd.testing.assert_series_equal(pm10, copies[1])
    pd.testing.assert_frame_equal(wide, copies[2])
