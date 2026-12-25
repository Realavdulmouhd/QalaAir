# Data quality

Three layers, in order: parse checks, per-reading rules, context rules. A fourth layer, anomaly
detection, flags patterns without changing any reading's flag.

## 1. Parse checks (`sources/openaq_archive.py`, `sources/ghcnh.py`)

A row whose value or unit cannot be used is still stored, as `invalid`, with the raw text and
one reason: `unparseable_value` (including NaN, infinity and negative infinity, which are stored
with no value), `unknown_unit` or `unit_unconvertible`. A row whose timestamp is missing or has
no UTC offset is dropped and counted in the run's `rows_rejected`: without a time it cannot be
stored, and the offset is refused rather than guessed.

If the source later sends a different raw value or a different unit for a stored reading, the
row is rewritten and counted as a revision.

GHCNh values with ISD quality codes 2 or 6 (suspect) or 3 or 7 (erroneous) are set to null, with
the raw value and code kept in `raw`. A re-ingest rewrites a weather row whenever any cleaned
value differs, so a change to these rules reaches rows already stored.
Values outside plausible ranges for the field are set to null. Wind direction 999 means
"variable" and is stored as null.

## 2. Per-reading rules (`quality/rules.py`)

| Condition | Flag | Reason |
|---|---|---|
| Value missing | invalid | `missing_value` |
| Value -90 or lower (-999 and similar) | invalid | `sentinel_value` |
| PM below -5 µg/m³ | invalid | `negative` |
| From -5 to 0 | suspect | `negative_noise` |
| PM2.5 above 1,000 µg/m³ (PM10 2,000) | invalid | `above_physical_max` |
| Otherwise | valid | none |

The PM2.5 ceiling of 1,000 µg/m³ sits far above any hourly value the reference monitor has
reported for Almaty. It exists to catch broken units and unit errors, not to cap pollution.

## 3. Context rule: fault days (`quality/context.py`)

When at least 10% of one sensor's readings on a UTC day exceed the physical ceiling, the rest
of that sensor's readings that day become invalid with reason `fault_day`. The day is cut at UTC
midnight whatever the database session's time zone. The rule re-derives
itself from scratch on every ingestion, so a corrected source file clears it.

### Why this rule exists

Checking the ceiling on the real data showed 56,049 low-cost PM2.5 readings above
1,000 µg/m³ (raw values 1,000.49 to 3,776.85). None came from the reference monitor. They were
not pollution episodes:

- They came from a handful of units, while neighbours a few kilometres away read normal values.
- Each failing unit drifted upward over weeks, then sat on a plateau. Location 2812831 read a
  monthly median of 10 µg/m³ in July 2024, then 1,733 in September 2024 and 1,500 to 3,000
  every month after. Location 2812691 reached 100% impossible readings by August 2025.
- During the drift, readings under 1,000 sat between impossible ones; for 2812691 in
  January 2025, 19% of readings were above the ceiling and the monthly median was 68 µg/m³.

Flagging only the impossible hours would leave those in-between readings in charts and network
medians as if they were air. The fault-day rule marked 11,408 more readings invalid.

| OpenAQ location | Readings invalid (ceiling + fault day) | First impossible reading |
|---|---:|---|
| 2812831 | 22,410 | 2024-08-11 |
| 2812691 | 13,891 | 2024-09-01 |
| 2812649 | 9,607 | 2024-04-24 |
| 2812716 | 7,584 | 2024-04-24 |
| 2812690 | 6,254 | 2025-07-05 |
| 2812753 | 5,258 | 2025-06-19 |
| 2812687 | 2,355 | 2025-05-17 |
| 2812756 | 88 | 2025-05-06 |
| 2812726 | 7 | 2025-10-05 |
| 3124030 | 2 | 2025-05-10 |
| 2819078 | 1 | 2025-06-15 |

The rule still misses a slow drift that stays under 1,000 µg/m³. The ratio-drift detector
below is the check for that.

## Flag totals in the current database

| Parameter | Flag | Reason | Readings |
|---|---|---|---:|
| PM2.5 | valid | | 940,481 |
| PM2.5 | suspect | `negative_noise` | 57 |
| PM2.5 | invalid | `above_physical_max` | 56,049 |
| PM2.5 | invalid | `fault_day` | 11,408 |
| PM10 | valid | | 1,465 |

## 4. Anomaly detection (`anomaly/detect.py`)

Detectors write to `anomaly` and never change a reading's flag. Each result gets one of four
kinds, so a failing sensor is never reported as a pollution event.

| Method | Rule | Kind |
|---|---|---|
| `mad_z_spike` | Value > 50 µg/m³ and MAD z > 6 against the prior 72 hours (median and MAD, current hour excluded) | See below |
| `stuck_value` | Same non-zero value for 12+ hours (reference) or 6+ hours (low-cost) | measurement |
| `gap` | 6+ hours with no reading | data_quality |
| `ratio_drift` | Monthly median ratio of a low-cost sensor to the reference (hours with reference ≥ 10 µg/m³, months with 72+ paired hours) differs from that sensor's typical monthly ratio by more than ×1.5 either way | measurement |
| `isolation_forest` | Isolation Forest on log value, hourly change and log ratio to the network median, low-cost sensors only, contamination 0.1%. A list to check by hand, not a verdict | data_quality |
| `interval_miss_h1` | Observed daily mean outside the 1-day interval of the latest LightGBM version by more than the interval's width. Score: distance outside the interval ÷ interval width | model |

A spike is classed by its neighbours within 5 km:

- Neighbours' median at least half the spike: `environmental` (the air changed, others saw it).
- Neighbours reporting, but much lower: `data_quality`, "isolated spike: local source or fault".
  The data cannot tell a nearby fire from a faulty unit, so QalaAir does not guess.
- No neighbours reporting: `data_quality`, "uncorroborated spike".

### Current counts

| Kind | Method | Count |
|---|---|---:|
| data_quality | gap | 2,351 |
| data_quality | mad_z_spike | 995 |
| data_quality | isolation_forest | 247 |
| environmental | mad_z_spike | 1,085 |
| measurement | ratio_drift | 33 |
| model | interval_miss_h1 | 1 |

Before the fault-day rule, the detector found 1,625 data-quality spikes; 630 of them were the
in-between readings of failing units.

## 5. Data flags (`anomaly/flags.py`)

Flags mark single hours for a person to check. They never edit, drop or replace a value, and
they never feed the quality flag above. The rules run in the backend with
`qalaair detect-anomalies`, and the API serves them with their thresholds, so the methodology page and
this table come from the same constants.

| Rule | Fires when | Threshold |
|---|---|---|
| `spike` | The hour is far above the same hour on the previous days | MAD z score above 5, against the same hour on the 7 days before, with at least 4 of them present |
| `flatline` | The sensor repeats one value | 6 or more consecutive hours with the same value |
| `impossible` | The value cannot be real | Negative, or PM2.5 above PM10 at the same station and hour by more than 5 µg/m³ |
| `divergence` | One station leaves the rest of the network | MAD z score above 3 from the network median, for 3 or more consecutive hours, with at least 3 stations reporting |

The MAD z score is (value minus median) divided by 1.4826 × MAD + 1 µg/m³. The factor makes the
MAD match a standard deviation for normal data; the 1 µg/m³ keeps a week of near-identical
readings from turning a small change into a large score.

Totals in the current database, by rule and station class:

| Rule | Class | Flagged hours | Stations | First | Last |
|---|---|---:|---:|---|---|
| spike | reference | 1,001 | 1 | 2020-04-14 | 2025-11-12 |
| spike | low-cost | 11,434 | 182 | 2024-04-29 | 2026-12-23 |
| flatline | reference | 12 | 1 | 2024-04-30 | 2024-12-19 |
| flatline | low-cost | 3,864 | 35 | 2024-04-26 | 2026-12-23 |
| impossible | reference | 57 | 1 | 2020-04-09 | 2024-10-17 |
| divergence | reference | 647 | 1 | 2024-05-06 | 2025-11-12 |
| divergence | low-cost | 5,831 | 88 | 2024-04-26 | 2026-12-23 |

Dates are UTC. Low-cost sensors flag far more often: they are uncorrected and many of them
drift, which is what the rules are for.

## Freshness

One constant in `api/app.py` labels every value by the age of its newest reading:

| Label | Age of the newest reading |
|---|---|
| Live | under 2 hours |
| Delayed | 2 to 6 hours |
| Stale | over 6 hours |
| No data | no reading at all |

The site shows the label and the age next to every number, and the methodology page prints the
same table from the API. A stale value is never shown without its age.

## Completeness

Reference monitor share of hours with a valid reading: 2020 54.9% (from 9 April), 2021 36.9%,
2022 38.9%, 2023 81.9%, 2024 94.7%, 2025 86.5% (to 14 November). The Quality page shows this
per station and month.

## Ingestion runs

| Run | Source | Status | Files | Rows inserted | Duplicates | Revised |
|---:|---|---|---:|---:|---:|---:|
| 1 | GHCNh | failed (code fault, fixed before run 2) | 0 | 0 | 0 | 0 |
| 2 | GHCNh 2020 to 2026 | succeeded | 7 | 18,812 | 0 | 0 |
| 3 | OpenAQ reference | succeeded | 1,555 | 34,534 | 0 | 0 |
| 4 | GHCNh 2025 to 2026, re-run | succeeded | 2 | 0 | 5,364 | 0 |
| 5 | OpenAQ low-cost | succeeded | 17,026 | 974,926 | 0 | 0 |
| 6 | GHCNh 2020 to 2026, after the QC change | succeeded | 7 | 0 | 18,718 | 94 |

Run 4 re-read two years already loaded and inserted nothing, as it should. Run 6 applied the
rule that nulls QC codes 2 and 6: 94 rows changed (118 values across temperature, dew point,
pressure and wind speed), and every other row was a duplicate.
