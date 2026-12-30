"""Allow receipt-local guests alongside members in the existing split."""

import sqlalchemy as sa
from alembic import op

revision = "af492c8e21b6"
down_revision = "98c76dab140f"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for kind in ("expense", "item"):
        with op.batch_alter_table(f"{kind}_shares") as batch:
            batch.alter_column("user_id", existing_type=sa.Uuid(), nullable=True)
            batch.add_column(sa.Column("guest_name", sa.String(80)))
            batch.add_column(
                sa.Column("position", sa.Integer(), nullable=False, server_default="0")
            )
            batch.create_unique_constraint(f"uq_{kind}_guest", [f"{kind}_id", "guest_name"])
            batch.create_check_constraint(
                f"ck_{kind}_participant", "(user_id IS NULL) <> (guest_name IS NULL)"
            )
            if kind == "expense":
                batch.add_column(
                    sa.Column("guest_paid", sa.BigInteger(), nullable=False, server_default="0")
                )
                batch.create_check_constraint(
                    "ck_guest_payment", "guest_name IS NOT NULL OR guest_paid = 0"
                )


def downgrade() -> None:
    # An older server would count guest money as a debt of the other members.
    for kind in ("expense", "item"):
        if op.get_bind().scalar(
            sa.text(f"SELECT 1 FROM {kind}_shares WHERE guest_name IS NOT NULL LIMIT 1")
        ):
            raise RuntimeError("Remove expense guests before downgrading this migration")
    for kind in ("expense", "item"):
        with op.batch_alter_table(f"{kind}_shares") as batch:
            if kind == "expense":
                batch.drop_constraint("ck_guest_payment", type_="check")
                batch.drop_column("guest_paid")
            batch.drop_constraint(f"ck_{kind}_participant", type_="check")
            batch.drop_constraint(f"uq_{kind}_guest", type_="unique")
            batch.drop_column("position")
            batch.drop_column("guest_name")
            batch.alter_column("user_id", existing_type=sa.Uuid(), nullable=False)
