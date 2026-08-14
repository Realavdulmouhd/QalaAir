import numpy as np
import pandas as pd

from qalaair.anomaly.detect import classify_spike, gaps, mad_z, stuck_runs


def _series(vals, start="2025-01-01"):
    return pd.Series(vals, index=pd.date_range(start, periods=len(vals), freq="h", tz="UTC"), dtype=float)


def test_mad_z_is_causal():
    rng = np.random.default_rng(0)
    x = _series(20 + rng.normal(0, 2, 200))
    z1 = mad_z(x)
    y = x.copy()
    y.iloc[150:] = 500
    z2 = mad_z(y)
    pd.testing.assert_series_equal(z1.iloc[:150], z2.iloc[:150])
    assert z2.iloc[150] > 6


def test_stuck_runs_requires_consecutive_hours():
    s = _series([5, 7, 7, 7, 7, 7, 7, 3])
    assert stuck_runs(s, 6) == [(s.index[1], 6, 7.0)]
    gappy = s.drop(s.index[4])  # break the run with a missing hour
    assert stuck_runs(gappy, 6) == []
    assert stuck_runs(_series([0.0] * 10), 6) == []  # zeros in clean air are not "stuck"


def test_gaps():
    s = _series(range(30)).drop(_series(range(30)).index[5:15])
    g = gaps(s, 6)
    assert len(g) == 1 and g[0][1] == 10


def test_spike_classification_never_guesses_without_neighbours():
    assert classify_spike(300, None, [])[0] == "data_quality"
    assert classify_spike(300, None, [np.nan])[0] == "data_quality"
    assert classify_spike(300, None, [250, 280])[0] == "environmental"
    kind, detail = classify_spike(300, None, [20, 25, 30])
    assert kind == "data_quality" and "local_source_or_fault" in detail["reason"]
