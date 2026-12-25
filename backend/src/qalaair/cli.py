"""Command line entry point: `qalaair <command>`."""

import argparse
import json
import logging
import sys
from datetime import date

import structlog

# Task Scheduler, cron and systemd only see the exit code, so a failed or partial run must not exit 0.
EXIT_CODES = {"succeeded": 0, "failed": 1, "partial": 2}


def _configure_logging() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    structlog.configure(
        processors=[
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso", utc=True),
            structlog.processors.JSONRenderer(),
        ]
    )


def main(argv: list[str] | None = None) -> None:
    _configure_logging()
    p = argparse.ArgumentParser(prog="qalaair")
    sub = p.add_subparsers(dest="cmd", required=True)

    a = sub.add_parser("ingest-openaq", help="Backfill OpenAQ archive for Almaty candidates")
    a.add_argument("--start", type=date.fromisoformat, required=True)
    a.add_argument("--end", type=date.fromisoformat, required=True)
    a.add_argument("--location", type=int, action="append", help="Limit to these location IDs")
    a.add_argument("--class", dest="cls", choices=["reference", "low_cost"])

    live = sub.add_parser("ingest-live", help="Read new readings from the OpenAQ API v3 (needs an API key)")
    live.add_argument("--location", type=int, action="append", help="Limit to these location IDs")

    w = sub.add_parser("ingest-weather", help="Load NOAA GHCNh for Almaty")
    w.add_argument("--years", type=int, nargs="+", required=True)

    sub.add_parser("detect-anomalies", help="Run anomaly detection and the four data flags over stored data")

    f = sub.add_parser("forecast", help="Train, backtest and store the PM2.5 forecast")
    f.add_argument("--station", default="8876")

    op = sub.add_parser("issue-forecast", help="Issue an operational forecast if the reference data is current")
    op.add_argument("--station", default="8876")

    srv = sub.add_parser("serve", help="Run the API")
    srv.add_argument("--host", default="127.0.0.1")
    srv.add_argument("--port", type=int, default=8000)

    args = p.parse_args(argv)

    if args.cmd == "serve":
        import uvicorn

        uvicorn.run("qalaair.api.app:app", host=args.host, port=args.port, proxy_headers=True)
        return

    from qalaair.db import db_scope

    with db_scope() as s:
        if args.cmd == "ingest-openaq":
            from qalaair.ingest.pipeline import ingest_openaq_archive
            from qalaair.ingest.registry import load_candidates

            cands = load_candidates()
            if args.location:
                cands = [c for c in cands if c.location_id in set(args.location)]
            if args.cls:
                cands = [c for c in cands if c.sensor_class == args.cls]
            run = ingest_openaq_archive(s, cands, args.start, args.end)
        elif args.cmd == "ingest-live":
            from qalaair.ingest.pipeline import ingest_openaq_live
            from qalaair.ingest.registry import load_candidates

            cands = load_candidates()
            if args.location:
                cands = [c for c in cands if c.location_id in set(args.location)]
            run = ingest_openaq_live(s, cands)
        elif args.cmd == "ingest-weather":
            from qalaair.ingest.pipeline import ingest_ghcnh
            from qalaair.sources.ghcnh import ALMATY_STATION

            run = ingest_ghcnh(s, ALMATY_STATION, args.years)
        elif args.cmd == "detect-anomalies":
            from qalaair.anomaly.detect import run_detection
            from qalaair.anomaly.flags import run_flags

            print(json.dumps({"anomalies": run_detection(s), "flags": run_flags(s)}, indent=1))
            return
        elif args.cmd == "forecast":
            from qalaair.forecast.run import run_forecast

            print(json.dumps(run_forecast(s, args.station), indent=1, default=str))
            return
        elif args.cmd == "issue-forecast":
            from qalaair.forecast.operational import issue_operational

            # Stale inputs are an expected outcome, not a failure: the run reports it and exits 0.
            print(json.dumps(issue_operational(s, args.station), indent=1, default=str))
            return
        print(
            json.dumps(
                {
                    c: getattr(run, c)
                    for c in (
                        "id",
                        "status",
                        "files_seen",
                        "files_failed",
                        "rows_read",
                        "rows_inserted",
                        "rows_duplicate",
                        "rows_revised",
                        "rows_rejected",
                        "error",
                    )
                },
                indent=1,
            )
        )
        status = run.status
    sys.exit(EXIT_CODES[status])


if __name__ == "__main__":
    main()
