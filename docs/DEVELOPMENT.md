# Development

## Requirements

- Python 3.13 and [uv](https://docs.astral.sh/uv/) 0.11
- Node 22 and npm
- PostgreSQL 16 with PostGIS 3.4

## Database

```bash
sudo -u postgres psql -c "create role qalaair login password 'qalaair_dev'"
```

```bash
sudo -u postgres createdb -O qalaair qalaair && sudo -u postgres createdb -O qalaair qalaair_test
```

```bash
sudo -u postgres psql -d qalaair -c "create extension postgis" && sudo -u postgres psql -d qalaair_test -c "create extension postgis"
```

The default connection string is
`postgresql+psycopg://qalaair:qalaair_dev@localhost:5432/qalaair`. Override it with
`QALAAIR_DATABASE_URL`.

## Backend

```bash
cd backend && uv sync && uv run alembic upgrade head
```

Load data, then build models and anomalies (commands in the [README](../README.md)). Start the
API:

```bash
uv run qalaair serve --port 8000
```

### Settings

All read from environment variables with the `QALAAIR_` prefix (`backend/src/qalaair/config.py`).

| Variable | Default | Purpose |
|---|---|---|
| `QALAAIR_DATABASE_URL` | local dev URL | SQLAlchemy URL |
| `QALAAIR_LOCAL_TZ` | `Asia/Almaty` | Display and daily-mean time zone |
| `QALAAIR_HTTP_CONCURRENCY` | 16 | Parallel file downloads, 1 to 64 |
| `QALAAIR_CORS_ORIGINS` | `["http://localhost:3000"]` | JSON list |
| `QALAAIR_RATE_LIMIT_PER_MINUTE` | 120 | Per client IP |
| `QALAAIR_RATE_LIMIT_EXEMPT_NETWORKS` | `[]` | JSON list of CIDRs, for the web server |
| `QALAAIR_ARTIFACTS_DIR` | `artifacts` | Evaluation JSON output |

### Migrations

```bash
uv run alembic revision --autogenerate -m "describe change"
```

`migrations/env.py` excludes PostGIS's own tables from autogenerate. Read each new migration
file before applying it; autogenerate does not see materialized views.

### Lint and test

```bash
uv run ruff check . && uv run ruff format --check . && uv run pytest
```

Database tests use `qalaair_test` (override with `QALAAIR_TEST_DATABASE_URL`) and truncate
it. With `CI` set, a missing test database fails the run instead of skipping the database
tests. Tests that touch the real archives are marked `network` and skipped by default:

```bash
uv run pytest -m network
```

## Frontend

```bash
cd frontend && npm ci && QALAAIR_API_URL=http://127.0.0.1:8000 npm run dev
```

`npm run dev` and `npm run build` first copy the MapLibre worker into `public/vendor/`.

```bash
npm run lint && npx tsc --noEmit && npm run build
```

End-to-end tests run against synthetic data. Create an empty database whose name ends in
`_e2e` (the seed script refuses any other name), seed it, and start the API on it:

```bash
sudo -u postgres createdb -O qalaair qalaair_e2e && sudo -u postgres psql -d qalaair_e2e -c "create extension postgis"
```

```bash
cd backend && QALAAIR_DATABASE_URL=postgresql+psycopg://qalaair:qalaair_dev@localhost:5432/qalaair_e2e uv run python scripts/seed_e2e.py
```

```bash
QALAAIR_DATABASE_URL=postgresql+psycopg://qalaair:qalaair_dev@localhost:5432/qalaair_e2e QALAAIR_RATE_LIMIT_EXEMPT_NETWORKS='["127.0.0.1/32"]' uv run qalaair serve --port 8000
```

Then build and start the web app:

```bash
cd frontend && npm run build && npm start
```

```bash
E2E_BASE_URL=http://127.0.0.1:3000 npm run test:e2e
```

Set `PW_CHROMIUM_PATH` to use a system Chromium instead of Playwright's download.

## Reports

```bash
cd backend && uv run python -m qalaair.forecast.report artifacts/forecast_report_8876.json ../docs/reports/forecast_evaluation.md
```

```bash
uv run python scripts/perf.py http://127.0.0.1:8000 30 > ../docs/reports/api_latency.md
```

The first renders the evaluation Markdown from the latest JSON. The second times each endpoint
30 times against a running API and prints a Markdown table.

## Conventions

- Never add fallback or stand-in data. If a source is missing, show the empty state.
- Keep observations and predictions in separate tables.
- New quality rules record a reason string and never change `raw_value`.
- Any number written in `docs/` must come from a run whose output is checked in or reproducible.
