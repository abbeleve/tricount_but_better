"""Store one reaction per team member on a shared purchase."""

import sqlalchemy as sa
from alembic import op

revision = "0d8c46f7b3a2"
down_revision = "64a10df26e35"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "expense_reactions",
        sa.Column(
            "expense_id",
            sa.Uuid(),
            sa.ForeignKey("expenses.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "member_id",
            sa.Uuid(),
            sa.ForeignKey("team_members.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("emoji", sa.String(8), nullable=False),
        sa.CheckConstraint("emoji IN ('💀', '🤨', '🔥', '🗿')", name="ck_expense_reaction_emoji"),
    )
    op.create_index("ix_expense_reactions_member_id", "expense_reactions", ["member_id"])


def downgrade() -> None:
    op.drop_table("expense_reactions")
