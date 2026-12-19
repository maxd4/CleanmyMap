from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import pytest

import scripts.check_runtime_db_tracking as runtime_check


def test_git_listing_resolves_executable_and_rejects_missing_git(tmp_path, monkeypatch):
    git_path = tmp_path / "git.exe"
    monkeypatch.setattr(runtime_check.shutil, "which", lambda _: str(git_path))
    calls = []

    def run(arguments, **kwargs):
        calls.append((arguments, kwargs))
        return SimpleNamespace(stdout="src/example.py\n")

    monkeypatch.setattr(runtime_check.subprocess, "run", run)
    assert runtime_check._tracked_files(tmp_path) == ["src/example.py"]
    assert calls[0][0] == [str(git_path.resolve()), "-C", str(tmp_path), "ls-files"]
    assert calls[0][1]["check"] is True
    monkeypatch.setattr(runtime_check.shutil, "which", lambda _: None)
    with pytest.raises(FileNotFoundError, match="Git executable"):
        runtime_check._tracked_files(tmp_path)


def test_find_blocked_runtime_db_files_detects_tracked_db(
    monkeypatch, tmp_path: Path
) -> None:
    monkeypatch.setattr(
        runtime_check,
        "_tracked_files",
        lambda _root: [
            "README.md",
            "data/cleanmymap.db",
            "runtime/local.db",
            "data/seed/runtime_seed_anonymized.json",
        ],
    )

    blocked = runtime_check.find_blocked_runtime_db_files(tmp_path)
    assert "data/cleanmymap.db" in blocked
    assert "runtime/local.db" in blocked
    assert all(not path.endswith("runtime_seed_anonymized.json") for path in blocked)


@pytest.mark.parametrize(
    ("tracked", "expected_code", "message"),
    [
        (["data/seed/reference.sqlite", "src/app.py"], 0, "OK"),
        (["runtime/local.db-wal", "archive/old.sqlite3"], 1, "ERROR"),
    ],
)
def test_cli_reports_blocked_files(
    monkeypatch, tmp_path, capsys, tracked, expected_code, message
):
    monkeypatch.setattr(runtime_check, "_tracked_files", lambda _root: tracked)
    assert runtime_check.main(["--root", str(tmp_path)]) == expected_code
    output = capsys.readouterr().out
    assert message in output
    if expected_code:
        assert all(path in output for path in tracked)
