from __future__ import annotations

import json
from datetime import datetime, timedelta
from pathlib import Path

from src.logging_utils import log_event, log_exception, log_perf


def test_log_event_emits_json_stdout(capsys):
    log_event(
        "unit_event",
        "INFO",
        "tests",
        action="emit",
        message="hello",
        context={"a": 1},
        b=2,
    )

    out = capsys.readouterr().out.strip()
    payload = json.loads(out)

    assert datetime.fromisoformat(payload["timestamp"]).utcoffset() == timedelta(0)
    assert payload["event"] == "unit_event"
    assert payload["severity"] == "info"
    assert payload["component"] == "tests"
    assert payload["action"] == "emit"
    assert payload["message"] == "hello"
    assert payload["context"]["a"] == 1
    assert payload["context"]["b"] == 2


def test_log_exception_serializes_nested_context_and_error_type(capsys):
    log_exception(
        component="database",
        action="migration",
        exc=ValueError("invalid"),
        message="Migration failed",
        context={"path": Path("runtime"), "counts": (1, 2)},
    )
    payload = json.loads(capsys.readouterr().out)
    assert payload["error_type"] == "ValueError"
    assert payload["action"] == "migration"
    assert payload["context"] == {"path": "runtime", "counts": [1, 2]}


def test_performance_logging_requires_explicit_opt_in(monkeypatch, capsys):
    monkeypatch.setenv("CLEANMYMAP_DEBUG_PERF", "0")
    log_perf("database", "query", 12.5)
    assert capsys.readouterr().out == ""

    monkeypatch.setenv("CLEANMYMAP_DEBUG_PERF", " YES ")
    log_perf("database", "query", 12.5, {"rows": 2})
    payload = json.loads(capsys.readouterr().out)
    assert payload["severity"] == "debug"
    assert payload["message"] == "12.50ms"
    assert payload["context"] == {"rows": 2}
