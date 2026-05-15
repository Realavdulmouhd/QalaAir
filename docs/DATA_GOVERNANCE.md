# Data governance

Rules QalaAir follows for every value it stores or shows. Code enforces the ones marked (code).

## Never invent data

- No interpolation, gap filling or imputation of measurements. A missing hour stays missing. (code)
- No synthetic stations. A station exists only if a source file reported readings at coordinates
  inside the study area. (code)
- Test fixtures use synthetic data and live only in the test database (`qalaair_test`), which is
  truncated before each test.

## Keep states apart

| State | Where it lives | How it is shown |
|---|---|---|
| Measured, valid | `measurement`, `quality_flag = valid` | Solid line or value |
| Measured, suspect | `quality_flag = suspect` | Included, counted in `n_suspect` |
| Measured, invalid | `quality_flag = invalid`, reason kept | Excluded from statistics; counted in `n_invalid` |
| Missing | No row | A break in the line, a gap in strips and tables |
| Zero | `value = 0`, valid | Plotted as zero |
| Predicted | `forecast` table only | Separate series, labelled, with an interval |
| Delayed / stale | Derived from age of the newest reading | Freshness tag on every page |

Observations and predictions never share a table. A forecast row may carry the later
`observed` value for scoring, copied from `measurement`, never the reverse.

## Provenance

Every measurement keeps `raw_value`, `raw_unit` and `raw_timestamp` exactly as the source wrote
them, plus `ingestion_run_id`. Weather rows keep the source fields in `raw`. A revision by the
source, a changed value or a changed unit, overwrites the normalised value and points the row at the new run; the run counts it in
`rows_revised`. (code)

## Time

UTC in storage, `Asia/Almaty` in display. Rows whose timestamp has no offset are dropped and
counted in the run's `rows_rejected`. (code)

## Licensing and attribution

Each source's licence and attribution string is stored in `data_source` and shown on the
Sources page. Redistribution of OpenAQ data follows each upstream provider's terms.

## Independence

QalaAir must not suggest that any government body, Kazhydromet, OpenAQ, NOAA or the U.S.
Department of State runs, funds or endorses it. Provider names describe where data came from.

## Retention

Raw and normalised values are kept indefinitely. Anomaly rows are rebuilt on each detection run.
Backtest forecasts are replaced on each forecast run for the same model fingerprint.

## Personal data

None collected. The API has no accounts. The rate limiter holds client IPs in memory only.
Uvicorn access logs include client IPs; keep their retention short wherever logs are shipped.
