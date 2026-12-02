"""Anonymous counts for the manager's sales report (D-042)."""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "sales_stats",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("at", sa.DateTime, nullable=False),
        sa.Column("session", sa.String(12), nullable=False),
        sa.Column("event", sa.String(16), nullable=False),
        sa.Column("name", sa.String(80), nullable=True),
        sa.Column("detail", sa.String(16), nullable=True),
    )
    op.create_index("ix_sales_stats_at", "sales_stats", ["at"])


def downgrade() -> None:
    op.drop_index("ix_sales_stats_at", "sales_stats")
    op.drop_table("sales_stats")
