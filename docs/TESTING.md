# Testing

Every result below comes from runs on 2026-12-27.

## Summary

| Suite | Tool | Result |
|---|---|---|
| Backend unit, integration, ingestion, database, API, CLI, models, flags | pytest | **149 passed**, 2 network tests deselected |
| Backend coverage | pytest-cov | **92%** of 2,034 statements |
| Parser properties | hypothesis | Included in the 149 |
| Backend lint, security rules and format | `ruff check .` (with Bandit `S` rules), `ruff format --check .` | Clean |
| Migrations | `alembic upgrade head`, `downgrade base`, `upgrade head` | Clean |
| Python dependencies | pip-audit | No known issues; one LightGBM issue ignored by ID, see [SECURITY.md](SECURITY.md) |
| Frontend lint | ESLint | Clean |
| Frontend types | `tsc --noEmit`, tests included | Clean |
| Frontend build | `next build` | Succeeds |
| Frontend dependencies | `npm audit` | 0 vulnerabilities |
| Palette | `npm run check:palette`, light and dark | Passes; closest series pair 11.5 (light, tritanopia) |
| Glyphs | `frontend/scripts/check-glyphs.py` | Every character of the three languages present in all three font files |
| Browser and accessibility | Playwright with axe (WCAG 2.2 AA), 1360 px desktop and 390 px phone projects, plus axe in dark at 390, 768 and 1440 px | **122 tests per project; 211 runs passed**, 33 skipped by device, 0 failed |
| Lighthouse, mobile | Lighthouse 13.9 | See below |
| API latency | `scripts/perf.py` | See [reports/api_latency.md](reports/api_latency.md) |
| Docker images | build and run | **Not run.** `docker compose config` validates |

Skipped runs are device-specific by design: hover tooltips, the folding sidebar and the wide
axe matrix run on desktop; phone chart text, the sideways-scroll check and the lazy chart load
run on the phone.

The photo test needs the two WebP files in `frontend/public/photos/`, made by
`frontend/scripts/make-photo.py`. Without them it fails.

### Lighthouse, mobile, against the production build

| Page | Performance | Accessibility | LCP | CLS | Script, gzip, without the map |
|---|---:|---:|---:|---:|---:|
| `/` | 88 | 100 | 1.7 s | 0 | 190 KB |
| `/dashboard/overview` | 100 | 100 | 1.1 s | 0 | 192 KB |
| `/forecast` | 100 | 100 | 0.9 s | 0 | 194 KB |
| `/history` | 90 | 100 | 0.9 s | 0 | 395 KB |
| `/dashboard/live` | 95 | 100 | 1.1 s | 0 | 393 KB |

ECharts loads when a chart comes within 300 px of the screen. Pages with a chart in the first
screen therefore fetch its 193 KB chunk during the first load, which puts them over the 250 KB
budget. ECharts' core alone, with one chart type and the SVG renderer, is 190 KB gzip.

## What the backend tests check

| File | Covers |
|---|---|
| `test_parsing.py` | OpenAQ CSV parsing, unit conversion (ppm, ppb, µg/m³), a value that overflows when scaled refused, naive or garbage timestamps refused and counted, UTC conversion across the 2024 UTC+6 to UTC+5 change; GHCNh quality codes, sentinel 999, plausible ranges; archive files over the decompressed-size cap refused |
| `test_parser_properties.py` | Property tests: every parsed archive row is finite or rejected and always in UTC; every weather value is plausible or null |
| `test_quality_aqi.py` | Per-reading flags; EPA AQI breakpoints at every edge, including 35.4/35.5 float truncation; NowCast needing 2 of 3 recent hours |
| `test_ingest_db.py` | Ingestion into PostGIS with S3 mocked: idempotent re-run, in-file duplicates, revisions (including a changed raw unit), geometry stored, out-of-area locations refused, `nan`, `NaN`, `inf`, `-inf` and `Infinity` stored invalid with no value, a listed file that answers 403 or 404 failing the run, the fault-day rule cut at UTC days with the session in UTC and in Asia/Almaty, a weather re-ingest rewriting rows when a cleaning rule changes |
| `test_live_ingest.py` | The OpenAQ API v3 client with the API mocked: a response missing fields refused, live rows stored like archive rows with one station and one row per hour, a 429 waited out for the time the API gives, a location still limited after every attempt making the run partial, a run without a key failing with the setting's name, the key never in logs, errors or URLs |
| `test_operational.py` | One stored forecast per lead from current data, none from data 36 hours old, the API showing the operational forecast only while its inputs are current |
| `test_downloads_history.py` | The CSV download: source, licence and units first, cells starting with `=`, `+`, `-`, `@`, tab or carriage return defused, long or empty ranges refused, the rate limit; daily history keeping short days without a mean; hour-by-month cells blank under 20 hours |
| `test_forecast.py` | No leakage, horizon as a feature, splits never cross boundaries, finite-sample conformal quantile, reproducible models, model choice from validation scores only |
| `test_anomaly.py` | MAD z excludes the current hour, stuck-run detection, spike classification by neighbour evidence |
| `test_pipeline_db.py` | End to end on synthetic data: backtest stored with valid intervals, reproducible to 1e-9, re-run replaces rather than duplicates, local calendar days in the API, model anomalies from the latest LightGBM version only, the report, weather associations |
| `test_api.py` | Security headers, `no-store` on health and error replies, 429 replies keeping their headers, GeoJSON, freshness from the newest non-invalid reading, every API time in UTC when the connection uses another time zone, non-finite values never reaching JSON, NowCast and scale label, series range checks, injection strings rejected, rate limit and its exempt network |
| `test_cli.py` | Exit code 0 for `ok`, 1 for `failed`, 2 for `partial`, for the archive and live commands |
| `test_flags.py` | The four flag rules at their thresholds: a spike needs 4 of the 7 previous same hours and never depends on later hours, six equal hours make a flatline and a gap breaks it, negative and PM2.5-above-PM10 values are impossible, divergence needs three stations; no flag function changes its input |
| `test_dashboard_api.py` | The published thresholds and freshness bands, which stations report PM10, the reference kept apart from the low-cost median, empty windows said in words, missing timeline hours left empty, thin cells blanked, the no-upper-air statement, flags stored without touching readings, missingness, rejected readings and coverage counts, PM10 stored as its own sensor |
| `test_network.py` | A real archive file for location 8876 and the GHCNh file for station 36870 have the expected columns (opt-in, `-m network`) |

Synthetic data lives only in the test database, which each test truncates. `conftest.py` skips
database tests when PostgreSQL is missing on a developer machine and fails them when `CI` is set.

## What the browser tests check

The browser tests run against a seeded database built by `backend/scripts/seed_e2e.py`. The
script refuses any database whose name does not end in `_test` or `_e2e`. It creates one
reference station with gaps, a last value of 0, 34 low-cost test sensors and the city weather
station, then runs the forecast and detection steps.

| File | Covers |
|---|---|
| `pages.spec.ts` | 26 paths in three languages return 200, have one `h1` and pass axe; the hero snapshot from the data; old data labelled and no forecast issued; station rows lead to station pages; the lead tabs and the chosen model; 404 pages; the chart tooltip; the About text unchanged; the exact headline in each language; the footer |
| `dashboard.spec.ts` | Ten sections with their own addresses; full logo on the homepage, mark in the dashboard; the folding sidebar; pollutant, period and standard links; WHO or EPA reference lines; the custom period form; the weather section's upper-air statement; flag rules from the backend |
| `states.spec.ts` | The five widget states: loading in the streamed HTML, ready, partial in words, stale with its last reading time, and error with the API down; low-cost sensors never in the headline |
| `theme.spec.ts` | Light by default, dark stored and applied before first paint, charts and map following the theme, reduced motion, motion within 150 to 250 ms |
| `a11y.spec.ts` | axe on 23 pages in dark at 390, 768 and 1440 px and in light at 768 px; the skip link |
| `layout.spec.ts` | Every menu item on screen at 390 px; the active underline; chart text at least 12 px on a phone; no clipped cell; no sideways scroll; the dashboard row on a phone; notice style; fonts from this site with Kazakh letters in Plex; tabular figures; shadows only on map panels; the AQI chip baseline; the AQI section label |
| `charts.spec.ts` | An isolated day drawn as a marker, each interval day with a width, the unit above the plot, a legend, dash and marker for forecast, the table switch by keyboard, a table switch on every chart, ECharts loaded only near the screen |
| `map.spec.ts` | The reference popup with its last value (0.0); low-cost square markers and PM10 only where reported; Tab and Enter; the timeline by keyboard; the legend |
| `history.spec.ts` | Smog stripes with hatched gaps, a legend and the credit line; the hour-by-month grid by hover and in its table; the photo credit and links |
| `downloads.spec.ts` | The station CSV with its source lines first; a range over 400 days refused; Download data for a dashboard view; every section downloads; no cell starts with a formula character |
| `i18n.spec.ts` | English at the root, Russian and Kazakh under prefixes, `/en` redirects, the same values in every language with locale dates and separators, UTC+5 once per page |
| `security.spec.ts` | A per-request nonce CSP with no `unsafe-inline` or `unsafe-eval` in production, locked-down health headers, HSTS from the production server only, `security.txt` per RFC 9116, the relay, no outside scripts or styles and no inline styles |

CI runs the same suite in the `e2e` job against a fresh PostGIS service.

## Tests changed or replaced in this release

Each changed test checks the same behaviour on the new pages.

| Test on main | Now |
|---|---|
| An isolated measured day is drawn as a dot | An isolated measured day is drawn as a marker and listed in the table |
| A one-day forecast interval has a visible width | Each forecast day's 80% interval has a visible width |
| Overview heading and the notice date come from the data | The hero snapshot takes its time and value from the data |
| The notice box ends where its text ends | A notice is a 4 px rule with no tinted box wider than its text |
| The header tagline fits on one line | Every menu item is on screen at 390 px in every language, none hidden |
| IBM Plex Sans is served by the app, with no request to Google Fonts | Fonts come from this site only, and Kazakh and Russian letters render in IBM Plex Sans |
| The sources page AQI section is labelled by its heading | The methodology page's AQI section is labelled by its heading |
| Stale data is labelled with its date, and no forecast is issued from it | Old data is labelled, and no forecast is issued from it |
| Every station row links to a station page with a series | A station row on the map page leads to a station page with a series |
| Forecast model switch changes the highlighted row | The lead tabs switch the chart; the chosen model keeps its mark and rule |
| Unknown station gives 404 page, not a crash | Unknown station and unknown page give the 404 page |
| Chart tooltip appears on hover (desktop) | Chart tooltip gives value, unit, day and source on hover (desktop) |

## Problems the tests and screenshots caught

- Failing low-cost units reporting 1,500 to 3,000 µg/m³ for months; led to the fault-day rule.
- Backtest days returned one day early (local midnight read as a UTC date).
- Float truncation putting 35.4 µg/m³ in the wrong AQI category.
- A database connection left in Asia/Almaty time making API times come out as +05:00.
- A raw value near the float limit stored as infinity after unit conversion, found by the
  property tests.
- A last reading of 0 shown as missing.
- Table cells and the month strip pushing the page sideways on a phone.
- Chart labels drawn at 4 px before the chart had measured its width.
- The map scale bar overlapping the basemap note on a phone.
- The table view of a chart left empty, because ECharts cleared the element React reused for it.
- Map markers briefly without a name, and a marker name that did not contain its visible number.
- The AQI chip text sitting 2.8 px off the baseline of the text after it.
- A Download data request for 1,000 flags that the API caps at 500.
- Station and quality listings taking 500 to 670 ms; fixed with a materialized view.

## Gaps

- No load test beyond the single-client latency run.
- Docker images not built or scanned.
- No browser test of a page with an issued operational forecast; the seeded data is old.
- Known third-party warnings during tests: Starlette's `TestClient` notice about `httpx`, and
  scikit-learn noting that snow depth is empty in the synthetic data.

## Running

See [DEVELOPMENT.md](DEVELOPMENT.md#lint-and-test).
