from __future__ import annotations

from pathlib import Path

import pytest

from src.document_ingest_prototype import simulate_extraction

FIXTURE = Path(__file__).parent / "fixtures" / "external_environmental_notes.md"


def test_simulation_extracts_grounded_values_and_ignores_injection_text() -> None:
    text = FIXTURE.read_text(encoding="utf-8")
    candidates = simulate_extraction(
        text,
        source_id="fixture:external-environmental-notes",
        document_sha256="a" * 64,
    )

    assert [(item.metric, item.value, item.status) for item in candidates] == [
        ("CO2E", 2.4, "MESURÉ"),
        ("WATER", 120.0, "ESTIMÉ"),
    ]
    for item in candidates:
        assert item.review_status == "PENDING_HUMAN_REVIEW"
        assert (
            text[item.source.char_start : item.source.char_end]
            == item.source.excerpt
        )
        assert item.source.page is None


def test_absent_values_remain_none_and_duplicates_are_not_discarded() -> None:
    row = "OBSERVATION|WATER| |L|ABSENT||non fourni"
    candidates = simulate_extraction(
        f"{row}\n{row}\n",
        source_id="fixture:absence",
        document_sha256="b" * 64,
    )

    assert len(candidates) == 2
    assert all(item.value is None and item.status == "ABSENT" for item in candidates)
    assert candidates[0].dedup_key == candidates[1].dedup_key
    assert candidates[0].source.char_start != candidates[1].source.char_start


def test_conflicting_values_are_marked_without_losing_source_spans() -> None:
    text = (
        "OBSERVATION|CO2E|2.4|kgCO2e|MESURÉ|2026-06-01|méthode A\n"
        "OBSERVATION|CO2E|3.1|kgCO2e|MESURÉ|2026-06-01|méthode B\n"
    )
    candidates = simulate_extraction(
        text,
        source_id="fixture:conflict",
        document_sha256="c" * 64,
    )

    assert [item.status for item in candidates] == ["CONTRADICTOIRE", "CONTRADICTOIRE"]
    assert [item.value for item in candidates] == [2.4, 3.1]
    assert all(item.review_status == "PENDING_HUMAN_REVIEW" for item in candidates)


def test_conversion_rejects_files_outside_the_operator_root(tmp_path: Path) -> None:
    from src.document_ingest_prototype import convert_local_with_markitdown

    allowed_root = tmp_path / "allowed"
    allowed_root.mkdir()
    outside = tmp_path / "outside.txt"
    outside.write_text("synthetic", encoding="utf-8")

    with pytest.raises(ValueError, match="under allowed_root"):
        convert_local_with_markitdown(outside, allowed_root=allowed_root)


def test_conversion_rejects_oversized_files_before_loading_markitdown(
    tmp_path: Path,
) -> None:
    from src.document_ingest_prototype import (
        MAX_SOURCE_BYTES,
        convert_local_with_markitdown,
    )

    source = tmp_path / "oversized.txt"
    source.write_bytes(b"x" * (MAX_SOURCE_BYTES + 1))

    with pytest.raises(ValueError, match="5 MiB"):
        convert_local_with_markitdown(source, allowed_root=tmp_path)


@pytest.mark.parametrize(
    "row",
    [
        "OBSERVATION|CO2E|2.4|kgCO2e|MESURÉ|2026-02-30|méthode",
        "OBSERVATION|CO2E|-2|kgCO2e|MESURÉ|2026-06-01|méthode",
        "OBSERVATION|CO2E|1|kgCO2e|ABSENT||méthode",
        "OBSERVATION|CO2E|not-a-number|kgCO2e|ESTIMÉ||méthode",
    ],
)
def test_malformed_observation_rows_fail_closed(row: str) -> None:
    with pytest.raises(ValueError, match=r"date|non-negative|empty value|numeric"):
        simulate_extraction(
            row,
            source_id="fixture:invalid",
            document_sha256="d" * 64,
        )


@pytest.mark.parametrize("value", ["nan", "inf", "-inf"])
def test_non_finite_observation_values_fail_closed(value: str) -> None:
    row = f"OBSERVATION|CO2E|{value}|kgCO2e|MESURÉ|2026-06-01|méthode"

    with pytest.raises(ValueError, match="finite"):
        simulate_extraction(
            row,
            source_id="fixture:non-finite",
            document_sha256="e" * 64,
        )
