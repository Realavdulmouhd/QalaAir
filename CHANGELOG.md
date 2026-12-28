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
- OpenAQ API v3 client and `qalaair ingest-live`: provider details from the API's own metadata,
  waits on rate limits, stores rows like the archive does, keeps the key out of logs and URLs.
  Exit codes 0, 1 and 2 for schedulers; a Windows Task Scheduler guide in `docs/OPERATIONS.md`.
- `qalaair issue-forecast`: operational forecasts, issued only from input under 36 hours old,
  stored with the model version and interval.
- FastAPI service with rate limiting, security headers and freshness on every data response.
  Per-station CSV download (up to 400 days, source and licence lines first, formula-safe cells),
  daily history and hour-by-month medians.
- Next.js app with five sections (Air now, History, Map, Forecast, Method) in English, Russian
  and Kazakh. System fonts, compact tables that stack on a phone, charts drawn at their real
  width, smog stripes, an hour-by-month grid, and a per-request nonce CSP.
- `scripts/check-palette.mjs` for contrast and colour-vision distance, run in CI.
- CodeQL for Python and TypeScript; `SECURITY.md` and `security.txt` for reports.
- Synthetic seed for browser tests, and a CI job that runs them with axe.
- Documentation set, CI workflows, Dockerfiles and compose file.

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
- The API's Docker command no longer trusts forwarded client IPs from any source.
- API times and the operational forecast check are reported in UTC even when a database
  connection uses another time zone.
- A raw value near the float limit that overflows when converted to the canonical unit is
  refused as `unparseable_value` instead of stored as infinity.

### Known limits

- No live reference data; the newest reference reading held is 2025-11-14 UTC.
- Russian and Kazakh strings not yet checked by native speakers.
- Docker images not yet built or scanned.
