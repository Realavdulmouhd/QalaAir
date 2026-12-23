"""Add last_valid_at to sensor_stats.

Freshness must come from the newest reading that is not invalid: a failing sensor that keeps
sending impossible values is not live.

Revision ID: a7c2e91f4b10
Revises: 3e0ee535755d
"""

from collections.abc import Sequence

from alembic import op

revision: str = "a7c2e91f4b10"
down_revision: str | None = "3e0ee535755d"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_COLUMNS = """
    select m.sensor_id,
           count(*) as n,
           count(*) filter (where m.quality_flag = 'valid') as n_valid,
           count(*) filter (where m.quality_flag = 'suspect') as n_suspect,
           count(*) filter (where m.quality_flag = 'invalid') as n_invalid,
           count(distinct date_trunc('hour', m.measured_at))
               filter (where m.quality_flag <> 'invalid') as hours_with_data,
           min(m.measured_at) as first_at,
           max(m.measured_at) as last_at{extra}
    from measurement m group by m.sensor_id
"""


def _recreate(extra: str) -> None:
    op.execute("drop materialized view if exists sensor_stats")
    op.execute("create materialized view sensor_stats as " + _COLUMNS.format(extra=extra))
    op.execute("create unique index ix_sensor_stats_sensor on sensor_stats (sensor_id)")


def upgrade() -> None:
    _recreate(",\n           max(m.measured_at) filter (where m.quality_flag <> 'invalid') as last_valid_at")


def downgrade() -> None:
    _recreate("")
