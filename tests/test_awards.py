"""Only the group's own activity can award monthly medals."""

import uuid
from datetime import date

from tricount_but_better.awards import Scores, food_award, local_day


def _awards(client, team, actor, month="2024-02"):
    response = client.get(f"/api/teams/{team}/awards?month={month}", headers=actor.headers)
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["month"] == month
    return (
        {a["kind"]: (a["value"], set(a["user_ids"])) for a in result["awards"]},
        {m["user_id"]: m["wins"] for m in result["collection"]},
    )


def _buy(client, team, actor, total, day, title="Purchase", **fields):
    response = client.post(
        f"/api/teams/{team}/expenses",
        json={
            "payer_id": actor.id,
            "title": title,
            "total": total,
            "shares": [{"user_id": actor.id}],
            "spent_at": day,
            **fields,
        },
        headers=actor.headers,
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


def test_monthly_awards_include_ties_net_refunds_and_recalculate_on_delete(
    client, team, alice, bob, carol
):
    assert _awards(client, team, alice) == ({}, {alice.id: {}, bob.id: {}, carol.id: {}})
    _buy(client, team, alice, 1000, "2024-01-31")
    _buy(client, team, alice, 1000, "2024-02-01")
    _buy(client, team, bob, 1000, "2024-02-29")
    refund = _buy(client, team, alice, -200, "2024-02-12")
    _buy(client, team, carol, 9000, "2024-03-01")
    private = client.post(f"/api/teams/{team}/personal", headers=carol.headers).json()["id"]
    _buy(client, private, carol, 99999, "2024-02-01", "Burger")
    for day in ("2024-02-01", "2024-02-21"):
        response = client.post(
            f"/api/teams/{team}/settlements",
            json={
                "from_user_id": carol.id,
                "to_user_id": bob.id,
                "amount": 100,
                "settled_at": day,
            },
            headers=alice.headers,
        )
        assert response.status_code == 201, response.text

    awards, wins = _awards(client, team, bob)
    assert awards == {
        "whale": (1000, {alice.id, bob.id}),
        "ninja": (28, {alice.id}),
        "oligarch": (1000, {bob.id}),
        "wizard": (2, {carol.id}),
    }
    assert wins[alice.id]["whale"] == 2
    assert wins[alice.id]["oligarch"] == 1
    assert wins[carol.id] == {"wizard": 1}
    assert _awards(client, team, carol) == (awards, wins)
    path = f"/api/teams/{team}/expenses/{refund}"
    assert client.delete(path, headers=alice.headers).status_code == 204
    updated, wins = _awards(client, team, alice)
    assert updated["oligarch"] == (1000, {alice.id, bob.id})
    assert wins[alice.id]["oligarch"] == 2


def test_food_lines_override_receipt_category_and_follow_the_payer(client, team, alice, bob):
    base = f"/api/teams/{team}"
    categories = client.get(f"{base}/categories", headers=alice.headers).json()
    grocery = next(c["id"] for c in categories if c["name"] == "Groceries")
    fast = client.post(f"{base}/categories", json={"name": "Фастфуд"}, headers=alice.headers)
    shares = [{"user_id": alice.id}, {"user_id": bob.id}]
    response = client.post(
        f"{base}/expenses",
        headers=alice.headers,
        json={
            "payer_id": bob.id,
            "title": "Mixed basket",
            "spent_at": "2024-02-06",
            "category_id": grocery,
            "split_mode": "items",
            "items": [
                {"name": "Apple", "total": 400, "shares": shares},
                {"name": "Bread", "total": 200, "shares": shares},
                {
                    "name": "Lunch",
                    "total": 550,
                    "category_id": fast.json()["id"],
                    "shares": shares,
                },
            ],
        },
    )
    assert response.status_code == 201, response.text
    _buy(client, team, bob, -50, "2024-02-15", category_id=grocery)
    _buy(client, team, alice, 700, "2024-02-17", "Шаурма у метро")
    awards, _ = _awards(client, team, alice)
    assert awards["hamster"] == (550, {bob.id})
    assert awards["shawarma"] == (700, {alice.id})
    assert awards["whale"] == (1150, {bob.id})
    assert awards["oligarch"] == (1100, {bob.id})


def test_awards_require_group_membership_and_valid_calendar_month(client, alice, bob):
    team = client.post("/api/teams", json={"name": "Home"}, headers=alice.headers).json()["id"]
    base = f"/api/teams/{team}"
    private = client.post(f"{base}/personal", headers=alice.headers).json()["id"]
    path = f"{base}/awards?month=2024-02"
    assert client.get(path).status_code == 401
    assert client.get(path, headers=bob.headers).status_code == 404
    private_path = f"/api/teams/{private}/awards?month=2024-02"
    assert client.get(private_path, headers=alice.headers).status_code == 404
    for month in ["2024-00", "0000-01", "2024-13", "2024-01-01", "bad"]:
        url = f"{base}/awards?month={month}"
        assert client.get(url, headers=alice.headers).status_code == 422
    _buy(client, team, alice, 123, "9999-12-31")
    future = f"{base}/awards?month=9999-12&today=9999-12-31"
    assert client.get(future, headers=alice.headers).json()["awards"] == []


def test_streak_uses_only_member_days_and_month_to_date():
    first = date(2024, 2, 1)
    today = date(2024, 2, 12)
    alice, bob, carol = (uuid.uuid4() for _ in range(3))
    members = {alice: first, bob: first.replace(day=10), carol: today.replace(day=13)}
    scores = Scores()
    assert list(scores.winners(members, first, today)) == []
    scores.purchases(alice, 2, 200, 200)
    scores.purchases(alice, 9, 400, 400)
    assert ("ninja", 6, [alice]) in list(scores.winners(members, first, today))


def test_food_recognition_and_upload_day_validation():
    assert food_award("ПРОДУКТЫ", "Бургер") == "hamster"
    assert food_award("Fast-food", "Lunch") == "shawarma"
    assert food_award("Eating out", "Cheeseburger") == "shawarma"
    assert food_award("Eating out", "Family dinner") is None
    assert food_award(None, "ШАВЕРМА") == "shawarma"
    assert food_award("Transport", "Burger King") is None
    assert local_day(date.min) == local_day(date.max) == local_day(None)
