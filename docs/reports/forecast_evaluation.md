# Forecast evaluation report

Generated 2026-12-23T12:17:27.529509+00:00 by `qalaair forecast`. Station: OpenAQ location 8876.
Target: `pm25_daily_mean`. Interval level: 80% (split conformal, log space).

## Data

- Hourly rows used: 34,534 (2020-04-09 16:00:00+00:00 to 2025-11-14 11:00:00+00:00 UTC)
- Local days in span: 2,046; days with a valid mean (>= 18 h): 1,402
- train: issue days 2020-04-10 to 2023-06-29, 1,335 rows (all horizons)
- validation: issue days 2023-07-01 to 2024-06-29, 1,020 rows (all horizons)
- test: issue days 2024-07-01 to 2025-11-12, 1,438 rows (all horizons)

## Validation results (model choice)

Models are ranked on the validation split only. The ablation without weather is not a candidate.

| Model | MAE 1 day | MAE 2 days | MAE 3 days |
|---|---:|---:|---:|
| Persistence | 9.76 | 11.96 | 11.90 |
| Seasonal naive (7 d) | 12.16 | 12.22 | 12.22 |
| Climatology | 12.99 | 13.22 | 13.16 |
| Ridge regression (log) | 8.17 | 8.93 | 9.26 |
| Random forest | 8.53 | 8.81 | 9.20 |
| LightGBM | 9.02 | 9.60 | 9.77 |
| LightGBM, no weather | 9.97 | 10.38 | 10.29 |

Chosen: 1 day: Ridge regression (log); 2 day: Random forest; 3 day: Random forest.

## Test results, 1-day lead

| Model | n | MAE | RMSE | R² | Bias | Gain over persistence | Interval hit rate | Mean width |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Persistence | 482 | 8.49 | 14.65 | 0.59 | -0.02 | 0.0% | 86.9% | 33.1 |
| Seasonal naive (7 d) | 482 | 11.70 | 20.66 | 0.18 | -0.25 | -37.9% | 85.3% | 40.5 |
| Climatology | 482 | 9.87 | 16.67 | 0.47 | 4.06 | -16.3% | 86.9% | 45.3 |
| Ridge regression (log) | 482 | 7.74 | 12.21 | 0.72 | -0.38 | 8.8% | 84.9% | 26.2 |
| Random forest | 482 | 8.16 | 13.39 | 0.66 | 0.55 | 3.8% | 84.4% | 28.1 |
| LightGBM | 482 | 8.00 | 13.39 | 0.66 | -0.38 | 5.8% | 85.7% | 29.1 |
| LightGBM, no weather | 482 | 8.65 | 14.58 | 0.59 | -0.89 | -2.0% | 89.0% | 33.2 |

## Test results, 2-day lead

| Model | n | MAE | RMSE | R² | Bias | Gain over persistence | Interval hit rate | Mean width |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Persistence | 479 | 11.05 | 18.65 | 0.34 | -0.08 | 0.0% | 85.2% | 41.2 |
| Seasonal naive (7 d) | 479 | 11.80 | 20.74 | 0.18 | -0.21 | -6.8% | 84.8% | 40.8 |
| Climatology | 479 | 9.90 | 16.72 | 0.47 | 4.07 | 10.4% | 86.8% | 45.8 |
| Ridge regression (log) | 479 | 8.70 | 14.29 | 0.61 | -0.56 | 21.2% | 86.8% | 29.9 |
| Random forest | 479 | 8.51 | 14.26 | 0.61 | 0.55 | 23.0% | 84.8% | 29.7 |
| LightGBM | 479 | 8.67 | 14.36 | 0.61 | -0.42 | 21.5% | 85.2% | 30.2 |
| LightGBM, no weather | 479 | 9.36 | 15.88 | 0.52 | -0.78 | 15.3% | 86.8% | 35.1 |

## Test results, 3-day lead

| Model | n | MAE | RMSE | R² | Bias | Gain over persistence | Interval hit rate | Mean width |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Persistence | 477 | 11.14 | 18.83 | 0.33 | -0.15 | 0.0% | 86.0% | 42.8 |
| Seasonal naive (7 d) | 477 | 11.80 | 20.77 | 0.18 | -0.25 | -5.9% | 85.1% | 40.7 |
| Climatology | 477 | 9.91 | 16.74 | 0.47 | 4.06 | 11.1% | 87.0% | 46.3 |
| Ridge regression (log) | 477 | 9.35 | 15.32 | 0.55 | -0.78 | 16.0% | 87.2% | 31.9 |
| Random forest | 477 | 8.93 | 15.49 | 0.55 | 0.38 | 19.9% | 84.1% | 29.6 |
| LightGBM | 477 | 9.06 | 15.14 | 0.57 | -0.50 | 18.7% | 86.2% | 32.4 |
| LightGBM, no weather | 477 | 9.47 | 16.41 | 0.49 | -0.82 | 15.0% | 87.4% | 35.3 |

## By season (test, 1-day lead, MAE / hit rate)

| Model | DJF | MAM | JJA | SON |
|---|---|---|---|---|
| Persistence | 24.28 / 71% (n=90) | 5.67 / 88% (n=92) | 2.53 / 96% (n=153) | 6.79 / 86% (n=147) |
| Seasonal naive (7 d) | 34.18 / 64% (n=90) | 8.73 / 92% (n=92) | 3.60 / 95% (n=153) | 8.22 / 84% (n=147) |
| Climatology | 28.03 / 71% (n=90) | 5.70 / 95% (n=92) | 2.61 / 97% (n=153) | 8.91 / 81% (n=147) |
| Ridge regression (log) | 20.56 / 73% (n=90) | 5.81 / 88% (n=92) | 3.14 / 90% (n=153) | 5.89 / 85% (n=147) |
| Random forest | 23.53 / 66% (n=90) | 5.48 / 90% (n=92) | 2.34 / 95% (n=153) | 6.48 / 81% (n=147) |
| LightGBM | 23.13 / 68% (n=90) | 5.26 / 92% (n=92) | 2.42 / 95% (n=153) | 6.25 / 82% (n=147) |
| LightGBM, no weather | 24.93 / 73% (n=90) | 4.95 / 97% (n=92) | 2.43 / 97% (n=153) | 7.49 / 86% (n=147) |

## Missing input history (test, 1-day lead)

| Model | 7 prior days complete | 1+ prior days missing |
|---|---|---|
| Persistence | MAE 8.52 (n=470) | MAE 7.40 (n=12) |
| Seasonal naive (7 d) | MAE 11.82 (n=470) | MAE 7.06 (n=12) |
| Climatology | MAE 9.93 (n=470) | MAE 7.49 (n=12) |
| Ridge regression (log) | MAE 7.82 (n=470) | MAE 4.61 (n=12) |
| Random forest | MAE 8.22 (n=470) | MAE 5.71 (n=12) |
| LightGBM | MAE 8.08 (n=470) | MAE 4.85 (n=12) |
| LightGBM, no weather | MAE 8.71 (n=470) | MAE 6.57 (n=12) |

## LightGBM gain importance (top 15, share of total gain)

| Feature | Share |
|---|---:|
| `t_doy_cos` | 56.4% |
| `w_t_mean` | 8.0% |
| `w_t_min_lag1` | 5.8% |
| `w_t_min` | 4.9% |
| `y_same_dow` | 4.3% |
| `t_doy_sin` | 2.2% |
| `t_dow` | 2.1% |
| `roll7` | 1.8% |
| `evening0` | 1.3% |
| `roll14` | 1.1% |
| `w_t_mean_lag1` | 1.0% |
| `y_lag3` | 0.9% |
| `w_p_change` | 0.8% |
| `w_p_mean` | 0.8% |
| `y_lag2` | 0.7% |
