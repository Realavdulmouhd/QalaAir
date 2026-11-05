# Model card: Almaty daily PM2.5, 1 to 3 days ahead

## Summary

| | |
|---|---|
| Task | Forecast the local-day mean PM2.5 (µg/m³) at one reference monitor in Almaty, 1, 2 and 3 days ahead, with an 80% interval |
| Station | OpenAQ location 8876, U.S. Department of State monitor reported via AirNow (provider not yet verified through the OpenAQ API) |
| Models | Persistence, seasonal naive, climatology, ridge (log), random forest, LightGBM, LightGBM without weather |
| Trained on | Issue days 2020-04-10 to 2023-06-29, 1,335 rows |
| Calibrated on | 2023-07-01 to 2024-06-29, 1,020 rows |
| Tested on | 2024-07-01 to 2025-11-12, 1,438 rows (about 480 per horizon) |
| State | Backtest only. No operational forecast is issued: the newest input is 13 months old |
| Owner | QalaAir maintainers. Independent; not endorsed by any agency |

## Intended use

Research and public explanation of how predictable Almaty's daily PM2.5 is from recent
measurements and same-day weather. A reference point for future operational models.

## Out-of-scope uses

Health decisions for individuals, alerts, regulatory compliance, or any place other than the
area around this one monitor. Not a substitute for official forecasts.

## Results on the test period

MAE in µg/m³. Skill is MAE improvement over persistence.

| Model | 1 day | 2 days | 3 days | 80% hit rate (1 / 2 / 3 days) |
|---|---:|---:|---:|---|
| Persistence | 8.49 | 11.05 | 11.14 | 86.9 / 85.2 / 86.0% |
| Ridge regression (log) | **7.74** (8.8%) | 8.70 (21.2%) | 9.35 (16.0%) | 84.9 / 86.8 / 87.2% |
| Random forest | 8.16 (3.8%) | **8.51** (23.0%) | **8.93** (19.9%) | 84.4 / 84.8 / 84.1% |
| LightGBM | 8.00 (5.8%) | 8.67 (21.5%) | 9.06 (18.7%) | 85.7 / 85.2 / 86.2% |
| LightGBM, no weather | 8.65 (-2.0%) | 9.36 (15.3%) | 9.47 (15.0%) | 89.0 / 86.8 / 87.4% |

Bold marks the model chosen for each lead. The choice is made on the validation period alone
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
   and 2.42 in June to August. Interval hit rates fall to 64% to 73% in winter for every model.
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
regenerated together; numbers here come from the run on 2026-05-15.
