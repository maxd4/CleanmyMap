import pytest

from src import database


@pytest.fixture
def database_api(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DB_PATH", str(tmp_path / "repositories.db"))
    database.init_db()
    return database


def test_submission_status_controls_statistics_and_validation_time(database_api):
    database_api.insert_submission(
        {"id": "one", "nom": "Camille", "megots": 4, "dechets_kg": 2, "eco_points": 10}
    )
    database_api.insert_submission(
        {"id": "two", "nom": "Alex", "dechets_kg": 100, "eco_points": 100}
    )
    assert len(database_api.get_submissions_by_status()) == 2
    assert database_api.get_total_approved_stats()["megots"] == 0
    database_api.update_submission_status("one", "approved")
    approved = database_api.get_submissions_by_status("approved")
    assert [row["id"] for row in approved] == ["one"]
    assert approved[0]["validated_at"] is not None
    assert database_api.get_total_approved_stats() == {
        "megots": 4,
        "dechets_kg": 2,
        "benevoles": 0,
    }
    assert database_api.get_user_impact_stats(" camille ") == {
        "nom": "camille",
        "total_points": 10,
        "total_kg": 2,
        "nb_actions": 1,
    }
    assert database_api.get_leaderboard(limit=1)[0]["nom"] == "Camille"
    database_api.update_submission_status("one", "pending")
    pending = database_api.get_submissions_by_status("pending")
    assert all(row["validated_at"] is None for row in pending)
    assert database_api.get_leaderboard() == []


def test_community_updates_and_vote_replacement(database_api):
    database_api.add_message("Camille", "Bonjour", "https://example.org/a")
    assert database_api.get_messages(limit=1)[0]["content"] == "Bonjour"
    spot = database_api.add_spot(48.2, 2.2, "Paris", "verre", "Camille")
    assert database_api.get_active_spots()[0]["id"] == spot
    database_api.update_spot_status(spot, "cleaned")
    assert database_api.get_active_spots() == []
    past = database_api.add_community_event(t="Ancien", d="2000-01-01", l="Paris")
    future = database_api.add_community_event(t="Futur", d="2999-01-01", l="Paris")
    assert [row["id"] for row in database_api.get_community_events()] == [future]
    assert len(database_api.get_community_events(past=True)) == 2
    database_api.upsert_event_rsvp(future, "Camille", "yes")
    database_api.upsert_event_rsvp(future, "Camille", "maybe")
    assert database_api.get_event_rsvp_summary(future) == {
        "yes": 0,
        "maybe": 1,
        "no": 0,
    }
    assert database_api.get_event_rsvp_summary(past)["maybe"] == 0
    database_api.add_mission_validation("one", "Camille", 1)
    database_api.add_mission_validation("one", "Camille", -1)
    assert database_api.get_mission_validation_summary("one") == {
        "up": 0,
        "down": 1,
        "score": -1,
    }
    assert database_api.get_mission_validation_summary("missing")["score"] == 0


def test_admin_records_are_bound_and_aggregated(database_api):
    actor = "admin'; DROP TABLE subscribers; --"
    database_api.add_admin_audit_log(actor, "approve", "one", "pending", "approved")
    assert database_api.get_admin_audit_logs(limit=1)[0]["actor"] == actor
    database_api.add_subscriber(" USER@Example.org ")
    database_api.add_subscriber("user@example.org")
    assert database_api.get_all_subscribers() == ["user@example.org"]
    database_api.add_ux_event("invalid_field", fn="email")
    database_api.add_ux_event("broken_action")
    stats = database_api.get_ux_error_stats(days=1)
    assert stats["total_events"] == 2
    assert stats["invalid_fields"] == stats["broken_actions"] == 1
    assert stats["top_invalid_fields"] == [{"field_name": "email", "occurrences": 1}]
    assert len(database_api.get_ux_events_raw(limit=1)) == 1
    database_api.insert_submission({"id": "test", "is_real": False})
    database_api.insert_submission({"id": "real", "is_real": True})
    assert database_api.delete_test_data() == 1
    assert [row["id"] for row in database_api.get_submissions_by_status()] == ["real"]


def test_newsletter_contributors_rank_only_approved_weight(database_api):
    for identifier, name, weight, status in (
        ("one", "Camille", 2, "approved"),
        ("two", "Camille", 4, "approved"),
        ("three", "Alex", 5, "approved"),
        ("four", "Pending", 100, "pending"),
    ):
        database_api.insert_submission(
            {"id": identifier, "nom": name, "dechets_kg": weight}, status=status
        )
    assert database_api.get_top_contributors(1) == [
        {"nom": "Camille", "total_kg": 6, "nb_actions": 2}
    ]
    assert [row["nom"] for row in database_api.get_top_contributors()] == [
        "Camille", "Alex"
    ]

    from src.mailer import generate_quarterly_report

    report = generate_quarterly_report()
    assert report is not None
    assert "1. Camille : 6.0 kg" in report
    assert "2. Alex : 5.0 kg" in report
    assert "Pending" not in report
