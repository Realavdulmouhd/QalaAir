"""Add the sensor_stats materialized view.

Revision ID: 3e0ee535755d
Revises: 31510ca40d58
"""

from collections.abc import Sequence

from alembic import op

revision: str = "3e0ee535755d"
down_revision: str | None = "31510ca40d58"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Per-sensor summary so station and quality listings do not scan every measurement."""
    op.execute(
        """
        create materialized view sensor_stats as
        select m.sensor_id,
               count(*) as n,
               count(*) filter (where m.quality_flag = 'valid') as n_valid,
               count(*) filter (where m.quality_flag = 'suspect') as n_suspect,
               count(*) filter (where m.quality_flag = 'invalid') as n_invalid,
               count(distinct date_trunc('hour', m.measured_at))
                   filter (where m.quality_flag <> 'invalid') as hours_with_data,
               min(m.measured_at) as first_at,
               max(m.measured_at) as last_at
        from measurement m group by m.sensor_id
        """
    )
    op.execute("create unique index ix_sensor_stats_sensor on sensor_stats (sensor_id)")


def downgrade() -> None:
    op.execute("drop materialized view if exists sensor_stats")
