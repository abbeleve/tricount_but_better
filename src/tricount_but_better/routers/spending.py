"""Compact spending history, independent of expense-list pagination."""

import uuid
from collections import defaultdict
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.sql.selectable import Subquery

from ..deps import CurrentUser, DbSession, TeamDep
from ..models import Category, Expense, ExpenseItem, ExpenseShare, ItemShare, Team, TeamMember, User
from ..schemas import (
    DailySpendingOut,
    PeopleSpendingOut,
    PersonSpendingOut,
    SpendingCategoryOut,
    SpendingExpenseOut,
    SpendingOut,
)

router = APIRouter(prefix="/teams/{team_id}/spending", tags=["spending"])


def _visible_team_ids(team_id: uuid.UUID, user_id: uuid.UUID):
    """Shared purchases plus this viewer's personal ledger, never anybody else's."""
    return select(Team.id).where(
        (Team.id == team_id)
        | ((Team.parent_team_id == team_id) & (Team.personal_owner_id == user_id))
    )


@router.get("", response_model=SpendingOut)
def spending(team: TeamDep, user: CurrentUser, session: DbSession) -> SpendingOut:
    """Sum each expense once, without joins to its items or participant shares.

    Calendar boundaries belong to the client: spent_at is a purchase date,
    and "today" follows the viewer's local calendar, not the server's.
    Plans and settlements are separate tables and never enter these totals.
    """
    rows = session.execute(
        select(Expense.spent_at, func.sum(Expense.total), func.count(Expense.id))
        .where(Expense.team_id.in_(_visible_team_ids(team.id, user.id)))
        .group_by(Expense.spent_at)
        .order_by(Expense.spent_at)
    ).all()
    return SpendingOut(
        currency=team.currency,
        days=[
            DailySpendingOut(date=spent_at, total=total, expense_count=count)
            for spent_at, total, count in rows
        ],
    )


def _spending_lines(
    team: TeamDep,
    user: CurrentUser,
    start: date,
    end: date,
    person: Annotated[list[uuid.UUID | Literal["guests"]] | None, Query()] = None,
    measure: Literal["paid", "share"] = "share",
) -> Subquery:
    """One row per line (or unsplit purchase) in [start, end).

    A line inherits the receipt category unless it has its own. For selected
    participants use the stored shares, including their exact rounding.
    """
    if not 0 < (end - start).days <= 366:
        raise HTTPException(422, "choose a period of 1 to 366 days")
    category = func.coalesce(ExpenseItem.category_id, Expense.category_id)
    amount = func.coalesce(ExpenseItem.total, Expense.total)
    if person and measure == "share":
        amount = func.coalesce(ItemShare.amount, ExpenseShare.amount)
    lines = (
        select(
            Expense.id.label("expense_id"),
            category.label("category_id"),
            amount.label("amount"),
        )
        .select_from(Expense)
        .outerjoin(ExpenseItem, ExpenseItem.expense_id == Expense.id)
        .where(
            Expense.team_id.in_(_visible_team_ids(team.id, user.id)),
            Expense.spent_at >= start,
            Expense.spent_at < end,
        )
    )
    user_ids = [p for p in person or [] if p != "guests"]
    if person and measure == "paid":
        lines = lines.where(Expense.payer_id.in_(user_ids))
    elif person:
        # Never join the whole receipt's shares onto its individual items.
        selected = func.coalesce(ItemShare.user_id, ExpenseShare.user_id).in_(user_ids)
        if "guests" in person:
            selected |= func.coalesce(ItemShare.guest_name, ExpenseShare.guest_name).is_not(None)
        lines = (
            lines.outerjoin(ItemShare, ItemShare.item_id == ExpenseItem.id)
            .outerjoin(
                ExpenseShare,
                (ExpenseItem.id.is_(None)) & (ExpenseShare.expense_id == Expense.id),
            )
            .where(selected)
        )
    return lines.subquery()


SpendingLines = Annotated[Subquery, Depends(_spending_lines)]


@router.get("/categories")
def spending_categories(
    team: TeamDep, session: DbSession, lines: SpendingLines
) -> list[SpendingCategoryOut]:
    total = func.sum(lines.c.amount)
    rows = session.execute(
        select(lines.c.category_id, Category.name, Category.emoji, Category.team_id, total)
        .select_from(lines)
        .outerjoin(Category, Category.id == lines.c.category_id)
        .group_by(lines.c.category_id, Category.name, Category.emoji, Category.team_id)
        .order_by(total.desc(), Category.name)
    )
    return [
        SpendingCategoryOut(
            category_id=category_id,
            name=name or "",
            emoji=emoji or "",
            personal=ledger is not None and ledger != team.id,
            total=amount,
        )
        for category_id, name, emoji, ledger, amount in rows
    ]


@router.get("/expenses")
def spending_expenses(
    session: DbSession,
    lines: SpendingLines,
    category: uuid.UUID | Literal["none"] | None = None,
) -> list[SpendingExpenseOut]:
    """Return one link per receipt, with only the selected lines' amount."""
    query = (
        select(
            Expense.id, Expense.team_id, Expense.title, Expense.spent_at, func.sum(lines.c.amount)
        )
        .select_from(Expense)
        .join(lines, lines.c.expense_id == Expense.id)
        .group_by(Expense.id, Expense.team_id, Expense.title, Expense.spent_at)
        .order_by(Expense.spent_at.desc(), Expense.id)
    )
    if category is not None:
        query = query.where(
            lines.c.category_id.is_(None) if category == "none" else lines.c.category_id == category
        )
    return [
        SpendingExpenseOut(id=eid, team_id=ledger, title=title, spent_at=day, total=amount)
        for eid, ledger, title, day, amount in session.execute(query)
    ]


def _by_person(
    rows: list[tuple[uuid.UUID, date, int, int]],
) -> dict[uuid.UUID, list[DailySpendingOut]]:
    days: dict[uuid.UUID, list[DailySpendingOut]] = defaultdict(list)
    for user_id, spent_at, total, count in rows:
        days[user_id].append(DailySpendingOut(date=spent_at, total=total, expense_count=count))
    return days


@router.get("/people", response_model=PeopleSpendingOut)
def people_spending(team: TeamDep, user: CurrentUser, session: DbSession) -> PeopleSpendingOut:
    """The same daily history, per person: who paid, and whose share it was.

    Current members come first, in the order they joined, so a person keeps
    their place (and their chart colour) as others join. Anyone who has left
    but still has expenses on the books follows, so the parts always add up
    to the team's spending.
    """
    team_ids = _visible_team_ids(team.id, user.id)
    paid = _by_person(
        session.execute(
            select(
                Expense.payer_id, Expense.spent_at, func.sum(Expense.total), func.count(Expense.id)
            )
            .where(Expense.team_id.in_(team_ids))
            .group_by(Expense.payer_id, Expense.spent_at)
            .order_by(Expense.spent_at)
        ).all()
    )
    share = _by_person(
        session.execute(
            select(
                ExpenseShare.user_id,
                Expense.spent_at,
                func.sum(ExpenseShare.amount),
                func.count(ExpenseShare.id),
            )
            .join(Expense, Expense.id == ExpenseShare.expense_id)
            .where(Expense.team_id.in_(team_ids), ExpenseShare.user_id.is_not(None))
            .group_by(ExpenseShare.user_id, Expense.spent_at)
            .order_by(Expense.spent_at)
        ).all()
    )
    # One series keeps receipts reconcilable without turning names on unrelated
    # purchases into a directory of people. Count a receipt with two guests once.
    guests = session.execute(
        select(
            Expense.spent_at,
            func.sum(ExpenseShare.amount),
            func.count(Expense.id.distinct()),
        )
        .join(Expense, Expense.id == ExpenseShare.expense_id)
        .where(Expense.team_id.in_(team_ids), ExpenseShare.guest_name.is_not(None))
        .group_by(Expense.spent_at)
        .order_by(Expense.spent_at)
    )

    members = session.execute(
        select(User.id, User.display_name)
        .join(TeamMember, TeamMember.user_id == User.id)
        .where(TeamMember.team_id == team.id)
        .order_by(TeamMember.joined_at, User.display_name)
    ).all()
    member_ids = {user_id for user_id, _ in members}
    former_ids = (paid.keys() | share.keys()) - member_ids
    former = (
        session.execute(
            select(User.id, User.display_name)
            .where(User.id.in_(former_ids))
            .order_by(User.display_name)
        ).all()
        if former_ids
        else []
    )

    return PeopleSpendingOut(
        currency=team.currency,
        guests=[
            DailySpendingOut(date=day, total=amount, expense_count=count)
            for day, amount, count in guests
        ],
        people=[
            PersonSpendingOut(
                user_id=user_id,
                display_name=name,
                is_member=user_id in member_ids,
                paid=paid.get(user_id, []),
                share=share.get(user_id, []),
            )
            for user_id, name in [*members, *former]
        ],
    )
