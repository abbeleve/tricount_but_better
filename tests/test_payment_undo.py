"""Undo is scoped to the ledger, survives reloads, and restores the actual previous payment."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select, update

from tricount_but_better.models import GuestPayment, Settlement

DAY = "2024-01-03"


def _read(client, team, actor, path="recent-payments"):
    response = client.get(f"/api/teams/{team}/{path}", headers=actor.headers)
    assert response.status_code == 200, response.text
    return response.json()


def _buy(client, team, actor, shares, **changes):
    response = client.post(
        f"/api/teams/{team}/expenses",
        headers=actor.headers,
        json={
            "payer_id": actor.id,
            "spent_at": DAY,
            "title": "Taxi",
            "total": 900,
            "shares": shares,
        }
        | changes,
    )
    assert response.status_code == 201, response.text
    return response.json()


def _close(client, team, actor, transfer):
    return client.post(
        f"/api/teams/{team}/settlements",
        headers=actor.headers,
        json={**transfer, "settled_at": DAY, "suggested": True},
    )


def _pay_guest(client, team, actor, receipt, **values):
    share = next(s for s in receipt["shares"] if "guest_name" in s)
    return client.put(
        f"/api/teams/{team}/expenses/{receipt['id']}/guests/{share['id']}",
        headers=actor.headers,
        json={"paid": share["amount"]} | values,
    )


def _undo(client, team, actor, entry):
    kind = "guest-payments" if entry["expense_id"] else "settlements"
    return client.delete(f"/api/teams/{team}/{kind}/{entry['id']}", headers=actor.headers)


def test_member_and_guest_payments_survive_reload_and_undo_independently(
    client, team, alice, bob, carol
):
    receipt = _buy(
        client,
        team,
        alice,
        [
            {"user_id": bob.id},
            {"user_id": carol.id},
            {"guest_name": "Артём"},
        ],
    )
    before = _read(client, team, alice, "balances")
    assert _read(client, team, bob) == []
    for transfer in before["transfers"]:
        assert _close(client, team, alice, transfer).status_code == 201
        assert _close(client, team, alice, transfer).status_code == 409
    for _ in range(2):
        assert _pay_guest(client, team, alice, receipt, expected_paid=0).status_code == 204
    history = _read(client, team, bob)
    assert _read(client, team, alice) == history
    assert len(history) == 3
    assert {p["from_name"] for p in history} == {bob.name, carol.name, "Артём"}
    for item in history:
        assert item["to_name"] == alice.name and item["amount"] == 300
        created = datetime.fromisoformat(item["created_at"])
        assert created.tzinfo == UTC
        assert datetime.fromisoformat(item["undo_until"]) == created + timedelta(hours=24)
    assert _read(client, team, alice, "balances")["transfers"] == []
    assert _read(client, team, alice, "balances")["guest_debts"] == []
    guest = next(p for p in history if p["expense_id"])
    assert guest["expense_id"] == receipt["id"] and guest["expense_title"] == "Taxi"
    assert guest["guest_share_id"] == receipt["shares"][2]["id"]
    for item in reversed(history):
        assert _undo(client, team, bob, item).status_code == 204
        assert _undo(client, team, bob, item).status_code == 404
    assert _read(client, team, alice, "balances") == before
    assert _read(client, team, alice) == []


def test_undo_uses_recording_time_and_does_not_expire_the_payment(
    client, team, alice, bob, session
):
    receipt = _buy(client, team, alice, [{"user_id": bob.id}, {"guest_name": "Alex"}])
    (transfer,) = _read(client, team, bob, "balances")["transfers"]
    assert _close(client, team, bob, transfer).status_code == 201
    assert _pay_guest(client, team, alice, receipt).status_code == 204
    closed = _read(client, team, alice, "balances")
    for age in (timedelta(hours=23, minutes=59), timedelta(hours=24)):
        for model in (Settlement, GuestPayment):
            session.execute(update(model).values(created_at=datetime.now(UTC) - age))
        session.commit()
        if age < timedelta(hours=24):
            recent = _read(client, team, alice)
            assert len(recent) == 2
    assert _read(client, team, alice) == []
    for payment in recent:
        assert _undo(client, team, alice, payment).status_code == 409
    assert _read(client, team, alice, "balances") == closed
    assert len(_read(client, team, bob, "settlements")) == 1


def test_corrected_guest_and_refund_unwind_newest_first(client, team, alice, bob):
    receipt = _buy(client, team, alice, [{"guest_name": "Аня"}])
    assert _pay_guest(client, team, alice, receipt, paid=350).status_code == 204
    assert _pay_guest(client, team, alice, receipt, expected_paid=0).status_code == 409
    assert _pay_guest(client, team, alice, receipt, expected_paid=350).status_code == 204
    (first,) = _read(client, team, bob)
    assert first["amount"] == 550
    path = f"/api/teams/{team}/expenses/{receipt['id']}"
    edited = client.put(
        path,
        headers=alice.headers,
        json={
            "payer_id": alice.id,
            "spent_at": DAY,
            "title": "Taxi amended",
            "total": 600,
            "shares": [{"guest_name": "АНЯ"}],
        },
    ).json()
    assert _pay_guest(client, team, bob, edited, expected_paid=900).status_code == 204
    (second,) = _read(client, team, bob)
    assert second["amount"] == 300 and second["from_name"] == alice.name
    assert second["to_name"] == "АНЯ" and second["expense_title"] == "Taxi amended"
    assert _undo(client, team, alice, first).status_code == 409
    assert _undo(client, team, alice, second).status_code == 204
    (debt,) = _read(client, team, alice, "balances")["guest_debts"]
    assert (debt["guest_paid"], debt["outstanding"]) == (900, -300)
    (previous,) = _read(client, team, alice)
    assert previous["id"] == first["id"] and previous["guest_share_id"] == edited["shares"][0]["id"]
    assert _undo(client, team, alice, previous).status_code == 204
    (debt,) = _read(client, team, alice, "balances")["guest_debts"]
    assert (debt["guest_paid"], debt["outstanding"]) == (350, 250)


def test_undo_does_not_cross_receipts_ledgers_or_owners(client, team, alice, bob, session):
    ledger = client.post(f"/api/teams/{team}/personal", headers=alice.headers).json()["id"]
    for group in (team, ledger, ledger):
        receipt = _buy(client, group, alice, [{"guest_name": "Alex"}])
        assert _pay_guest(client, group, alice, receipt).status_code == 204
    (public,) = _read(client, team, bob)
    newest, older = _read(client, ledger, alice)
    assert newest["expense_id"] != older["expense_id"]
    assert (
        client.get(f"/api/teams/{ledger}/recent-payments", headers=bob.headers).status_code == 404
    )
    assert _undo(client, ledger, bob, newest).status_code == 404
    assert _undo(client, team, alice, newest).status_code == 404
    assert _undo(client, ledger, alice, public).status_code == 404
    assert _undo(client, ledger, alice, older).status_code == 204
    assert _read(client, ledger, alice) == [newest]
    assert _read(client, team, alice) == [public]
    path = f"/api/teams/{ledger}/expenses/{newest['expense_id']}"
    assert client.delete(path, headers=alice.headers).status_code == 204
    assert _read(client, ledger, alice) == []
    assert session.scalar(select(func.count(GuestPayment.id))) == 1


def test_undo_cannot_reopen_a_former_members_debt(client, team, alice, bob):
    _buy(client, team, alice, [{"user_id": bob.id}])
    (transfer,) = _read(client, team, bob, "balances")["transfers"]
    assert _close(client, team, bob, transfer).status_code == 201
    (payment,) = _read(client, team, alice)
    assert (
        client.delete(f"/api/teams/{team}/members/{bob.id}", headers=bob.headers).status_code == 204
    )
    assert _read(client, team, alice) == []
    assert _undo(client, team, alice, payment).status_code == 409
    assert _read(client, team, alice, "balances")["transfers"] == []


def test_reset_does_not_revive_an_old_undo_for_the_same_amount(client, team, alice):
    receipt = _buy(client, team, alice, [{"guest_name": "Артём"}], total=-345)
    assert _pay_guest(client, team, alice, receipt).status_code == 204
    (first,) = _read(client, team, alice)
    assert (first["from_name"], first["to_name"], first["amount"]) == (alice.name, "Артём", 345)
    assert _pay_guest(client, team, alice, receipt, paid=0).status_code == 204
    assert _read(client, team, alice) == []
    assert _pay_guest(client, team, alice, receipt).status_code == 204
    (second,) = _read(client, team, alice)
    assert first["id"] != second["id"]
    assert _undo(client, team, alice, first).status_code == 404
    assert _read(client, team, alice, "balances")["guest_debts"] == []
    assert _undo(client, team, alice, second).status_code == 204
    (debt,) = _read(client, team, alice, "balances")["guest_debts"]
    assert debt["outstanding"] == -345


def test_receipt_corrected_down_to_zero_can_be_undone_but_never_on_a_replacement_guest(
    client, team, alice
):
    receipt = _buy(client, team, alice, [{"guest_name": "Alex"}])
    assert _pay_guest(client, team, alice, receipt).status_code == 204
    path = f"/api/teams/{team}/expenses/{receipt['id']}"
    body = {
        "title": "Taxi",
        "spent_at": DAY,
        "payer_id": alice.id,
        "total": 900,
        "shares": [{"user_id": alice.id}, {"guest_name": "Alex", "weight": 0}],
    }
    edited = client.put(path, headers=alice.headers, json=body).json()
    assert _pay_guest(client, team, alice, edited, paid=0).status_code == 204
    (refund,) = _read(client, team, alice)
    assert refund["from_name"] == alice.name and refund["amount"] == 900
    assert _undo(client, team, alice, refund).status_code == 204
    (debt,) = _read(client, team, alice, "balances")["guest_debts"]
    assert debt["outstanding"] == -900
    assert _pay_guest(client, team, alice, edited, paid=0).status_code == 204
    (second,) = _read(client, team, alice)
    removed = body | {"shares": [{"user_id": alice.id}]}
    assert client.put(path, headers=alice.headers, json=removed).status_code == 200
    assert client.put(path, headers=alice.headers, json=body).status_code == 200
    assert _read(client, team, alice) == []
    assert _undo(client, team, alice, second).status_code == 404


def test_stale_suggestion_cannot_settle_a_changed_debt_but_manual_payments_still_work(
    client, team, alice, bob
):
    _buy(client, team, alice, [{"user_id": bob.id}], total=250)
    (transfer,) = _read(client, team, bob, "balances")["transfers"]
    _buy(client, team, alice, [{"user_id": bob.id}], total=35)
    assert _close(client, team, bob, transfer).status_code == 409
    assert not _read(client, team, alice)
    manual = client.post(
        f"/api/teams/{team}/settlements",
        headers=bob.headers,
        json={**transfer, "settled_at": DAY},
    )
    assert manual.status_code == 201
    (remaining,) = _read(client, team, alice, "balances")["transfers"]
    assert remaining["amount"] == 35
