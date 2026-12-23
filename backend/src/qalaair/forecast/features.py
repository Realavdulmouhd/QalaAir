"""Daily feature table for next-days PM2.5 forecasting.

Everything a row uses is known at the END of the issue day D (local time, Asia/Almaty):
pollutant history up to D and weather observed up to D. The target is the daily mean on D+h.
No weather from the target day is used, because no weather forecast feed is integrated yet.
Using observed target-day weather would leak information the forecaster would not have.
"""

import numpy as np
import pandas as pd
from sqlalchemy import text
from sqlalchemy.orm import Session

MIN_HOURS_PER_DAY = 18  # 75% completeness for a daily mean
MIN_WEATHER_REPORTS = 4  # of 8 synoptic reports
HORIZONS = (1, 2, 3)


def load_hourly(s: Session, station_source_id: str, parameter: str = "pm25") -> pd.Series:
    rows = s.execute(
        text(
            """
            select m.measured_at, m.value
            from measurement m
            join sensor se on se.id = m.sensor_id
            join station st on st.id = se.station_id
            where st.source_station_id = :sid and se.parameter = :p
              and m.quality_flag <> 'invalid'
            order by m.measured_at
            """
        ),
        {"sid": station_source_id, "p": parameter},
    ).all()
    if not rows:
        return pd.Series(dtype=float)
    idx = pd.DatetimeIndex([r[0] for r in rows]).tz_convert("UTC")
    # Small negative noise readings are kept as suspect; clip to 0 for averaging.
    return pd.Series([max(r[1], 0.0) for r in rows], index=idx, name=parameter)


def daily_means(hourly: pd.Series, tz: str = "Asia/Almaty") -> pd.DataFrame:
    local = hourly.tz_convert(tz)
    g = local.groupby(local.index.date)
    d = pd.DataFrame({"mean": g.mean(), "n_hours": g.count()})
    # Evening level: last 6 hours of the local day, a strong signal for tomorrow in winter.
    d["evening"] = local[local.index.hour >= 18].groupby(local[local.index.hour >= 18].index.date).mean()
    d.index = pd.DatetimeIndex(d.index)
    full = pd.date_range(d.index.min(), d.index.max(), freq="D")
    d = d.reindex(full)
    d["n_hours"] = d["n_hours"].fillna(0).astype(int)
    d["y"] = d["mean"].where(d["n_hours"] >= MIN_HOURS_PER_DAY)
    return d


def load_weather_daily(s: Session, tz: str = "Asia/Almaty") -> pd.DataFrame:
    df = pd.read_sql(
        text(
            """
            select w.observed_at, temperature_c, dew_point_c, relative_humidity, wind_speed_ms,
                   pressure_hpa, snow_depth_mm
            from weather_observation w join station st on st.id = w.station_id
            where st.sensor_class = 'weather'
            order by observed_at
            """
        ),
        s.connection(),
    )
    if df.empty:
        return df
    df["observed_at"] = pd.to_datetime(df["observed_at"], utc=True).dt.tz_convert(tz)
    num_cols = [c for c in df.columns if c != "observed_at"]
    df[num_cols] = df[num_cols].astype(float)  # an all-NULL column arrives as object dtype
    df["day"] = pd.DatetimeIndex(df["observed_at"].dt.date)
    df["calm"] = (df["wind_speed_ms"] < 1.0).astype(float).where(df["wind_speed_ms"].notna())
    g = df.groupby("day")
    daily = pd.DataFrame(
        {
            "t_mean": g.temperature_c.mean(),
            "t_min": g.temperature_c.min(),
            "t_max": g.temperature_c.max(),
            "rh_mean": g.relative_humidity.mean(),
            "dewdep_mean": (df.temperature_c - df.dew_point_c).groupby(df.day).mean(),
            "p_mean": g.pressure_hpa.mean(),
            "wind_mean": g.wind_speed_ms.mean(),
            "calm_frac": g.calm.mean(),
            "snow_depth": g.snow_depth_mm.max(),
            "n_reports": g.temperature_c.count(),
        }
    )
    daily.loc[daily.n_reports < MIN_WEATHER_REPORTS, daily.columns != "n_reports"] = np.nan
    daily["t_range"] = daily.t_max - daily.t_min  # diurnal range: a rough stability proxy
    daily = daily.asfreq("D")
    daily["p_change"] = daily.p_mean.diff()
    return daily.drop(columns=["n_reports", "t_max"])


def build_table(daily: pd.DataFrame, weather: pd.DataFrame | None) -> pd.DataFrame:
    """One row per (issue day D, horizon h). Columns: features, `target`, `target_day`."""
    y = daily["y"]
    base = pd.DataFrame(index=daily.index)
    base["y0"] = y
    base["evening0"] = daily["evening"]
    for k in range(1, 7):
        base[f"y_lag{k}"] = y.shift(k)
    base["roll7"] = y.rolling(7, min_periods=4).mean()
    base["roll14"] = y.rolling(14, min_periods=7).mean()
    base["n_hours0"] = daily["n_hours"]
    base["lags_complete"] = y.rolling(7, min_periods=7).count().eq(7).astype(int)
    if weather is not None and not weather.empty:
        w = weather.reindex(daily.index)
        for c in w.columns:
            base[f"w_{c}"] = w[c]
            base[f"w_{c}_lag1"] = w[c].shift(1)

    frames = []
    for h in HORIZONS:
        f = base.copy()
        target_day = f.index + pd.Timedelta(days=h)
        f["horizon"] = h
        f["target_day"] = target_day
        f["target"] = y.reindex(target_day).to_numpy()
        # Seasonal naive (same weekday last week) is still history at issue time because h < 7.
        f["y_same_dow"] = y.reindex(target_day - pd.Timedelta(days=7)).to_numpy()
        doy = target_day.day_of_year.to_numpy()
        f["t_doy_sin"] = np.sin(2 * np.pi * doy / 365.25)
        f["t_doy_cos"] = np.cos(2 * np.pi * doy / 365.25)
        f["t_dow"] = target_day.day_of_week
        f["t_heating"] = heating_season(target_day).astype(int)
        frames.append(f)
    table = pd.concat(frames)
    table.index.name = "issue_day"
    return table.reset_index()


def heating_season(days: pd.DatetimeIndex) -> np.ndarray:
    """Almaty district heating normally runs mid-October to mid-April. Calendar proxy only."""
    md = days.month * 100 + days.day
    return (md >= 1015) | (md <= 415)


def season_of(days: pd.Series) -> pd.Series:
    m = pd.DatetimeIndex(days).month
    return pd.Series(
        np.select([m.isin([12, 1, 2]), m.isin([3, 4, 5]), m.isin([6, 7, 8])], ["DJF", "MAM", "JJA"], "SON"),
        index=days.index,
    )
