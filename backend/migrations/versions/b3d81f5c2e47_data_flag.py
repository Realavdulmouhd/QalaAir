"""Add data_flag: the spike, flatline, impossible and divergence flags.

Flags sit in their own table and point at a sensor and an hour. Measurements are never changed.

Revision ID: b3d81f5c2e47
Revises: a7c2e91f4b10
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "b3d81f5c2e47"
down_revision: str | None = "a7c2e91f4b10"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "data_flag",
        sa.Column("id", sa.BigInteger(), nullable=False),
        sa.Column("sensor_id", sa.Integer(), nullable=False),
        sa.Column("hour", sa.DateTime(timezone=True), nullable=False),
        sa.Column("rule", sa.String(length=16), nullable=False),
        sa.Column("value", sa.Float(), nullable=True),
        sa.Column("score", sa.Float(), nullable=True),
        sa.Column("detail", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("detected_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("rule in ('spike', 'flatline', 'impossible', 'divergence')", name="rule_ck"),
        sa.ForeignKeyConstraint(["sensor_id"], ["sensor.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("sensor_id", "hour", "rule"),
    )
    op.create_index("ix_data_flag_hour", "data_flag", ["hour"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_data_flag_hour", table_name="data_flag")
    op.drop_table("data_flag")
