# Roadmap

Ordered by what unblocks the most.

## Next

1. A current reference record. The OpenAQ v3 client (`qalaair ingest-live`) and operational
   forecasts (`qalaair issue-forecast`) are in place, but the newest reference reading held is
   from 14 November 2025. Until current reference readings arrive, no forecast is issued.
2. Forecast weather: Open-Meteo or ECMWF forecasts as inputs for the target day, archived
   at issue time so backtests stay honest. Needs network access to the provider.
3. Winter intervals: season-conditional or Mondrian conformal calibration; target 80% hit
   rate in December to February, now 61% to 73%.

## Then

- Low-cost sensor correction against the reference monitor (humidity-aware, with held-out
  months), shown as "corrected estimate", never as measurement.
- Kazakhstan DSM-70 limits from the official text, shown alongside the EPA scale with neither
  mixed into the other.
- Kazhydromet data if a documented, licensed feed appears.
- A native speaker's check of the Russian and Kazakh strings.
- Docker image scan and SBOM in CI.
- Other Kazakh cities once each has at least one reference-grade record.

## Out of scope

- Interpolated pollution maps from one reference monitor.
- Health advice or personal risk scores.
