"""Monthly group winners and collections, recalculated when purchases change."""

import uuid
from collections import Counter, defaultdict
from datetime import date
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func, select

from ..awards import AwardKind, Scores, food_award, local_day, month_end
from ..deps import DbSession, TeamDep
from ..models import Category, Expense, ExpenseItem, ReceiptScanCount, Settlement, TeamMember

router = APIRouter(prefix="/teams/{team_id}/awards", tags=["awards"])


class MonthlyAward(BaseModel):
    kind: AwardKind
    value: int
    user_ids: list[uuid.UUID]


class MemberCollection(BaseModel):
    user_id: uuid.UUID
    wins: dict[AwardKind, int]


class AwardsOut(BaseModel):
    month: str
    awards: list[MonthlyAward]
    collection: list[MemberCollection]


@router.get("", response_model=AwardsOut)
def awards(
    team: TeamDep,
    session: DbSession,
    month: Annotated[str, Query(pattern=r"^[0-9]{4}-[0-9]{2}$")],
    today: date | None = None,
) -> AwardsOut:
    """Only activity recorded directly in this group contributes to its awards."""
    if team.personal_owner_id is not None:
        raise HTTPException(404, "team not found")
    try:
        first = date.fromisoformat(f"{month}-01")
    except ValueError as exc:
        raise HTTPException(422, "choose a valid month") from exc
    cutoff = min(month_end(first), local_day(today))
    roster = sorted(team.members, key=lambda m: (m.joined_at, m.id))
    members = {m.user_id: m.joined_at.date() for m in roster}
    history: dict[date, Scores] = defaultdict(Scores)

    # Count each purchase once, even if it has several lines or shares. Refunds
    # reduce the monthly total but cannot start or interrupt a shopping streak.
    purchases = (
        select(Expense.payer_id, Expense.spent_at, func.sum(Expense.total), func.max(Expense.total))
        .where(Expense.team_id == team.id, Expense.spent_at <= cutoff)
        .group_by(Expense.payer_id, Expense.spent_at)
    )
    for payer, day, total, biggest in session.execute(purchases):
        if payer in members:
            # Backfilled purchases can predate the creation of the group.
            if biggest > 0:
                members[payer] = min(members[payer], day)
            history[day.replace(day=1)].purchases(payer, day.day, int(total), biggest)

    # A line's own category overrides the receipt. Stream only the few fields
    # used by the food rules instead of loading each receipt and its relations.
    lines = (
        select(
            Expense.payer_id,
            Expense.spent_at,
            Category.name,
            func.coalesce(ExpenseItem.name, Expense.title),
            func.coalesce(ExpenseItem.total, Expense.total),
        )
        .select_from(Expense)
        .outerjoin(ExpenseItem, ExpenseItem.expense_id == Expense.id)
        .outerjoin(
            Category, Category.id == func.coalesce(ExpenseItem.category_id, Expense.category_id)
        )
        .where(Expense.team_id == team.id, Expense.spent_at <= cutoff)
        .execution_options(yield_per=500)
    )
    for payer, day, category, title, amount in session.execute(lines):
        if payer in members and (kind := food_award(category, title)):
            history[day.replace(day=1)].points[kind][payer] += amount

    paybacks = (
        select(Settlement.from_user_id, Settlement.settled_at, func.count())
        .where(Settlement.team_id == team.id, Settlement.settled_at <= cutoff)
        .group_by(Settlement.from_user_id, Settlement.settled_at)
    )
    for sender, day, count in session.execute(paybacks):
        if sender in members:
            history[day.replace(day=1)].points["wizard"][sender] += count

    scans = (
        select(TeamMember.user_id, ReceiptScanCount.month, ReceiptScanCount.count)
        .join(ReceiptScanCount, ReceiptScanCount.membership_id == TeamMember.id)
        .where(TeamMember.team_id == team.id, ReceiptScanCount.month <= cutoff)
    )
    for uploader, period, count in session.execute(scans):
        history[period].points["paparazzi"][uploader] += count

    medals: dict[uuid.UUID, Counter[AwardKind]] = {user: Counter() for user in members}
    selected = []
    for period, scores in history.items():
        for kind, value, winners in scores.winners(members, period, cutoff):
            for user in winners:
                medals[user][kind] += 1
            if period == first:
                selected.append(MonthlyAward(kind=kind, value=value, user_ids=winners))
    return AwardsOut(
        month=month,
        awards=selected,
        collection=[MemberCollection(user_id=user, wins=wins) for user, wins in medals.items()],
    )
