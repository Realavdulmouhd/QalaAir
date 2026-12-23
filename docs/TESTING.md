# Testing

Every result below comes from runs on 2026-12-18.

## Summary

| Suite | Tool | Result |
|---|---|---|
| Backend unit, integration, ingestion, database, API, CLI, models | pytest | **84 passed**, 2 network tests deselected |
| Backend coverage | pytest-cov | **91%** of 1,405 statements |
| Parser properties | hypothesis | Included in the 84 |
| Live-archive checks | pytest `-m network` | **2 passed** |
| Backend lint, security rules and format | `ruff check .` (with Bandit `S` rules), `ruff format --check .` | Clean |
| Python dependencies | pip-audit | No known vulnerabilities |
| Frontend lint | ESLint | Clean |
| Frontend types | `tsc --noEmit` | Clean |
| Frontend build | `next build` | Succeeds |
| Frontend dependencies | `npm audit --omit=dev` | 0 vulnerabilities |
| Browser and accessibility | Playwright with axe (WCAG 2.2 AA), 1360 px desktop and 390 px phone | **48 passed**, 4 skipped |
| API latency | `scripts/perf.py` | See [reports/api_latency.md](reports/api_latency.md) |
| Docker images | build and run | **Not run.** `docker compose config` validates |

The four skipped browser tests are device-specific by design: hover tooltip, tagline width and
notice width run on desktop only, and the sideways-scroll check runs on the phone only.

## What the backend tests check

| File | Covers |
|---|---|
| `test_parsing.py` | OpenAQ CSV parsing, unit conversion (ppm, ppb, µg/m³), naive timestamps dropped and counted, UTC conversion across the 2024 UTC+6 to UTC+5 change, `nan`, `inf` and `-inf` stored as `unparseable_value` with a null value; GHCNh quality codes 2, 3, 6 and 7 nulled with the raw value kept, sentinel 999, plausible ranges; archive files over the decompressed-size cap refused |
| `test_parser_properties.py` | Property tests: every parsed archive row is finite or rejected and always in UTC; every weather value is plausible or null |
| `test_quality_aqi.py` | Per-reading flags; EPA AQI breakpoints at every edge, including 35.4/35.5 float truncation; NowCast needing 2 of 3 recent hours |
| `test_ingest_db.py` | Ingestion into PostGIS with S3 mocked: idempotent re-run, in-file duplicates, revisions (including a changed raw unit) tracked to the new run, geometry stored, out-of-area locations refused, a listed file that answers 403 or 404 counted as failed and the run marked `partial`, the fault-day rule cut at UTC days with the database session in both UTC and Asia/Almaty, a weather re-ingest rewriting rows when a cleaning rule changes |
| `test_forecast.py` | No leakage (every feature known at issue time), horizon as a feature, splits never cross boundaries, finite-sample conformal quantile, reproducible models, model choice from validation scores only |
| `test_anomaly.py` | MAD z excludes the current hour, stuck-run detection, spike classification by neighbour evidence |
| `test_pipeline_db.py` | End to end on synthetic data in the test database: backtest stored with valid intervals, reproducible to 1e-9, re-run replaces rather than duplicates, local calendar days in the API; model anomalies from the latest LightGBM version only; the report lists validation scores and the chosen model; weather associations |
| `test_api.py` | Security headers, `no-store` on health and error replies, 429 replies keeping their headers, GeoJSON, freshness from the newest non-invalid reading, non-finite values never reaching JSON, NowCast and scale label, series range checks (422/404), stale input refused for forecasts, injection strings rejected, rate limit and its exempt network |
| `test_cli.py` | Exit code 0 for `ok`, 1 for `failed`, 2 for `partial` |
| `test_network.py` | A real archive file for location 8876 has the expected columns, and the GHCNh file for station 36870 has the expected station (opt-in, `-m network`) |

Synthetic data lives only in the test database, which each test truncates. `conftest.py` skips
database tests when PostgreSQL is missing on a developer machine and fails them when `CI` is set.

## What the browser tests check

The browser tests run against a seeded database built by `backend/scripts/seed_e2e.py`. The
script refuses any database whose name does not end in `_test` or `_e2e`. It creates one
reference station with gaps that leave an isolated day and a two-day run, a last value of 0, 34
low-cost test sensors and the city weather station, then runs the forecast and detection steps.

| File | Covers |
|---|---|
| `pages.spec.ts` | Each page returns 200, has one `h1` and passes axe; stale data labelled with its date and no forecast issued; every station row links to a station page with a series; the model switch changes the forecast chart; an unknown station returns the 404 page; the chart tooltip on hover |
| `map.spec.ts` | Clicking the reference marker opens a popup with name, last value (0.0), status and a station link, inside the map frame, with no page errors |
| `charts.spec.ts` | An isolated day drawn as a dot, a one-day interval drawn with a width, the unit label above the plot, measured and forecast series told apart by dash and marker |
| `layout.spec.ts` | Heading and notice date from the data, notice box fitted to its text, AQI category and text on one baseline, tagline on one line, IBM Plex Sans served by the app with no Google Fonts request, AQI section labelled by its heading, no sideways scroll on a phone |

CI runs the same suite in the `e2e` job against a fresh PostGIS service.

## Tests checked against the previous code

Every test added in this change was run against the code before it, and each one failed there.

- Backend: 26 new tests failed, none passed; `test_forecast.py` failed to import
  (`choose_on_validation` did not exist).
- Browser: 25 new test runs failed, none passed; 3 were skipped by device as above.

## Problems the tests and screenshots caught

- Failing low-cost units reporting 1,500 to 3,000 µg/m³ for months; led to the fault-day rule.
- Backtest days returned one day early (local midnight read as a UTC date).
- Float truncation putting 35.4 µg/m³ in the wrong AQI category.
- An all-null weather column arriving as `object` dtype and crashing LightGBM.
- The map popup failing on every click because it parsed a value MapLibre had already parsed.
- A last reading of 0 shown as missing.
- The month strip on the station page and the forecast tables pushing the page sideways on a
  phone, and the map popup running off the edge of a phone-width map.
- Station and quality listings taking 500 to 670 ms; fixed with a materialized view.
- Table links below the WCAG 2.5.8 24 px target size.

## Gaps

- No load test beyond the single-client latency run.
- Docker images not built or scanned.
- Known third-party warnings during tests: Starlette's `TestClient` notice about `httpx`, and
  scikit-learn noting that snow depth is empty in the synthetic data.

## Running

See [DEVELOPMENT.md](DEVELOPMENT.md#lint-and-test).
