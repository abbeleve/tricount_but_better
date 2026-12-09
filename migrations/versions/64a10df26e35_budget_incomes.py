"""Record income separately from expenses and settlements."""

import sqlalchemy as sa
from alembic import op

revision = "64a10df26e35"
down_revision = "b6f14a209d73"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "budget_incomes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "team_id", sa.Uuid(), sa.ForeignKey("teams.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("received_at", sa.Date(), nullable=False),
        sa.CheckConstraint("amount > 0", name="ck_budget_income_positive"),
    )
    op.create_index("ix_budget_income_team_date", "budget_incomes", ["team_id", "received_at"])


def downgrade() -> None:
    op.drop_table("budget_incomes")
