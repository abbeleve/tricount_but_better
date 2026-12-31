"""Guests split the actual receipt but settle only with its payer."""

import uuid

import pytest
from sqlalchemy import func, select

from tricount_but_better.models import ExpenseShare, ItemShare, User

DAY = "2026-12-30"


def _body(payer, **extra):
    return {
        "title": "Dinner",
        "payer_id": payer.id,
        "spent_at": DAY,
        "total": 1200_00,
        "shares": [{"user_id": payer.id}, {"guest_name": "  Дима "}],
    } | extra


def _buy(client, team, actor, **extra):
    response = client.post(
        f"/api/teams/{team}/expenses", json=_body(actor, **extra), headers=actor.headers
    )
    assert response.status_code == 201, response.text
    return response.json()


def _get(client, team, actor, path):
    response = client.get(f"/api/teams/{team}/{path}", headers=actor.headers)
    assert response.status_code == 200, response.text
    return response.json()


def _personal(client, team, actor):
    return client.post(f"/api/teams/{team}/personal", headers=actor.headers).json()["id"]


def _payment(client, team, actor, expense, paid=None):
    guest = next(s for s in expense["shares"] if "guest_name" in s)
    return client.put(
        f"/api/teams/{team}/expenses/{expense['id']}/guests/{guest['id']}",
        json={"paid": guest["amount"] if paid is None else paid},
        headers=actor.headers,
    )


def _repay(client, team, actor, receipt, share, paid=None):
    return client.put(
        f"/api/teams/{team}/expenses/{receipt['id']}/guests/{share['id']}",
        json={
            "paid": share["amount"] if paid is None else paid,
            "expected_paid": share["guest_paid"],
        },
        headers=actor.headers,
    )


def test_guest_pays_for_everyone_without_owing_self_or_disturbing_member_balances(
    client, team, alice, bob, carol, session
):
    _buy(client, team, carol, total=1000, shares=[{"user_id": bob.id}])
    before = _get(client, team, alice, "balances")
    receipt = _buy(
        client,
        team,
        alice,
        payer_id=None,
        payer_guest_name=" Дима ",
        shares=[{"user_id": alice.id}, {"guest_name": "Дима"}, {"user_id": bob.id}],
    )
    assert receipt["payer_id"] is None and receipt["payer_guest_name"] == "Дима"
    assert session.scalar(select(func.count(User.id))) == 3
    me, guest, friend = receipt["shares"]
    assert me["amount"] == guest["amount"] == friend["amount"] == 400_00
    assert _repay(client, team, alice, receipt, guest).status_code == 404
    balances = _get(client, team, bob, "balances")
    assert balances["transfers"] == before["transfers"]
    assert balances["balances"] == before["balances"]
    assert balances["total_spend"] == 1210_00
    for actor, expected in ((alice, 0), (bob, -1000), (carol, 1000)):
        assert client.get("/api/teams", headers=actor.headers).json()[0]["my_balance"] == expected
    debts = balances["guest_debts"]
    assert [(d["user_id"], d["user_name"]) for d in debts] == [
        (alice.id, alice.name),
        (bob.id, bob.name),
    ]
    assert all(
        d["outstanding"] == 400_00 and d["payer_name"] == "Дима" and d["payer_id"] is None
        for d in debts
    )
    ledger = _personal(client, team, alice)
    assert _get(client, ledger, alice, f"budget?month={DAY}")["month"]["spent"] == 400_00
    for share in (me, friend):
        assert _repay(client, team, alice, receipt, share).status_code == 204
        assert _repay(client, team, alice, receipt, share).status_code == 204
    assert not _get(client, team, alice, "balances")["guest_debts"]
    assert not _get(client, team, alice, "settlements")
    history = _get(client, team, bob, "recent-payments")
    assert {(p["from_name"], p["to_name"], p["amount"]) for p in history} == {
        (bob.name, "Дима", 400_00),
        (alice.name, "Дима", 400_00),
    }
    entry = next(p for p in history if p["guest_share_id"] == me["id"])
    url = f"/api/teams/{team}/guest-payments/{entry['id']}"
    assert client.delete(url, headers=alice.headers).status_code == 204
    assert _get(client, team, bob, "balances") == balances | {"guest_debts": [debts[0]]}
    assert _get(client, ledger, alice, f"budget?month={DAY}")["month"]["spent"] == 400_00


def test_guest_can_pay_without_a_share_and_cover_another_guest(client, team, alice, bob):
    # Even a guest named like a member id belongs to a different namespace.
    receipt = _buy(
        client,
        team,
        alice,
        payer_id=None,
        payer_guest_name="Лёша",
        split_mode="items",
        shares=[],
        items=[
            {"name": "Tea", "total": 101, "shares": [{"user_id": bob.id}, {"guest_name": bob.id}]},
            {"name": "Refund", "total": -15, "shares": [{"user_id": alice.id}]},
        ],
    )
    assert [s["amount"] for s in receipt["shares"]] == [51, 50, -15]
    (found,) = _get(client, team, alice, "expenses?q=лЁшА")["items"]
    assert found["id"] == receipt["id"] and found["payer_guest_name"] == "Лёша"
    assert found["shares"] == receipt["shares"]
    assert _get(client, team, alice, f"expenses?payer_id={alice.id}")["items"] == []
    debts = _get(client, team, alice, "balances")["guest_debts"]
    assert [d["outstanding"] for d in debts] == [51, 50, -15]
    assert debts[0]["user_id"] == debts[1]["guest_name"] == bob.id
    assert all(d["payer_name"] == "Лёша" for d in debts)
    for share in receipt["shares"]:
        assert _repay(client, team, bob, receipt, share).status_code == 204
    assert not _get(client, team, bob, "balances")["guest_debts"]
    assert {
        (p["from_name"], p["to_name"], p["amount"])
        for p in _get(client, team, alice, "recent-payments")
    } == {
        (bob.name, "Лёша", 51),
        (bob.id, "Лёша", 50),
        ("Лёша", alice.name, 15),
    }
    people = _get(client, team, alice, "spending/people")
    assert all(not person["paid"] for person in people["people"])
    assert people["guests_paid"] == [{"date": DAY, "total": 86, "expense_count": 1}]
    assert people["guests"] == [{"date": DAY, "total": 50, "expense_count": 1}]
    for endpoint in ("categories", "expenses"):
        url = f"spending/{endpoint}?start={DAY}&end=2026-12-31&measure=paid"
        assert _get(client, team, alice, url + "&person=guests")[0]["total"] == 86
        assert _get(client, team, alice, url + f"&person=guests&person={bob.id}")[0]["total"] == 86
        assert _get(client, team, alice, url + f"&person={bob.id}") == []


def test_guest_payer_keeps_repayments_on_edit_and_refunds_only_the_difference(
    client, team, alice, bob
):
    fields = dict(payer_id=None, payer_guest_name="Ира", shares=[{"user_id": bob.id}], total=600)
    receipt = _buy(client, team, alice, **fields)
    path = f"/api/teams/{team}/expenses/{receipt['id']}"
    assert _repay(client, team, bob, receipt, receipt["shares"][0]).status_code == 204
    (entry,) = _get(client, team, alice, "recent-payments")
    for changed in (
        {"payer_guest_name": "Игорь"},
        {"payer_id": alice.id, "payer_guest_name": None},
        {"shares": [{"guest_name": bob.id}]},
    ):
        response = client.put(path, headers=alice.headers, json=_body(alice, **fields) | changed)
        assert response.status_code == 409
    edited = client.put(
        path,
        headers=alice.headers,
        json=_body(alice, **fields) | {"payer_guest_name": "ИРА", "total": 400},
    ).json()
    (share,) = edited["shares"]
    assert share["guest_paid"] == 600
    assert _repay(client, team, alice, receipt, receipt["shares"][0]).status_code == 404
    (debt,) = _get(client, team, alice, "balances")["guest_debts"]
    assert debt["outstanding"] == -200
    assert _repay(client, team, bob, edited, share).status_code == 204
    (refund,) = _get(client, team, bob, "recent-payments")
    assert (refund["from_name"], refund["to_name"], refund["amount"]) == ("ИРА", bob.name, 200)
    base = f"/api/teams/{team}/guest-payments"
    assert client.delete(f"{base}/{entry['id']}", headers=alice.headers).status_code == 409
    assert client.delete(f"{base}/{refund['id']}", headers=alice.headers).status_code == 204
    assert _get(client, team, bob, "balances")["guest_debts"] == [debt]
    assert client.delete(f"{base}/{entry['id']}", headers=alice.headers).status_code == 204
    assert _get(client, team, bob, "balances")["guest_debts"][0]["outstanding"] == 400
    changed = client.put(path, headers=alice.headers, json=_body(alice, shares=fields["shares"]))
    assert changed.status_code == 200 and changed.json()["payer_guest_name"] is None
    assert _get(client, team, bob, "balances")["guest_debts"] == []


def test_guest_pays_a_private_plan_without_a_share_or_any_team_activity(client, team, alice, bob):
    ledger = _personal(client, team, alice)
    base = f"/api/teams/{ledger}"
    plan = client.post(
        f"{base}/plans", headers=alice.headers, json={"title": "Plan", "items": [{"name": "Book"}]}
    ).json()
    body = {
        "title": "Book",
        "spent_at": DAY,
        "payer_guest_name": "Оля",
        "total": 420,
        "shares": [{"user_id": alice.id}],
    }
    response = client.post(f"{base}/plans/{plan['id']}/complete", headers=alice.headers, json=body)
    assert response.status_code == 201, response.text
    receipt = response.json()
    assert receipt["payer_id"] is None and receipt["payer_guest_name"] == "Оля"
    (share,) = receipt["shares"]
    assert share["user_id"] == alice.id and share["amount"] == 420
    assert _get(client, ledger, alice, f"budget?month={DAY}")["month"]["spent"] == 420
    people = _get(client, ledger, alice, "spending/people")
    assert not people["guests"] and people["guests_paid"][0]["total"] == 420
    assert _get(client, ledger, alice, "balances")["guest_debts"][0]["outstanding"] == 420
    assert _repay(client, ledger, bob, receipt, share).status_code == 404
    assert _repay(client, ledger, alice, receipt, share).status_code == 204
    (entry,) = _get(client, ledger, alice, "recent-payments")
    assert entry["from_name"] == alice.name and entry["to_name"] == "Оля"
    assert not _get(client, team, bob, "spending/people")["guests_paid"]
    assert not _get(client, team, alice, "balances")["guest_debts"]
    assert not _get(client, team, alice, "recent-payments")
    assert not client.get("/api/notifications", headers=bob.headers).json()["items"]
    wrong = body | {"shares": [{"user_id": bob.id}]}
    assert client.post(f"{base}/expenses", json=wrong, headers=alice.headers).status_code == 422


def test_receipt_requires_one_unambiguous_payer(client, team, alice):
    fields = _body(alice, payer_id=None)
    for invalid in (
        {},
        {"payer_guest_name": "   "},
        {"payer_guest_name": "x" * 81},
        {"payer_guest_name": "Дима", "payer_id": alice.id},
        {"payer_guest_name": "дИМА"},
        {"payer_guest_name": "Alex", "shares": [{"user_id": str(uuid.uuid4())}]},
    ):
        response = client.post(
            f"/api/teams/{team}/expenses", json=fields | invalid, headers=alice.headers
        )
        assert response.status_code == 422, response.text
    assert _get(client, team, alice, "expenses")["total_count"] == 0


def test_member_cannot_leave_with_an_open_guest_debt_or_reopen_it_after_leaving(
    client, team, alice, bob
):
    receipt = _buy(
        client, team, alice, payer_id=None, payer_guest_name="Гость", shares=[{"user_id": bob.id}]
    )
    url = f"/api/teams/{team}/members/{bob.id}"
    assert client.delete(url, headers=bob.headers).status_code == 409
    assert _repay(client, team, bob, receipt, receipt["shares"][0]).status_code == 204
    (entry,) = _get(client, team, alice, "recent-payments")
    assert client.delete(url, headers=bob.headers).status_code == 204
    assert not _get(client, team, alice, "recent-payments")
    undo = f"/api/teams/{team}/guest-payments/{entry['id']}"
    assert client.delete(undo, headers=alice.headers).status_code == 409
    saved = _get(client, team, alice, f"expenses/{receipt['id']}")
    assert _repay(client, team, alice, saved, saved["shares"][0], paid=0).status_code == 409


def test_friend_pays_me_directly_without_a_membership_or_a_team_debt(
    client, team, alice, bob, session
):
    ledger = _personal(client, team, alice)
    expense = _buy(client, team, alice)
    me, guest = expense["shares"]
    assert me["amount"] == guest["amount"] == 600_00
    assert guest["guest_name"] == "Дима" and guest["guest_paid"] == 0
    assert "user_id" not in guest
    assert session.scalar(select(func.count(User.id))) == 3
    assert len(_get(client, team, alice, "")["members"]) == 3
    listed = _get(client, team, alice, "expenses?q=дИМа")["items"]
    assert [row["id"] for row in listed] == [expense["id"]]
    assert listed[0]["shares"][1]["id"] == guest["id"]
    balances = _get(client, team, alice, "balances")
    assert balances["total_spend"] == 1200_00
    assert all(row["net"] == 0 for row in balances["balances"])
    assert balances["transfers"] == []
    assert balances["guest_debts"] == [
        {
            "id": guest["id"],
            "guest_name": "Дима",
            "expense_id": expense["id"],
            "title": "Dinner",
            "spent_at": DAY,
            "payer_id": alice.id,
            "payer_name": alice.name,
            "guest_paid": 0,
            "outstanding": 600_00,
        }
    ]
    for actor in (alice, bob):
        summary = client.get("/api/teams", headers=actor.headers).json()[0]
        assert summary["member_count"] == 3 and summary["my_balance"] == 0
    before = _get(client, ledger, alice, f"budget?month={DAY}")
    assert before["month"]["spent"] == 600_00
    assert _payment(client, team, alice, expense).status_code == 204
    assert _payment(client, team, alice, expense).status_code == 204
    assert _get(client, team, alice, "balances") == balances | {"guest_debts": []}
    assert _get(client, team, alice, "settlements") == []
    assert _get(client, ledger, alice, f"budget?month={DAY}") == before
    assert _payment(client, team, alice, expense, 0).status_code == 204
    assert _get(client, team, alice, "balances") == balances


def test_itemised_guests_roll_up_exactly_and_only_members_enter_transfers(
    client, team, alice, bob, carol
):
    a, b = {"user_id": alice.id}, {"user_id": bob.id}
    first, second = {"guest_name": "Bob"}, {"guest_name": "Alex"}
    lines = [
        {"name": "Shared", "total": 100, "shares": [first, a, b]},
        {"name": "Guest only", "total": 200, "shares": [first]},
        {"name": "Two guests", "total": 9, "shares": [first, second | {"weight": 2}]},
        {"name": "Refund", "total": -15, "shares": [second]},
    ]
    expense = _buy(
        client, team, carol, payer_id=alice.id, split_mode="items", shares=[], items=lines
    )
    assert expense["total"] == 294 == sum(s["amount"] for s in expense["shares"])
    for item in expense["items"]:
        assert sum(s["amount"] for s in item["shares"]) == item["total"]
    saved = _get(client, team, alice, f"expenses/{expense['id']}")
    assert saved["shares"] == expense["shares"]
    assert [s["amount"] for s in saved["items"][0]["shares"]] == [34, 33, 33]
    assert saved["items"][0]["shares"][0]["guest_name"] == "Bob"
    balances = _get(client, team, alice, "balances")
    assert {g["guest_name"]: g["outstanding"] for g in balances["guest_debts"]} == {
        "Bob": 237,
        "Alex": -9,
    }
    assert balances["transfers"] == [{"from_user_id": bob.id, "to_user_id": alice.id, "amount": 33}]
    assert sum(b["net"] for b in balances["balances"]) == 0
    notices = client.get("/api/notifications", headers=bob.headers).json()["items"]
    assert len(notices) == 1 and notices[0]["share"] == 33 and notices[0]["total"] == 294
    for actor, expected in ((alice, 33), (bob, -33), (carol, 0)):
        assert client.get("/api/teams", headers=actor.headers).json()[0]["my_balance"] == expected

    people = _get(client, team, alice, "spending/people")
    assert len(people["people"]) == 3
    assert people["guests"] == [{"date": DAY, "total": 228, "expense_count": 1}]
    assert people["people"][0]["paid"][0]["total"] == 294
    assert people["people"][0]["share"][0]["total"] == 33
    period = f"start={DAY}&end=2026-12-31"
    for endpoint in ("categories", "expenses"):
        url = f"spending/{endpoint}?{period}&person=guests"
        assert _get(client, team, alice, url)[0]["total"] == 228
        assert _get(client, team, alice, url + f"&person={bob.id}")[0]["total"] == 261
        assert _get(client, team, alice, url + "&measure=paid") == []


def test_guest_only_receipt_and_team_payback_do_not_cancel_each_other(client, team, alice, bob):
    ledger = _personal(client, team, alice)
    _buy(client, team, alice, total=100_00, shares=[{"user_id": bob.id}])
    receipt = _buy(client, team, alice, total=200_00, shares=[{"guest_name": "Alex"}])
    assert _get(client, ledger, alice, f"budget?month={DAY}")["month"]["spent"] == 0
    before = _get(client, team, bob, "balances")
    assert before["transfers"] == [
        {"from_user_id": bob.id, "to_user_id": alice.id, "amount": 100_00}
    ]
    assert before["guest_debts"][0]["outstanding"] == 200_00
    payment = client.post(
        f"/api/teams/{team}/settlements",
        headers=bob.headers,
        json={**before["transfers"][0], "settled_at": DAY},
    )
    assert payment.status_code == 201
    after = _get(client, team, bob, "balances")
    assert after["transfers"] == [] and after["guest_debts"] == before["guest_debts"]
    assert _payment(client, team, alice, receipt, 50_00).status_code == 204
    partial = _get(client, team, alice, "balances")
    assert partial["guest_debts"][0]["outstanding"] == 150_00
    assert all(person["net"] == 0 for person in partial["balances"])
    assert _payment(client, team, alice, receipt).status_code == 204
    assert _get(client, team, alice, "balances") == after | {"guest_debts": []}


def test_guest_payments_survive_corrections_and_cannot_move_to_other_receipts(
    client, team, alice, bob, session
):
    original = _buy(client, team, alice)
    other = _buy(client, team, alice)
    # Even identically named guests on two receipts are independent.
    assert _payment(client, team, alice, original | {"id": other["id"]}).status_code == 404
    member_share = session.scalar(
        select(ExpenseShare.id).where(
            ExpenseShare.expense_id == uuid.UUID(original["id"]), ExpenseShare.user_id.is_not(None)
        )
    )
    path = f"/api/teams/{team}/expenses/{original['id']}"
    assert (
        client.put(
            f"{path}/guests/{member_share}", json={"paid": 100}, headers=alice.headers
        ).status_code
        == 404
    )
    assert _payment(client, team, alice, original).status_code == 204
    assert len(_get(client, team, alice, "balances")["guest_debts"]) == 1
    for changed in (_body(alice, payer_id=bob.id), _body(alice, shares=[{"user_id": alice.id}])):
        assert client.put(path, headers=alice.headers, json=changed).status_code == 409
    for total, remaining in ((1300_00, 50_00), (1000_00, -100_00)):
        updated = client.put(path, headers=alice.headers, json=_body(alice, total=total))
        assert updated.status_code == 200
        assert updated.json()["shares"][1]["guest_paid"] == 600_00
        debts = _get(client, team, bob, "balances")["guest_debts"]
        assert {d["expense_id"]: d["outstanding"] for d in debts} == {
            original["id"]: remaining,
            other["id"]: 600_00,
        }
    assert _payment(client, team, alice, original).status_code == 404
    assert _payment(client, team, alice, updated.json()).status_code == 204
    assert _payment(client, team, alice, updated.json(), 600_00).status_code == 204
    assert _get(client, team, bob, "balances")["guest_debts"] == debts
    assert _payment(client, team, alice, updated.json(), 0).status_code == 204
    result = client.put(
        path, headers=alice.headers, json=_body(alice, shares=[{"user_id": alice.id}])
    )
    assert result.status_code == 200
    assert len(_get(client, team, alice, "balances")["guest_debts"]) == 1


def test_private_plan_with_guest_stays_private_and_a_guest_can_have_an_entire_line(
    client, team, alice, bob, session
):
    ledger = _personal(client, team, bob)
    base = f"/api/teams/{ledger}"
    plan = client.post(
        f"{base}/plans", headers=bob.headers, json={"title": "Plan", "items": [{"name": "Ticket"}]}
    ).json()
    guest = {"guest_name": "Guest"}
    body = _body(
        alice,
        split_mode="items",
        shares=[],
        items=[
            {"name": "Ticket", "total": 500, "shares": [guest]},
            {"name": "Shared", "total": 101, "shares": [{"user_id": bob.id}, guest]},
        ],
    )
    created = client.post(f"{base}/plans/{plan['id']}/complete", headers=bob.headers, json=body)
    assert created.status_code == 201, created.text
    expense = created.json()
    assert expense["payer_id"] == bob.id
    assert _get(client, ledger, bob, "balances")["guest_debts"][0]["outstanding"] == 550
    assert _get(client, ledger, bob, f"budget?month={DAY}")["month"]["spent"] == 51
    assert _get(client, ledger, bob, "spending/people")["guests"][0]["total"] == 550
    assert _get(client, team, bob, "spending/people")["guests"] == []
    assert _get(client, team, alice, "spending/people")["guests"] == []
    assert _get(client, team, alice, "balances")["guest_debts"] == []
    assert client.get("/api/notifications", headers=alice.headers).json()["items"] == []
    assert _payment(client, ledger, alice, expense).status_code == 404
    assert _payment(client, team, bob, expense).status_code == 404
    assert _payment(client, ledger, bob, expense).status_code == 204
    assert client.delete(f"{base}/expenses/{expense['id']}", headers=bob.headers).status_code == 204
    assert session.scalar(select(func.count(ExpenseShare.id))) == 0
    assert session.scalar(select(func.count(ItemShare.id))) == 0
    assert _get(client, ledger, bob, "spending/people")["guests"] == []
    assert _get(client, team, bob, "spending/people")["guests"] == []
    assert (
        client.post(f"{base}/expenses", json=_body(alice), headers=bob.headers).status_code == 422
    )


@pytest.mark.parametrize(
    "shares",
    [
        [{}],
        [{"guest_name": " "}],
        [{"guest_name": "x" * 81}],
        [{"guest_name": "x", "user_id": str(uuid.uuid4())}],
        [{"guest_name": "x"}, {"guest_name": " x "}],
        [{"guest_name": "Дима"}, {"guest_name": "дима"}],
        [{"guest_name": "guest", "weight": 0}],
        [{"guest_name": "guest"}, {"user_id": str(uuid.uuid4())}],
    ],
)
def test_guest_shares_are_validated_for_whole_expenses_and_items(client, team, alice, shares):
    for body in (
        _body(alice, shares=shares),
        _body(
            alice,
            shares=[],
            split_mode="items",
            items=[{"name": "X", "total": 1, "shares": shares}],
        ),
    ):
        response = client.post(f"/api/teams/{team}/expenses", json=body, headers=alice.headers)
        assert response.status_code == 422, response.text
