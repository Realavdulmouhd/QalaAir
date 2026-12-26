# QalaAir

PM2.5 and PM10 for one city, Almaty, from one reference monitor (OpenAQ location 8876) and a
network of low-cost sensors, with backtests of daily-mean forecasts against what that monitor
measured.

QalaAir stores the monitor's hourly record from April 2020 to 14 November 2025, with
36 low-cost sensors and one weather station for context. It checks each reading, keeps the raw
value beside the normalised one, and shows the record, its gaps and its quality. Forecast models
are scored on a year and a half of data they never saw, against "tomorrow equals today". It is an
independent research project. It is not run, funded or endorsed by any government body, by
Kazhydromet, by OpenAQ, or by the U.S. Department of State.

## What works today

| Area | State |
|---|---|
| Ingestion | OpenAQ AWS archive (1 reference monitor, 36 low-cost sensors), the OpenAQ API v3 (`qalaair ingest-live`, needs a key) and NOAA GHCNh weather from the Almaty city weather station (WMO 36870). Idempotent, retried, revision-aware. |
| Storage | PostgreSQL 16 + PostGIS 3.4. Raw value, raw unit and raw timestamp kept beside the normalised value. |
| Quality | Per-reading rules plus a fault-day rule for failing low-cost units. Nothing is filled in. |
| Forecasts | Daily mean PM2.5, 1, 2 and 3 days ahead (24, 48, 72 h), 7 models, 80% conformal intervals, backtested. Not an hourly forecast. An operational forecast is issued only from data under 36 hours old. |
| Anomalies | Environmental, measurement, model and data-quality kinds, kept apart. Four data flags per hour (spike, flatline, impossible, divergence), each with its published threshold. |
| Weather | Seasonal rank correlations with bootstrap intervals. Association only. |
| Web | Next.js app in English, Russian and Kazakh, light and dark: a homepage built on the newest data, a dashboard with ten sections, map, forecast, history and methodology pages. Charts in Apache ECharts, the map in MapLibre. CSV download per station and per dashboard section. |

**The data is not live.** The newest reference reading QalaAir holds is from 14 November 2025,
so every page shows historical data and says so. The app labels data as live (under 2 h), delayed
(2 to 6 h) or stale (over 6 h), and no forecast is issued from stale input.

## Results from the real data

Backtest on the reference monitor (OpenAQ location 8876), issue days 2024-07-01 to 2025-11-12.
The last test day is 13 November 2025; the data stops on 14 November 2025 at 11:00 UTC.

| Lead | Persistence MAE | Model chosen on validation, test MAE | Gain over persistence | 80% interval hit rate |
|---|---:|---:|---:|---:|
| 1 day | 8.49 | 7.74 (ridge, log) | 8.8% | 84.9% |
| 2 days | 11.05 | 8.51 (random forest) | 23.0% | 84.8% |
| 3 days | 11.14 | 8.93 (random forest) | 19.9% | 84.1% |

MAE of the daily mean in µg/m³. Winter (DJF) intervals under-cover: 61% to 73% across models and leads. Full report:
[docs/reports/forecast_evaluation.md](docs/reports/forecast_evaluation.md).

## Quick start (local)

Needs Python 3.13, [uv](https://docs.astral.sh/uv/), Node 22 and PostgreSQL 16 with PostGIS 3.4.

```bash
createdb qalaair && psql -d qalaair -c "create extension postgis"
```

```bash
cd backend && uv sync && uv run alembic upgrade head
```

```bash
uv run qalaair ingest-openaq --start 2020-01-01 --end 2026-05-15
```

```bash
uv run qalaair ingest-weather --years 2020 2021 2022 2023 2024 2025 2026
```

```bash
uv run qalaair forecast --station 8876 && uv run qalaair detect-anomalies
```

```bash
uv run qalaair serve
```

```bash
cd ../frontend && npm ci && QALAAIR_API_URL=http://127.0.0.1:8000 npm run dev
```

On Windows PowerShell, set the API address with `$env:QALAAIR_API_URL = "http://127.0.0.1:8000"`
before `npm run dev`.

With Docker, copy `.env.example` to `.env`, set `POSTGRES_PASSWORD`, then:

```bash
docker compose up -d db && docker compose --profile ops run --rm migrate && docker compose up -d
```

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Documents

| Topic | File |
|---|---|
| System design and data flow | [ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Sources, licences, coverage | [DATA_SOURCES.md](docs/DATA_SOURCES.md) |
| Handling rules for data | [DATA_GOVERNANCE.md](docs/DATA_GOVERNANCE.md) |
| Tables and fields | [DATA_DICTIONARY.md](docs/DATA_DICTIONARY.md) |
| Quality rules and what they found | [DATA_QUALITY.md](docs/DATA_QUALITY.md) |
| Forecast method | [FORECASTING_METHODOLOGY.md](docs/FORECASTING_METHODOLOGY.md) |
| Model card | [MODEL_CARD.md](docs/MODEL_CARD.md) |
| What the data cannot tell you | [ENVIRONMENTAL_LIMITATIONS.md](docs/ENVIRONMENTAL_LIMITATIONS.md) |
| API reference | [API.md](docs/API.md) |
| Security and threat model | [SECURITY.md](SECURITY.md) (reporting), [docs/SECURITY.md](docs/SECURITY.md), [THREAT_MODEL.md](docs/THREAT_MODEL.md) |
| Tests and measured results | [TESTING.md](docs/TESTING.md) |
| Interface design | [DESIGN.md](docs/DESIGN.md) |
| Running the hourly live job | [OPERATIONS.md](docs/OPERATIONS.md) |
| Plans and history | [ROADMAP.md](docs/ROADMAP.md), [CHANGELOG.md](CHANGELOG.md) |

## Health

AQI categories follow the U.S. EPA scale for PM2.5 (2024 breakpoints). They describe air, not
anyone's health. Ask a clinician about personal risk.

## Licences

The code is under the Apache License 2.0 (`LICENSE`); see also `NOTICE`. Bundled third-party
material, the station candidate list and one photograph, is listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
Measurements remain under their providers' terms. See [DATA_SOURCES.md](docs/DATA_SOURCES.md)
before reusing anything QalaAir serves.
