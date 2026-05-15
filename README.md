# QalaAir

Environmental intelligence and air-quality forecasting for Kazakhstan, starting with Almaty.

QalaAir collects public PM2.5 and weather records for Almaty, checks them, stores them with
their provenance, and serves maps, station histories, day-ahead forecast backtests, anomaly
lists and data-quality reports. It is an independent project. It is not run, funded or endorsed
by any government body, by Kazhydromet, by OpenAQ, or by the U.S. Department of State.

## What works today

| Area | State |
|---|---|
| Ingestion | OpenAQ AWS archive (1 reference monitor, 36 low-cost sensors) and NOAA GHCNh weather from the Almaty city weather station (WMO 36870). Idempotent, retried, revision-aware. |
| Storage | PostgreSQL 16 + PostGIS 3.4. Raw value, raw unit and raw timestamp kept beside the normalised value. |
| Quality | Per-reading rules plus a fault-day rule for failing low-cost units. Nothing is filled in. |
| Forecasts | Daily-mean PM2.5, 1 to 3 days ahead, 7 models, 80% conformal intervals. Backtested only (see below). |
| Anomalies | Environmental, measurement, model and data-quality kinds, kept apart. |
| Weather | Seasonal rank correlations with bootstrap intervals. Association only. |
| Web | Next.js app: overview, map, stations, forecast, weather, anomalies, quality, status, sources. |

**The data is not live.** The OpenAQ API, Open-Meteo and Kazakh government portals are not
connected yet, so QalaAir runs on public archives. The reference monitor's last reading is
2025-11-14 UTC. The app labels data as live (3 h or less), delayed (48 h or less) or stale, and
`/api/v1/forecast/latest` refuses to forecast from stale input.

## Results from the real data

Backtest on the reference monitor (OpenAQ location 8876), test period 2024-07-01 to 2025-11-12:

| Lead | Persistence MAE | Model chosen on validation, test MAE | Skill vs persistence | 80% interval hit rate |
|---|---:|---:|---:|---:|
| 1 day | 8.49 | 7.74 (ridge, log) | 8.8% | 84.9% |
| 2 days | 11.05 | 8.51 (random forest) | 23.0% | 84.8% |
| 3 days | 11.14 | 8.93 (random forest) | 19.9% | 84.1% |

MAE in µg/m³. Winter (DJF) intervals under-cover: 64% to 73%. Full report:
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
| Security and threat model | [SECURITY.md](docs/SECURITY.md), [THREAT_MODEL.md](docs/THREAT_MODEL.md) |
| Tests and measured results | [TESTING.md](docs/TESTING.md) |
| Interface design | [DESIGN.md](docs/DESIGN.md) |
| Plans and history | [ROADMAP.md](docs/ROADMAP.md), [CHANGELOG.md](CHANGELOG.md) |

## Health

AQI categories follow the U.S. EPA scale for PM2.5 (2024 breakpoints). They describe air, not
anyone's health. Ask a clinician about personal risk.

## Licences

The code is under the Apache License 2.0 (`LICENSE`). Bundled third-party material, the station
candidate list and the IBM Plex fonts, is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
Measurements remain under their providers' terms. See [DATA_SOURCES.md](docs/DATA_SOURCES.md)
before reusing anything QalaAir serves.
