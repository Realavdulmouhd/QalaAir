# API latency

Measured on 2026-05-15 on a single Linux machine against the full Almaty dataset (about one
million readings). One local client sent 30 sequential requests per endpoint after one warm-up
request. One uvicorn worker; the rate limiter exempts localhost. Treat these figures as a guide
only: production hardware and network will differ.

| Endpoint | n | p50 ms | p95 ms | max ms |
|---|---:|---:|---:|---:|
| `/health` | 30 | 3 | 4 | 5 |
| `/overview` | 30 | 5 | 8 | 9 |
| `/stations` | 30 | 9 | 11 | 13 |
| `/stations/3/series?resolution=day` | 30 | 21 | 26 | 27 |
| `/forecast/backtest?horizon=1` | 30 | 14 | 18 | 20 |
| `/forecast/evaluation` | 30 | 4 | 6 | 7 |
| `/analysis/weather` | 30 | 2 | 3 | 5 |
| `/anomalies?limit=100` | 30 | 13 | 14 | 19 |
| `/quality` | 30 | 7 | 8 | 8 |

`/overview` now reads the newest valid reading from the `sensor_stats` materialized view, which
took it from a p50 of 95 ms to 5 ms.

To repeat the run, start the API on port 8000 and run `uv run python scripts/perf.py` from
`backend/`.
