import assert from "node:assert/strict";
import { test } from "node:test";
import { redactDiagnosticSecrets } from "./diagnostic-redaction.mjs";

test("redacts quoted JSON values, whitespace-bearing values, and bearer credentials", () => {
  const input = [
    '"password": "synthetic json password phrase"',
    "client_secret='synthetic quoted secret phrase'",
    "password=synthetic spaced password phrase, code=E_SYNTHETIC",
    "Authorization: Bearer synthetic.bearer.credential",
  ].join(" | ");
  const output = redactDiagnosticSecrets(input);

  assert.doesNotMatch(output, /synthetic json password phrase|synthetic quoted secret phrase|synthetic spaced password phrase|synthetic\.bearer\.credential/);
  assert.match(output, /\[REDACTED\]/);
  assert.match(output, /code=E_SYNTHETIC/);
});

test("redacts standalone tokens and leaves non-sensitive diagnostics readable", () => {
  const jwt = "eyJ" + "a".repeat(12) + "." + "b".repeat(12) + "." + "c".repeat(12);
  assert.equal(redactDiagnosticSecrets(null), "");
  const output = redactDiagnosticSecrets(`Bearer synthetic-value | ${jwt} | access_token=hidden, status=403`);
  assert.match(output, /Bearer \[REDACTED\]/);
  assert.match(output, /\[REDACTED_JWT\]/);
  assert.doesNotMatch(output, /synthetic-value|hidden/);
  assert.match(output, /status=403/);
});
