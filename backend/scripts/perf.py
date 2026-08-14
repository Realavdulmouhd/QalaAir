"""Latency check: N sequential requests per endpoint against a running API. Prints p50/p95 in ms."""

import statistics
import sys
import time

import httpx

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
N = int(sys.argv[2]) if len(sys.argv) > 2 else 30
PATHS = [
    "/health",
    "/overview",
    "/stations",
    "/stations/3/series?resolution=day",
    "/forecast/backtest?horizon=1",
    "/forecast/evaluation",
    "/analysis/weather",
    "/anomalies?limit=100",
    "/quality",
]

with httpx.Client(base_url=BASE + "/api/v1", timeout=30) as c:
    print("| Endpoint | n | p50 ms | p95 ms | max ms |\n|---|---:|---:|---:|---:|")
    for p in PATHS:
        c.get(p)
        t = []
        for _ in range(N):
            s = time.perf_counter()
            r = c.get(p)
            r.raise_for_status()
            t.append((time.perf_counter() - s) * 1000)
        t.sort()
        print(f"| `{p}` | {N} | {statistics.median(t):.0f} | {t[int(0.95 * (N - 1))]:.0f} | {t[-1]:.0f} |")
