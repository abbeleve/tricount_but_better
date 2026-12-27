"""Count successful group receipt scans per membership and calendar month."""

import sqlalchemy as sa
from alembic import op

revision = "98c76dab140f"
down_revision = "0d8c46f7b3a2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "receipt_scan_counts",
        sa.Column(
            "membership_id",
            sa.Uuid(),
            sa.ForeignKey("team_members.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("month", sa.Date(), primary_key=True),
        sa.Column("count", sa.Integer(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("receipt_scan_counts")
