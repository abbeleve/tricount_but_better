"""Allow one receipt-local guest to pay for members and other guests."""

import sqlalchemy as sa
from alembic import op

revision = "51cd7ef94d12"
down_revision = "3ad03be4c2b9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("expenses") as batch:
        batch.alter_column("payer_id", existing_type=sa.Uuid(), nullable=True)
        batch.add_column(sa.Column("payer_guest_name", sa.String(80)))
        batch.create_check_constraint(
            "ck_expense_payer", "(payer_id IS NULL) <> (payer_guest_name IS NULL)"
        )
    with op.batch_alter_table("expense_shares") as batch:
        batch.add_column(
            sa.Column("paid_to_guest", sa.BigInteger(), nullable=False, server_default="0")
        )
        batch.create_check_constraint(
            "ck_paid_to_guest", "user_id IS NOT NULL OR paid_to_guest = 0"
        )
    with op.batch_alter_table("guest_payments") as batch:
        batch.alter_column("guest_name", existing_type=sa.String(80), nullable=True)
        batch.add_column(sa.Column("user_id", sa.Uuid()))
        batch.create_foreign_key(
            "fk_guest_payment_user", "users", ["user_id"], ["id"], ondelete="CASCADE"
        )
        batch.create_check_constraint(
            "ck_payment_participant", "(user_id IS NULL) <> (guest_name IS NULL)"
        )


def downgrade() -> None:
    if op.get_bind().scalar(sa.text("SELECT 1 FROM expenses WHERE payer_id IS NULL LIMIT 1")):
        raise RuntimeError("Remove guest payers before downgrading this migration")
    with op.batch_alter_table("guest_payments") as batch:
        batch.drop_constraint("ck_payment_participant", type_="check")
        batch.drop_constraint("fk_guest_payment_user", type_="foreignkey")
        batch.drop_column("user_id")
        batch.alter_column("guest_name", existing_type=sa.String(80), nullable=False)
    with op.batch_alter_table("expense_shares") as batch:
        batch.drop_constraint("ck_paid_to_guest", type_="check")
        batch.drop_column("paid_to_guest")
    with op.batch_alter_table("expenses") as batch:
        batch.drop_constraint("ck_expense_payer", type_="check")
        batch.drop_column("payer_guest_name")
        batch.alter_column("payer_id", existing_type=sa.Uuid(), nullable=False)
