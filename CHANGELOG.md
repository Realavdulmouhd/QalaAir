# Changelog

## 0.1.0 (unreleased)

First working version on historical archives.

### Added

- PostgreSQL/PostGIS schema with provenance: raw value, unit and timestamp next to the
  normalised value; ingestion runs with reconciling counters.
- OpenAQ archive ingestion for 1 reference monitor and 36 low-cost sensors in Almaty, with
  retries, duplicate detection and revision tracking. NOAA GHCNh weather from the Almaty city
  weather station (WMO 36870).
- Per-reading quality rules and the fault-day rule for failing low-cost units.
- Daily-mean PM2.5 backtests at 1 to 3 days for seven models, with 80% conformal intervals and
  a weather ablation. Each lead's model is chosen on the validation year. Report in
  `docs/reports/forecast_evaluation.md`.
- Anomaly detection in four kinds: environmental, measurement, model, data quality.
- Weather association analysis with block-bootstrap intervals.
- FastAPI service with rate limiting, security headers and freshness on every data response.
- Next.js app: overview, map, stations, forecast, weather, anomalies, quality, status, sources,
  with IBM Plex served by the app.
- Synthetic seed for browser tests, and a CI job that runs them with axe.
- Documentation set, CI workflow, Dockerfiles and compose file.

### Fixed before release

- Backtest days were reported one day early; now local calendar dates.
- NaN and infinite values are stored invalid with no value instead of reaching the API.
- A listed archive file that answers 403 or 404 now fails the file and marks the run partial.
- GHCNh values with QC codes 2 and 6 (suspect) are stored as null, like codes 3 and 7.
- A changed unit counts as a revision; weather rows are rewritten when a cleaning rule changes.
- Fault days are cut at UTC midnight whatever the database session's time zone.
- Freshness uses the newest reading that is not invalid.
- The CLI exits 1 on a failed run and 2 on a partial one.
- Model anomalies come from the latest LightGBM version only.
- The station map popup failed on every click; it now opens, and shows a last value of 0.
- On a phone, the map popup ran off the map and the station and forecast pages scrolled
  sideways.
- Swagger UI removed: it needed a CDN the API's CSP blocks.
- Container command no longer trusts forwarded client IPs from any source.

### Known limits

- No live data; newest reference reading is 2025-11-14 UTC.
- Docker images not yet built or scanned.
