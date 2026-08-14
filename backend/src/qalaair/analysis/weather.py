"""Weather vs PM2.5: descriptive association, by season.

Spearman rank correlation on daily values, with a block-bootstrap 90% interval (7-day blocks,
because consecutive days are not independent). These are associations. Weather and emissions
move together (cold days mean more heating), so a correlation here does not isolate a cause.
"""

import numpy as np
import pandas as pd
from scipy.stats import spearmanr

from qalaair.forecast.features import heating_season

VARIABLES = {
    "t_mean": "Mean temperature (C)",
    "t_range": "Diurnal temperature range (C)",
    "rh_mean": "Mean relative humidity (%)",
    "wind_mean": "Mean wind speed (m/s)",
    "calm_frac": "Share of calm reports (<1 m/s)",
    "p_mean": "Mean station pressure (hPa)",
    "snow_depth": "Snow depth (mm)",
}
SEASONS = {"heating (Oct 15 - Apr 15)": True, "non-heating": False}


def _block_bootstrap(x, y, n_boot=500, block=7, seed=11):
    rng = np.random.default_rng(seed)
    n = len(x)
    if n < 3 * block:
        return None, None
    starts = np.arange(0, n - block + 1)
    stats = []
    for _ in range(n_boot):
        idx = np.concatenate([np.arange(s, s + block) for s in rng.choice(starts, n // block)])
        r = spearmanr(x[idx], y[idx]).statistic
        if not np.isnan(r):
            stats.append(r)
    if not stats:
        return None, None
    return float(np.percentile(stats, 5)), float(np.percentile(stats, 95))


def associations(daily_y: pd.Series, weather: pd.DataFrame) -> list[dict]:
    df = weather.join(daily_y.rename("pm25"), how="inner")
    df["heating"] = heating_season(pd.DatetimeIndex(df.index))
    found = []
    for season_name, flag in SEASONS.items():
        part = df[df.heating == flag]
        for var, label in VARIABLES.items():
            sub = part[[var, "pm25"]].dropna()
            if len(sub) < 30 or sub[var].nunique() < 5:
                found.append(
                    {
                        "season": season_name,
                        "variable": var,
                        "label": label,
                        "n": len(sub),
                        "rho": None,
                        "ci90": None,
                        "note": "too few days with this variable",
                    }
                )
                continue
            rho = float(spearmanr(sub[var], sub["pm25"]).statistic)
            lo, hi = _block_bootstrap(sub[var].to_numpy(), sub["pm25"].to_numpy())
            found.append(
                {
                    "season": season_name,
                    "variable": var,
                    "label": label,
                    "n": len(sub),
                    "rho": round(rho, 3),
                    "ci90": [round(lo, 3), round(hi, 3)] if lo is not None else None,
                }
            )
    return found
