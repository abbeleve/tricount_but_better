def _budget(client, ledger, actor, month="2024-02-01"):
    response = client.get(
        f"/api/teams/{ledger}/budget", params={"month": month}, headers=actor.headers
    )
    assert response.status_code == 200, response.text
    return response.json()


def _income(client, ledger, actor, amount, day):
    response = client.post(
        f"/api/teams/{ledger}/budget/income",
        json={"amount": amount, "received_at": day},
        headers=actor.headers,
    )
    assert response.status_code == 201, response.text
    return response.json()


def _buy(client, ledger, payer, amount, day, *participants):
    response = client.post(
        f"/api/teams/{ledger}/expenses",
        json={
            "title": "Purchase",
            "payer_id": payer.id,
            "total": amount,
            "spent_at": day,
            "shares": [{"user_id": person.id} for person in participants],
        },
        headers=payer.headers,
    )
    assert response.status_code == 201, response.text


def test_budget_uses_calendar_months_and_signed_expenses(client, team, alice, bob):
    zero = {"income": 0, "spent": 0, "remaining": 0}
    assert _budget(client, team, alice) == {
        "month": zero,
        "overall": zero,
        "entries": [],
        "spending": [],
    }
    _buy(client, team, alice, 12000, "2024-02-01", alice, bob)
    _buy(client, team, alice, -500, "2024-02-29", alice)
    _buy(client, team, alice, 300, "2024-03-01", alice)
    base = f"/api/teams/{team}"
    assert (
        client.post(
            f"{base}/plans",
            headers=alice.headers,
            json={"title": "Unpaid", "items": [{"name": "TV", "total": 9999}]},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"{base}/settlements",
            headers=bob.headers,
            json={
                "from_user_id": bob.id,
                "to_user_id": alice.id,
                "amount": 200,
                "settled_at": "2024-02-03",
            },
        ).status_code
        == 201
    )
    balances = client.get(f"{base}/balances", headers=alice.headers).json()
    _income(client, team, alice, 20000, "2024-01-31")
    first = _income(client, team, alice, 1000, "2024-02-01")
    last = _income(client, team, bob, 3000, "2024-02-29")
    assert _budget(client, team, bob, "2024-02-17") == {
        "month": {"income": 4000, "spent": 11500, "remaining": -7500},
        "overall": {"income": 24000, "spent": 11800, "remaining": 12200},
        "entries": [last, first],
        "spending": [
            {"date": "2024-02-01", "total": 12000, "expense_count": 1},
            {"date": "2024-02-29", "total": -500, "expense_count": 1},
        ],
    }
    assert client.get(f"{base}/balances", headers=alice.headers).json() == balances


def test_budget_income_corrections_move_between_months(client, team, alice):
    entry = _income(client, team, alice, 4000, "2024-12-31")
    path = f"/api/teams/{team}/budget/income/{entry['id']}"
    body = {"title": "  Salary  ", "amount": 5000, "received_at": "2025-01-01"}
    changed = client.put(path, headers=alice.headers, json=body)
    assert changed.status_code == 200
    assert changed.json()["title"] == "Salary"
    old = _budget(client, team, alice, "2024-12-01")
    assert old["month"]["remaining"] == 0 and old["entries"] == []
    assert old["overall"]["remaining"] == 5000
    assert _budget(client, team, alice, "2025-01-01")["entries"] == [changed.json()]
    assert client.delete(path, headers=alice.headers).status_code == 204
    assert _budget(client, team, alice, "2025-01-01")["overall"]["remaining"] == 0


def test_personal_budget_counts_only_owned_income_and_shares(client, team, alice, bob, carol):
    shared = f"/api/teams/{team}"
    private = client.post(f"{shared}/personal", headers=bob.headers).json()["id"]
    other = client.post(f"{shared}/personal", headers=carol.headers).json()["id"]
    _buy(client, team, alice, 1000, "2024-02-03", alice, bob)
    _buy(client, team, bob, 700, "2024-02-04", carol)
    _buy(client, private, bob, 900, "2024-02-05", bob)
    _buy(client, other, carol, 350, "2024-02-06", carol)
    _income(client, team, alice, 5000, "2024-02-07")
    income = _income(client, private, bob, 4000, "2024-02-08")
    assert _budget(client, team, bob)["month"] == {"income": 5000, "spent": 1700, "remaining": 3300}
    mine = _budget(client, private, bob)
    assert mine["month"] == {"income": 4000, "spent": 1400, "remaining": 2600}
    assert mine["overall"] == mine["month"] and mine["entries"] == [income]
    assert mine["spending"] == [
        {"date": "2024-02-03", "total": 500, "expense_count": 1},
        {"date": "2024-02-05", "total": 900, "expense_count": 1},
    ]
    assert _budget(client, other, carol)["overall"]["remaining"] == -1050
    path = f"/api/teams/{private}/budget"
    assert (
        client.get(path, params={"month": "2024-02-01"}, headers=alice.headers).status_code == 404
    )
    for base in (f"{shared}/budget", path):
        url = f"{base}/income/{income['id']}"
        assert client.put(url, json=income, headers=alice.headers).status_code == 404
        assert client.delete(url, headers=alice.headers).status_code == 404


def test_income_validation_and_membership(client, alice, bob):
    team = client.post("/api/teams", json={"name": "Mine"}, headers=alice.headers).json()["id"]
    path = f"/api/teams/{team}/budget/income"
    body = {"amount": 1, "received_at": "2024-02-01"}
    assert client.post(path, json=body).status_code == 401
    assert client.post(path, json=body, headers=bob.headers).status_code == 404
    for invalid in (
        {"amount": 0},
        {"amount": -1},
        {"amount": 1.5},
        {"amount": 2**53},
        {"received_at": "2025-02-29"},
    ):
        assert client.post(path, json=body | invalid, headers=alice.headers).status_code == 422
