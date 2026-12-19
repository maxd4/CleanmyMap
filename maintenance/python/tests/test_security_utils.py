from src.security_utils import (
    is_dangerous_payload,
    sanitize_external_url,
    sanitize_html_multiline,
    sanitize_html_text,
)


def test_sanitization_handles_missing_and_bounded_values():
    assert sanitize_html_text(None) == ""
    assert sanitize_html_text("<hello>", max_len=3) == "&lt;he"
    assert sanitize_html_multiline("a\n<b>", max_len=4) == "a<br>&lt;b"
    assert sanitize_external_url(None) == "#"
    assert sanitize_external_url("https:///missing-host") == "#"
    assert sanitize_external_url("https://example.org/?a=1&b=2") == (
        "https://example.org/?a=1&amp;b=2"
    )


def test_payload_detection_handles_non_strings_and_sql_patterns():
    assert not is_dangerous_payload(None)
    assert not is_dangerous_payload("a normal cleanup report")
    assert is_dangerous_payload("select name from users")
    assert is_dangerous_payload("<ScRiPt>alert(1)</script>")


def test_sanitize_html_text_escapes_tags():
    assert (
        sanitize_html_text("<script>alert(1)</script>")
        == "&lt;script&gt;alert(1)&lt;/script&gt;"
    )


def test_sanitize_html_multiline_keeps_line_breaks():
    assert sanitize_html_multiline("a\nb") == "a<br>b"


def test_sanitize_external_url_blocks_javascript_scheme():
    assert sanitize_external_url("javascript:alert(1)") == "#"


def test_sanitize_external_url_blocks_http_and_keeps_https():
    assert sanitize_external_url("http://example.com") == "#"
    assert (
        sanitize_external_url("https://example.com/path?q=1")
        == "https://example.com/path?q=1"
    )
