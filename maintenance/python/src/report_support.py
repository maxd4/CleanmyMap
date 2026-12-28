import os
import re
from datetime import datetime

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import qrcode
from fpdf import FPDF

from .config import IMPACT_CONSTANTS, OUTPUT_DIR
from .logging_utils import log_exception

# --- CHARTE GRAPHIQUE OFFICIELLE ---
COLORS = {
    "primary": (14, 116, 144),  # Teal institutionnel
    "primary_dark": (9, 78, 98),  # Teal profond
    "secondary": (22, 40, 70),  # Bleu marine institutionnel
    "secondary_soft": (35, 60, 102),  # Bleu marine secondaire
    "text": (37, 50, 74),  # Texte principal
    "text_light": (99, 112, 134),  # Texte secondaire
    "light_bg": (246, 248, 252),  # Fond clair
    "card_bg": (252, 253, 255),  # Fond cartouche/tableau
    "border": (214, 221, 233),  # Bordure neutre
    "shadow": (233, 238, 247),  # Ombre subtile
    "zebra": (243, 247, 253),  # Alternance tableau
    "white": (255, 255, 255),
    "accent": (194, 156, 76),  # Accent doré
    "danger": (196, 65, 80),  # Rouge institutionnel
}

MOJIBAKE_MARKERS = (
    "\u00c3",
    "\u00c2",
    "\u00e2",
    "\u00c6",
    "\u20ac",
    "\u2122",
    "\ufffd",
)


def _decode_candidate(
    text: str, source_encoding: str, target_encoding: str
) -> str | None:
    try:
        return text.encode(source_encoding).decode(target_encoding)
    except (UnicodeEncodeError, UnicodeDecodeError):
        return None


def _repair_mojibake(text: str) -> str:
    repaired = text
    for _ in range(5):
        marker_score = sum(repaired.count(marker) for marker in MOJIBAKE_MARKERS)
        if marker_score == 0:
            break

        candidates = [repaired]
        for src, dst in (
            ("latin1", "utf-8"),
            ("cp1252", "utf-8"),
            ("latin1", "cp1252"),
        ):
            candidate = _decode_candidate(repaired, src, dst)
            if candidate is not None:
                candidates.append(candidate)

        def score(value: str) -> tuple[int, int]:
            return (sum(value.count(marker) for marker in MOJIBAKE_MARKERS), len(value))

        best = min(candidates, key=score)
        if best == repaired:
            break
        repaired = best

    return repaired


def safe_text(text):
    """Normalize text while preserving accents and punctuation for Unicode fonts."""
    if not isinstance(text, str):
        text = str(text)

    text = _repair_mojibake(text)
    return text.translate(
        str.maketrans(
            {
                "\u2018": "'",
                "\u2019": "'",
                "\u201c": '"',
                "\u201d": '"',
                "\u2013": "-",
                "\u2014": "-",
                "\u2026": "...",
                "\u00a0": " ",
            }
        )
    )

__all__ = [
    "COLORS",
    "FPDF",
    "IMPACT_CONSTANTS",
    "MOJIBAKE_MARKERS",
    "OUTPUT_DIR",
    "_repair_mojibake",
    "datetime",
    "log_exception",
    "np",
    "os",
    "pd",
    "plt",
    "qrcode",
    "re",
    "safe_text",
]
