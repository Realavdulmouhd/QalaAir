from datetime import UTC, datetime

import numpy as np

from qalaair.sources import ghcnh
from qalaair.sources.openaq_archive import file_key, normalise_unit, parse_file, parse_timestamp
from tests.conftest import make_csv_gz, make_ghcnh_parquet


def test_timestamp_offsets_before_and_after_2024_timezone_change():
    # Almaty used UTC+6 until March 2024, UTC+5 after. Both must land on the right UTC instant.
    assert parse_timestamp("2020-12-15T01:00:00+06:00") == datetime(2020, 12, 14, 19, tzinfo=UTC)
    assert parse_timestamp("2025-01-15T01:00:00+05:00") == datetime(2025, 1, 14, 20, tzinfo=UTC)


def test_naive_or_garbage_timestamp_is_refused_not_guessed():
    assert parse_timestamp("2025-01-15T01:00:00") is None
    assert parse_timestamp("yesterday") is None


def test_unit_normalisation():
    assert normalise_unit("pm25", "µg/m³", "12.5") == (12.5, "ug/m3", None)
    assert normalise_unit("no2", "ppm", "0.021") == (21.0, "ppb", None)
    assert normalise_unit("co", "ppb", "500") == (0.5, "ppm", None)
    # mass <-> mixing ratio needs temperature and pressure: refuse rather than assume
    assert normalise_unit("no2", "µg/m³", "40")[2] == "unit_unconvertible"
    assert normalise_unit("pm25", "furlongs", "3")[2] == "unknown_unit"
    assert normalise_unit("pm25", "µg/m³", "n/a")[2] == "unparseable_value"


def test_a_value_that_overflows_when_scaled_is_refused():
    assert normalise_unit("no2", "ppm", "1.797693134862316e+305") == (None, "ppb", "unparseable_value")


def test_parse_file_keeps_raw_and_skips_non_pollutants():
    content = make_csv_gz(
        [
            '8876,25903,"Almaty-8876","2025-01-15T01:00:00+05:00","43.252855","76.93118","pm25","µg/m³","0"',
            '3243331,1,"x","2025-06-01T01:00:00+05:00","43.2","76.9","temperature","c","12.9"',
            '8876,25903,"Almaty-8876","2025-01-15T02:00:00","43.252855","76.93118","pm25","µg/m³","7"',
        ]
    )
    rows = parse_file(content)
    assert len(rows) == 2  # temperature skipped, not rejected
    zero, naive = rows
    assert zero.value == 0.0 and zero.reject_reason is None  # zero is a reading, not missing
    assert zero.raw_value == "0" and zero.raw_unit == "µg/m³"
    assert zero.raw_timestamp == "2025-01-15T01:00:00+05:00"
    assert naive.reject_reason == "bad_timestamp"


def test_file_key_layout():
    from datetime import date

    assert file_key(8876, date(2025, 1, 5)) == (
        "records/csv.gz/locationid=8876/year=2025/month=01/location-8876-20250105.csv.gz"
    )


def test_ghcnh_clean_rules():
    assert ghcnh._clean("wind_direction_deg", "999", None) is None  # variable, not a bearing
    assert ghcnh._clean("wind_direction_deg", "010", None) == 10.0
    assert ghcnh._clean("temperature_c", -1.6, "3") is None  # erroneous QC code
    assert ghcnh._clean("temperature_c", -1.6, "1") == -1.6
    assert ghcnh._clean("temperature_c", 80.0, None) is None  # implausible
    assert ghcnh._clean("pressure_hpa", np.nan, None) is None


def test_ghcnh_suspect_codes_2_and_6_are_dropped_but_kept_raw():
    content = make_ghcnh_parquet(
        [
            {"DATE": "2025-01-15T00:00:00", "temperature": -5.0, "temperature_Quality_Code": "2"},
            {"DATE": "2025-01-15T03:00:00", "temperature": -4.0, "temperature_Quality_Code": "6"},
            {"DATE": "2025-01-15T06:00:00", "temperature": -3.0, "temperature_Quality_Code": "1"},
        ]
    )
    meta, rows = ghcnh.parse(content)
    assert meta.elevation_m == 847.0
    assert [r.values["temperature_c"] for r in rows] == [None, None, -3.0]
    assert [r.raw["temperature"] for r in rows] == ["-5.0", "-4.0", "-3.0"]
    assert [r.raw["temperature_qc"] for r in rows] == ["2", "6", "1"]


def test_archive_file_over_the_size_cap_is_refused(monkeypatch):
    import gzip

    import pytest

    from qalaair.sources import openaq_archive

    monkeypatch.setattr(openaq_archive, "MAX_DECOMPRESSED_BYTES", 1000)
    with pytest.raises(openaq_archive.FileTooLarge):
        parse_file(gzip.compress(b"x" * 5000))
