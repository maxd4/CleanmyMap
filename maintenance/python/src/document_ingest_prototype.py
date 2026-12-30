from __future__ import annotations

import hashlib
import json
import math
import re
from dataclasses import dataclass, replace
from datetime import date
from io import BytesIO
from pathlib import Path
from typing import Literal

EvidenceStatus = Literal["MESURÉ", "ESTIMÉ", "ABSENT", "AMBIGU", "CONTRADICTOIRE"]
ReviewStatus = Literal["PENDING_HUMAN_REVIEW"]

MAX_SOURCE_BYTES = 5 * 1024 * 1024
_OBSERVATION = re.compile(
    r"^OBSERVATION\|(?P<metric>[A-Z][A-Z0-9_]{1,39})\|"
    r"(?P<value>[^|]*)\|(?P<unit>[A-Za-z0-9%°₂³._/-]{1,24})\|"
    r"(?P<status>MESURÉ|ESTIMÉ|ABSENT|AMBIGU|CONTRADICTOIRE)\|"
    r"(?P<observed_on>[^|]*)\|(?P<method>[^|]{1,160})$"
)


@dataclass(frozen=True)
class SourceSpan:
    source_id: str
    document_sha256: str
    converted_text_sha256: str
    char_start: int
    char_end: int
    excerpt: str
    page: int | None = None


@dataclass(frozen=True)
class ObservationCandidate:
    metric: str
    value: float | None
    unit: str
    status: EvidenceStatus
    observed_on: str | None
    method: str
    source: SourceSpan
    dedup_key: str
    review_status: ReviewStatus = "PENDING_HUMAN_REVIEW"


def convert_local_with_markitdown(path: Path, *, allowed_root: Path) -> tuple[str, str]:
    """Convert one bounded local file, with plugins disabled and no URL path."""
    source = path.resolve(strict=True)
    root = allowed_root.resolve(strict=True)
    if not source.is_relative_to(root) or not source.is_file():
        raise ValueError("source must be a regular file under allowed_root")
    with source.open("rb") as source_stream:
        original_bytes = source_stream.read(MAX_SOURCE_BYTES + 1)
    if len(original_bytes) > MAX_SOURCE_BYTES:
        raise ValueError("source exceeds the 5 MiB prototype limit")
    document_sha256 = hashlib.sha256(original_bytes).hexdigest()

    # Kept lazy so schema and simulation tests require no new runtime dependency.
    from markitdown import MarkItDown

    result = MarkItDown(enable_plugins=False).convert_stream(
        BytesIO(original_bytes), file_extension=source.suffix
    )
    text = result.text_content
    if not isinstance(text, str) or not text.strip():
        raise ValueError("conversion produced no text")
    return text, document_sha256


def simulate_extraction(
    text: str,
    *,
    source_id: str,
    document_sha256: str,
) -> list[ObservationCandidate]:
    """Parse fixture rows only; this deliberately does not call an LLM."""
    text_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()
    candidates: list[ObservationCandidate] = []
    seen_offsets: set[tuple[int, int]] = set()
    offset = 0
    for line in text.splitlines(keepends=True):
        excerpt = line.rstrip("\r\n")
        match = _OBSERVATION.fullmatch(excerpt)
        if match:
            fields = match.groupdict()
            status = fields["status"]
            raw_value = fields["value"].strip()
            raw_date = fields["observed_on"].strip()
            method = fields["method"].strip()
            if status == "ABSENT":
                if raw_value:
                    raise ValueError("ABSENT observations must have an empty value")
                value = None
            else:
                if not raw_value:
                    raise ValueError("non-ABSENT observations require a value")
                try:
                    value = float(raw_value)
                except ValueError as error:
                    raise ValueError("observation value must be numeric") from error
                if not math.isfinite(value):
                    raise ValueError("observation value must be finite")
                if value < 0:
                    raise ValueError("observation value must be non-negative")
            observed_on = None
            if raw_date:
                try:
                    observed_on = date.fromisoformat(raw_date).isoformat()
                except ValueError as error:
                    raise ValueError(
                        "observed_on must be an ISO calendar date"
                    ) from error
            if not method:
                raise ValueError("method must be explicit")
            start = offset
            end = start + len(excerpt)
            if (start, end) in seen_offsets:
                raise ValueError("duplicate source span")
            seen_offsets.add((start, end))
            canonical = json.dumps(
                [fields["metric"], value, fields["unit"], status, observed_on, method],
                ensure_ascii=False,
                separators=(",", ":"),
            )
            candidates.append(
                ObservationCandidate(
                    metric=fields["metric"],
                    value=value,
                    unit=fields["unit"],
                    status=status,
                    observed_on=observed_on,
                    method=method,
                    source=SourceSpan(
                        source_id=source_id,
                        document_sha256=document_sha256,
                        converted_text_sha256=text_hash,
                        char_start=start,
                        char_end=end,
                        excerpt=excerpt,
                    ),
                    dedup_key=hashlib.sha256(canonical.encode("utf-8")).hexdigest(),
                )
            )
        elif excerpt.startswith("OBSERVATION|"):
            raise ValueError(f"malformed observation row at character {offset}")
        offset += len(line)
    return _mark_contradictions(candidates)


def _mark_contradictions(
    candidates: list[ObservationCandidate],
) -> list[ObservationCandidate]:
    values_by_comparable_fact: dict[
        tuple[str, str | None, str, EvidenceStatus], set[float | None]
    ] = {}
    for candidate in candidates:
        if candidate.status not in {"MESURÉ", "ESTIMÉ"}:
            continue
        key = (
            candidate.metric,
            candidate.observed_on,
            candidate.unit,
            candidate.status,
        )
        values_by_comparable_fact.setdefault(key, set()).add(candidate.value)
    result: list[ObservationCandidate] = []
    for candidate in candidates:
        key = (
            candidate.metric,
            candidate.observed_on,
            candidate.unit,
            candidate.status,
        )
        candidate_to_append = candidate
        if (
            candidate.status in {"MESURÉ", "ESTIMÉ"}
            and len(values_by_comparable_fact[key]) > 1
        ):
            candidate_to_append = replace(candidate, status="CONTRADICTOIRE")
        result.append(candidate_to_append)
    return result
