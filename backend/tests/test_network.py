"""Live checks against the real public sources. Run with: pytest -m network"""

from datetime import date

import pytest

from qalaair.sources import ghcnh, openaq_archive
from qalaair.sources.http import make_client

pytestmark = pytest.mark.network


def test_openaq_archive_reference_file_shape():
    with make_client() as c:
        rows = openaq_archive.fetch_file(
            c, "https://openaq-data-archive.s3.amazonaws.com", openaq_archive.file_key(8876, date(2025, 1, 15))
        )
    assert rows and all(r.parameter == "pm25" and r.unit == "ug/m3" for r in rows)
    assert all(r.measured_at.utcoffset().total_seconds() == 0 for r in rows)


def test_ghcnh_almaty_station_metadata():
    with make_client() as c:
        meta, rows = ghcnh.fetch_year(c, "https://noaa-ghcnh-pds.s3.amazonaws.com", ghcnh.ALMATY_STATION, 2024)
    assert meta.name.upper() == "ALMATY" and abs(meta.lat - 43.23) < 0.05
    assert len(rows) > 2000
