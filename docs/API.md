# API

Base path `/api/v1`. GET only, no authentication. JSON everywhere except the station CSV download. Times are ISO 8601; fields ending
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

`status` is `live` (newest reading under 2 hours old), `delayed` (2 to 6 hours) or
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
concentration`), `aqi_scale`, `is_current` (true when `freshness.status` is `live`), `last_24h`,
`last_48h` (hourly points of the 48 hours up to the newest reading); low-cost `network` counts;
WHO 2021 `guidelines` for reference lines.

### `GET /stations/{id}/readings.csv?start=&end=&parameter=pm25`

Hourly readings as a CSV download (`Content-Disposition: attachment`). `start` and `end` are ISO
dates or datetimes (UTC when no offset is given); the range must be positive and at most 400
days, else 422. Unknown station: 404. Rate limited like every other endpoint.

The first six lines start with `#` and name the station and provider, the source with its URL
and attribution, the licence, the units, the time zones, and the range. Then one header row and
one row per reading: `measured_at_utc, parameter, value, unit, raw_value, raw_unit,
raw_timestamp, quality_flag, quality_reasons, ingested_from`. Suspect and invalid readings are
included with their flag. Any cell that starts with `=`, `+`, `-`, `@`, tab or carriage return
gets a leading `'`, so a spreadsheet shows it as text instead of running it; a negative value
such as `-999` arrives as `'-999`.

The web app relays this one path, so the station page's download form works from the browser.

### `GET /history/daily`

Every local day of the reference record: `{day, mean, valid_hours}`. `mean` is null when the day
has fewer than 18 valid hours (`min_valid_hours`). Cached for 10 minutes.

### `GET /history/hour-by-month`

288 cells, one per calendar month and local hour, across all years: `{month, hour, valid_hours,
median}`. `median` is null when a cell has fewer than 20 valid hours (`min_valid_hours`). Cached
for 10 minutes.

### `GET /forecast/latest`

The newest operational forecast for the reference monitor.

- `status: "unavailable"` with a `reason` when the newest valid reference reading is 36 hours
  old or more (`max_input_age_hours`), or there is none. This is the answer for the data held
  now: the newest reading is from 14 November 2025. `forecasts` is empty.
- `status: "not_issued"` when the data is current but no operational forecast is stored yet.
- `status: "issued"`, `kind: "operational"`, with `forecasts` of `{issued_for, target_day,
  horizon_days, forecast, lower, upper, interval_level, model, model_version_id,
  model_fingerprint}`, one per lead.

`qalaair issue-forecast` writes these rows; see [OPERATIONS.md](OPERATIONS.md).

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

### `GET /meta`

The site's fixed rules in one place: freshness bands (`live_below` 2 h, `delayed_below` 6 h), the
36-hour limit on forecast input, the reference station, the time zone (`Asia/Almaty`, UTC+5), the
WHO 2021 guidelines, the EPA PM2.5 breakpoints, the 18 valid hours a daily mean needs, and each
data flag's threshold. The methodology page prints these values; nothing is copied by hand.

### `GET /latest`

Newest valid PM2.5 and PM10 per station, each with its freshness object, class and source.

### `GET /recent?parameter=pm25&hours=72`

Hourly values at the reference monitor and the hourly median of low-cost sensors, over the last
`hours` (24 to 168) of record. `low_cost_stations` gives how many sensors fed each median. When
the reference monitor does not report the parameter, `reference` is empty and `note` says so.

### `GET /network/timeline?parameter=pm25&hours=72`

One value per station per hour, for the map's timeline. `hours` is 6 to 168.

### `GET /history/monthly` and `GET /history/weekday-hour`

Daily-mean distribution per month and per year-month, and the median per weekday and local hour,
each with `valid_hours` so a reader can tell a thin cell from a full one.

### `GET /analysis/pollution`

Days above the WHO 24-hour guideline by year, month and season, and PM2.5 against PM10 pairs from
stations that report both. `reference_reports_pm10` is false for station 8876.

### `GET /analysis/wind?season=all`

Wind rose by PM2.5 class and daily weather against PM2.5, from GHCNh station 36870. `season` is
`all`, `heating` or `non_heating`. `upper_air` is a sentence saying there are no upper-air
soundings, so the API makes no claim about inversions.

### `GET /flags?rule=&station_id=&limit=100`

Hours flagged by the four data rules (`spike`, `flatline`, `impossible`, `divergence`), newest
first, with `thresholds`, a `summary` per rule and station class, and daily counts for the last
90 days. `limit` is 1 to 500. Flags never change a reading.

### `GET /quality/coverage`, `GET /quality/missingness?days=30`, `GET /quality/rejected`

Monthly coverage per station class; valid hours per station per local day over the last `days` (7
to 90) of record; readings refused on ingest, by reason and month.

### `GET /forecast/model`

What the forecast is and where it came from: target (daily mean PM2.5), horizons (1, 2 and 3 days,
labelled 24, 48 and 72 h), interval level, the model chosen per lead on validation, the train
date, `data_ends_utc`, the train, validation and test splits, and `test_period` with its first
and last issue day and `last_target_day`, the last day scored.

## Example

```bash
curl -s "http://127.0.0.1:8000/api/v1/forecast/backtest?model=random_forest&horizon=2"
```

## Attribution

Data served by this API stays under its providers' terms. Credit lines are in `/sources`.
