"""Property tests for the two parsers that read files from outside the project."""

import math
from datetime import UTC

from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from qalaair.sources import ghcnh
from qalaair.sources.openaq_archive import CANONICAL_UNIT, parse_file
from tests.conftest import make_csv_gz, make_ghcnh_parquet

PARAMETERS = [*CANONICAL_UNIT, "bc", "PM25", ""]
UNITS = ["µg/m³", "ug/m3", "ppm", "ppb", "mg/m3", "", "°C"]
cell = st.text(alphabet=st.characters(blacklist_categories=("Cs",), blacklist_characters='"\r\n'), max_size=12)
value = st.one_of(
    st.floats(allow_nan=True, allow_infinity=True).map(repr),
    st.sampled_from(["nan", "inf", "-inf", "-999", "1e309", "", " 12 ", "0x1A"]),
    cell,
)
timestamp = st.one_of(
    st.datetimes(timezones=st.sampled_from([UTC, None])).map(lambda d: d.isoformat()),
    cell,
)
row = st.tuples(
    st.sampled_from(PARAMETERS), st.sampled_from(UNITS), value, timestamp, st.floats(-90, 90), st.floats(-180, 180)
)


def _csv(rows) -> bytes:
    return make_csv_gz([f'1,2,"x","{ts}","{lat}","{lon}","{p}","{u}","{v}"' for p, u, v, ts, lat, lon in rows])


@settings(max_examples=300, suppress_health_check=[HealthCheck.too_slow])
@given(st.lists(row, max_size=20))
def test_archive_rows_are_finite_or_rejected_and_always_utc(rows):
    for parsed in parse_file(_csv(rows)):
        assert parsed.parameter in CANONICAL_UNIT
        if parsed.reject_reason is None:
            assert parsed.value is not None and math.isfinite(parsed.value)
            assert parsed.unit == CANONICAL_UNIT[parsed.parameter]
        else:
            assert parsed.value is None or parsed.reject_reason == "bad_timestamp"
        if parsed.measured_at is not None:
            assert parsed.measured_at.utcoffset().total_seconds() == 0


qc = st.one_of(st.none(), st.sampled_from(["1", "2", "3", "4", "5", "6", "7", "9", "f", " 2", "2 "]))
reading = st.one_of(st.none(), st.floats(allow_nan=True, allow_infinity=True))


@settings(max_examples=150, suppress_health_check=[HealthCheck.too_slow])
@given(st.lists(st.tuples(st.sampled_from(sorted(ghcnh.FIELDS)), reading, qc), min_size=1, max_size=24))
def test_weather_values_are_plausible_or_null(cells):
    content = make_ghcnh_parquet(
        [
            {"DATE": f"2025-01-15T{i:02d}:00:00", field: v, f"{field}_Quality_Code": code}
            for i, (field, v, code) in enumerate(cells)
        ]
    )
    _, rows = ghcnh.parse(content)
    for parsed, (field, _, code) in zip(rows, cells, strict=True):
        column = ghcnh.FIELDS[field]
        got = parsed.values[column]
        if got is not None:
            lo, hi = ghcnh.PLAUSIBLE[column]
            assert lo <= got <= hi
            assert code is None or code.strip() not in ghcnh.REJECTED_CODES
        assert parsed.observed_at.tzinfo is UTC
