# Model card: daily mean PM2.5, 1, 2 and 3 days ahead (24, 48, 72 h)

## Summary

| | |
|---|---|
| Task | Forecast the mean PM2.5 (µg/m³) over an Almaty calendar day (UTC+5) at one reference monitor, 1, 2 and 3 days ahead (24, 48 and 72 h), with an 80% interval per day. The target is the daily mean; this is not an hourly forecast |
| Station | OpenAQ location 8876, U.S. Department of State monitor reported via AirNow (provider confirmed from OpenAQ API metadata on each live run) |
| Models | Persistence, seasonal naive, climatology, ridge (log), random forest, LightGBM, LightGBM without weather |
| Trained on | Issue days 2020-04-10 to 2023-06-29, 1,335 rows |
| Calibrated on | 2023-07-01 to 2024-06-29, 1,020 rows |
| Tested on | Issue days 2024-07-01 to 2025-11-12, 1,438 rows (about 480 per horizon). The last test day, the last day forecast and scored, is 13 November 2025 |
| Data stops | 14 November 2025, 11:00 UTC (16:00 UTC+5), the monitor's last reading in OpenAQ. That day has too few hours for a mean, so it is not scored |
| State | Backtested. Operational forecasts are issued only from input under 36 hours old; none is issued now, because the newest input is from 14 November 2025 |
| Owner | QalaAir maintainers. Independent; not endorsed by any agency |

## Intended use

Research and public explanation of how predictable Almaty's daily PM2.5 is from recent
measurements and same-day weather. A reference point for future operational models.

## Out-of-scope uses

Health decisions for individuals, alerts, regulatory compliance, or any place other than the
area around this one monitor. Not a substitute for official forecasts.

## Results on the test period

All errors in µg/m³ on the daily mean. Skill is the MAE gain over persistence: 1 - MAE / persistence MAE.
Coverage is the share of test days whose observed mean fell inside the 80% interval.

### 1 day ahead (24 h)

| Model | MAE | RMSE | Skill vs persistence | 80% coverage | Days |
|---|---:|---:|---:|---:|---:|
| Persistence | 8.49 | 14.65 | 0.0% | 86.9% | 482 |
| Seasonal naive (same weekday, 7 days back) | 11.70 | 20.66 | -37.9% | 85.3% | 482 |
| Climatology | 9.87 | 16.67 | -16.3% | 86.9% | 482 |
| **Ridge regression (log)** | 7.74 | 12.21 | 8.8% | 84.9% | 482 |
| Random forest | 8.16 | 13.39 | 3.8% | 84.4% | 482 |
| LightGBM | 8.00 | 13.39 | 5.8% | 85.7% | 482 |
| LightGBM, no weather | 8.65 | 14.58 | -2.0% | 89.0% | 482 |

### 2 days ahead (48 h)

| Model | MAE | RMSE | Skill vs persistence | 80% coverage | Days |
|---|---:|---:|---:|---:|---:|
| Persistence | 11.05 | 18.65 | 0.0% | 85.2% | 479 |
| Seasonal naive (same weekday, 7 days back) | 11.80 | 20.74 | -6.8% | 84.8% | 479 |
| Climatology | 9.90 | 16.72 | 10.4% | 86.8% | 479 |
| Ridge regression (log) | 8.70 | 14.29 | 21.2% | 86.8% | 479 |
| **Random forest** | 8.51 | 14.26 | 23.0% | 84.8% | 479 |
| LightGBM | 8.67 | 14.36 | 21.5% | 85.2% | 479 |
| LightGBM, no weather | 9.36 | 15.88 | 15.3% | 86.8% | 479 |

### 3 days ahead (72 h)

| Model | MAE | RMSE | Skill vs persistence | 80% coverage | Days |
|---|---:|---:|---:|---:|---:|
| Persistence | 11.14 | 18.83 | 0.0% | 86.0% | 477 |
| Seasonal naive (same weekday, 7 days back) | 11.80 | 20.77 | -5.9% | 85.1% | 477 |
| Climatology | 9.91 | 16.74 | 11.1% | 87.0% | 477 |
| Ridge regression (log) | 9.35 | 15.32 | 16.0% | 87.2% | 477 |
| **Random forest** | 8.93 | 15.49 | 19.9% | 84.1% | 477 |
| LightGBM | 9.06 | 15.14 | 18.7% | 86.2% | 477 |
| LightGBM, no weather | 9.47 | 16.41 | 15.0% | 87.4% | 477 |

Bold marks the model chosen for each lead. Seasonal naive never beats persistence; climatology beats it at 2 and 3 days but not at 1. The choice is made on the validation period alone
(ridge 8.17 at 1 day; random forest 8.81 and 9.20 at 2 and 3 days); test scores play no part in
it. The report lists every model's validation MAE.

## What the results say

1. **One day ahead, persistence is hard to beat.** The chosen model gains 8.8%. Most of what
   tomorrow looks like is what today looked like.
2. **Two and three days ahead, models gain about 20%.** Persistence degrades faster than models
   that also know the season and recent weather.
3. **Weather helps.** Removing weather inputs raises LightGBM's MAE by 8.2%, 7.9% and 4.6% at
   1, 2 and 3 days.
4. **Winter is where error lives.** At 1 day, LightGBM's MAE is 23.13 in December to February
   and 2.42 in June to August. Interval hit rates fall to 61% to 73% in winter for every model and lead.
   Intervals are too narrow exactly when PM2.5 is high.

## Feature importance, read with care

LightGBM's gain importance puts the target day's seasonal cosine (`t_doy_cos`) at 56.4% of total
gain, then day-D temperature (8.0%) and lagged minimum temperature (5.8%). Day-D PM2.5 (`y0`)
is not in the top 15.

This does not mean today's PM2.5 is irrelevant. Gain importance splits credit among correlated
inputs: `y0`, `roll7`, `y_same_dow`, `evening0` and the lags carry the same signal and share it,
while the seasonal term has no substitute. Ridge, which uses the same inputs linearly, beats
LightGBM at 1 day, which suggests the tree model leans on season more than it should. Treat the
ranking as a description of this fitted model, not of Almaty's air.

## Data limits

- Training data is thin. The monitor reported 36.9% of hours in 2021 and 38.9% in 2022, so
  winters in the training split are under-represented.
- One station. Nothing here transfers to other parts of the city without new evidence.
- Weather is one station, the Almaty city weather station (WMO 36870), 3-hourly. No forecast weather was used, so the 2 and 3 day
  results understate what a model with a weather forecast could do.
- 12 test days at 1 day ahead had an incomplete 7-day history. Their MAE (4.85 for LightGBM)
  is lower than for complete days (8.08), likely because gaps cluster in cleaner months; the
  sample is too small to conclude more.

## Ethical and safety notes

Errors are largest on the most polluted days, which are the days people most want to know
about. The app shows intervals with every backtest value, states the winter under-coverage, and
does not issue forecasts from stale data. AQI categories use the U.S. EPA 2024 PM2.5 scale and
make no medical claim.

## Maintenance

Re-run `qalaair forecast` after each data load. The report and this card's numbers must be
regenerated together; numbers here come from the run on 27 December 2026, which used data up to 14 November 2025.
