from datetime import date
from uuid import UUID

from tricount_but_better.models import BudgetIncome


def _ledger(client, team, actor):
    response = client.post(f"/api/teams/{team}/personal", headers=actor.headers)
    assert response.status_code == 200
    return response.json()["id"]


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
    ledger = _ledger(client, team, alice)
    zero = {"income": 0, "spent": 0, "remaining": 0}
    assert _budget(client, ledger, alice) == {
        "month": zero,
        "overall": zero,
        "entries": [],
        "history": [],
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
    _buy(client, ledger, alice, 101, "2023-08-31", alice)
    _income(client, ledger, alice, 20000, "2023-09-01")
    first = _income(client, ledger, alice, 1000, "2024-02-01")
    last = _income(client, ledger, alice, 3000, "2024-02-29")
    assert _budget(client, ledger, alice, "2024-02-17") == {
        "month": {"income": 4000, "spent": 5500, "remaining": -1500},
        "overall": {"income": 24000, "spent": 5901, "remaining": 18099},
        "entries": [last, first],
        "history": [
            {"date": "2023-09-01", "income": 20000, "spent": 0},
            {"date": "2024-02-01", "income": 1000, "spent": 6000},
            {"date": "2024-02-29", "income": 3000, "spent": -500},
        ],
        "spending": [
            {"date": "2024-02-01", "total": 6000, "expense_count": 1},
            {"date": "2024-02-29", "total": -500, "expense_count": 1},
        ],
    }
    assert client.get(f"{base}/balances", headers=alice.headers).json() == balances


def test_budget_income_corrections_move_between_months(client, team, alice):
    ledger = _ledger(client, team, alice)
    entry = _income(client, ledger, alice, 4000, "2024-12-31")
    path = f"/api/teams/{ledger}/budget/income/{entry['id']}"
    body = {"title": "  Salary  ", "amount": 5000, "received_at": "2025-01-01"}
    changed = client.put(path, headers=alice.headers, json=body)
    assert changed.status_code == 200
    assert changed.json()["title"] == "Salary"
    old = _budget(client, ledger, alice, "2024-12-01")
    assert old["month"]["remaining"] == 0 and old["entries"] == [] and old["history"] == []
    assert old["overall"]["remaining"] == 5000
    assert _budget(client, ledger, alice, "2025-01-01")["entries"] == [changed.json()]
    assert client.delete(path, headers=alice.headers).status_code == 204
    assert _budget(client, ledger, alice, "2025-01-01")["overall"]["remaining"] == 0


def test_personal_budget_counts_only_owned_income_and_shares(
    client, team, alice, bob, carol, session
):
    shared = f"/api/teams/{team}"
    private = client.post(f"{shared}/personal", headers=bob.headers).json()["id"]
    other = client.post(f"{shared}/personal", headers=carol.headers).json()["id"]
    _buy(client, team, alice, 1000, "2024-02-03", alice, bob)
    _buy(client, team, bob, 700, "2024-02-04", carol)
    _buy(client, private, bob, 900, "2024-02-05", bob)
    _buy(client, other, carol, 350, "2024-02-06", carol)
    legacy = BudgetIncome(
        team_id=UUID(team), title="Legacy", amount=5000, received_at=date(2024, 2, 7)
    )
    session.add(legacy)
    session.commit()
    income = _income(client, private, bob, 4000, "2024-02-08")
    path = f"{shared}/budget"
    assert (
        client.get(path, params={"month": "2024-02-01"}, headers=alice.headers).status_code == 404
    )
    assert client.post(f"{path}/income", json=income, headers=alice.headers).status_code == 404
    for ledger_id in (team, private):
        url = f"/api/teams/{ledger_id}/budget/income/{legacy.id}"
        assert client.put(url, json=income, headers=bob.headers).status_code == 404
        assert client.delete(url, headers=bob.headers).status_code == 404
    mine = _budget(client, private, bob)
    assert mine["month"] == {"income": 4000, "spent": 1400, "remaining": 2600}
    assert mine["overall"] == mine["month"] and mine["entries"] == [income]
    assert mine["history"] == [
        {"date": "2024-02-03", "income": 0, "spent": 500},
        {"date": "2024-02-05", "income": 0, "spent": 900},
        {"date": "2024-02-08", "income": 4000, "spent": 0},
    ]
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
    ledger = _ledger(client, team, alice)
    path = f"/api/teams/{ledger}/budget/income"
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
