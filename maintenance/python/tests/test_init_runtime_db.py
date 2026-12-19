from __future__ import annotations

import json
import sqlite3
from pathlib import Path

import pytest

from scripts.init_runtime_db import _load_seed, _seed_table
from scripts.init_runtime_db import main


def test_init_runtime_db_with_seed(tmp_path: Path) -> None:
    db_path = tmp_path / "runtime" / "cleanmymap.db"
    seed_path = tmp_path / "seed.json"
    seed_payload = {
        "users": [{"id": 1, "email": "admin@test.local", "role": "admin"}],
        "submissions": [
            {
                "id": "seed-1",
                "nom": "Demo",
                "status": "approved",
                "source": "seed",
            }
        ],
    }
    seed_path.write_text(json.dumps(seed_payload), encoding="utf-8")

    exit_code = main(
        ["--db-path", str(db_path), "--seed", str(seed_path), "--reset-seeded-tables"]
    )
    assert exit_code == 0

    conn = sqlite3.connect(db_path)
    cur = conn.cursor()
    cur.execute("SELECT COUNT(*) FROM users")
    users_count = cur.fetchone()[0]
    cur.execute("SELECT COUNT(*) FROM submissions")
    submissions_count = cur.fetchone()[0]
    conn.close()

    assert users_count == 1
    assert submissions_count == 1


def test_seed_rejects_unsafe_identifiers_before_deleting() -> None:
    with sqlite3.connect(":memory:") as connection:
        connection.execute("CREATE TABLE users (id INTEGER, email TEXT)")
        connection.execute("INSERT INTO users VALUES (1, 'kept')")
        with pytest.raises(ValueError, match="Unsupported seed table"):
            _load_seed(connection, {"users": [], "users; DROP TABLE users": []}, True)
        with pytest.raises(ValueError, match="Invalid SQL identifier"):
            _seed_table(connection, "users", [{"email) VALUES ('x'); --": "bad"}])
        assert connection.execute("SELECT email FROM users").fetchall() == [("kept",)]


def test_seed_binds_values_as_data() -> None:
    with sqlite3.connect(":memory:") as connection:
        connection.execute("CREATE TABLE users (id INTEGER, email TEXT)")
        value = "x'); DROP TABLE users; --"
        assert _seed_table(connection, "users", [{"id": 1, "email": value}]) == 1
        assert connection.execute("SELECT email FROM users").fetchone() == (value,)
