import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";

import {
  assessInvestigationRetry,
  createInvestigationSignatureId,
  recordInvestigationAttempts,
  VALIDATION_INVESTIGATION_RELATIVE_PATH,
} from "./validation-investigation-state.mjs";

const signature = { phase: "test", scenario: "route › loads", file: "e2e/route.spec.ts", line: 42, assertion: "Expected: 200", expected: "200", actual: "500", code: "ASSERTION", category: "assertion" };

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), "cmm-investigation-"));
  mkdirSync(path.join(root, "e2e"), { recursive: true });
  mkdirSync(path.join(root, "apps/web/src"), { recursive: true });
  writeFileSync(path.join(root, "e2e/route.spec.ts"), "test('route', () => {});\n");
  writeFileSync(path.join(root, "apps/web/src/page.tsx"), "export const status = 500;\n");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function recordFailure(root, signatureId, relevantFiles = ["e2e/route.spec.ts", "apps/web/src/page.tsx"]) {
  return recordInvestigationAttempts({
    repositoryRoot: root,
    candidateIdentity: { sha: "a".repeat(40), treeSha: "b".repeat(40), scope: "WORKTREE_LIVE" },
    failures: [{ signatureId, signature }],
    relevantFiles,
    result: "FAIL",
    nextAction: "Inspect the first failing assertion.",
  });
}

test("allows a minimal reproduction after one failure, then requires a new causal diagnosis after two", (t) => {
  const root = fixture(t);
  const signatureId = createInvestigationSignatureId(signature);
  recordFailure(root, signatureId);

  const secondRun = assessInvestigationRetry({ repositoryRoot: root, signatureId, relevantFiles: ["e2e/route.spec.ts", "apps/web/src/page.tsx"] });
  assert.equal(secondRun.outcome, "REPEAT_REPRODUCTION_ALLOWED");
  assert.equal(secondRun.sameInputFailures, 1);
  assert.equal(assessInvestigationRetry({
    repositoryRoot: root,
    signatureId,
    relevantFiles: ["e2e/route.spec.ts", "apps/web/src/page.tsx"],
    hypothesis: "The test may be starting before the local API setup is ready.",
    evidence: "The compact report classifies the first signal as infrastructure.",
    correction: "Wait for the existing readiness probe before running the scenario.",
    result: "HYPOTHESIS_UNCONFIRMED",
    nextAction: "Reproduce the same route once with its required server setup.",
  }).investigationNoteRecorded, true);

  recordFailure(root, signatureId);
  const blocked = assessInvestigationRetry({ repositoryRoot: root, signatureId, relevantFiles: ["e2e/route.spec.ts", "apps/web/src/page.tsx"] });
  assert.equal(blocked.outcome, "DIAGNOSIS_REQUIRED");
  assert.equal(blocked.priorFailures, 2);
  assert.equal(blocked.identicalRelaunch, true);

  const authorized = assessInvestigationRetry({
    repositoryRoot: root,
    signatureId,
    relevantFiles: ["e2e/route.spec.ts", "apps/web/src/page.tsx"],
    hypothesis: "The API route reads stale authorization state before validation.",
    evidence: "Both failures start after the route returns a stale 403 in the compact runner report.",
    correction: "Refresh route context before the action call.",
    result: "HYPOTHESIS_SUPPORTED",
    nextAction: "Rerun the single route spec against its required local dependencies.",
  });
  assert.equal(authorized.outcome, "REPEAT_REPRODUCTION_ALLOWED");
  assert.equal(authorized.diagnosisRecorded, true);
  assert.equal(assessInvestigationRetry({
    repositoryRoot: root,
    signatureId,
    relevantFiles: ["e2e/route.spec.ts", "apps/web/src/page.tsx"],
    hypothesis: "The API route reads stale authorization state before validation.",
    evidence: "same hypothesis",
  }).outcome, "DIAGNOSIS_REQUIRED");

  const state = JSON.parse(readFileSync(path.join(root, VALIDATION_INVESTIGATION_RELATIVE_PATH), "utf8"));
  assert.equal(state.attempts.length, 2);
  assert.equal(state.attempts[0].candidate.sha, "a".repeat(40));
  assert.deepEqual(state.attempts[0].hypothesisVerified, [
    "The test may be starting before the local API setup is ready.",
    "The API route reads stale authorization state before validation.",
  ]);
  assert.equal(state.diagnoses[1].result, "HYPOTHESIS_SUPPORTED");
  assert.match(state.diagnoses[1].nextAction, /single route spec/);
});

test("relevant edits change the fingerprint but do not waive the two-failure diagnosis gate", (t) => {
  const root = fixture(t);
  const signatureId = createInvestigationSignatureId(signature);
  recordFailure(root, signatureId);
  recordFailure(root, signatureId);
  writeFileSync(path.join(root, "apps/web/src/page.tsx"), "export const status = 200;\n");

  const changed = assessInvestigationRetry({ repositoryRoot: root, signatureId, relevantFiles: ["e2e/route.spec.ts", "apps/web/src/page.tsx"] });
  assert.equal(changed.outcome, "DIAGNOSIS_REQUIRED");
  assert.equal(changed.identicalRelaunch, false);
  assert.equal(changed.sameInputFailures, 0);
});

test("incomplete diagnostics record an unknown signature and redact credentials and personal data", (t) => {
  const root = fixture(t);
  recordInvestigationAttempts({
    repositoryRoot: root,
    candidateIdentity: { sha: "c".repeat(40), treeSha: "d".repeat(40), scope: "WORKTREE_LIVE" },
    failures: [{
      signatureId: "f".repeat(64),
      signature: { category: "unknown", access_token: "raw-token-value", actual: "Bearer raw-bearer-value" },
    }],
    relevantFiles: ["e2e/route.spec.ts"],
    result: "INCOMPLETE cookie=raw-cookie",
    nextAction: "Investigate user@example.com after setup.",
  });

  const stateText = readFileSync(path.join(root, VALIDATION_INVESTIGATION_RELATIVE_PATH), "utf8");
  const state = JSON.parse(stateText);
  assert.equal(state.attempts[0].signature.category, "unknown");
  assert.equal(state.attempts[0].result, "INCOMPLETE cookie=[REDACTED]");
  assert.doesNotMatch(stateText, /raw-cookie|user@example\.com|raw-token-value|raw-bearer-value/);
});

test("rejects traversal paths and deterministic IDs ignore object insertion order", (t) => {
  const root = fixture(t);
  assert.throws(() => recordInvestigationAttempts({ repositoryRoot: root, relevantFiles: ["../outside.txt"] }), /repository-relative/);
  assert.equal(createInvestigationSignatureId({ a: 1, nested: { x: 1, y: 2 } }), createInvestigationSignatureId({ nested: { y: 2, x: 1 }, a: 1 }));
});
