# Roadmap

Ordered by what unblocks the most.

## Next

1. Live data: an OpenAQ v3 client for the same locations, with the API key held server-side.
   Needs network access to `api.openaq.org`. Confirms provider names (`provider_verified`).
2. Forecast weather: Open-Meteo or ECMWF forecasts as inputs for the target day, archived
   at issue time so backtests stay honest. Needs network access to the provider.
3. Operational forecasts: a daily job writing `kind = operational` rows; `/forecast/latest`
   serves them when inputs are live.
4. Winter intervals: season-conditional or Mondrian conformal calibration; target 80% hit
   rate in December to February, now 64% to 73%.

## Then

- Low-cost sensor correction against the reference monitor (humidity-aware, with held-out
  months), shown as "corrected estimate", never as measurement.
- Kazakhstan DSM-70 limits from the official text, shown alongside the EPA scale with neither
  mixed into the other.
- Kazhydromet data if a documented, licensed feed appears.
- Kazakh and Russian interface; Cyrillic font subsets.
- Container image scan and SBOM in CI; nonce-based CSP for the web app.
- Dark theme with its own validated palette.
- Other Kazakh cities once each has at least one reference-grade record.

## Out of scope

- Interpolated pollution maps from one reference monitor.
- Health advice or personal risk scores.
