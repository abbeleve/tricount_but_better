"""Shared and private spending reconcile independently in every view."""

import uuid
from datetime import date

from sqlalchemy import insert

from tricount_but_better.models import Expense


def _add(client, team, alice, **changes):
    body = {
        "title": "Purchase",
        "payer_id": alice.id,
        "spent_at": "2026-10-01",
        "total": 101,
        "shares": [{"user_id": alice.id}],
    }
    body.update(changes)
    response = client.post(f"/api/teams/{team}/expenses", json=body, headers=alice.headers)
    assert response.status_code == 201, response.text
    return response.json()


def _spending(client, team, actor):
    response = client.get(f"/api/teams/{team}/spending", headers=actor.headers)
    assert response.status_code == 200, response.text
    return response.json()


def _personal(client, team, actor):
    response = client.post(f"/api/teams/{team}/personal", headers=actor.headers)
    assert response.status_code == 200, response.text
    return response.json()["id"]


def test_empty_spending_and_membership(client, team, alice, bob):
    assert _spending(client, team, bob) == {"currency": "RUB", "days": []}
    assert client.get(f"/api/teams/{team}/spending").status_code == 401
    private = client.post(
        "/api/teams", json={"name": "Private", "currency": "JPY"}, headers=alice.headers
    ).json()["id"]
    assert _spending(client, private, alice)["currency"] == "JPY"
    assert client.get(f"/api/teams/{private}/spending", headers=bob.headers).status_code == 404


def test_spending_counts_purchase_dates_once_and_excludes_other_money(client, team, alice, bob):
    _add(client, team, alice, spent_at="2025-12-31", total=123)
    _add(client, team, alice, spent_at="2026-10-01", total=101)
    _add(client, team, alice, spent_at="2026-10-01", total=-50, title="Refund")
    _add(
        client,
        team,
        alice,
        spent_at="2024-02-29",
        split_mode="items",
        total=None,
        shares=[],
        items=[
            {"name": "A", "total": 201, "shares": [{"user_id": alice.id}, {"user_id": bob.id}]},
            {"name": "B", "total": 99, "shares": [{"user_id": bob.id}]},
        ],
    )
    # Future purchase dates remain in history for the client to filter by its local today.
    _add(client, team, alice, spent_at="2027-01-01", total=999)
    other = client.post("/api/teams", json={"name": "Other"}, headers=alice.headers).json()["id"]
    _add(client, other, alice, total=10000)
    assert (
        client.post(
            f"/api/teams/{team}/plans",
            headers=alice.headers,
            json={"title": "Later", "items": [{"name": "Plan", "total": 10000}]},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/teams/{team}/settlements",
            headers=alice.headers,
            json={
                "from_user_id": bob.id,
                "to_user_id": alice.id,
                "amount": 10000,
                "settled_at": "2026-10-01",
            },
        ).status_code
        == 201
    )
    assert _spending(client, team, bob) == {
        "currency": "RUB",
        "days": [
            {"date": "2024-02-29", "total": 300, "expense_count": 1},
            {"date": "2025-12-31", "total": 123, "expense_count": 1},
            {"date": "2026-10-01", "total": 51, "expense_count": 2},
            {"date": "2027-01-01", "total": 999, "expense_count": 1},
        ],
    }


def test_spending_is_not_truncated_by_expense_pagination(client, team, alice, session):
    session.execute(
        insert(Expense),
        [
            {
                "team_id": uuid.UUID(team),
                "payer_id": uuid.UUID(alice.id),
                "created_by_id": uuid.UUID(alice.id),
                "title": f"Purchase {i}",
                "currency": "RUB",
                "total": 7,
                "spent_at": date(2026, 9, 1),
            }
            for i in range(205)
        ],
    )
    session.commit()
    assert _spending(client, team, alice)["days"] == [
        {"date": "2026-09-01", "total": 1435, "expense_count": 205}
    ]
    details = _details(client, team, alice, "expenses", start="2026-09-01", end="2026-09-02")
    assert len(details) == 205


def _details(client, team, actor, kind, **filters):
    response = client.get(
        f"/api/teams/{team}/spending/{kind}",
        headers=actor.headers,
        params={"start": "2026-10-01", "end": "2026-10-02"} | filters,
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_spending_details_use_item_categories_and_stored_shares(client, team, alice, bob):
    categories = client.get(f"/api/teams/{team}/categories", headers=alice.headers).json()
    food, home = (category["id"] for category in categories[:2])
    receipt = _add(
        client,
        team,
        alice,
        category_id=food,
        split_mode="items",
        total=None,
        shares=[],
        items=[
            {"name": "A", "total": 201, "shares": [{"user_id": alice.id}, {"user_id": bob.id}]},
            {"name": "B", "total": 99, "category_id": home, "shares": [{"user_id": bob.id}]},
        ],
    )
    refund = _add(client, team, bob, total=-30)
    _add(client, team, bob, total=1000, spent_at="2026-10-02")
    shares = {s["user_id"]: s["amount"] for s in receipt["items"][0]["shares"]}

    def totals(**filters):
        rows = _details(client, team, bob, "categories", **filters)
        return {row["category_id"]: row["total"] for row in rows}

    assert totals() == {food: 201, home: 99, None: -30}
    assert totals(person=alice.id, measure="paid") == {food: 201, home: 99}
    assert totals(person=bob.id, measure="paid") == {None: -30}
    assert totals(person=alice.id) == {food: shares[alice.id]}
    assert totals(person=bob.id) == {food: shares[bob.id], home: 99, None: -30}
    assert totals(person=[alice.id, bob.id]) == totals()
    rows = _details(client, team, bob, "expenses", person=bob.id)
    assert {row["id"]: row["total"] for row in rows} == {
        receipt["id"]: shares[bob.id] + 99,
        refund["id"]: -30,
    }
    assert _details(client, team, bob, "expenses", category="none")[0]["id"] == refund["id"]
    assert _details(client, team, bob, "expenses", category=home)[0]["total"] == 99
    assert not _details(client, team, alice, "expenses", category=home, person=alice.id)


def test_spending_details_keep_private_links_and_categories_private(client, team, alice, bob):
    ledger = _personal(client, team, alice)
    path = f"/api/teams/{ledger}"
    category = client.post(
        f"{path}/categories", json={"name": "Private test"}, headers=alice.headers
    ).json()
    purchase = _add(client, ledger, alice, category_id=category["id"])
    row = _details(client, ledger, alice, "expenses")[0]
    assert row["team_id"] == ledger and row["id"] == purchase["id"]
    group = _details(client, ledger, alice, "categories")[0]
    assert group["personal"] and group["name"] == "Private test"
    for kind in ("categories", "expenses"):
        assert not _details(client, team, alice, kind)
        assert not _details(client, team, alice, kind, person=alice.id, measure="paid")
        assert not _details(client, team, bob, kind, person=alice.id)
        params = {"start": "2026-10-01", "end": "2026-10-02"}
        response = client.get(f"{path}/spending/{kind}", params=params, headers=bob.headers)
        assert response.status_code == 404


def test_same_day_guest_receipts_reconcile_in_each_ledger(client, team, alice, bob):
    private = _personal(client, team, alice)
    receipts = {}
    for ledger, amount in ((team, 301), (private, 405)):
        receipts[ledger] = _add(
            client,
            ledger,
            alice,
            total=amount,
            title="Dinner",
            shares=[{"user_id": alice.id}, {"guest_name": "Алексей"}],
        )
    for ledger, receipt in receipts.items():
        total = receipt["total"]
        guest_share = total // 2
        assert _people(client, ledger, alice)["guests"] == [
            {"date": "2026-10-01", "total": guest_share, "expense_count": 1}
        ]
        for filters, expected in (
            ({}, total),
            ({"person": alice.id, "measure": "paid"}, total),
            ({"person": alice.id}, total - guest_share),
            ({"person": "guests"}, guest_share),
            ({"person": [alice.id, "guests"]}, total),
        ):
            (group,) = _details(client, ledger, alice, "categories", **filters)
            assert group["personal"] is (ledger == private)
            (link,) = _details(client, ledger, alice, "expenses", category="none", **filters)
            assert link["team_id"] == ledger
            assert link["id"] == receipt["id"]
            assert group["total"] == link["total"] == expected

    assert _people(client, team, alice) == _people(client, team, bob)
    assert _details(client, team, bob, "expenses") == _details(client, team, alice, "expenses")


def test_spending_updates_after_edit_and_delete(client, team, alice):
    expense = _add(client, team, alice)
    response = client.put(
        f"/api/teams/{team}/expenses/{expense['id']}",
        headers=alice.headers,
        json={
            "title": "Corrected",
            "payer_id": alice.id,
            "spent_at": "2025-12-31",
            "total": 777,
            "shares": [{"user_id": alice.id}],
        },
    )
    assert response.status_code == 200, response.text
    assert _spending(client, team, alice)["days"] == [
        {"date": "2025-12-31", "total": 777, "expense_count": 1}
    ]
    assert (
        client.delete(
            f"/api/teams/{team}/expenses/{expense['id']}", headers=alice.headers
        ).status_code
        == 204
    )
    assert _spending(client, team, alice)["days"] == []


def test_spending_separates_shared_purchases_and_each_private_ledger(
    client, team, alice, bob, carol
):
    _add(client, team, alice, total=300)
    alice_ledger = _personal(client, team, alice)
    bob_ledger = _personal(client, team, bob)
    _add(
        client,
        alice_ledger,
        alice,
        split_mode="items",
        total=None,
        shares=[],
        items=[
            {"name": "A", "total": 20, "shares": [{"user_id": alice.id}]},
            {"name": "B", "total": 30, "shares": [{"user_id": alice.id}]},
        ],
    )
    _add(client, alice_ledger, alice, total=-10, spent_at="2026-10-02", title="Refund")
    _add(client, bob_ledger, bob, total=70)
    other = client.post("/api/teams", json={"name": "Other"}, headers=alice.headers).json()["id"]
    _add(client, _personal(client, other, alice), alice, total=9999)

    expected_shared = [{"date": "2026-10-01", "total": 300, "expense_count": 1}]
    for viewer in (alice, bob, carol):
        assert _spending(client, team, viewer)["days"] == expected_shared
    # A query parameter cannot select another member's private contribution.
    assert (
        client.get(f"/api/teams/{team}/spending?user_id={alice.id}", headers=carol.headers).json()[
            "days"
        ]
        == expected_shared
    )
    # Each private endpoint counts just its own receipts, once per purchase.
    assert _spending(client, alice_ledger, alice)["days"] == [
        {"date": "2026-10-01", "total": 50, "expense_count": 1},
        {"date": "2026-10-02", "total": -10, "expense_count": 1},
    ]
    assert _spending(client, bob_ledger, bob)["days"] == [
        {"date": "2026-10-01", "total": 70, "expense_count": 1},
    ]
    assert (
        client.get(f"/api/teams/{team}/balances", headers=alice.headers).json()["total_spend"]
        == 300
    )
    assert (
        client.get(f"/api/teams/{team}/expenses", headers=alice.headers).json()["total_count"] == 1
    )


def test_personal_edits_and_deletions_only_affect_private_statistics(client, team, alice, bob):
    _add(client, team, bob, total=100)
    original = _spending(client, team, bob)
    ledger = _personal(client, team, alice)
    expense = _add(client, ledger, alice, total=25)
    assert _spending(client, team, alice) == original
    assert _spending(client, ledger, alice)["days"] == [
        {"date": "2026-10-01", "total": 25, "expense_count": 1},
    ]
    endpoint = f"/api/teams/{ledger}/expenses/{expense['id']}"
    response = client.put(
        endpoint,
        headers=alice.headers,
        json={
            "title": "Corrected",
            "payer_id": alice.id,
            "spent_at": "2026-10-02",
            "total": 75,
            "shares": [{"user_id": alice.id}],
        },
    )
    assert response.status_code == 200, response.text
    assert _spending(client, team, alice) == original
    assert _spending(client, ledger, alice)["days"] == [
        {"date": "2026-10-02", "total": 75, "expense_count": 1},
    ]
    assert client.delete(endpoint, headers=alice.headers).status_code == 204
    assert not _spending(client, ledger, alice)["days"]
    assert _spending(client, team, alice) == original


def _people(client, team, actor):
    response = client.get(f"/api/teams/{team}/spending/people", headers=actor.headers)
    assert response.status_code == 200, response.text
    return response.json()


def _days(person, measure):
    return {day["date"]: (day["total"], day["expense_count"]) for day in person[measure]}


def test_people_spending_uses_only_the_chosen_ledger(client, team, alice, bob, carol):
    _add(
        client,
        team,
        alice,
        total=300,
        shares=[{"user_id": person.id} for person in (alice, bob, carol)],
    )
    for actor, amount in ((alice, 50), (bob, 70)):
        ledger = _personal(client, team, actor)
        _add(client, ledger, actor, total=amount)
        (owner,) = _people(client, ledger, actor)["people"]
        assert owner["user_id"] == actor.id
        assert owner["paid"] == owner["share"] == _spending(client, ledger, actor)["days"]
        assert _days(owner, "paid") == {"2026-10-01": (amount, 1)}
    for viewer in (alice, bob, carol):
        people = _people(client, team, viewer)["people"]
        assert len(people) == 3
        for person in people:
            expected_paid = 300 if person["user_id"] == alice.id else 0
            assert sum(day["total"] for day in person["paid"]) == expected_paid
            assert sum(day["total"] for day in person["share"]) == 100
        total = _spending(client, team, viewer)["days"][0]["total"]
        for measure in ("paid", "share"):
            assert sum(day["total"] for person in people for day in person[measure]) == total


def test_people_spending_splits_who_paid_from_whose_share(client, team, alice, bob, carol):
    everyone = [{"user_id": alice.id}, {"user_id": bob.id}, {"user_id": carol.id}]
    _add(client, team, alice, total=300, shares=everyone)
    _add(client, team, bob, payer_id=bob.id, total=101, shares=[{"user_id": bob.id}])
    _add(
        client,
        team,
        carol,
        payer_id=carol.id,
        spent_at="2026-10-02",
        split_mode="items",
        total=None,
        shares=[],
        items=[
            {"name": "A", "total": 201, "shares": [{"user_id": alice.id}, {"user_id": bob.id}]},
            {"name": "B", "total": 99, "shares": [{"user_id": bob.id}]},
        ],
    )
    _add(client, team, alice, spent_at="2026-10-02", total=-50, title="Refund")

    result = _people(client, team, carol)
    assert result["currency"] == "RUB"
    people = result["people"]
    # Joined order, so a person keeps their colour as the team grows.
    assert [p["display_name"] for p in people] == ["Alice", "Bob", "Carol"]
    assert all(p["is_member"] for p in people)
    a, b, c = people
    assert _days(a, "paid") == {"2026-10-01": (300, 1), "2026-10-02": (-50, 1)}
    assert _days(b, "paid") == {"2026-10-01": (101, 1)}
    assert _days(c, "paid") == {"2026-10-02": (300, 1)}
    assert _days(a, "share")["2026-10-01"] == (100, 1)
    assert _days(b, "share")["2026-10-01"] == (201, 2)
    assert _days(c, "share") == {"2026-10-01": (100, 1)}
    # Item A splits 101/100 between Alice and Bob; Bob also has all of B.
    assert {_days(a, "share")["2026-10-02"][0] + 50, _days(b, "share")["2026-10-02"][0] - 99} == {
        100,
        101,
    }

    # Either way of counting adds up to the team's own spending, day by day.
    team_days = {d["date"]: d["total"] for d in _spending(client, team, alice)["days"]}
    for measure in ("paid", "share"):
        summed: dict[str, int] = {}
        for person in people:
            for day in person[measure]:
                summed[day["date"]] = summed.get(day["date"], 0) + day["total"]
        assert summed == team_days


def test_people_spending_keeps_someone_who_left(client, team, alice, bob, carol):
    _add(client, team, carol, payer_id=carol.id, total=90, shares=[{"user_id": carol.id}])
    left = client.delete(f"/api/teams/{team}/members/{carol.id}", headers=carol.headers)
    assert left.status_code == 204, left.text

    people = _people(client, team, bob)["people"]
    assert [(p["display_name"], p["is_member"]) for p in people] == [
        ("Alice", True),
        ("Bob", True),
        ("Carol", False),
    ]
    assert people[0]["paid"] == people[0]["share"] == []
    assert _days(people[2], "paid") == _days(people[2], "share") == {"2026-10-01": (90, 1)}
    url = f"/api/teams/{team}/spending/people"
    assert client.get(url, headers=carol.headers).status_code == 404
    assert client.get(url).status_code == 401
