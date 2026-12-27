# Forecasting methodology

Code: `backend/src/qalaair/forecast/`. Run: `qalaair forecast --station 8876`. Results:
[reports/forecast_evaluation.md](reports/forecast_evaluation.md).

## Target

Daily mean PM2.5 at the reference monitor (OpenAQ location 8876), over the local calendar day
in `Asia/Almaty`. A day counts only if it has at least 18 valid hours (75%). Of 2,046 local days
in the record, 1,402 qualify.

Why daily and why this station: the U.S. EPA AQI for PM2.5 is defined on 24-hour means, and
location 8876 is the only reference-grade PM2.5 record for Almaty in the data held. Low-cost
sensors are uncorrected and some failed for months (see [DATA_QUALITY.md](DATA_QUALITY.md)),
so they are not used as targets or inputs.

## Issue time and horizons

A forecast is issued at the end of local day D, for days D+1, D+2 and D+3. Every input is
known by then. Weather inputs are the observations of the Almaty city weather station (WMO
36870) on day D and D-1, not weather forecasts: no weather-forecast archive is connected yet.

## Features

| Group | Features |
|---|---|
| Recent PM2.5 | `y0` (day D mean), `evening0` (mean after 18:00 local on D), `y_lag1`..`y_lag6`, `roll7`, `roll14` |
| Same weekday last week | `y_same_dow` (target day minus 7; still history because horizons are under 7 days) |
| Data state | `n_hours0`, `lags_complete` (all of the previous 7 days valid) |
| Lead time | `horizon` (1, 2 or 3 days) |
| Calendar of target day | `t_doy_sin`, `t_doy_cos`, `t_dow`, `t_heating` (15 Oct to 15 Apr) |
| Weather, day D and D-1 | Mean, min and range of temperature; relative humidity; dew-point depression; mean wind; share of calm reports (< 1 m/s); mean pressure and 24 h change; snow depth |

Missing inputs stay missing in the feature table. Ridge regression and the random forest get
median imputation, plus a missing-value indicator per column, inside their pipelines, fitted on
training rows only. LightGBM handles gaps natively. Measurements are never filled.

## Models

| Model | Notes |
|---|---|
| Persistence | Tomorrow equals today (`y0`) |
| Seasonal naive (7 d) | Same weekday last week |
| Climatology | Training-period mean for the day of year, smoothed ±15 days |
| Ridge regression (log) | Standardised features, alpha 3, target `log1p(y)` |
| Random forest | 400 trees, min leaf 5, 50% of features per split, `log1p` target |
| LightGBM | 600 trees, learning rate 0.03, 15 leaves, `log1p` target, deterministic mode |
| LightGBM, no weather | Same model without any `w_` feature: measures what weather adds |

One model per family serves all three horizons. `horizon` is an input, and calendar terms are
computed for the target day.

## Splits

Chronological, by issue day. A row belongs to a split only if its target day also falls inside
that split, so no training target peeks into the validation period.

| Split | Issue days | Rows (all horizons) | Used for |
|---|---|---:|---|
| Train | 2020-04-10 to 2023-06-29 | 1,335 | Fitting |
| Validation | 2023-07-01 to 2024-06-29 | 1,020 | Model choice per lead, interval calibration |
| Test | 2024-07-01 to 2025-11-12 | 1,438 | Every reported score |

Models are fitted once on the training split and not refitted. For each lead, the model with
the lowest validation MAE is the chosen one (ridge at 1 day, random forest at 2 and 3 days); the
weather ablation is not a candidate. No choice used the test split. The training split is thin: the monitor reported only 37% to 39% of hours in
2021 and 2022.

## Intervals

Split conformal prediction in log space at 80%. On the validation split, take residuals
`log1p(y) - log1p(ŷ)`, and set `q` to the finite-sample quantile at `ceil((n+1)·0.8)/n` of
their absolute values. The interval is `expm1(log1p(ŷ) ± q)`, clipped at zero. Working in log
space makes intervals wider on polluted days, as the errors are.

Split conformal guarantees coverage on average only if calibration and test errors are
exchangeable. They are not across seasons: test coverage is 84% to 89% overall but 61% to 73%
in December to February. A season-conditional calibration is on the roadmap.

## Metrics

MAE, RMSE, bias, R², gain over persistence (`1 - MAE/MAE_persistence`), interval hit rate
and mean width. Reported for each horizon, season, and for days with complete or incomplete
input history.

MAPE is not used. Clean summer days near 2 to 5 µg/m³ make percentage errors explode and would
rank models by their behaviour on the days that matter least.

## Reproducibility

Fixed seeds; LightGBM in deterministic single-thread mode. Each model version stores a
fingerprint of its name, parameters and training rows. A test rebuilds the pipeline twice on the
same data and requires identical results to a relative tolerance of 1e-9 (random forest uses
multiple threads and differs in about the 14th digit).

## Operational forecasts

`qalaair issue-forecast` issues one only when the newest valid reference reading is under 36
hours old. It uses, for each lead, the model chosen on validation, with the interval from the
same calibration as the backtest, and stores the rows as `kind = operational` with the model
version and the interval level. Running it again on the same day replaces that day's rows. If the
issue day itself has no valid daily mean, it stores nothing and reports `no_issue_day`.

`/api/v1/forecast/latest` checks the age again and returns `status: unavailable` with the reason
when the input is 36 hours old or more. The Forecast page shows an issued forecast in a dashed
frame with a "modelled" tag, apart from measurements; otherwise it says "No forecast is issued."
The newest reference reading held is from 14 November 2025, so today it says that.
