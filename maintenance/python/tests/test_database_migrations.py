import sqlite3
from contextlib import closing

import pytest

from src import database as db


class TrackedConnection(sqlite3.Connection):
    closed = False

    def close(self):
        super().close()
        self.closed = True


def schema(path):
    with closing(sqlite3.connect(path)) as connection:
        return {
            row[0]: [
                column[1]
                for column in connection.execute(f"PRAGMA table_info({row[0]})")
            ]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table' "
                "AND name NOT LIKE 'sqlite_%'"
            )
        }


def test_connection_setup_failure_closes_the_connection(tmp_path, monkeypatch):
    connection = sqlite3.connect(tmp_path / "setup.db", factory=TrackedConnection)
    connection.set_authorizer(
        lambda action, *_: (
            sqlite3.SQLITE_DENY
            if action == sqlite3.SQLITE_PRAGMA
            else sqlite3.SQLITE_OK
        )
    )
    monkeypatch.setattr(db, "DB_PATH", str(tmp_path / "setup.db"))
    monkeypatch.setattr(db.sqlite3, "connect", lambda *_: connection)
    with pytest.raises(sqlite3.DatabaseError, match="not authorized"):
        db.get_connection()
    assert connection.closed


def test_migration_error_survives_logging_failure(tmp_path, monkeypatch):
    with closing(sqlite3.connect(tmp_path / "logging.db")) as connection:

        def fail_logging(**_kwargs):
            raise RuntimeError("logging failed")

        monkeypatch.setattr("src.logging_utils.log_exception", fail_logging)
        with pytest.raises(sqlite3.OperationalError, match="no such table"):
            db._alter_table_add_column(
                connection.cursor(),
                "ALTER TABLE missing ADD COLUMN x TEXT",
                "missing.x",
            )


def test_unexpected_sqlite_operational_error_is_not_treated_as_success(
    tmp_path, monkeypatch
):
    path = tmp_path / "unexpected.db"
    with closing(sqlite3.connect(path)) as connection, connection:
        connection.execute("CREATE VIEW submissions AS SELECT 'old' AS id")
    monkeypatch.setattr(db, "DB_PATH", str(path))
    connection = sqlite3.connect(path, factory=TrackedConnection)
    monkeypatch.setattr(db, "get_connection", lambda: connection)

    with pytest.raises(sqlite3.OperationalError, match="view"):
        db.init_db()

    assert connection.closed
    assert schema(path) == {}
    with closing(sqlite3.connect(path)) as check:
        assert check.execute("SELECT id FROM submissions").fetchall() == [("old",)]


@pytest.mark.parametrize("historical", [False, True])
def test_failed_migration_rolls_back_closes_and_can_be_retried(
    tmp_path, monkeypatch, historical
):
    path = tmp_path / "migration.db"
    monkeypatch.setattr(db, "DB_PATH", str(path))
    if historical:
        with closing(sqlite3.connect(path)) as connection, connection:
            connection.execute(
                "CREATE TABLE submissions (id TEXT PRIMARY KEY, description TEXT)"
            )
            connection.execute("INSERT INTO submissions VALUES ('old', 'preserved')")
    before = schema(path)
    connection = sqlite3.connect(path, factory=TrackedConnection)
    alterations = 0
    fail_at = 3 if historical else 1

    def deny_later_alteration(action, _arg1, _arg2, _database, _trigger):
        nonlocal alterations
        if action == sqlite3.SQLITE_ALTER_TABLE:
            alterations += 1
            if alterations == fail_at:
                return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK

    connection.set_authorizer(deny_later_alteration)
    with monkeypatch.context() as patch:
        patch.setattr(db, "get_connection", lambda: connection)
        with pytest.raises(sqlite3.DatabaseError, match="not authorized"):
            db.init_db()
    assert alterations == fail_at
    assert connection.closed
    assert schema(path) == before

    db.init_db()
    migrated = schema(path)
    assert {"description", "website_url", "tags", "is_real", "eco_points"} <= set(
        migrated["submissions"]
    )
    db.init_db()
    assert schema(path) == migrated
    if historical:
        with closing(sqlite3.connect(path)) as check:
            assert check.execute(
                "SELECT id, description FROM submissions"
            ).fetchall() == [("old", "preserved")]


def test_commit_failure_preserves_primary_error_even_if_cleanup_fails(
    tmp_path, monkeypatch, caplog
):
    path = tmp_path / "commit-failure.db"

    class FailingCommitConnection(TrackedConnection):
        def commit(self):
            raise sqlite3.OperationalError("primary commit failure")

        def rollback(self):
            super().rollback()
            raise sqlite3.OperationalError("rollback failure")

        def close(self):
            super().close()
            raise sqlite3.OperationalError("close failure")

    connection = sqlite3.connect(path, factory=FailingCommitConnection)
    monkeypatch.setattr(db, "get_connection", lambda: connection)
    with pytest.raises(sqlite3.OperationalError, match="primary commit failure"):
        db.init_db()
    assert connection.closed
    assert schema(path) == {}
    assert "Unable to roll back SQLite migration" in caplog.text
    assert "Unable to close SQLite connection" in caplog.text
