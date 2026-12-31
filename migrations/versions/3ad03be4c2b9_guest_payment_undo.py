"""Keep a receipt's guest payment changes for undo."""

import sqlalchemy as sa
from alembic import op

revision = "3ad03be4c2b9"
down_revision = "af492c8e21b6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "guest_payments",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "expense_id",
            sa.Uuid(),
            sa.ForeignKey("expenses.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("guest_name", sa.String(80), nullable=False),
        sa.Column("previous_paid", sa.BigInteger(), nullable=False),
        sa.Column("paid", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("paid <> previous_paid", name="ck_guest_payment_change"),
    )
    op.create_index(
        "ix_guest_payments_receipt", "guest_payments", ["expense_id", "guest_name", "created_at"]
    )


def downgrade() -> None:
    # Actual payment totals remain on expense_shares.
    op.drop_table("guest_payments")
