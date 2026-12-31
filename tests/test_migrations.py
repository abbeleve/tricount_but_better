"""Data migrations, run with Alembic against a file on disk.

Only the tables a migration reads are filled; SQLite does not enforce foreign
keys on these connections, so the rows need no teams, users or expenses.
"""

from __future__ import annotations

import os
import re
import sqlite3
import subprocess
import sys
import uuid
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


def _alembic(database: Path, *args: str) -> None:
    env = {**os.environ, "DATABASE_URL": f"sqlite:///{database}"}
    env["PYTHONPATH"] = os.pathsep.join(filter(None, [str(ROOT / "src"), env.get("PYTHONPATH")]))
    subprocess.run(
        [sys.executable, "-m", "alembic", *args], cwd=ROOT, env=env, check=True, capture_output=True
    )


def _id() -> str:
    return uuid.uuid4().hex  # how SQLAlchemy's Uuid type stores ids in SQLite


def _old_key(text: str) -> str:
    """The key as it was before this migration: codes and all."""
    return " ".join(re.findall(r"[^\W_]+", text.casefold()))


NAPKINS = "САЛФЕТКИ ЛЕНТА ВЛАЖНЫЕ Д/УХОДА ЗА ЛЕЖА"
NAPKINS_KEY = "салфетки лента влажные д ухода за лежа"


def test_packs_split_by_their_marking_codes_become_one_good(tmp_path) -> None:
    database = tmp_path / "app.db"
    _alembic(database, "upgrade", "e4b7c2d91f30")
    team, lenta, other_shop = _id(), _id(), _id()
    # Three packs of one good, each printed with its own code, each made a
    # product; a fourth reading got a readable name of its own.
    packs = {code: _id() for code in ("0829", "2196", "5143")}
    readable, bananas, milk = _id(), _id(), _id()
    products = [
        (packs["0829"], f"[M+]0829 {NAPKINS}", "2026-10-01"),
        (packs["2196"], f"[M+]2196 {NAPKINS}", "2026-10-02"),
        (packs["5143"], f"[M+]5143 {NAPKINS}", "2026-10-03"),
        (readable, "Салфетки влажные Лента", "2026-10-04"),
        (bananas, "Бананы", "2026-10-01"),
        (milk, "3502234 МОЛОКО ПРОСТОКВАШИНО 2,5% 930МЛ", "2026-10-01"),
    ]
    aliases = [
        (packs["0829"], lenta, f"[M+]0829 {NAPKINS}"),
        (packs["2196"], lenta, f"[M+]2196 {NAPKINS}"),
        (packs["5143"], lenta, f"[M+]5143 {NAPKINS}"),
        (readable, lenta, f"[M+]7731 {NAPKINS}"),
        (bananas, lenta, "КГ БАНАНЫ КГ"),
        (packs["0829"], other_shop, f"[M+]0829 {NAPKINS}"),
    ]
    prices = [  # (product, shop, regular price, confirmed on)
        (packs["0829"], lenta, 204_99, "2026-10-01"),
        (packs["2196"], lenta, 199_99, "2026-10-08"),
        (readable, lenta, 209_99, "2026-09-01"),
        (packs["0829"], other_shop, 210_00, "2026-10-02"),
    ]
    bought = [packs["0829"], packs["2196"], packs["2196"], readable, bananas]

    with sqlite3.connect(database) as db:
        db.executemany(
            "INSERT INTO products (id, team_id, name, key, created_at) VALUES (?, ?, ?, ?, ?)",
            [(pid, team, name, _old_key(name), created) for pid, name, created in products],
        )
        db.executemany(
            "INSERT INTO product_aliases (id, product_id, shop_id, name, key)"
            " VALUES (?, ?, ?, ?, ?)",
            [(_id(), pid, shop, name, _old_key(name)) for pid, shop, name in aliases],
        )
        db.executemany(
            "INSERT INTO shop_prices"
            " (id, product_id, shop_id, regular_price, regular_on, updated_at)"
            " VALUES (?, ?, ?, ?, ?, '2026-10-10')",
            [(_id(), *price) for price in prices],
        )
        db.executemany(
            "INSERT INTO expense_items (id, expense_id, position, name, quantity, unit_price,"
            " total, product_id, on_sale) VALUES (?, ?, 0, 'line', 1, 100, 100, ?, 0)",
            [(_id(), _id(), product) for product in bought],
        )

    _alembic(database, "upgrade", "head")

    with sqlite3.connect(database) as db:
        rows = db.execute("SELECT id, name, key FROM products ORDER BY name").fetchall()
        assert {pid for pid, _, _ in rows} == {packs["2196"], bananas, milk}  # bought most
        assert dict((pid, (name, key)) for pid, name, key in rows) == {
            packs["2196"]: (NAPKINS, NAPKINS_KEY),
            bananas: ("Бананы", "бананы"),
            milk: ("МОЛОКО ПРОСТОКВАШИНО 2,5% 930МЛ", "молоко простоквашино 2 5 930мл"),
        }
        assert db.execute(
            "SELECT product_id, count(*) FROM expense_items GROUP BY product_id ORDER BY 2"
        ).fetchall() == [(bananas, 1), (packs["2196"], 4)]
        assert sorted(
            db.execute("SELECT shop_id, product_id, key FROM product_aliases").fetchall()
        ) == sorted(
            [
                (lenta, packs["2196"], NAPKINS_KEY),
                (lenta, bananas, "кг бананы кг"),
                (other_shop, packs["2196"], NAPKINS_KEY),
            ]
        )
        # The newest confirmed price per shop survives the merge.
        assert sorted(
            db.execute("SELECT shop_id, product_id, regular_price FROM shop_prices").fetchall()
        ) == sorted([(lenta, packs["2196"], 199_99), (other_shop, packs["2196"], 210_00)])


def test_saved_prices_link_to_the_receipt_that_brought_them_in(tmp_path) -> None:
    database = tmp_path / "app.db"
    _alembic(database, "upgrade", "7f3a5c1e9b20")
    team, lenta, metro = _id(), _id(), _id()
    milk, coffee, rice = _id(), _id(), _id()
    first, again, rise, back = _id(), _id(), _id(), _id()  # milk: 89.90, 89.90, 99.90, 89.90
    full, sale = _id(), _id()  # coffee: 499.00, then 349.00 on sale printing 499.00
    expenses = [  # (id, shop, spent on)
        (first, lenta, "2026-09-01"),
        (again, lenta, "2026-09-08"),
        (rise, lenta, "2026-09-15"),
        (back, lenta, "2026-09-22"),
        (full, metro, "2026-10-01"),
        (sale, metro, "2026-10-05"),
    ]
    lines = [  # (expense, product, total, quantity, on sale, printed regular)
        (first, milk, 89_90, 1, 0, None),
        (again, milk, 179_80, 2, 0, None),
        (rise, milk, 99_90, 1, 0, None),
        (back, milk, 89_90, 1, 0, None),
        (full, coffee, 499_00, 1, 0, None),
        (sale, coffee, 349_00, 1, 1, 499_00),
    ]
    prices = [  # (product, shop, regular, regular on, sale, sale on)
        # Back at 89.90 after a rise: the receipt that brought it back.
        (milk, lenta, 89_90, "2026-09-22", None, None),
        (coffee, metro, 499_00, "2026-10-05", 349_00, "2026-10-05"),
        (rice, lenta, 120_00, "2026-10-01", None, None),  # typed in: no receipt shows it
    ]

    with sqlite3.connect(database) as db:
        db.executemany(
            "INSERT INTO expenses (id, team_id, payer_id, created_by_id, shop_id, title, note,"
            " currency, total, spent_at, split_mode, source, created_at, updated_at)"
            " VALUES (?, ?, ?, ?, ?, 'Shop', '', 'RUB', 0, ?, 'items', 'manual', ?, ?)",
            [(eid, team, _id(), _id(), shop, on, on, on) for eid, shop, on in expenses],
        )
        db.executemany(
            "INSERT INTO expense_items (id, expense_id, position, name, quantity, unit_price,"
            " total, product_id, on_sale, regular_unit_price)"
            " VALUES (?, ?, 0, 'line', ?, 0, ?, ?, ?, ?)",
            [(_id(), e, q, total, p, s, r) for e, p, total, q, s, r in lines],
        )
        db.executemany(
            "INSERT INTO shop_prices (id, product_id, shop_id, regular_price, regular_on,"
            " sale_price, sale_on, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, '2026-10-10')",
            [(_id(), *price) for price in prices],
        )

    _alembic(database, "upgrade", "head")

    with sqlite3.connect(database) as db:
        links = {
            product: (regular, sale)
            for product, regular, sale in db.execute(
                "SELECT product_id, regular_expense_id, sale_expense_id FROM shop_prices"
            )
        }
    assert links == {milk: (back, None), coffee: (full, sale), rice: (None, None)}

    _alembic(database, "downgrade", "7f3a5c1e9b20")
    with sqlite3.connect(database) as db:
        columns = {row[1] for row in db.execute("PRAGMA table_info(shop_prices)")}
    assert "regular_expense_id" not in columns


def test_personal_ledger_migration_preserves_existing_teams_and_expenses(tmp_path) -> None:
    database = tmp_path / "personal.db"
    _alembic(database, "upgrade", "7329f5bb3220")
    team, expense, user = _id(), _id(), _id()
    with sqlite3.connect(database) as db:
        db.execute(
            "INSERT INTO teams (id, name, currency, created_at)"
            " VALUES (?, 'Existing team', 'RUB', '2026-11-08')",
            (team,),
        )
        db.execute(
            "INSERT INTO expenses (id, team_id, payer_id, created_by_id, title, note,"
            " currency, total, spent_at, split_mode, source, created_at, updated_at)"
            " VALUES (?, ?, ?, ?, 'Existing expense', '', 'RUB', 12345, '2026-11-08',"
            " 'total', 'manual', '2026-11-08', '2026-11-08')",
            (expense, team, user, user),
        )
    _alembic(database, "upgrade", "head")
    _alembic(database, "check")
    with sqlite3.connect(database) as db:
        assert db.execute(
            "SELECT id, name, parent_team_id, personal_owner_id FROM teams"
        ).fetchall() == [(team, "Existing team", None, None)]
        assert db.execute("SELECT id, team_id, total FROM expenses").fetchall() == [
            (expense, team, 12345)
        ]
        # The database itself prevents a duplicate ledger for the same person.
        db.execute(
            "INSERT INTO teams (id, name, currency, created_at, parent_team_id, personal_owner_id)"
            " VALUES (?, 'Private', 'RUB', '2026-11-08', ?, ?)",
            (_id(), team, user),
        )
        with pytest.raises(sqlite3.IntegrityError):
            db.execute(
                "INSERT INTO teams"
                " (id, name, currency, created_at, parent_team_id, personal_owner_id)"
                " VALUES (?, 'Duplicate', 'RUB', '2026-11-08', ?, ?)",
                (_id(), team, user),
            )
    # An old schema must not silently turn private ledgers into shared teams.
    with pytest.raises(subprocess.CalledProcessError) as error:
        _alembic(database, "downgrade", "7329f5bb3220")
    assert b"Remove personal ledgers" in error.value.stderr


def test_guest_payment_history_migration_preserves_paid_amounts_without_inventing_dates(tmp_path):
    database = tmp_path / "payment-history.db"
    previous = "af492c8e21b6"
    _alembic(database, "upgrade", previous)
    with sqlite3.connect(database) as db:
        db.execute(
            "INSERT INTO expense_shares (id, expense_id, guest_name, amount, guest_paid)"
            " VALUES (?, ?, 'Alex', 450, 320)",
            (_id(), _id()),
        )
    _alembic(database, "upgrade", "head")
    with sqlite3.connect(database) as db:
        assert db.execute("SELECT COUNT(*) FROM guest_payments").fetchone() == (0,)
        assert db.execute("SELECT amount, guest_paid FROM expense_shares").fetchone() == (450, 320)
    _alembic(database, "downgrade", previous)
    with sqlite3.connect(database) as db:
        assert db.execute("SELECT amount, guest_paid FROM expense_shares").fetchone() == (450, 320)


def test_guest_payers_migration_preserves_receipts_and_unexpired_payments(tmp_path):
    database = tmp_path / "payers.db"
    previous = "3ad03be4c2b9"
    _alembic(database, "upgrade", previous)
    user, expense, share, payment, line = (_id() for _ in range(5))
    with sqlite3.connect(database) as db:
        db.execute(
            "INSERT INTO expenses (id, team_id, payer_id, created_by_id, title, note,"
            " currency, total, spent_at, split_mode, source, created_at, updated_at)"
            " VALUES (?, ?, ?, ?, 'Cafe', '', 'RUB', 500, '2026-12-30',"
            " 'items', 'manual', '2026-12-30', '2026-12-30')",
            (expense, _id(), user, user),
        )
        db.execute(
            "INSERT INTO expense_items (id, expense_id, position, name, quantity, unit_price,"
            " total, on_sale) VALUES (?, ?, 0, 'Tea', 1, 500, 500, 0)",
            (line, expense),
        )
        db.execute(
            "INSERT INTO expense_shares (id, expense_id, guest_name, amount, guest_paid)"
            " VALUES (?, ?, 'Alex', 500, 500)",
            (share, expense),
        )
        db.execute(
            "INSERT INTO guest_payments"
            " (id, expense_id, guest_name, previous_paid, paid, created_at)"
            " VALUES (?, ?, 'Alex', 120, 500, '2026-12-30')",
            (payment, expense),
        )
    _alembic(database, "upgrade", "head")
    with sqlite3.connect(database) as db:
        assert db.execute("SELECT id, payer_id, payer_guest_name FROM expenses").fetchall() == [
            (expense, user, None)
        ]
        assert db.execute("SELECT id, expense_id FROM expense_items").fetchall() == [
            (line, expense)
        ]
        assert db.execute(
            "SELECT id, guest_paid, paid_to_guest FROM expense_shares"
        ).fetchall() == [(share, 500, 0)]
        assert db.execute(
            "SELECT id, guest_name, user_id, previous_paid, paid FROM guest_payments"
        ).fetchall() == [(payment, "Alex", None, 120, 500)]
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("UPDATE expenses SET payer_id = NULL")
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("UPDATE expenses SET payer_guest_name = 'Tanya'")
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("UPDATE guest_payments SET user_id = ?", (user,))
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("UPDATE expense_shares SET paid_to_guest = 500")
        db.execute("UPDATE expenses SET payer_id = NULL, payer_guest_name = 'Tanya'")
    with pytest.raises(subprocess.CalledProcessError) as error:
        _alembic(database, "downgrade", previous)
    assert b"Remove guest payers" in error.value.stderr
    with sqlite3.connect(database) as db:
        db.execute("UPDATE expenses SET payer_id = ?, payer_guest_name = NULL", (user,))
    _alembic(database, "downgrade", previous)
    with sqlite3.connect(database) as db:
        assert db.execute("SELECT id, payer_id FROM expenses").fetchall() == [(expense, user)]
        assert db.execute("SELECT id, guest_paid FROM expense_shares").fetchall() == [(share, 500)]
        assert db.execute("SELECT id, previous_paid, paid FROM guest_payments").fetchall() == [
            (payment, 120, 500)
        ]


def test_guest_migration_preserves_original_shares_and_checks_participants(tmp_path):
    database = tmp_path / "guests.db"
    previous = "98c76dab140f"
    _alembic(database, "upgrade", previous)
    user, receipt, line = _id(), _id(), _id()
    rows = (("expense", receipt), ("item", line))
    with sqlite3.connect(database) as db:
        for kind, parent in rows:
            db.execute(
                f"INSERT INTO {kind}_shares (id, {kind}_id, user_id, weight, amount)"
                " VALUES (?, ?, ?, 1.5, 751)",
                (_id(), parent, user),
            )
    _alembic(database, "upgrade", "head")
    with sqlite3.connect(database) as db:
        for kind, parent in rows:
            assert db.execute(
                f"SELECT user_id, weight, amount, guest_name FROM {kind}_shares"
            ).fetchall() == [(user, 1.5, 751, None)]
            add = (
                f"INSERT INTO {kind}_shares (id, {kind}_id, user_id, guest_name, weight, amount)"
                " VALUES (?, ?, ?, ?, 1, 200)"
            )
            for both_or_neither in [(_id(), "Alex"), (None, None)]:
                with pytest.raises(sqlite3.IntegrityError):
                    db.execute(add, (_id(), parent, *both_or_neither))
            db.execute(add, (_id(), parent, None, "Alex"))
            with pytest.raises(sqlite3.IntegrityError):
                db.execute(add, (_id(), parent, None, "Alex"))
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("UPDATE expense_shares SET guest_paid = 10 WHERE user_id IS NOT NULL")

    with pytest.raises(subprocess.CalledProcessError) as error:
        _alembic(database, "downgrade", previous)
    assert b"Remove expense guests" in error.value.stderr
    with sqlite3.connect(database) as db:
        for kind, _ in rows:
            db.execute(f"DELETE FROM {kind}_shares WHERE guest_name IS NOT NULL")
    _alembic(database, "downgrade", previous)
    with sqlite3.connect(database) as db:
        for kind, _ in rows:
            assert db.execute(f"SELECT user_id, amount FROM {kind}_shares").fetchall() == [
                (user, 751)
            ]
