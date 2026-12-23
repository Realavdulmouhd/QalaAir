# Data dictionary

PostgreSQL 16 with PostGIS 3.4. Schema in `backend/src/qalaair/models.py`, migrations in
`backend/migrations/versions/`. All `timestamptz` values are UTC.

## data_source

| Column | Type | Meaning |
|---|---|---|
| id | varchar(64) PK | Short id, e.g. `openaq-archive`, `noaa-ghcnh` |
| name, provider, url | text | Who publishes the data and where |
| license, attribution | text | Terms and the credit line shown in the app |
| notes | text | Known quirks |

## ingestion_run

One row per CLI ingestion. Counters reconcile with the files read.

| Column | Meaning |
|---|---|
| status | `running`, `succeeded`, `partial` (some files failed), `failed` |
| params | JSON: date range, locations or years |
| files_seen / files_failed | Files listed and files that failed after retries |
| rows_read | Rows parsed from files |
| rows_inserted / rows_duplicate / rows_revised | New rows, identical repeats, rows whose raw value changed |
| rows_rejected | Rows dropped and not stored: a timestamp missing or without a UTC offset, or coordinates outside the study area |
| error | Exception text when status is `failed` |

## station

| Column | Meaning |
|---|---|
| source_id, source_station_id | Origin and the provider's id (OpenAQ location id, GHCNh code) |
| name, provider | As reported; provider is a claim unless `meta.provider_verified` is true |
| sensor_class | `reference`, `low_cost` or `weather` |
| lat, lon, geom | WGS 84; `geom` is `POINT(4326)` with a GiST index |
| elevation_m | When the source gives it |
| meta | JSON: candidate note, verification state |

## sensor

Unique on `(station_id, source_sensor_id)`. `parameter` is one of `pm25, pm10, no2, o3,
so2, co`; `unit` is the canonical unit: µg/m³ for PM, ppb for NO₂, O₃ and SO₂, ppm for CO.

## measurement

Unique on `(sensor_id, measured_at)`.

| Column | Meaning |
|---|---|
| measured_at | Reading time as the source states it, converted to UTC. Hourly for the reference monitor, about every 17 minutes for low-cost units |
| value | Normalised value in `unit`; null when it could not be parsed |
| raw_value, raw_unit, raw_timestamp | Exactly as in the source file |
| quality_flag | `valid`, `suspect` or `invalid` |
| quality_reasons | Array: `missing_value`, `sentinel_value`, `negative`, `negative_noise`, `above_physical_max`, `fault_day`, `unparseable_value` (also NaN and infinities), `unknown_unit`, `unit_unconvertible`. Rows with a bad timestamp are never stored; see `ingestion_run.rows_rejected` |
| ingestion_run_id | Run that last wrote the row |

## weather_observation

Unique on `(station_id, observed_at)`. Columns: `temperature_c`, `dew_point_c`,
`relative_humidity`, `wind_speed_ms`, `wind_direction_deg`, `pressure_hpa` (station pressure),
`precipitation_mm`, `snow_depth_mm`. Null means not reported or failed a quality code. `raw`
keeps source fields and codes.

## model_version

`name` (e.g. `lightgbm`), `target` (`pm25_daily_mean`), `fingerprint` (hash of name, parameters
and training data), `params`, `train_start`, `train_end`.

## forecast

| Column | Meaning |
|---|---|
| kind | `backtest` (scored on held-out data) or `operational` |
| issued_for | Local day the forecast was made on |
| target_day | Local day being forecast |
| horizon | 1, 2 or 3 days |
| value, lower, upper | Point forecast and interval, µg/m³; check `lower <= value <= upper` |
| interval_level | 0.8 |
| observed | Measured daily mean, filled for backtests |

## evaluation

Metrics per model version, `split` (`validation`, `test`), `horizon` and `segment` (`all`,
`season_DJF` and so on, `lags_complete`, `lags_incomplete`). `metrics` JSON holds `n, mae, rmse,
bias, r2, obs_mean, skill_vs_persistence, coverage, mean_width`.

## anomaly

Unique on `(sensor_id, measured_at, method)`.

| Column | Meaning |
|---|---|
| kind | `environmental`, `measurement`, `model`, `data_quality` |
| method | `robust_z_spike`, `stuck_value`, `gap`, `ratio_drift`, `isolation_forest`, `interval_miss_h1` |
| score | Method-specific size: MAD z for spikes, run length in hours for stuck values and gaps, ratio for drift, outlier score for the isolation forest, and for interval misses the distance outside the interval divided by the interval width |
| detail | JSON with the evidence, e.g. neighbour median, gap length |

## sensor_stats (materialized view)

Per sensor: `n, n_valid, n_suspect, n_invalid, hours_with_data, first_at, last_at`. Refreshed at
the end of each OpenAQ ingestion.
