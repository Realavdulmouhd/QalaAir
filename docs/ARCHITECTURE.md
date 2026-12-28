# Architecture

One Python service, one Postgres database, one Next.js app. No queue, no cache server, no
microservices. Batch jobs run from the same codebase as the API through the `qalaair` CLI.

## Components

```mermaid
flowchart LR
    subgraph Public sources
        OA[(OpenAQ archive<br/>S3, daily csv.gz)]
        OQ[(OpenAQ API v3<br/>hourly, needs a key)]
        GH[(NOAA GHCNh<br/>S3, yearly parquet)]
    end
    subgraph backend [Python backend]
        CLI[qalaair CLI<br/>ingest / ingest-live / forecast<br/>issue-forecast / detect]
        API[FastAPI<br/>/api/v1]
    end
    DB[(PostgreSQL 16<br/>+ PostGIS 3.4)]
    ART[/artifacts/<br/>evaluation JSON/]
    WEB[Next.js server<br/>React Server Components]
    BR[Browser]

    OA -->|httpx, retries| CLI
    OQ -->|X-API-Key header,<br/>waits on 429| CLI
    GH -->|httpx, retries| CLI
    CLI --> DB
    CLI --> ART
    DB --> API
    ART --> API
    API -->|server-side fetch| WEB
    WEB --> BR
    BR -->|health, CSV only| RL[Next.js relay<br/>/api/v1]
    RL --> API
```

The browser never calls a data provider. Next.js server components fetch from the API on the
server (`frontend/src/lib/api.ts` is marked `server-only`), so the backend address never reaches
the client. The browser can call the API through the web app's relay for two paths only, health
and the CSV download; every other path answers 404. The relay passes the visitor's address on,
so the API's rate limit applies per visitor. The only other browser-side fetch is the map
basemap (`tiles.openfreemap.org`), and the map draws stations on a blank background when that
host is unreachable.

`frontend/src/proxy.ts` runs before every page. It sends `/en/...` to the bare path, serves
English at the root and Russian and Kazakh under `/ru` and `/kk`, and sets a Content Security
Policy with a fresh nonce for each request.

## Data flow

```mermaid
flowchart TD
    F[Fetch file] --> P[Parse rows]
    P -->|timestamp missing<br/>or without offset| X[Drop, count in rows_rejected]
    P -->|bad or non-finite number,<br/>unknown unit| R[Keep with reject reason]
    P --> N[Normalise unit<br/>convert time to UTC]
    N --> Q[Per-reading rules<br/>valid / suspect / invalid]
    R --> Q
    Q --> U[Upsert on sensor + time<br/>insert / duplicate / revision]
    U --> FD[Fault-day rule<br/>per UTC day]
    FD --> MV[Refresh sensor_stats view]
    MV --> A[API listings]
    U --> FE[Daily means, >= 18 valid hours]
    FE --> M[Models + conformal intervals]
    M --> BT[Backtest forecasts<br/>kind = backtest]
    M -->|input under 36 h old| OP[Operational forecasts<br/>kind = operational]
    U --> AN[Anomaly detectors]
    BT --> AN
```

Every stored measurement points to the `ingestion_run` that last wrote it. A row whose
timestamp is missing or has no UTC offset cannot be placed in time, so it is dropped and counted
in the run's `rows_rejected`. Every other rejected row is stored with `quality_flag = invalid`,
its reason and its raw value, so counts reconcile with the source files.

## Code layout

| Path | Role |
|---|---|
| `backend/src/qalaair/sources/` | Source clients: HTTP with retries, OpenAQ archive parser, OpenAQ API v3 client, GHCNh parser |
| `backend/src/qalaair/quality/` | `rules.py` (one reading), `context.py` (fault days) |
| `backend/src/qalaair/ingest/` | Source register, station candidates, upsert pipeline |
| `backend/src/qalaair/forecast/` | Feature table, models, conformal intervals, backtest runner, report, operational issue |
| `backend/src/qalaair/anomaly/` | Detectors and the four-way classification |
| `backend/src/qalaair/analysis/` | AQI and NowCast, weather associations |
| `backend/src/qalaair/api/` | FastAPI app (JSON and the CSV download), rate limit, security headers |
| `backend/migrations/` | Alembic: schema, then the `sensor_stats` materialized view |
| `frontend/src/app/[lang]/` | One folder per page, under the language segment |
| `frontend/src/app/api/v1/` | Relay for health and the CSV download |
| `frontend/src/proxy.ts` | Language routing and the per-request CSP nonce |
| `frontend/src/i18n/` | Strings in English, Russian and Kazakh |
| `frontend/src/components/` | Mark, navigation, time chart, smog stripes, hour-by-month grid, station map, tables |
| `frontend/scripts/` | Palette check, link preview renderer |

## Decisions

### PostGIS without TimescaleDB

About one million readings fit in a plain table with a unique
`(sensor_id, measured_at)` index. A year of daily series takes 12 ms at p50. Timescale would add an
extension to operate for no measured gain. Revisit past roughly 50 million rows.

### A materialized view for per-sensor stats

Station and quality listings used to scan every
measurement (500 to 670 ms). `sensor_stats` is refreshed concurrently at the end of each
ingestion run; those endpoints now answer in 5 ms at p50.

### Batch jobs

Archives update daily and the OpenAQ API hourly. A scheduled CLI matches that rhythm: Task
Scheduler on Windows or cron elsewhere ([OPERATIONS.md](OPERATIONS.md)). Exit codes tell the
scheduler whether a run succeeded (0), failed (1) or was partial (2).

### Server-rendered pages

Every page renders on request (`await connection()`), so data age
shown on screen is the age at request time, not at build time.

### Evaluation results as files

The backtest writes `artifacts/forecast_report_8876.json`. The
API serves that file and the database holds the same numbers in `evaluation`. The Markdown
report in `docs/reports/` is rendered from the JSON, so the docs cannot drift from the run.

## Time

All timestamps are stored as `timestamptz` in UTC. Display uses `Asia/Almaty`. Kazakhstan moved
from UTC+6 to UTC+5 on 1 March 2024; the source files carry explicit offsets and the parser
refuses timestamps without one. Daily means use local calendar days. Every database connection
sets `timezone=UTC`, so SQL day boundaries, such as the fault-day rule's, do not depend on the
server or role setting.
