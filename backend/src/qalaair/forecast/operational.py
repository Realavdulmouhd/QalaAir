"""Issue today's forecast, but only from current data.

A forecast is issued when the reference monitor's newest valid reading is under 36 hours old.
Older inputs would give numbers that look as precise as a real forecast and are not, so nothing is
issued and the caller is told why.

Each lead uses the model chosen on the validation year, trained on the same rows as its backtest,
so the stored model version and its interval calibration are the ones the evaluation scored.
"""

from datetime import UTC, datetime, timedelta

import numpy as np
import pandas as pd
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from qalaair.forecast.evaluate import conformal_q, interval, metrics
from qalaair.forecast.features import HORIZONS, build_table, daily_means, load_hourly, load_weather_daily
from qalaair.forecast.models import all_models
from qalaair.forecast.run import LEVEL, TARGET, _fingerprint, choose_on_validation, split
from qalaair.models import Forecast, Measurement, ModelVersion, Sensor, Station

MAX_INPUT_AGE = timedelta(hours=36)


def last_valid_reading(s: Session, station: Station) -> datetime | None:
    last = s.scalar(
        select(func.max(Measurement.measured_at))
        .join(Sensor, Sensor.id == Measurement.sensor_id)
        .where(Sensor.station_id == station.id, Sensor.parameter == "pm25", Measurement.quality_flag != "invalid")
    )
    # The session time zone decides the offset psycopg returns; report UTC whatever it is.
    return last.astimezone(UTC) if last else None


def issue_operational(s: Session, station_source_id: str = "8876", now: datetime | None = None) -> dict:
    now = now or datetime.now(UTC)
    station = s.scalar(select(Station).where(Station.source_station_id == station_source_id))
    if station is None:
        raise ValueError(f"unknown station {station_source_id}")
    last = last_valid_reading(s, station)
    if last is None or now - last >= MAX_INPUT_AGE:
        return {
            "status": "stale",
            "last_valid_utc": last.isoformat() if last else None,
            "max_age_hours": MAX_INPUT_AGE.total_seconds() / 3600,
            "forecasts": [],
        }

    daily = daily_means(load_hourly(s, station_source_id))
    table = build_table(daily, load_weather_daily(s))
    parts = split(table)
    tr, va = parts["train"], parts["validation"]
    # The issue day is the last complete local day: today's mean is still being measured.
    issue_day = pd.Timestamp(now).tz_convert("Asia/Almaty").normalize().tz_localize(None) - pd.Timedelta(days=1)
    today = table[table.issue_day == issue_day]
    if today.empty or today.y0.isna().all():
        return {"status": "no_issue_day", "last_valid_utc": last.isoformat(), "forecasts": []}

    cols = list(tr.columns)
    models = {m.name: m.fit(tr[cols]) for m in all_models()}
    val_pred = {name: m.predict(va[cols]) for name, m in models.items()}
    masks = {h: (va.horizon == h).to_numpy() for h in HORIZONS}
    y_val = va.target.to_numpy()
    scores = {
        name: {"by_horizon": {str(h): {"validation": metrics(y_val[k], p[k])} for h, k in masks.items()}}
        for name, p in val_pred.items()
    }
    chosen = choose_on_validation(scores)
    issued = []
    for h in HORIZONS:
        m = models[chosen[str(h)]]
        q = conformal_q(y_val[masks[h]], val_pred[m.name][masks[h]], LEVEL)
        row = today[today.horizon == h]
        point = float(m.predict(row[cols])[0])
        if np.isnan(point):
            continue
        lo, hi = interval(np.array([point]), q)
        mv = _model_version(s, m, tr)
        values = dict(
            model_version_id=mv.id,
            station_id=station.id,
            parameter="pm25",
            kind="operational",
            issued_for=issue_day.tz_localize("Asia/Almaty"),
            target_day=(issue_day + pd.Timedelta(days=h)).tz_localize("Asia/Almaty"),
            horizon=h,
            value=point,
            lower=float(min(lo[0], point)),
            upper=float(max(hi[0], point)),
            interval_level=LEVEL,
            observed=None,
        )
        stmt = insert(Forecast).values(values)
        s.execute(
            stmt.on_conflict_do_update(
                index_elements=["model_version_id", "station_id", "parameter", "issued_for", "horizon"],
                set_={k: stmt.excluded[k] for k in ("value", "lower", "upper", "target_day")},
            )
        )
        issued.append({"horizon": h, "model": m.name, "model_version_id": mv.id, "value": round(point, 1)})
    s.commit()
    return {
        "status": "issued",
        "issued_for": str(issue_day.date()),
        "last_valid_utc": last.isoformat(),
        "forecasts": issued,
    }


def _model_version(s: Session, m, tr: pd.DataFrame) -> ModelVersion:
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
    return mv
