"""Income, expense shares and cash flow for a personal ledger."""

import calendar
import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, literal, select, union_all

from ..deps import DbSession, TeamDep
from ..models import BudgetIncome, Expense, ExpenseShare, Team, TeamMember
from ..schemas import (
    BudgetDay,
    BudgetIncomeIn,
    BudgetIncomeOut,
    BudgetOut,
    BudgetTotals,
    DailySpendingOut,
)

router = APIRouter(prefix="/teams/{team_id}/budget", tags=["budget"])


def _personal_ledger(team: TeamDep) -> Team:
    if team.personal_owner_id is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "personal budget not found")
    return team


PersonalLedger = Annotated[Team, Depends(_personal_ledger)]


@router.get("", response_model=BudgetOut)
def get_budget(month: date, team: PersonalLedger, session: DbSession) -> BudgetOut:
    """The client supplies a local calendar date within the selected month."""
    first = month.replace(day=1)
    last = month.replace(day=calendar.monthrange(month.year, month.month)[1])
    entries = session.scalars(
        select(BudgetIncome)
        .where(BudgetIncome.team_id == team.id, BudgetIncome.received_at.between(first, last))
        .order_by(BudgetIncome.received_at.desc(), BudgetIncome.id)
    ).all()
    parent = select(TeamMember.team_id).where(
        TeamMember.team_id == team.parent_team_id, TeamMember.user_id == team.personal_owner_id
    )
    flows = union_all(
        select(
            BudgetIncome.received_at.label("day"),
            BudgetIncome.amount.label("income"),
            literal(0).label("spent"),
            literal(0).label("expense_count"),
        ).where(BudgetIncome.team_id == team.id),
        select(Expense.spent_at, literal(0), ExpenseShare.amount, literal(1))
        .join(ExpenseShare, ExpenseShare.expense_id == Expense.id)
        .where(
            ExpenseShare.user_id == team.personal_owner_id,
            (Expense.team_id == team.id) | Expense.team_id.in_(parent),
        ),
    ).subquery()
    sums = select(func.sum(flows.c.income), func.sum(flows.c.spent))
    all_income, all_spent = session.execute(sums).one()
    first_month_index = max(0, (first.year - 1) * 12 + first.month - 1 - 5)
    year_offset, month_offset = divmod(first_month_index, 12)
    history_start = date(year_offset + 1, month_offset + 1, 1)
    rows = session.execute(
        sums.add_columns(flows.c.day, func.sum(flows.c.expense_count))
        .where(flows.c.day.between(history_start, last))
        .group_by(flows.c.day)
        .order_by(flows.c.day)
    )
    history = []
    spending = []
    for income, spent, day, count in rows:
        history.append(BudgetDay(date=day, income=income, spent=spent))
        if day >= first and count:
            spending.append(DailySpendingOut(date=day, total=spent, expense_count=count))
    selected = [day for day in history if day.date >= first]
    return BudgetOut(
        month=BudgetTotals(
            income=sum(day.income for day in selected), spent=sum(day.spent for day in selected)
        ),
        overall=BudgetTotals(income=all_income or 0, spent=all_spent or 0),
        entries=[BudgetIncomeOut.model_validate(entry) for entry in entries],
        history=history,
        spending=spending,
    )


def _entry(session: DbSession, team_id: uuid.UUID, income_id: uuid.UUID) -> BudgetIncome:
    entry = session.get(BudgetIncome, income_id)
    if entry is None or entry.team_id != team_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "income not found")
    return entry


@router.post("/income", response_model=BudgetIncomeOut, status_code=status.HTTP_201_CREATED)
def add_income(payload: BudgetIncomeIn, team: PersonalLedger, session: DbSession) -> BudgetIncome:
    entry = BudgetIncome(team_id=team.id, **payload.model_dump())
    session.add(entry)
    session.commit()
    return entry


@router.put("/income/{income_id}", response_model=BudgetIncomeOut)
def edit_income(
    income_id: uuid.UUID, payload: BudgetIncomeIn, team: PersonalLedger, session: DbSession
) -> BudgetIncome:
    entry = _entry(session, team.id, income_id)
    entry.title = payload.title
    entry.amount = payload.amount
    entry.received_at = payload.received_at
    session.commit()
    return entry


@router.delete("/income/{income_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_income(income_id: uuid.UUID, team: PersonalLedger, session: DbSession) -> None:
    session.delete(_entry(session, team.id, income_id))
    session.commit()
