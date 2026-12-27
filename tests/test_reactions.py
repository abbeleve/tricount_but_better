"""Reactions belong to shared purchases and identify only the current viewer's choice."""

from sqlalchemy import select

from tricount_but_better.models import ExpenseReaction


def _purchase(actor):
    return {
        "title": "Pizza",
        "payer_id": actor.id,
        "spent_at": "2026-09-11",
        "total": 900_00,
        "shares": [{"user_id": actor.id}],
    }


def _buy(client, team, actor):
    url = f"/api/teams/{team}/expenses"
    response = client.post(url, json=_purchase(actor), headers=actor.headers)
    assert response.status_code == 201, response.text
    assert response.json()["reactions"] == {"counts": {}, "mine": None}
    return f"{url}/{response.json()['id']}"


def _react(client, url, actor, emoji):
    return client.put(f"{url}/reaction", json={"emoji": emoji}, headers=actor.headers)


def test_counts_across_members_and_idempotent_updates(client, team, alice, bob, carol):
    url = _buy(client, team, alice)
    for _ in range(2):
        assert _react(client, url, bob, "🔥").json() == {"counts": {"🔥": 1}, "mine": "🔥"}
    assert _react(client, url, carol, "🔥").json() == {"counts": {"🔥": 2}, "mine": "🔥"}
    assert _react(client, url, bob, "🤨").json() == {"counts": {"🤨": 1, "🔥": 1}, "mine": "🤨"}
    detail = client.get(url, headers=alice.headers).json()
    assert detail["reactions"] == {"counts": {"🤨": 1, "🔥": 1}, "mine": None}
    assert detail["total"] == 900_00
    listing = client.get(f"/api/teams/{team}/expenses?q=Pizza", headers=carol.headers).json()
    assert listing["items"][0]["reactions"] == {"counts": {"🤨": 1, "🔥": 1}, "mine": "🔥"}
    for _ in range(2):
        assert _react(client, url, bob, None).json() == {"counts": {"🔥": 1}, "mine": None}


def test_payer_can_set_change_and_remove_their_reaction(client, team, alice, bob):
    url = _buy(client, team, alice)
    for _ in range(2):
        assert _react(client, url, alice, "🔥").json() == {"counts": {"🔥": 1}, "mine": "🔥"}
    assert _react(client, url, bob, "🔥").json() == {"counts": {"🔥": 2}, "mine": "🔥"}
    assert _react(client, url, alice, "🤨").json() == {"counts": {"🔥": 1, "🤨": 1}, "mine": "🤨"}
    assert _react(client, url, alice, None).json() == {"counts": {"🔥": 1}, "mine": None}


def test_scope_and_validation(client, team, alice, bob):
    url = _buy(client, team, alice)
    assert _react(client, url, bob, "other").status_code == 422
    assert client.put(f"{url}/reaction", json={"emoji": "🔥"}).status_code == 401
    forged = {"emoji": "🔥", "user_id": alice.id}
    assert client.put(f"{url}/reaction", json=forged, headers=bob.headers).status_code == 422

    other = client.post("/api/teams", json={"name": "Other"}, headers=bob.headers).json()["id"]
    assert _react(client, url.replace(team, other), bob, "🔥").status_code == 404
    assert _react(client, _buy(client, other, bob), alice, "🔥").status_code == 404
    personal = client.post(f"/api/teams/{team}/personal", headers=alice.headers).json()["id"]
    assert _react(client, _buy(client, personal, alice), alice, "🔥").status_code == 404
    assert client.get(url, headers=bob.headers).json()["reactions"]["counts"] == {}


def test_payer_correction_keeps_reactions_and_deletions_cascade(
    client, team, alice, bob, carol, session
):
    url = _buy(client, team, alice)
    assert _react(client, url, bob, "💀").status_code == 200
    assert _react(client, url, carol, "🗿").status_code == 200
    edited = client.put(url, json=_purchase(bob), headers=carol.headers)
    assert edited.json()["reactions"] == {"counts": {"🗿": 1, "💀": 1}, "mine": "🗿"}
    assert client.get(url, headers=bob.headers).json()["reactions"]["mine"] == "💀"
    assert _react(client, url, bob, "🔥").status_code == 200
    assert _react(client, url, alice, "🔥").status_code == 200

    leave = client.delete(f"/api/teams/{team}/members/{carol.id}", headers=carol.headers)
    assert leave.status_code == 204
    assert client.get(url, headers=bob.headers).json()["reactions"]["counts"] == {"🔥": 2}
    assert client.delete(url, headers=bob.headers).status_code == 204
    assert session.scalar(select(ExpenseReaction)) is None
