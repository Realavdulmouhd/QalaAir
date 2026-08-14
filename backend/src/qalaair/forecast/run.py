"""Train, backtest and record the daily PM2.5 forecast for one station.

Chronological splits (no shuffling):
    train       issue days up to 2023-06-30
    validation  2023-07-01 .. 2024-06-30   (model choice, interval calibration)
    test        2024-07-01 .. end of data   (reported once, never tuned on)
Rows are dropped only when the target or the issue-day mean is missing, so every model is scored
on exactly the same rows.
"""

import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pandas as pd
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from qalaair.config import get_settings
from qalaair.forecast.evaluate import conformal_q, interval, metrics
from qalaair.forecast.features import (
    HORIZONS,
    build_table,
    daily_means,
    load_hourly,
    load_weather_daily,
    season_of,
)
from qalaair.forecast.models import LightGBM, all_models
from qalaair.models import Evaluation, Forecast, ModelVersion, Station

TRAIN_END = pd.Timestamp("2023-06-30")
VAL_END = pd.Timestamp("2024-06-30")
LEVEL = 0.8
TARGET = "pm25_daily_mean"
ABLATIONS = {"lightgbm_no_weather"}


def split(table: pd.DataFrame) -> dict[str, pd.DataFrame]:
    t = table.dropna(subset=["target", "y0"])
    # A training row's target must also fall before the boundary, or it would peek into validation.
    return {
        "train": t[(t.issue_day <= TRAIN_END) & (t.target_day <= TRAIN_END)],
        "validation": t[(t.issue_day > TRAIN_END) & (t.issue_day <= VAL_END) & (t.target_day <= VAL_END)],
        "test": t[t.issue_day > VAL_END],
    }


def choose_on_validation(models: dict) -> dict[str, str]:
    """Per horizon, the candidate with the lowest validation MAE. Test scores play no part."""
    chosen = {}
    for h in HORIZONS:
        scores = {
            name: m["by_horizon"][str(h)]["validation"]["mae"] for name, m in models.items() if name not in ABLATIONS
        }
        chosen[str(h)] = min(scores, key=scores.get)
    return chosen


def _fingerprint(name: str, params: dict, train: pd.DataFrame) -> str:
    h = hashlib.sha256()
    h.update(json.dumps({"name": name, "params": params, "cols": sorted(train.columns)}, sort_keys=True).encode())
    h.update(pd.util.hash_pandas_object(train[["issue_day", "horizon", "target"]], index=False).values.tobytes())
    return h.hexdigest()[:16]


def run_forecast(s: Session, station_source_id: str = "8876") -> dict:
    station = s.scalar(select(Station).where(Station.source_station_id == station_source_id))
    if station is None:
        raise ValueError(f"unknown station {station_source_id}")
    hourly = load_hourly(s, station_source_id)
    daily = daily_means(hourly)
    weather = load_weather_daily(s)
    table = build_table(daily, weather)
    parts = split(table)
    tr, va, te = parts["train"], parts["validation"], parts["test"]

    report = {
        "station": station_source_id,
        "target": TARGET,
        "interval_level": LEVEL,
        "generated_at": datetime.now(UTC).isoformat(),
        "data": {
            "hourly_rows": int(len(hourly)),
            "first_hour_utc": str(hourly.index.min()),
            "last_hour_utc": str(hourly.index.max()),
            "days_total": int(len(daily)),
            "days_with_valid_mean": int(daily.y.notna().sum()),
            "rows": {k: int(len(v)) for k, v in parts.items()},
            "date_ranges": {
                k: [str(v.issue_day.min().date()), str(v.issue_day.max().date())] for k, v in parts.items() if len(v)
            },
        },
        "models": {},
    }

    models = all_models()
    # Ablation: same LightGBM without any weather inputs, to measure what weather adds.
    no_wx = LightGBM("lightgbm_no_weather")
    models.append(no_wx)

    preds: dict[str, dict[str, np.ndarray]] = {}
    for m in models:
        cols = [c for c in tr.columns if not (m is no_wx and c.startswith("w_"))]
        m.fit(tr[cols])
        preds[m.name] = {"validation": m.predict(va[cols]), "test": m.predict(te[cols])}
        if hasattr(m, "model") and m.name == "lightgbm":
            imp = pd.Series(m.model.booster_.feature_importance("gain"), index=m.columns)
            share = (imp / imp.sum()).sort_values(ascending=False)
            report["lightgbm_gain_importance"] = share.head(15).round(4).to_dict()

    seasons_te = season_of(te.target_day.reset_index(drop=True))
    for m in models:
        entry = {"by_horizon": {}}
        for h in HORIZONS:
            vm, tm = (va.horizon == h).to_numpy(), (te.horizon == h).to_numpy()
            q = conformal_q(va.target.to_numpy()[vm], preds[m.name]["validation"][vm], LEVEL)
            p_te = preds[m.name]["test"][tm]
            lo, hi = interval(p_te, q)
            y_te = te.target.to_numpy()[tm]
            ref = metrics(y_te, preds["persistence"]["test"][tm])["mae"]
            seg = {
                "all": metrics(y_te, p_te, lo, hi, ref),
                "validation": metrics(va.target.to_numpy()[vm], preds[m.name]["validation"][vm]),
            }
            se = seasons_te.to_numpy()[tm]
            for sname in ("DJF", "MAM", "JJA", "SON"):
                k = se == sname
                if k.sum() >= 10:
                    seg[f"season_{sname}"] = metrics(y_te[k], p_te[k], lo[k], hi[k])
            comp = te.lags_complete.to_numpy()[tm] == 1
            seg["lags_complete"] = metrics(y_te[comp], p_te[comp], lo[comp], hi[comp])
            seg["lags_incomplete"] = metrics(y_te[~comp], p_te[~comp], lo[~comp], hi[~comp])
            entry["by_horizon"][str(h)] = {"conformal_q_log": q, **seg}
        report["models"][m.name] = entry
    report["chosen_on_validation"] = choose_on_validation(report["models"])

    _persist(s, station, models, tr, te, preds, report)
    artifacts = Path(get_settings().artifacts_dir)
    artifacts.mkdir(parents=True, exist_ok=True)
    (artifacts / f"forecast_report_{station_source_id}.json").write_text(
        json.dumps(report, indent=1, default=str), encoding="utf-8"
    )
    return _summary(report)


def _persist(s, station, models, tr, te, preds, report) -> None:
    for m in models:
        params = getattr(m, "params", {}) or {}
        fp = _fingerprint(m.name, params, tr)
        mv = s.scalar(select(ModelVersion).where(ModelVersion.name == m.name, ModelVersion.fingerprint == fp))
        if mv is None:
            mv = ModelVersion(
                name=m.name,
                target=TARGET,
                fingerprint=fp,
                params=params,
                train_start=tr.issue_day.min().tz_localize("Asia/Almaty"),
                train_end=tr.issue_day.max().tz_localize("Asia/Almaty"),
            )
            s.add(mv)
            s.flush()
        s.execute(delete(Evaluation).where(Evaluation.model_version_id == mv.id))
        s.execute(delete(Forecast).where(Forecast.model_version_id == mv.id, Forecast.kind == "backtest"))
        for h, segments in report["models"][m.name]["by_horizon"].items():
            for segname, met in segments.items():
                if isinstance(met, dict) and met.get("n"):
                    s.add(
                        Evaluation(
                            model_version_id=mv.id,
                            split="validation" if segname == "validation" else "test",
                            horizon=int(h),
                            segment=segname,
                            n=met["n"],
                            metrics=met,
                        )
                    )
            q = segments["conformal_q_log"]
            mask = (te.horizon == int(h)).to_numpy()
            p = preds[m.name]["test"][mask]
            lo, hi = interval(p, q)
            sub = te[mask]
            rows = [
                dict(
                    model_version_id=mv.id,
                    station_id=station.id,
                    parameter="pm25",
                    kind="backtest",
                    issued_for=pd.Timestamp(i).tz_localize("Asia/Almaty"),
                    target_day=pd.Timestamp(t).tz_localize("Asia/Almaty"),
                    horizon=int(h),
                    value=float(v),
                    lower=float(min(a, v)),
                    upper=float(max(b, v)),
                    interval_level=LEVEL,
                    observed=float(o),
                )
                for i, t, v, a, b, o in zip(sub.issue_day, sub.target_day, p, lo, hi, sub.target, strict=True)
                if not np.isnan(v)
            ]
            for i in range(0, len(rows), 2000):
                s.execute(insert(Forecast).values(rows[i : i + 2000]).on_conflict_do_nothing())
        report["models"][m.name]["model_version_id"] = mv.id
        report["models"][m.name]["fingerprint"] = fp
    s.commit()


def _summary(report: dict) -> dict:
    rows = {}
    for name, m in report["models"].items():
        rows[name] = {
            h: {
                k: round(v, 3) if isinstance(v, float) else v
                for k, v in r["all"].items()
                if k in ("n", "mae", "rmse", "r2", "coverage", "skill_vs_persistence")
            }
            for h, r in m["by_horizon"].items()
        }
    return {"data": report["data"], "chosen_on_validation": report["chosen_on_validation"], "test": rows}
