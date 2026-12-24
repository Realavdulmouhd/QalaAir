# Data sources

Each source below was checked by fetching real files in December 2026. "Used" means QalaAir ingests it today. The register in code is
`backend/src/qalaair/ingest/registry.py`; the API serves it at `/api/v1/sources`.

## Register

| | OpenAQ archive | OpenAQ API v3 | NOAA GHCNh |
|---|---|---|---|
| Status | Used | Used by `qalaair ingest-live` when a key is set | Used |
| Provider | OpenAQ, mirroring upstream networks | OpenAQ, relaying upstream networks | NOAA National Centers for Environmental Information |
| Endpoint | `https://openaq-data-archive.s3.amazonaws.com/records/csv.gz/locationid={id}/year={yyyy}/month={mm}/location-{id}-{yyyymmdd}.csv.gz` | `https://api.openaq.org/v3/locations/{id}` and `/v3/sensors/{id}/measurements?datetime_from=&datetime_to=&limit=&page=` | `https://noaa-ghcnh-pds.s3.amazonaws.com/hourly/access/by-year/{yyyy}/parquet/GHCNh_KZM00036870_{yyyy}.parquet` |
| Catalogue | [registry.opendata.aws/openaq](https://registry.opendata.aws/openaq/) | [openaq.org](https://openaq.org/) | [registry.opendata.aws/noaa-ghcnh](https://registry.opendata.aws/noaa-ghcnh/) |
| Format | One gzip CSV per location per day: `location_id, sensors_id, location, datetime, lat, lon, parameter, units, value` | JSON; each measurement carries `value`, `parameter.units` and `period.datetimeTo` in UTC and local time | One Parquet file per station per year, ~240 columns with per-field quality codes |
| Coverage held | Reference: 2020-04-09 to 2025-11-14 UTC. Low-cost: 2024-04-24 to 2026-02-11 UTC | From the newest stored reading, at most 30 days back per run | 2020-01-01 to 2026-05-15 UTC |
| Update frequency | Daily files; the archive lags the live API and can rewrite past days | Hourly values as providers send them | Station reports every 3 hours; files refreshed by NOAA |
| Licence | Set by each upstream provider. OpenAQ redistributes; check its terms and the provider's | Per location in the `licenses` field; for 8876, "US Public Domain" | U.S. Government work, no restrictions |
| Attribution | "Air quality data from OpenAQ (openaq.org) and its upstream providers" | Same as the archive | "Weather observations: NOAA NCEI GHCNh, station KZM00036870 (Almaty)" |
| API key | None (public bucket) | Required, in the `X-API-Key` header; `QALAAIR_OPENAQ_API_KEY` | None (public bucket) |
| Rate limits | None published; QalaAir caps itself at 16 parallel requests | 60 requests a minute per key; `x-ratelimit-remaining` and `x-ratelimit-reset` on every answer. QalaAir waits for the reset on a 429 and tries 5 times | None published |
| Reliability seen | 0 failed files in 18,581 fetched. Files are found through the bucket listing, so a listed file that answers 403 or 404 counts as failed and marks the run partial | Tested against recorded answers only; see `tests/test_live_ingest.py` | 9 yearly files fetched, 0 failures. A year with no file (404) is treated as absent |

Readings from the API are stored like archive readings: same station and sensor rows, same
normalisation and quality rules, raw value, raw unit and the provider's local timestamp kept.
The API's `period.datetimeTo.local` matches the archive's timestamp and its value matches the
archive's text value, so a reading fetched both ways is stored once.

## What the OpenAQ archive holds for Almaty

Station candidates come from a public third-party list
([Dimasena/almaty-air](https://github.com/Dimasena/almaty-air), `data/raw/almaty_sensors.csv`,
MIT License; the notice is in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)).
QalaAir does not trust that list. Each location is created only if the coordinates inside its
own archive files fall in the study area (lat 43.05 to 43.45, lon 76.65 to 77.15). Provider names
stay marked `provider_verified: false` until `qalaair ingest-live` reads the location's metadata
from the OpenAQ v3 API. Then the provider, owner and monitor status come from the API, and the
name from the list is kept only as `provider_claimed`.

| Class | Locations | Readings | Parameters |
|---|---:|---:|---|
| Reference (location 8876, U.S. Department of State monitor via AirNow) | 1 | 34,534 | PM2.5 |
| Low-cost, Clarity (claimed) | 35 | 963,342 | PM2.5 |
| Low-cost, AirGradient (location 3243331, claimed) | 1 | 11,584 (10,119 PM2.5, 1,465 PM10) | PM2.5, PM10 |

Reference completeness by year (share of hours with a reading): 2020 54.9% (from 9 April),
2021 36.9%, 2022 38.9%, 2023 81.9%, 2024 94.7%, 2025 86.5% (to 14 November).

The reference monitor reports hourly, on the hour. Low-cost units report about every 17
minutes (median gap 17.3 minutes), at irregular seconds. Hourly views average all valid
readings in each clock hour; hourly completeness counts hours with at least one valid reading.

No NO₂, O₃, SO₂ or CO data exists in these files for Almaty, so QalaAir shows none.

## NOAA GHCNh, Almaty city weather station (WMO 36870)

GHCNh station KZM00036870 is the Kazhydromet synoptic station in the city, at 43.23 N, 76.93 E
and 851 m, 2.2 km south of the reference monitor. It is not the airport station, which sits at
43.35 N, 77.04 E and 681 m. Synoptic reports every 3 hours. Fields used: air temperature, dew point, relative humidity,
wind speed and direction, station pressure, precipitation, snow depth. Values with ISD quality
codes 2 or 6 (suspect) and 3 or 7 (erroneous) are stored as null, with the raw value and its
code kept in `raw`; wind direction 999 ("variable") is
stored as null with the raw kept. Precipitation is almost never reported, so no analysis uses it.

## Sources considered for later

| Source | Status |
|---|---|
| Kazhydromet monitoring posts | No documented open API or licence found. Figures appear in bulletins and apps only. |
| data.egov.kz / stat.gov.kz | Annual city means of PM2.5 and PM10. Too coarse for forecasting. Not connected. |
| Open-Meteo, ERA5, CAMS | Would give forecast-time weather and reanalysis. Not connected. |
| WAQI, IQAir | Aggregators with their own terms; not primary sources. |

## Background research consulted

- OpenAQ documentation, the source of its API on [github.com/openaq](https://github.com/openaq) and the AWS open-data registry entry: [docs.openaq.org](https://docs.openaq.org/), [registry.opendata.aws/openaq](https://registry.opendata.aws/openaq/)
- U.S. EPA PM2.5 AQI revision (2024) and AirNow technical documents: [epa.gov PM NAAQS](https://www.epa.gov/pm-pollution/final-reconsideration-national-ambient-air-quality-standards-particulate-matter-pm), [airnow.gov AQI basics](https://www.airnow.gov/aqi/aqi-basics/)
- WHO global air quality guidelines (2021)
- Studies of Almaty PM2.5 sources and seasonality, including work by Nazarbayev University researchers ([nur.nu.edu.kz](https://nur.nu.edu.kz/)) and [PubMed 37141317](https://pubmed.ncbi.nlm.nih.gov/37141317/)
- Kazakhstan hygienic standard Order KR DSM-70 (2022) via [leap.unep.org](https://leap.unep.org/). Its PM2.5 limits were not confirmed from the official text, so QalaAir does not display them.
