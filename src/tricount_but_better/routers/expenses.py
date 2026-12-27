"""Creating, reading and editing expenses."""

from __future__ import annotations

import uuid
from decimal import Decimal

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import selectinload

from ..catalog import (
    levels_from,
    link_products,
    name_key,
    observation_for,
    record_observations,
)
from ..deps import CurrentUser, DbSession, Membership, TeamDep
from ..models import (
    Category,
    Expense,
    ExpenseItem,
    ExpenseReaction,
    ExpenseSource,
    Product,
    Receipt,
    Shop,
    SplitMode,
    Team,
    TeamMember,
)
from ..notifications import deliver_push, notify_expense_created
from ..schemas import (
    ExpenseCreate,
    ExpenseItemOut,
    ExpenseListOut,
    ExpenseOut,
    ExpenseUpdate,
    PriceChangeOut,
    ReactionIn,
    ReactionsOut,
    ShareIn,
    ShareOut,
)
from ..services import SplitError, apply_item_splits, apply_total_split, build_item_shares
from .products import price_changes

router = APIRouter(prefix="/teams/{team_id}/expenses", tags=["expenses"])


def _member_ids(session: DbSession, team_id: uuid.UUID) -> set[uuid.UUID]:
    return set(
        session.scalars(select(TeamMember.user_id).where(TeamMember.team_id == team_id)).all()
    )


def _reactions(expense: Expense, member_id: uuid.UUID) -> ReactionsOut:
    summary = ReactionsOut()
    for reaction in expense.reactions:
        summary.counts[reaction.emoji] = summary.counts.get(reaction.emoji, 0) + 1
        if reaction.member_id == member_id:
            summary.mine = reaction.emoji
    return summary


def _serialise(
    expense: Expense,
    changes: list[PriceChangeOut] | None = None,
    *,
    member_id: uuid.UUID | None = None,
) -> ExpenseOut:
    return ExpenseOut(
        id=expense.id,
        team_id=expense.team_id,
        title=expense.title,
        note=expense.note,
        currency=expense.currency,
        total=expense.total,
        spent_at=expense.spent_at,
        payer_id=expense.payer_id,
        category_id=expense.category_id,
        shop_id=expense.shop_id,
        split_mode=expense.split_mode,
        source=expense.source,
        receipt_id=expense.receipt_id,
        created_at=expense.created_at,
        reactions=_reactions(expense, member_id) if member_id else ReactionsOut(),
        shares=[
            ShareOut(user_id=s.user_id, amount=s.amount, weight=s.weight) for s in expense.shares
        ],
        items=[
            ExpenseItemOut(
                id=item.id,
                name=item.name,
                quantity=item.quantity,
                unit_price=item.unit_price,
                total=item.total,
                category_id=item.category_id,
                shares=[
                    ShareOut(user_id=s.user_id, amount=s.amount, weight=s.weight)
                    for s in item.shares
                ],
                product_id=item.product_id,
                on_sale=item.on_sale,
                regular_unit_price=item.regular_unit_price,
            )
            for item in expense.items
        ],
        price_changes=changes or [],
    )


def _apply(
    session: DbSession,
    expense: Expense,
    payload: ExpenseCreate | ExpenseUpdate,
    member_ids: set[uuid.UUID],
    team_id: uuid.UUID,
) -> None:
    """Validate a payload against team membership and write it onto ``expense``."""
    team = session.get(Team, team_id)
    if team is not None and team.personal_owner_id is not None:
        # Personal expenses always belong entirely to the authenticated owner,
        # including lines read from a receipt or restored from an old draft.
        shares = [ShareIn(user_id=team.personal_owner_id)]
        payload = payload.model_copy(
            update={
                "payer_id": team.personal_owner_id,
                "shares": shares,
                "items": [item.model_copy(update={"shares": shares}) for item in payload.items],
            }
        )
    if payload.payer_id not in member_ids:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "the payer is not in this team")

    referenced = {payload.category_id} | {i.category_id for i in payload.items}
    referenced.discard(None)
    if referenced:
        valid = set(
            session.scalars(
                select(Category.id).where(Category.team_id == team_id, Category.id.in_(referenced))
            ).all()
        )
        if unknown := referenced - valid:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                f"unknown category: {next(iter(unknown))}",
            )

    if payload.shop_id is not None:
        shop = session.get(Shop, payload.shop_id)
        if shop is None or shop.team_id != team_id:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "unknown shop")
    products = {i.product_id for i in payload.items if i.product_id is not None}
    if products:
        valid = set(
            session.scalars(
                select(Product.id).where(Product.team_id == team_id, Product.id.in_(products))
            ).all()
        )
        if unknown := products - valid:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                f"unknown product: {next(iter(unknown))}",
            )

    expense.title = payload.title.strip()
    expense.note = payload.note
    expense.spent_at = payload.spent_at
    expense.payer_id = payload.payer_id
    expense.category_id = payload.category_id
    expense.shop_id = payload.shop_id

    try:
        if payload.split_mode is SplitMode.total:
            _reject_outsiders({s.user_id for s in payload.shares}, member_ids)
            assert payload.total is not None  # guaranteed by the schema validator
            expense.total = payload.total
            expense.items = []
            apply_total_split(expense, {s.user_id: Decimal(s.weight) for s in payload.shares})
        else:
            expense.items = [
                ExpenseItem(
                    position=index,
                    name=item.name.strip(),
                    quantity=item.quantity,
                    unit_price=item.unit_price,
                    total=item.total,
                    category_id=item.category_id,
                    product_id=item.product_id if item.track else None,
                    on_sale=item.on_sale,
                    regular_unit_price=item.regular_unit_price,
                    shares=build_item_shares(
                        {
                            s.user_id: Decimal(s.weight)
                            for s in item.shares
                            if _check(s.user_id, member_ids)
                        }
                    ),
                )
                for index, item in enumerate(payload.items)
            ]
            apply_item_splits(expense)
    except SplitError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc


def track_prices(
    session: DbSession, expense: Expense, payload: ExpenseCreate | ExpenseUpdate
) -> list[PriceChangeOut]:
    """Link each bought line to a product and fold its price into the shop's.

    Only an itemised expense with a shop tracks anything: a price means little
    without the place it was charged. An unlinked line is matched by how this
    shop's receipts printed it before, then by name; failing both it becomes a
    new product. Returns the prices that differ from the saved ones.
    """
    if expense.shop_id is None or expense.split_mode is not SplitMode.items:
        return []
    shop_id = expense.shop_id
    lines = [
        (item, line)
        for item, line in zip(expense.items, payload.items, strict=True)
        if line.track and item.total > 0 and name_key(item.name)
    ]
    linked = link_products(
        session,
        expense.team_id,
        shop_id,
        [
            (
                item.name,
                item.product_id,
                line.product_name,
                levels_from(**line.levels.model_dump()) if line.levels else None,
            )
            for item, line in lines
        ],
    )
    for (item, _), product_id in zip(lines, linked, strict=True):
        item.product_id = product_id

    seen = [
        observation
        for item, _ in lines
        if (observation := observation_for(item, shop_id, expense.spent_at))
    ]
    pending = record_observations(session, seen)
    session.flush()
    return price_changes(session, expense.team_id, pending)


def _check(user_id: uuid.UUID, member_ids: set[uuid.UUID]) -> bool:
    _reject_outsiders({user_id}, member_ids)
    return True


def _reject_outsiders(user_ids: set[uuid.UUID], member_ids: set[uuid.UUID]) -> None:
    if outsiders := user_ids - member_ids:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            f"{next(iter(outsiders))} is not in this team",
        )


@router.get("", response_model=ExpenseListOut)
def list_expenses(
    membership: Membership,
    session: DbSession,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    category_id: uuid.UUID | None = None,
    payer_id: uuid.UUID | None = None,
    q: str | None = Query(default=None, max_length=120),
) -> ExpenseListOut:
    filters = [Expense.team_id == membership.team_id]
    if category_id is not None:
        filters.append(Expense.category_id == category_id)
    if payer_id is not None:
        filters.append(Expense.payer_id == payer_id)
    if q:
        pattern = f"%{q.strip()}%"
        filters.append(or_(Expense.title.ilike(pattern), Expense.note.ilike(pattern)))

    total_count = session.scalar(select(func.count(Expense.id)).where(*filters)) or 0
    expenses = session.scalars(
        select(Expense)
        .where(*filters)
        .options(
            selectinload(Expense.shares),
            selectinload(Expense.items),
            selectinload(Expense.reactions),
        )
        .order_by(Expense.spent_at.desc(), Expense.created_at.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return ExpenseListOut(
        items=[_serialise(e, member_id=membership.id) for e in expenses], total_count=total_count
    )


@router.post("", response_model=ExpenseOut, status_code=status.HTTP_201_CREATED)
def create_expense(
    payload: ExpenseCreate,
    membership: Membership,
    team: TeamDep,
    user: CurrentUser,
    session: DbSession,
    background: BackgroundTasks,
) -> ExpenseOut:
    if payload.receipt_id is not None:
        receipt = session.get(Receipt, payload.receipt_id)
        if receipt is None or receipt.team_id != team.id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "receipt not found")

    expense = Expense(
        team_id=team.id,
        created_by_id=user.id,
        currency=team.currency,
        total=0,
        receipt_id=payload.receipt_id,
        source=ExpenseSource.receipt if payload.receipt_id else ExpenseSource.manual,
    )
    _apply(session, expense, payload, _member_ids(session, team.id), team.id)
    session.add(expense)
    session.flush()
    changes = track_prices(session, expense, payload)
    notifications = notify_expense_created(session, expense, user)
    session.commit()
    if notifications:
        background.add_task(deliver_push, [n.id for n in notifications])
    return _serialise(expense, changes)


def _get(
    session: DbSession, team_id: uuid.UUID, expense_id: uuid.UUID, *, lock: bool = False
) -> Expense:
    query = select(Expense).where(Expense.id == expense_id, Expense.team_id == team_id)
    expense = session.scalar(query.with_for_update() if lock else query)
    if expense is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "expense not found")
    return expense


@router.get("/{expense_id}", response_model=ExpenseOut)
def get_expense(expense_id: uuid.UUID, membership: Membership, session: DbSession) -> ExpenseOut:
    return _serialise(_get(session, membership.team_id, expense_id), member_id=membership.id)


@router.put("/{expense_id}/reaction", response_model=ReactionsOut)
def set_reaction(
    expense_id: uuid.UUID,
    payload: ReactionIn,
    membership: Membership,
    session: DbSession,
) -> ReactionsOut:
    if membership.team.personal_owner_id is not None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "shared expense not found")
    expense = _get(session, membership.team_id, expense_id, lock=True)
    if expense.payer_id == membership.user_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "cannot react to your own purchase")

    # Replace atomically, using the same operation for adding, changing and removing.
    session.execute(
        delete(ExpenseReaction).where(
            ExpenseReaction.expense_id == expense.id, ExpenseReaction.member_id == membership.id
        )
    )
    if payload.emoji is not None:
        # SQLite takes its write lock on DELETE and ignores SELECT FOR UPDATE.
        # The payer could have changed since the first read.
        if session.get_bind().dialect.name == "sqlite":
            payer = session.scalar(select(Expense.payer_id).where(Expense.id == expense.id))
            if payer is None:
                raise HTTPException(status.HTTP_404_NOT_FOUND, "expense not found")
            if payer == membership.user_id:
                raise HTTPException(status.HTTP_403_FORBIDDEN, "cannot react to your own purchase")
        session.add(
            ExpenseReaction(expense_id=expense.id, member_id=membership.id, emoji=payload.emoji)
        )
    session.commit()
    return _reactions(expense, membership.id)


@router.put("/{expense_id}", response_model=ExpenseOut)
def update_expense(
    expense_id: uuid.UUID,
    payload: ExpenseUpdate,
    membership: Membership,
    team: TeamDep,
    session: DbSession,
) -> ExpenseOut:
    expense = _get(session, team.id, expense_id, lock=True)
    previous_payer = expense.payer_id

    # Drop the old rows and flush the DELETEs before the new ones are inserted.
    # Without this the unit of work emits the INSERTs first and collides with
    # the (expense_id, user_id) unique constraint on a re-split.
    expense.shares.clear()
    expense.items.clear()
    session.flush()

    _apply(session, expense, payload, _member_ids(session, team.id), team.id)
    if expense.payer_id != previous_payer:
        # A corrected payer must not retain a reaction to their own purchase.
        payer = select(TeamMember.id).where(
            TeamMember.team_id == team.id, TeamMember.user_id == expense.payer_id
        )
        session.execute(
            delete(ExpenseReaction).where(
                ExpenseReaction.expense_id == expense.id, ExpenseReaction.member_id.in_(payer)
            )
        )
    session.flush()
    changes = track_prices(session, expense, payload)
    session.commit()
    return _serialise(expense, changes, member_id=membership.id)


@router.delete("/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_expense(expense_id: uuid.UUID, membership: Membership, session: DbSession) -> None:
    session.delete(_get(session, membership.team_id, expense_id))
    session.commit()
