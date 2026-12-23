import numpy as np
import pandas as pd
import pytest

from qalaair.forecast.evaluate import conformal_q, interval, metrics
from qalaair.forecast.features import build_table, daily_means
from qalaair.forecast.models import all_models
from qalaair.forecast.run import TRAIN_END, VAL_END, choose_on_validation, split


def _hourly(days=900, seed=0):
    rng = np.random.default_rng(seed)
    idx = pd.date_range("2021-01-01", periods=days * 24, freq="h", tz="UTC")
    doy = idx.day_of_year.to_numpy()
    level = 25 + 20 * np.cos(2 * np.pi * (doy - 15) / 365)
    return pd.Series(np.clip(level + rng.normal(0, 5, len(idx)), 0, None), index=idx)


def test_daily_mean_requires_18_hours():
    h = _hourly(5)
    h = h.drop(h.index[30:40])  # remove 10 hours from day 2 (local)
    d = daily_means(h)
    assert d["y"].isna().sum() >= 1
    assert (d.loc[d["y"].notna(), "n_hours"] >= 18).all()


def test_features_do_not_see_the_future():
    daily = daily_means(_hourly(120))
    t1 = build_table(daily, None)
    tampered = daily.copy()
    cutoff = tampered.index[60]
    tampered.loc[tampered.index > cutoff, ["y", "mean", "evening"]] = 9999.0
    t2 = build_table(tampered, None)
    feats = [c for c in t1.columns if c not in ("target", "target_day", "issue_day", "y_same_dow", "horizon")]
    a = t1[t1.issue_day <= cutoff].set_index(["issue_day", "horizon"])[feats]
    b = t2[t2.issue_day <= cutoff].set_index(["issue_day", "horizon"])[feats]
    pd.testing.assert_frame_equal(a, b)


def test_seasonal_naive_input_is_history_at_issue_time():
    t = build_table(daily_means(_hourly(60)), None)
    assert ((t.target_day - pd.to_timedelta(7, "D")) <= t.issue_day).all()


def test_chronological_split_has_no_overlap():
    table = build_table(daily_means(_hourly(1400)), None)
    p = split(table)
    assert p["train"].target_day.max() <= TRAIN_END
    assert p["validation"].issue_day.min() > TRAIN_END
    assert p["validation"].target_day.max() <= VAL_END
    assert p["test"].issue_day.min() > VAL_END


def test_conformal_interval_reaches_level_on_exchangeable_data():
    rng = np.random.default_rng(1)
    y = np.exp(rng.normal(3, 0.5, 4000))
    yhat = y * np.exp(rng.normal(0, 0.3, 4000))
    q = conformal_q(y[:2000], yhat[:2000], 0.8)
    lo, hi = interval(yhat[2000:], q)
    cov = np.mean((y[2000:] >= lo) & (y[2000:] <= hi))
    assert 0.77 < cov < 0.83


def test_metrics_basic():
    m = metrics([1, 2, 3], [1, 2, 4], ref_mae=1.0)
    assert m["mae"] == pytest.approx(1 / 3)
    assert m["skill_vs_persistence"] == pytest.approx(2 / 3)
    assert metrics([np.nan], [1])["n"] == 0


def test_models_are_reproducible():
    table = build_table(daily_means(_hourly(800)), None).dropna(subset=["target", "y0"])
    train, test = table.iloc[:1500], table.iloc[1500:1700]
    for m1, m2 in zip(all_models(), all_models(), strict=True):
        np.testing.assert_allclose(m1.fit(train).predict(test), m2.fit(train).predict(test))


def test_learned_models_beat_persistence_on_seasonal_signal():
    # Sanity check: with a strong seasonal cycle and noise, models using calendar + lags
    # should not be worse than tomorrow = today.
    table = build_table(daily_means(_hourly(1100)), None).dropna(subset=["target", "y0"])
    table = table[table.horizon == 1]
    train, test = table.iloc[:800], table.iloc[800:]
    models = {m.name: m.fit(train) for m in all_models()}
    mae = {n: metrics(test.target, m.predict(test))["mae"] for n, m in models.items()}
    assert mae["log_ridge"] <= mae["persistence"] * 1.05


def test_model_choice_uses_validation_scores_only():
    def scores(val, test):
        return {"by_horizon": {str(h): {"validation": {"mae": val}, "all": {"mae": test}} for h in (1, 2, 3)}}

    models = {
        "log_ridge": scores(val=7.0, test=9.0),
        "lightgbm": scores(val=8.0, test=6.0),
        "lightgbm_no_weather": scores(val=5.0, test=5.0),
    }
    assert choose_on_validation(models) == {"1": "log_ridge", "2": "log_ridge", "3": "log_ridge"}
