# API

Base path `/api/v1`. JSON only, GET only, no authentication. Times are ISO 8601; fields ending
in `_utc` are UTC, and series points carry local wall-clock time in the stated `timezone`.
The OpenAPI schema is at `/api/openapi.json`. Swagger UI is switched off because it loads
scripts from a CDN, which the API's CSP forbids; load the schema into any OpenAPI viewer.

Errors: `404` for unknown resources, `422` for invalid parameters (FastAPI's validation body),
`429` with `Retry-After` when the rate limit is hit.

## Freshness object

Many responses include:

```json
{"status": "stale", "last_observation_utc": "2025-11-14T11:00:00+00:00", "age_hours": 9555.0}
```

`status` is `live` (newest reading 3 hours old or less), `delayed` (48 hours or less) or
`stale`. With no data, `status` is `no_data` and the other fields are null. "Newest reading"
means the newest one that is not flagged invalid, so a broken sensor that keeps sending
impossible values does not look live.

Data replies carry `Cache-Control: public, max-age=60`. Health checks and every error reply,
404, 422 and 429 included, carry `Cache-Control: no-store`. The security headers are on every
reply.

## Endpoints

### `GET /health`

Database reachability and the latest run per source. Exempt from rate limiting.

### `GET /sources`

The source register: `id, name, provider, url, license, attribution, notes, freshness`.

### `GET /stations?sensor_class=`

GeoJSON `FeatureCollection` of stations that have produced data. `sensor_class` filters to
`reference`, `low_cost` or `weather`. Properties: `id, source, source_station_id, name, provider,
sensor_class, provider_verified, elevation_m, observations, first_observation_utc, last_value`
(PM2.5 in µg/m³ at the newest non-invalid reading; 0 is a value, null means none),
`last_reading_utc` (newest reading of any flag), `freshness`.

### `GET /stations/{id}/series`

| Parameter | Default | Rule |
|---|---|---|
| `resolution` | `hour` | `hour` or `day` |
| `parameter` | `pm25` | `pm25, pm10, no2, o3, so2, co` |
| `end` | newest reading | ISO datetime |
| `start` | 14 days (hour) or 365 days (day) before `end` | At most 62 days for `hour`, 1,098 for `day` |

Returns `unit`, `timezone`, `start_utc`, `end_utc`, `note`, and `points` of
`{t, value, n_valid, n_suspect, n_invalid}`. Periods with no readings are absent from `points`.
`value` is null when every reading in the period was invalid.

### `GET /stations/{id}/completeness`

Per local month: `{month, hours_with_data, completeness}` for PM2.5.

### `GET /overview`

Reference monitor summary: `freshness`, `nowcast_pm25`, `aqi` (`index, category, label,
concentration`), `aqi_scale`, `is_current`, `last_24h`; low-cost `network` counts; WHO 2021
`guidelines` for reference lines.

### `GET /forecast/latest`

Operational forecast. Returns `status: "unavailable"` and a `reason` when the reference data is
more than 30 hours old, which it is for the data held now (newest reading November 2025).

### `GET /forecast/evaluation`

The full backtest report as JSON (the source of `docs/reports/forecast_evaluation.md`),
including each model's validation scores and `chosen_on_validation`, the model chosen for each
lead.
404 before the first `qalaair forecast` run.

### `GET /forecast/backtest?model=lightgbm&horizon=1`

`model` is one of `persistence, seasonal_naive_7d, climatology, log_ridge, random_forest,
lightgbm, lightgbm_no_weather`; `horizon` 1 to 3. Returns test-period points
`{issued_for, target_day, forecast, lower, upper, observed}`; days are local calendar dates.

### `GET /analysis/weather`

Spearman associations between daily PM2.5 and same-day weather, by season, with 90% block
bootstrap intervals, plus `method` and `caveat` text. Cached for one hour.

### `GET /anomalies?kind=&method=&limit=100`

`kind` is `environmental, measurement, model, data_quality`; `method` matches
`^[a-z0-9_]{1,32}$`; `limit` 1 to 500. Returns `summary` (counts by kind and method) and the
newest `items`.

### `GET /quality`

Per-station reading counts by flag, hourly completeness and freshness, plus recent ingestion
runs.

## Example

```bash
curl -s "http://127.0.0.1:8000/api/v1/forecast/backtest?model=random_forest&horizon=2"
```

## Attribution

Data served by this API stays under its providers' terms. Credit lines are in `/sources`.
