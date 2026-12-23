"""Forecasters. Each takes the feature table and returns point predictions in ug/m3.

All learned models fit log1p(concentration): PM2.5 is right-skewed and its errors scale with
its level, so a log target keeps a few winter episodes from dominating the fit.
"""

from dataclasses import dataclass, field

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

SEED = 20240501
NON_FEATURES = {"issue_day", "target_day", "target"}


def feature_columns(df: pd.DataFrame) -> list[str]:
    return [c for c in df.columns if c not in NON_FEATURES]


@dataclass
class Forecaster:
    name: str
    params: dict = field(default_factory=dict)

    def fit(self, train: pd.DataFrame) -> "Forecaster":
        return self

    def predict(self, df: pd.DataFrame) -> np.ndarray:
        raise NotImplementedError


class Persistence(Forecaster):
    def predict(self, df):
        return df["y0"].to_numpy()


class SeasonalNaive(Forecaster):
    """Same weekday one week earlier; falls back to persistence when that day is missing."""

    def predict(self, df):
        return df["y_same_dow"].fillna(df["y0"]).to_numpy()


class Climatology(Forecaster):
    """Training-period mean for the target's day of year, smoothed over +/-15 days."""

    def fit(self, train):
        doy = pd.DatetimeIndex(train["target_day"]).day_of_year
        by = pd.Series(train["target"].to_numpy(), index=doy).groupby(level=0).mean()
        full = by.reindex(range(1, 367))
        wrapped = pd.concat([full.iloc[-15:], full, full.iloc[:15]])
        smooth = wrapped.rolling(31, center=True, min_periods=5).mean().iloc[15:-15]
        self._table = smooth.interpolate(limit_direction="both")
        return self

    def predict(self, df):
        return self._table.reindex(pd.DatetimeIndex(df["target_day"]).day_of_year).to_numpy()


class _LogModel(Forecaster):
    def _xy(self, df):
        return df[self.columns], np.log1p(df["target"].clip(lower=0))

    def fit(self, train):
        self.columns = feature_columns(train)
        X, y = self._xy(train)
        self.model = self._make().fit(X, y)
        return self

    def predict(self, df):
        return np.expm1(self.model.predict(df[self.columns])).clip(min=0)


def _is_concentration(col: str) -> bool:
    return col.startswith("y") or col in ("roll7", "roll14", "evening0")


class LogRidge(_LogModel):
    """Statistical baseline: ridge regression with log1p concentration features."""

    def _transform(self, df):
        X = df[self.columns].copy()
        for c in self.columns:
            if _is_concentration(c):
                X[c] = np.log1p(X[c].clip(lower=0))
        return X

    def fit(self, train):
        self.columns = feature_columns(train)
        self.model = make_pipeline(
            SimpleImputer(strategy="median", add_indicator=True),
            StandardScaler(),
            Ridge(alpha=self.params.get("alpha", 3.0)),
        ).fit(self._transform(train), np.log1p(train["target"].clip(lower=0)))
        return self

    def predict(self, df):
        return np.expm1(self.model.predict(self._transform(df))).clip(min=0)


class RandomForest(_LogModel):
    def _make(self):
        return make_pipeline(
            SimpleImputer(strategy="median", add_indicator=True),
            RandomForestRegressor(n_estimators=400, min_samples_leaf=5, max_features=0.5, n_jobs=-1, random_state=SEED),
        )


class LightGBM(_LogModel):
    def _make(self):
        return lgb.LGBMRegressor(
            n_estimators=self.params.get("n_estimators", 600),
            learning_rate=self.params.get("learning_rate", 0.03),
            num_leaves=self.params.get("num_leaves", 15),
            min_child_samples=self.params.get("min_child_samples", 20),
            subsample=0.8,
            subsample_freq=1,
            colsample_bytree=0.8,
            reg_lambda=1.0,
            random_state=SEED,
            deterministic=True,
            force_row_wise=True,
            n_jobs=1,
            verbose=-1,
        )


def all_models(lgb_params: dict | None = None) -> list[Forecaster]:
    return [
        Persistence("persistence"),
        SeasonalNaive("seasonal_naive_7d"),
        Climatology("climatology"),
        LogRidge("log_ridge", {"alpha": 3.0}),
        RandomForest("random_forest"),
        LightGBM("lightgbm", lgb_params or {}),
    ]
