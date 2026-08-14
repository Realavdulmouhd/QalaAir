"""Metrics and split-conformal prediction intervals.

Intervals: absolute residuals in log1p space on the validation split give, per model and horizon,
the quantile q such that P(|log1p(y) - log1p(yhat)| <= q) ~= level. The interval is then
[expm1(log1p(yhat) - q), expm1(log1p(yhat) + q)]: multiplicative, wider when levels are high.
Coverage on the untouched test split is reported, not assumed.

MAPE is not reported: summer daily means near 0-5 ug/m3 make percentage errors unstable.
"""

import numpy as np


def conformal_q(y_true: np.ndarray, y_pred: np.ndarray, level: float = 0.8) -> float:
    r = np.abs(np.log1p(np.clip(y_true, 0, None)) - np.log1p(np.clip(y_pred, 0, None)))
    r = r[~np.isnan(r)]
    n = len(r)
    if n == 0:
        return float("nan")
    k = min(int(np.ceil((n + 1) * level)), n)  # finite-sample correction
    return float(np.sort(r)[k - 1])


def interval(y_pred: np.ndarray, q: float) -> tuple[np.ndarray, np.ndarray]:
    lp = np.log1p(np.clip(y_pred, 0, None))
    return np.expm1(lp - q).clip(min=0), np.expm1(lp + q)


def metrics(y, yhat, lo=None, hi=None, ref_mae: float | None = None) -> dict:
    y, yhat = np.asarray(y, float), np.asarray(yhat, float)
    ok = ~(np.isnan(y) | np.isnan(yhat))
    y, yhat = y[ok], yhat[ok]
    if len(y) == 0:
        return {"n": 0}
    err = yhat - y
    mae = float(np.mean(np.abs(err)))
    scores = {
        "n": int(len(y)),
        "mae": mae,
        "rmse": float(np.sqrt(np.mean(err**2))),
        "bias": float(np.mean(err)),
        "r2": float(1 - np.sum(err**2) / np.sum((y - y.mean()) ** 2)) if len(y) > 1 else None,
        "obs_mean": float(y.mean()),
    }
    if ref_mae:
        scores["skill_vs_persistence"] = 1 - mae / ref_mae
    if lo is not None and hi is not None:
        lo, hi = np.asarray(lo, float)[ok], np.asarray(hi, float)[ok]
        scores["coverage"] = float(np.mean((y >= lo) & (y <= hi)))
        scores["mean_width"] = float(np.mean(hi - lo))
    return scores
