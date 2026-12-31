"""Reversible payments. A receipt correction can make a guest owe money in either direction."""

import uuid
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from .models import Expense, ExpenseShare, GuestPayment, Settlement, TeamMember, User
from .schemas import GuestPaymentIn, RecentPaymentOut

UNDO_WINDOW = timedelta(hours=24)


def _utc(value: datetime) -> datetime:
    # SQLite returns our UTC timestamps without their timezone.
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def check_undo_window(created_at: datetime) -> None:
    if _utc(created_at) + UNDO_WINDOW <= datetime.now(UTC):
        raise HTTPException(409, "the payment undo window has expired")


def recent_payments(
    session: Session, team_id: uuid.UUID, members: dict[uuid.UUID, str]
) -> list[RecentPaymentOut]:
    # Use the time the action was recorded, even for an old/backdated receipt.
    cutoff = datetime.now(UTC) - UNDO_WINDOW
    result = []
    for row in session.scalars(
        select(Settlement).where(Settlement.team_id == team_id, Settlement.created_at > cutoff)
    ):
        if row.from_user_id not in members or row.to_user_id not in members:
            continue
        created = _utc(row.created_at)
        result.append(
            RecentPaymentOut(
                id=row.id,
                from_name=members[row.from_user_id],
                to_name=members[row.to_user_id],
                amount=row.amount,
                created_at=created,
                undo_until=created + UNDO_WINDOW,
            )
        )

    payments = session.execute(
        select(
            GuestPayment,
            Expense.title,
            func.coalesce(Expense.payer_guest_name, User.display_name),
            ExpenseShare.id,
            ExpenseShare.direct_paid,
        )
        .select_from(GuestPayment)
        .join(Expense, Expense.id == GuestPayment.expense_id)
        .outerjoin(User, User.id == Expense.payer_id)
        .join(
            ExpenseShare,
            (ExpenseShare.expense_id == Expense.id)
            & (
                (ExpenseShare.guest_name == GuestPayment.guest_name)
                | (ExpenseShare.user_id == GuestPayment.user_id)
            ),
        )
        .where(Expense.team_id == team_id, GuestPayment.created_at > cutoff)
        .order_by(GuestPayment.created_at.desc(), GuestPayment.id.desc())
    )
    # A guest can settle again after a correction. Unwind those changes
    # newest first so an old button can never wipe out a later payment.
    seen = set()
    for payment, title, payer, share_id, paid in payments:
        if share_id in seen:
            continue
        seen.add(share_id)
        consumer = payment.guest_name or members.get(payment.user_id)
        if payment.paid != paid or consumer is None:
            continue
        change = payment.paid - payment.previous_paid
        created = _utc(payment.created_at)
        result.append(
            RecentPaymentOut(
                id=payment.id,
                from_name=consumer if change > 0 else payer,
                to_name=payer if change > 0 else consumer,
                amount=abs(change),
                created_at=created,
                undo_until=created + UNDO_WINDOW,
                expense_id=payment.expense_id,
                expense_title=title,
                guest_share_id=share_id,
            )
        )
    return sorted(result, key=lambda item: item.created_at, reverse=True)


def payment_history(share: ExpenseShare):
    """Match one consumer across receipt edits, keeping member and guest keys distinct."""
    participant = (
        GuestPayment.user_id == share.user_id
        if share.user_id is not None
        else GuestPayment.guest_name == share.guest_name
    )
    return (GuestPayment.expense_id == share.expense_id) & participant


def _set_paid(session: Session, share: ExpenseShare, amount: int) -> None:
    # A reset on the receipt must obey the same rule as a timed undo.
    if share.user_id is not None and not session.scalar(
        select(TeamMember.id).where(
            TeamMember.team_id == share.expense.team_id, TeamMember.user_id == share.user_id
        )
    ):
        raise HTTPException(409, "cannot restore a debt for a former member")
    # Compare and set also on SQLite, where FOR UPDATE does not lock the row.
    column = ExpenseShare.paid_to_guest if share.user_id is not None else ExpenseShare.guest_paid
    changed = session.scalar(
        update(ExpenseShare)
        .where(ExpenseShare.id == share.id, column == share.direct_paid)
        .values({column: amount})
        .returning(ExpenseShare.id)
    )
    if changed is None:
        raise HTTPException(409, "guest payment changed")


def record_guest_payment(
    session: Session, expense: Expense, share_id: uuid.UUID, payload: GuestPaymentIn
) -> None:
    share = next((s for s in expense.shares if s.id == share_id), None)
    if share is None or not expense.is_direct_share(share):
        raise HTTPException(404, "guest share not found")
    previous = share.direct_paid
    if previous == payload.paid:
        return
    if payload.expected_paid is not None and payload.expected_paid != previous:
        raise HTTPException(409, "guest payment changed")
    _set_paid(session, share, payload.paid)
    history = delete(GuestPayment).where(payment_history(share))
    if payload.paid == share.amount:
        session.execute(history.where(GuestPayment.created_at <= datetime.now(UTC) - UNDO_WINDOW))
        session.add(
            GuestPayment(
                expense_id=expense.id,
                guest_name=share.guest_name,
                user_id=share.user_id,
                previous_paid=previous,
                paid=payload.paid,
            )
        )
    else:
        # A manual reset or partial payment replaces the old payment history.
        session.execute(history)


def undo_guest_payment(session: Session, team_id: uuid.UUID, payment_id: uuid.UUID) -> None:
    expense = session.scalar(
        select(Expense)
        .join(GuestPayment, GuestPayment.expense_id == Expense.id)
        .where(Expense.team_id == team_id, GuestPayment.id == payment_id)
        .with_for_update(of=Expense)
    )
    payment = session.get(GuestPayment, payment_id) if expense else None
    if expense is None or payment is None:
        raise HTTPException(404, "guest payment not found")
    check_undo_window(payment.created_at)
    share = next(
        (
            s
            for s in expense.shares
            if s.user_id == payment.user_id and s.guest_name == payment.guest_name
        ),
        None,
    )
    if share is None or not expense.is_direct_share(share) or share.direct_paid != payment.paid:
        raise HTTPException(409, "guest payment changed")
    latest = session.scalar(
        select(GuestPayment.id)
        .where(payment_history(share))
        .order_by(GuestPayment.created_at.desc(), GuestPayment.id.desc())
        .limit(1)
    )
    if latest != payment.id:
        raise HTTPException(409, "guest payment changed")
    _set_paid(session, share, payment.previous_paid)
    session.delete(payment)
