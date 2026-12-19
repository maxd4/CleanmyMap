import pytest

from src import database
from src.repositories import admin_repo, community_repo, submissions_repo


@pytest.fixture
def connection_factory(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DB_PATH", str(tmp_path / "repositories.db"))
    database.init_db()
    return database.get_connection


def test_submission_status_controls_statistics_and_validation_time(connection_factory):
    connect = connection_factory
    submissions_repo.insert_submission(
        connect,
        {"id": "one", "nom": "Camille", "megots": 4, "dechets_kg": 2, "eco_points": 10},
    )
    submissions_repo.insert_submission(
        connect, {"id": "two", "nom": "Alex", "dechets_kg": 100, "eco_points": 100}
    )
    assert len(submissions_repo.get_submissions_by_status(connect)) == 2
    assert submissions_repo.get_total_approved_stats(connect)["megots"] == 0

    submissions_repo.update_submission_status(connect, "one", "approved")
    approved = submissions_repo.get_submissions_by_status(connect, "approved")
    assert [row["id"] for row in approved] == ["one"]
    assert approved[0]["validated_at"] is not None
    assert submissions_repo.get_total_approved_stats(connect) == {
        "megots": 4,
        "dechets_kg": 2,
        "benevoles": 0,
    }
    assert submissions_repo.get_user_impact_stats(connect, " camille ") == {
        "nom": "camille",
        "total_points": 10,
        "total_kg": 2,
        "nb_actions": 1,
    }
    assert submissions_repo.get_leaderboard(connect, limit=1)[0]["nom"] == "Camille"
    submissions_repo.update_submission_status(connect, "one", "pending")
    pending = submissions_repo.get_submissions_by_status(connect, "pending")
    assert all(row["validated_at"] is None for row in pending)
    assert submissions_repo.get_leaderboard(connect) == []


def test_community_updates_and_vote_replacement(connection_factory):
    connect = connection_factory
    community_repo.add_message(connect, "Camille", "Bonjour", "https://example.org/a")
    assert community_repo.get_messages(connect, limit=1)[0]["content"] == "Bonjour"
    spot = community_repo.add_spot(connect, 48.2, 2.2, "Paris", "verre", "Camille")
    assert community_repo.get_active_spots(connect)[0]["id"] == spot
    community_repo.update_spot_status(connect, spot)
    assert community_repo.get_active_spots(connect) == []

    past = community_repo.add_community_event(connect, "Ancien", "2000-01-01", "Paris")
    future = community_repo.add_community_event(connect, "Futur", "2999-01-01", "Paris")
    assert [row["id"] for row in community_repo.get_community_events(connect)] == [
        future
    ]
    assert len(community_repo.get_community_events(connect, include_past=True)) == 2
    community_repo.upsert_event_rsvp(connect, future, "Camille", "yes")
    community_repo.upsert_event_rsvp(connect, future, "Camille", "maybe")
    assert community_repo.get_event_rsvp_summary(connect, future) == {
        "yes": 0,
        "maybe": 1,
        "no": 0,
    }
    assert community_repo.get_event_rsvp_summary(connect, past)["maybe"] == 0
    community_repo.add_mission_validation(connect, "one", "Camille", 1)
    community_repo.add_mission_validation(connect, "one", "Camille", -1)
    assert community_repo.get_mission_validation_summary(connect, "one") == {
        "up": 0,
        "down": 1,
        "score": -1,
    }
    assert (
        community_repo.get_mission_validation_summary(connect, "missing")["score"] == 0
    )


def test_admin_records_are_bound_and_aggregated(connection_factory):
    connect = connection_factory
    actor = "admin'; DROP TABLE subscribers; --"
    admin_repo.add_admin_audit_log(
        connect, actor, "approve", "one", "pending", "approved"
    )
    assert admin_repo.get_admin_audit_logs(connect, limit=1)[0]["actor"] == actor
    admin_repo.add_subscriber(connect, " USER@Example.org ")
    admin_repo.add_subscriber(connect, "user@example.org")
    assert admin_repo.get_all_subscribers(connect) == ["user@example.org"]
    admin_repo.add_ux_event(connect, "invalid_field", field_name="email")
    admin_repo.add_ux_event(connect, "broken_action")
    stats = admin_repo.get_ux_error_stats(connect, days=1)
    assert stats["total_events"] == 2
    assert stats["invalid_fields"] == stats["broken_actions"] == 1
    assert stats["top_invalid_fields"] == [{"field_name": "email", "occurrences": 1}]
    assert len(admin_repo.get_ux_events_raw(connect, limit=1)) == 1

    submissions_repo.insert_submission(connect, {"id": "test", "is_real": False})
    submissions_repo.insert_submission(connect, {"id": "real", "is_real": True})
    assert admin_repo.delete_test_data(connect) == 1
    assert [
        row["id"] for row in submissions_repo.get_submissions_by_status(connect)
    ] == ["real"]
