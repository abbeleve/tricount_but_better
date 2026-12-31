"""SQLAlchemy ORM models.

Money is stored as ``BigInteger`` minor units (see ``money.py``). Types are kept
dialect-agnostic so the suite can run on SQLite while production runs Postgres.
"""

from __future__ import annotations

import enum
import uuid
from datetime import UTC, date, datetime
from decimal import Decimal

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.ext.hybrid import hybrid_property
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def _uuid() -> uuid.UUID:
    return uuid.uuid4()


def _now() -> datetime:
    return datetime.now(UTC)


class Base(DeclarativeBase):
    pass


class TeamRole(enum.StrEnum):
    owner = "owner"
    member = "member"


class SplitMode(enum.StrEnum):
    """How an expense's shares are derived."""

    total = "total"  # one lump sum split by weights across members
    items = "items"  # per-line-item shares, rolled up into ExpenseShare


class ExpenseSource(enum.StrEnum):
    manual = "manual"
    receipt = "receipt"


class ReceiptStatus(enum.StrEnum):
    pending = "pending"
    processing = "processing"
    parsed = "parsed"
    failed = "failed"


class NotificationKind(enum.StrEnum):
    expense_created = "expense_created"


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(80))
    password_hash: Mapped[str] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # The glass look and its palette, as the client last saved it. NULL means
    # the defaults; ``schemas.Appearance`` validates it in both directions.
    appearance: Mapped[dict | None] = mapped_column(JSON)

    memberships: Mapped[list[TeamMember]] = relationship(back_populates="user")


class Team(Base):
    __tablename__ = "teams"
    __table_args__ = (
        UniqueConstraint("parent_team_id", "personal_owner_id", name="uq_personal_ledger"),
        CheckConstraint(
            "(parent_team_id IS NULL) = (personal_owner_id IS NULL)",
            name="ck_personal_ledger_owner",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(120))
    currency: Mapped[str] = mapped_column(String(3), default="RUB")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    # A personal ledger reuses the same expense/catalog services, but has its
    # own namespace and exactly one member. No purchase data enters the parent.
    parent_team_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("teams.id", ondelete="CASCADE")
    )
    personal_owner_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE")
    )

    members: Mapped[list[TeamMember]] = relationship(
        back_populates="team", cascade="all, delete-orphan"
    )
    categories: Mapped[list[Category]] = relationship(
        back_populates="team", cascade="all, delete-orphan"
    )
    expenses: Mapped[list[Expense]] = relationship(
        back_populates="team", cascade="all, delete-orphan"
    )
    planned_expenses: Mapped[list[PlannedExpense]] = relationship(
        back_populates="team", cascade="all, delete-orphan"
    )
    shops: Mapped[list[Shop]] = relationship(back_populates="team", cascade="all, delete-orphan")
    products: Mapped[list[Product]] = relationship(
        back_populates="team", cascade="all, delete-orphan"
    )


class TeamMember(Base):
    __tablename__ = "team_members"
    __table_args__ = (UniqueConstraint("team_id", "user_id", name="uq_team_member"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    team_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teams.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    role: Mapped[TeamRole] = mapped_column(String(16), default=TeamRole.member)
    # Baseline share weight, pre-filled when splitting "across everyone".
    default_weight: Mapped[Decimal] = mapped_column(Numeric(10, 4), default=Decimal(1))
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    team: Mapped[Team] = relationship(back_populates="members")
    user: Mapped[User] = relationship(back_populates="memberships")


class Invite(Base):
    __tablename__ = "invites"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    team_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teams.id", ondelete="CASCADE"), index=True
    )
    code: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    max_uses: Mapped[int | None] = mapped_column(Integer)
    use_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    team: Mapped[Team] = relationship()


class Category(Base):
    __tablename__ = "categories"
    __table_args__ = (UniqueConstraint("team_id", "name", name="uq_category_name"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    team_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teams.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(60))
    emoji: Mapped[str] = mapped_column(String(8), default="")
    color: Mapped[str] = mapped_column(String(9), default="")
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")

    team: Mapped[Team] = relationship(back_populates="categories")


class Shop(Base):
    """A place the team buys from. What goods cost is remembered per shop.

    ``key`` is ``catalog.shop_key(name)``: the comparison form, so "Пятёрочка"
    and "ПЯТЕРОЧКА" are one shop. ``aliases`` are other names receipts print for
    it -- often the legal entity -- learned when someone confirms which shop a
    scanned receipt came from, so the next scan matches without asking.
    """

    __tablename__ = "shops"
    __table_args__ = (UniqueConstraint("team_id", "key", name="uq_shop_key"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    team_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teams.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(120))
    key: Mapped[str] = mapped_column(String(120))
    address: Mapped[str] = mapped_column(String(240), default="")
    aliases: Mapped[list[str]] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    team: Mapped[Team] = relationship(back_populates="shops")


class Product(Base):
    """One good the team buys, so its price can be compared between shops.

    ``key`` is ``catalog.name_key(name)``; it is unique per team, so two
    receipts that name a good the same way land on the same product.

    The levels -- ``kind`` down to ``size`` -- describe the good from general to
    specific, as the model read it off the first line linked to it. They match
    a line whose printed name is new: "КГ БАНАНЫ К" is still bananas by weight.
    ``size`` is in grams, millilitres or pieces (``size_unit``).
    """

    __tablename__ = "products"
    __table_args__ = (
        UniqueConstraint("team_id", "key", name="uq_product_key"),
        Index("ix_product_team_kind", "team_id", "kind_key"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    team_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teams.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(200))
    key: Mapped[str] = mapped_column(String(200))
    kind: Mapped[str | None] = mapped_column(String(80))
    kind_key: Mapped[str | None] = mapped_column(String(80))
    variety: Mapped[str | None] = mapped_column(String(120))
    brand: Mapped[str | None] = mapped_column(String(80))
    size: Mapped[Decimal | None] = mapped_column(Numeric(12, 3))
    size_unit: Mapped[str | None] = mapped_column(String(3))
    by_weight: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    team: Mapped[Team] = relationship(back_populates="products")
    aliases: Mapped[list[ProductAlias]] = relationship(
        back_populates="product", cascade="all, delete-orphan"
    )
    prices: Mapped[list[ShopPrice]] = relationship(
        back_populates="product", cascade="all, delete-orphan"
    )


class ProductAlias(Base):
    """How one shop's receipts print a product.

    A till prints the same good the same way every time, so once a line is
    linked to a product, the next receipt from that shop links it unasked.
    """

    __tablename__ = "product_aliases"
    __table_args__ = (UniqueConstraint("shop_id", "key", name="uq_product_alias"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    product_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), index=True
    )
    shop_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("shops.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(200))
    key: Mapped[str] = mapped_column(String(200))

    product: Mapped[Product] = relationship(back_populates="aliases")


class ShopPrice(Base):
    """The price the team has accepted for one product at one shop.

    Receipt lines are what was *paid*; this is what the shop *charges*. They
    are kept apart on purpose: a new price on a receipt only replaces this one
    when someone says so, and a sale price sits next to the regular price with
    an end date instead of overwriting it. ``reviewed_*`` is the newest receipt
    price someone has already answered for, so the same receipt never asks twice.
    ``*_expense_id`` is the expense whose receipt brought each price in; it is
    empty for a price typed in or read off a screenshot, and once the expense is
    deleted. Prices are per unit (a piece, or a kilogram for weighed goods), in
    minor units.
    """

    __tablename__ = "shop_prices"
    __table_args__ = (UniqueConstraint("product_id", "shop_id", name="uq_shop_price"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    product_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), index=True
    )
    shop_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("shops.id", ondelete="CASCADE"), index=True
    )
    regular_price: Mapped[int | None] = mapped_column(BigInteger)
    regular_on: Mapped[date | None] = mapped_column(Date)
    regular_expense_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("expenses.id", ondelete="SET NULL")
    )
    sale_price: Mapped[int | None] = mapped_column(BigInteger)
    sale_on: Mapped[date | None] = mapped_column(Date)
    sale_until: Mapped[date | None] = mapped_column(Date)
    sale_expense_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("expenses.id", ondelete="SET NULL")
    )
    reviewed_on: Mapped[date | None] = mapped_column(Date)
    reviewed_price: Mapped[int | None] = mapped_column(BigInteger)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now
    )

    product: Mapped[Product] = relationship(back_populates="prices")
    shop: Mapped[Shop] = relationship()


class BudgetIncome(Base):
    __tablename__ = "budget_incomes"
    __table_args__ = (
        Index("ix_budget_income_team_date", "team_id", "received_at"),
        CheckConstraint("amount > 0", name="ck_budget_income_positive"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    team_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(160))
    amount: Mapped[int] = mapped_column(BigInteger)
    received_at: Mapped[date] = mapped_column(Date)


class PlannedExpense(Base):
    """A shopping list awaiting a purchase; it has no ledger shares."""

    __tablename__ = "planned_expenses"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    team_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teams.id", ondelete="CASCADE"), index=True
    )
    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    category_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("categories.id", ondelete="SET NULL")
    )
    title: Mapped[str] = mapped_column(String(160))
    note: Mapped[str] = mapped_column(Text, default="")
    # Each entry is {name: str, total: int | None}. No amount is required yet.
    items: Mapped[list[dict]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now
    )

    team: Mapped[Team] = relationship(back_populates="planned_expenses")


class Expense(Base):
    __tablename__ = "expenses"
    __table_args__ = (
        Index("ix_expense_team_date", "team_id", "spent_at"),
        CheckConstraint(
            "(payer_id IS NULL) <> (payer_guest_name IS NULL)", name="ck_expense_payer"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    team_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teams.id", ondelete="CASCADE"), index=True
    )
    payer_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), index=True)
    # A guest can cover the entire bill without consuming any of it.
    payer_guest_name: Mapped[str | None] = mapped_column(String(80))
    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    category_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("categories.id", ondelete="SET NULL")
    )
    shop_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("shops.id", ondelete="SET NULL"), index=True
    )

    title: Mapped[str] = mapped_column(String(160))
    note: Mapped[str] = mapped_column(Text, default="")
    currency: Mapped[str] = mapped_column(String(3))
    total: Mapped[int] = mapped_column(BigInteger)
    spent_at: Mapped[date] = mapped_column(Date)
    split_mode: Mapped[SplitMode] = mapped_column(String(16), default=SplitMode.total)
    source: Mapped[ExpenseSource] = mapped_column(String(16), default=ExpenseSource.manual)
    receipt_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("receipts.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now
    )

    team: Mapped[Team] = relationship(back_populates="expenses")
    payer: Mapped[User | None] = relationship(foreign_keys=[payer_id])
    category: Mapped[Category | None] = relationship()
    shop: Mapped[Shop | None] = relationship()
    items: Mapped[list[ExpenseItem]] = relationship(
        back_populates="expense",
        cascade="all, delete-orphan",
        order_by="ExpenseItem.position",
    )
    shares: Mapped[list[ExpenseShare]] = relationship(
        back_populates="expense", cascade="all, delete-orphan", order_by="ExpenseShare.position"
    )
    reactions: Mapped[list[ExpenseReaction]] = relationship(viewonly=True)

    def is_direct_share(self, share: ExpenseShare) -> bool:
        # Two members have no guest name. A guest paying for themselves has
        # the same name on both sides. Neither creates a direct guest debt.
        return share.guest_name != self.payer_guest_name


class ExpenseItem(Base):
    """A single line of a receipt. Only present when ``split_mode == items``."""

    __tablename__ = "expense_items"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    expense_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("expenses.id", ondelete="CASCADE"), index=True
    )
    position: Mapped[int] = mapped_column(Integer, default=0)
    name: Mapped[str] = mapped_column(String(200))
    quantity: Mapped[Decimal] = mapped_column(Numeric(12, 3), default=Decimal(1))
    unit_price: Mapped[int] = mapped_column(BigInteger, default=0)
    total: Mapped[int] = mapped_column(BigInteger)
    category_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("categories.id", ondelete="SET NULL")
    )
    # Price tracking. With the expense's shop, a linked line is one observation
    # of what this product cost there. ``regular_unit_price`` is the undiscounted
    # price a receipt printed against a discounted line, when it printed one.
    product_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("products.id", ondelete="SET NULL"), index=True
    )
    on_sale: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0")
    regular_unit_price: Mapped[int | None] = mapped_column(BigInteger)

    expense: Mapped[Expense] = relationship(back_populates="items")
    shares: Mapped[list[ItemShare]] = relationship(
        back_populates="item", cascade="all, delete-orphan", order_by="ItemShare.position"
    )


class _Participant:
    """A member or a name scoped to this receipt. Order breaks rounding ties."""

    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    guest_name: Mapped[str | None] = mapped_column(String(80))
    position: Mapped[int] = mapped_column(Integer, default=0, server_default="0")

    @property
    def participant(self) -> uuid.UUID | str:
        if self.guest_name is not None:
            return self.guest_name
        assert self.user_id is not None
        return self.user_id

    @participant.setter
    def participant(self, value: uuid.UUID | str) -> None:
        self.user_id = value if isinstance(value, uuid.UUID) else None
        self.guest_name = value if isinstance(value, str) else None


class ItemShare(_Participant, Base):
    """Who is on the hook for one receipt line, and by how much."""

    __tablename__ = "item_shares"
    __table_args__ = (
        UniqueConstraint("item_id", "user_id", name="uq_item_share"),
        UniqueConstraint("item_id", "guest_name", name="uq_item_guest"),
        CheckConstraint("(user_id IS NULL) <> (guest_name IS NULL)", name="ck_item_participant"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("expense_items.id", ondelete="CASCADE"), index=True
    )
    weight: Mapped[Decimal] = mapped_column(Numeric(10, 4), default=Decimal(1))
    amount: Mapped[int] = mapped_column(BigInteger, default=0)

    item: Mapped[ExpenseItem] = relationship(back_populates="shares")


class ExpenseShare(_Participant, Base):
    """Canonical per-participant ledger row. Always the rollup of the whole expense.

    For ``split_mode == items`` these rows are *derived* from ``ItemShare`` and
    recomputed on every write, so balance queries never need to know which mode
    an expense used.
    """

    __tablename__ = "expense_shares"
    __table_args__ = (
        Index("ix_expense_shares_user_id", "user_id"),
        UniqueConstraint("expense_id", "user_id", name="uq_expense_share"),
        UniqueConstraint("expense_id", "guest_name", name="uq_expense_guest"),
        CheckConstraint("(user_id IS NULL) <> (guest_name IS NULL)", name="ck_expense_participant"),
        CheckConstraint("guest_name IS NOT NULL OR guest_paid = 0", name="ck_guest_payment"),
        CheckConstraint("user_id IS NOT NULL OR paid_to_guest = 0", name="ck_paid_to_guest"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    expense_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("expenses.id", ondelete="CASCADE"), index=True
    )
    # Signed amount already returned to the payer. If a receipt is corrected
    # later, the difference remains outstanding, including overpayments.
    guest_paid: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    # The reciprocal case: a member reimburses a guest. The two constraints
    # above ensure at most one amount can be non-zero on any one share.
    paid_to_guest: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    weight: Mapped[Decimal | None] = mapped_column(Numeric(10, 4))
    amount: Mapped[int] = mapped_column(BigInteger)

    expense: Mapped[Expense] = relationship(back_populates="shares")
    user: Mapped[User | None] = relationship()

    @hybrid_property
    def direct_paid(self) -> int:
        return self.guest_paid + self.paid_to_guest


class GuestPayment(Base):
    """Undo history for a receipt-local payment involving a guest.

    Editing replaces share IDs. The receipt and the consumer (member id or
    guest name) identify the payment through a re-split.
    """

    __tablename__ = "guest_payments"
    __table_args__ = (
        Index("ix_guest_payments_receipt", "expense_id", "guest_name", "created_at"),
        CheckConstraint("paid <> previous_paid", name="ck_guest_payment_change"),
        CheckConstraint("(user_id IS NULL) <> (guest_name IS NULL)", name="ck_payment_participant"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    expense_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("expenses.id", ondelete="CASCADE"))
    guest_name: Mapped[str | None] = mapped_column(String(80))
    user_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    previous_paid: Mapped[int] = mapped_column(BigInteger)
    paid: Mapped[int] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class Settlement(Base):
    """A real-world payback: ``from_user`` handed ``to_user`` some money."""

    __tablename__ = "settlements"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    team_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teams.id", ondelete="CASCADE"), index=True
    )
    from_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    to_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    amount: Mapped[int] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(String(3))
    note: Mapped[str] = mapped_column(Text, default="")
    settled_at: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class Notification(Base):
    """News for one member about something another member did in a team.

    ``data`` is a snapshot taken when it happened (an expense's title, total and
    the recipient's share), so it reads the same after the expense is edited.
    Deleting the expense deletes its notifications: a link to nothing is noise.
    """

    __tablename__ = "notifications"
    __table_args__ = (Index("ix_notification_user_created", "user_id", "created_at"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    team_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teams.id", ondelete="CASCADE"), index=True
    )
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    expense_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("expenses.id", ondelete="CASCADE"), index=True
    )
    kind: Mapped[NotificationKind] = mapped_column(String(32))
    data: Mapped[dict] = mapped_column(JSON)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    team: Mapped[Team] = relationship()
    actor: Mapped[User | None] = relationship(foreign_keys=[actor_id])


class PushSubscription(Base):
    """One browser's Web Push endpoint, delivering one user's notifications.

    The endpoint is unique: when someone else signs in on the same browser and
    turns notifications on, the row moves to them instead of being duplicated.
    """

    __tablename__ = "push_subscriptions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    endpoint: Mapped[str] = mapped_column(String(2048), unique=True)
    p256dh: Mapped[str] = mapped_column(String(255))
    auth: Mapped[str] = mapped_column(String(255))
    # The language this device shows the app in; push text is written in it.
    language: Mapped[str] = mapped_column(String(8), default="en")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class ReceiptScanCount(Base):
    """Only successful shared scan counts. No photos, OCR data or individual events."""

    __tablename__ = "receipt_scan_counts"

    membership_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("team_members.id", ondelete="CASCADE"), primary_key=True
    )
    month: Mapped[date] = mapped_column(Date, primary_key=True)
    count: Mapped[int] = mapped_column(Integer)


class Receipt(Base):
    __tablename__ = "receipts"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    team_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("teams.id", ondelete="CASCADE"), index=True
    )
    uploaded_by_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    status: Mapped[ReceiptStatus] = mapped_column(String(16), default=ReceiptStatus.pending)
    parsed: Mapped[dict | None] = mapped_column(JSON)
    error: Mapped[str | None] = mapped_column(Text)
    cost_usd: Mapped[Decimal | None] = mapped_column(Numeric(10, 6))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    images: Mapped[list[ReceiptImage]] = relationship(
        back_populates="receipt", cascade="all, delete-orphan"
    )


class ReceiptImage(Base):
    __tablename__ = "receipt_images"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=_uuid)
    receipt_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("receipts.id", ondelete="CASCADE"), index=True
    )
    path: Mapped[str] = mapped_column(String(500))
    media_type: Mapped[str] = mapped_column(String(60))
    size_bytes: Mapped[int] = mapped_column(Integer)

    receipt: Mapped[Receipt] = relationship(back_populates="images")


class ExpenseReaction(Base):
    """One reaction per member and purchase, removed when either goes away."""

    __tablename__ = "expense_reactions"
    __table_args__ = (
        CheckConstraint("emoji IN ('💀', '🤨', '🔥', '🗿')", name="ck_expense_reaction_emoji"),
    )

    expense_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("expenses.id", ondelete="CASCADE"), primary_key=True
    )
    member_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("team_members.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    emoji: Mapped[str] = mapped_column(String(8))
