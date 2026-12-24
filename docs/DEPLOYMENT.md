# Deployment

Target: one Linux host with Docker Compose, behind a reverse proxy that terminates TLS. This
fits the data volume (about one million readings) with room to spare.

The Dockerfiles and compose file are written and `docker compose config` validates, but the
images have not been built or run yet. Build and test them on the target host before going
live. Base images are pinned by digest; Dependabot proposes digest updates.

## Services

| Service | Image | Exposure |
|---|---|---|
| `db` | `postgis/postgis:16-3.4`, pinned by digest | Internal network only; data in volume `pgdata` |
| `api` | `backend/Dockerfile` (Python 3.13 slim, non-root uid 10001) | Internal only |
| `web` | `frontend/Dockerfile` (Node 22 slim, Next.js standalone, user `node`) | `127.0.0.1:3000` |
| `migrate` | Same as `api`, runs `alembic upgrade head` | Profile `ops`, run on demand |

The internal network uses subnet `172.28.0.0/24`. The API exempts that subnet from its rate
limit, because the web service relays every visitor's requests.

## First deploy

```bash
cp .env.example .env
```

Set `POSTGRES_PASSWORD` in `.env` to a long random value. Then:

```bash
docker compose up -d db
```

```bash
docker compose --profile ops run --rm migrate
```

```bash
docker compose up -d --build
```

Load data with the CLI inside the API image:

```bash
docker compose run --rm api qalaair ingest-openaq --start 2020-01-01 --end 2026-05-15
```

```bash
docker compose run --rm api qalaair ingest-weather --years 2020 2021 2022 2023 2024 2025 2026
```

```bash
docker compose run --rm api qalaair forecast --station 8876
```

```bash
docker compose run --rm api qalaair detect-anomalies
```

## Reverse proxy

Point the proxy at `127.0.0.1:3000`. It should:

- terminate TLS and redirect HTTP to HTTPS;
- add `Strict-Transport-Security`;
- rate-limit visitors per IP (for example 60 page requests a minute);
- not expose the API directly. If the API must be public, give it its own route, keep the API's
  own limiter on, and do not add the proxy's network to `QALAAIR_RATE_LIMIT_EXEMPT_NETWORKS`.

## Scheduled jobs

Run from cron or a systemd timer on the host. Suggested times are in UTC.

| Job | When | Command |
|---|---|---|
| Recent archive days | Daily 03:20 | `qalaair ingest-openaq --start <today-7d> --end <today>` |
| Weather, current year | Daily 03:50 | `qalaair ingest-weather --years <this year>` |
| Anomalies | Daily 04:10 | `qalaair detect-anomalies` |
| Forecast backtest | Weekly | `qalaair forecast --station 8876` |

Re-ingesting the last seven days picks up files the archive rewrites. Ingestion is idempotent.

## Backups

```bash
docker compose exec db pg_dump -U qalaair -Fc qalaair > qalaair-$(date +%F).dump
```

Keep the evaluation JSON in volume `artifacts` with the database backup; the API serves it.

## Monitoring

- `GET /api/v1/health` reports database reachability and the last run per source. Alert when a
  run's status is `failed` or `partial`, or when no run finished in 36 hours.
- The Status page shows the same in the app.

## Going live with real-time data

Needs network access from the host to `api.openaq.org` and an OpenAQ API key in
`QALAAIR_OPENAQ_API_KEY`, set in the environment of the job, never in a committed file. Run
`qalaair ingest-live` hourly, then `qalaair issue-forecast`. [OPERATIONS.md](OPERATIONS.md) has the
Windows Task Scheduler setup and a cron line.
