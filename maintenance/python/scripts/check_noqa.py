"""Require a rule code and a reason on Python lint suppressions."""

import io
import re
import sys
import tokenize
from pathlib import Path

SUPPRESSION = re.compile(r"#\s*(?:ruff:\s*)?noqa\b", re.IGNORECASE)
JUSTIFIED = re.compile(
    r"#\s*noqa:\s*[A-Z]+\d+(?:\s*,\s*[A-Z]+\d+)*\s+#\s*\S", re.IGNORECASE
)


def check_file(file_path: Path) -> list[str]:
    with tokenize.open(file_path) as source:
        tokens = tokenize.generate_tokens(io.StringIO(source.read()).readline)
        return [
            f"{file_path}:{token.start[0]}: noqa requires explicit codes and a reason"
            for token in tokens
            if token.type == tokenize.COMMENT
            and SUPPRESSION.match(token.string)
            and not JUSTIFIED.match(token.string)
        ]


def main() -> int:
    errors = [
        error for argument in sys.argv[1:] for error in check_file(Path(argument))
    ]
    for error in errors:
        print(error, file=sys.stderr)
    return int(bool(errors))


if __name__ == "__main__":
    sys.exit(main())
