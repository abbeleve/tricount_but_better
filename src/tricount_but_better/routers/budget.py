"""Income and remaining funds for one shared or personal ledger."""

import calendar
import uuid
from datetime import date

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import case, func, select

from ..deps import DbSession, Membership, TeamDep
from ..models import BudgetIncome, Expense, ExpenseShare, TeamMember
from ..schemas import BudgetIncomeIn, BudgetIncomeOut, BudgetOut, BudgetTotals, DailySpendingOut

router = APIRouter(prefix="/teams/{team_id}/budget", tags=["budget"])


@router.get("", response_model=BudgetOut)
def get_budget(month: date, team: TeamDep, session: DbSession) -> BudgetOut:
    """The client supplies a local calendar date within the selected month."""
    first = month.replace(day=1)
    last = month.replace(day=calendar.monthrange(month.year, month.month)[1])
    entries = session.scalars(
        select(BudgetIncome)
        .where(BudgetIncome.team_id == team.id, BudgetIncome.received_at.between(first, last))
        .order_by(BudgetIncome.received_at.desc(), BudgetIncome.id)
    ).all()
    all_income = (
        session.scalar(select(func.sum(BudgetIncome.amount)).where(BudgetIncome.team_id == team.id))
        or 0
    )

    amount = Expense.total if team.personal_owner_id is None else ExpenseShare.amount
    # Keep one group per day this month and a single group for all other dates.
    day = case((Expense.spent_at.between(first, last), Expense.spent_at)).label("budget_day")
    spending = (
        select(day, func.sum(amount), func.count(Expense.id))
        .select_from(Expense)
        .group_by(day)
        .order_by(day)
    )
    if team.personal_owner_id is None:
        spending = spending.where(Expense.team_id == team.id)
    else:
        parent = select(TeamMember.team_id).where(
            TeamMember.team_id == team.parent_team_id, TeamMember.user_id == team.personal_owner_id
        )
        spending = spending.join(ExpenseShare, ExpenseShare.expense_id == Expense.id).where(
            ExpenseShare.user_id == team.personal_owner_id,
            (Expense.team_id == team.id) | Expense.team_id.in_(parent),
        )
    rows = session.execute(spending).all()
    days = [
        DailySpendingOut(date=spent_at, total=total, expense_count=count)
        for spent_at, total, count in rows
        if spent_at is not None
    ]
    return BudgetOut(
        month=BudgetTotals(
            income=sum(entry.amount for entry in entries), spent=sum(d.total for d in days)
        ),
        overall=BudgetTotals(income=all_income, spent=sum(total for _, total, _ in rows)),
        entries=[BudgetIncomeOut.model_validate(entry) for entry in entries],
        spending=days,
    )


def _entry(session: DbSession, team_id: uuid.UUID, income_id: uuid.UUID) -> BudgetIncome:
    entry = session.get(BudgetIncome, income_id)
    if entry is None or entry.team_id != team_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "income not found")
    return entry


@router.post("/income", response_model=BudgetIncomeOut, status_code=status.HTTP_201_CREATED)
def add_income(payload: BudgetIncomeIn, membership: Membership, session: DbSession) -> BudgetIncome:
    entry = BudgetIncome(team_id=membership.team_id, **payload.model_dump())
    session.add(entry)
    session.commit()
    return entry


@router.put("/income/{income_id}", response_model=BudgetIncomeOut)
def edit_income(
    income_id: uuid.UUID, payload: BudgetIncomeIn, membership: Membership, session: DbSession
) -> BudgetIncome:
    entry = _entry(session, membership.team_id, income_id)
    entry.title = payload.title
    entry.amount = payload.amount
    entry.received_at = payload.received_at
    session.commit()
    return entry


@router.delete("/income/{income_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_income(income_id: uuid.UUID, membership: Membership, session: DbSession) -> None:
    session.delete(_entry(session, membership.team_id, income_id))
    session.commit()
