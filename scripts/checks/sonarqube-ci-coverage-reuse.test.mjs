import assert from "node:assert/strict";
import test from "node:test";

import { findReusableCoverageArtifact } from "./sonarqube-ci-coverage-reuse.mjs";

function response(body) {
  return { ok: true, json: async () => body };
}

test("reuses only a non-expired scope artifact from a successful exact-SHA ci run", async () => {
  const calls = [];
  const result = await findReusableCoverageArtifact({
    repository: "owner/repo",
    apiUrl: "https://api.github.test",
    token: "test-token",
    candidateSha: "a".repeat(40),
    scope: "web",
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (url.includes("/workflows/ci.yml/runs?")) return response({ workflow_runs: [
        { id: 8, head_sha: "b".repeat(40), status: "completed", conclusion: "success" },
        { id: 7, head_sha: "a".repeat(40), status: "completed", conclusion: "failure" },
        { id: 6, head_sha: "a".repeat(40), status: "completed", conclusion: "success", run_started_at: "2027-01-01T00:00:00Z" },
      ] });
      return response({ artifacts: [
        { name: `web-coverage-evidence-${"a".repeat(40)}`, expired: true },
        { name: `web-coverage-evidence-${"a".repeat(40)}`, expired: false },
      ] });
    },
  });
  assert.deepEqual(result, { found: true, runId: "6", artifactName: `web-coverage-evidence-${"a".repeat(40)}`, candidateSha: "a".repeat(40) });
  assert.equal(calls.length, 2);
  assert.equal(calls.every(({ options }) => options.headers.authorization === "Bearer test-token"), true);
});

test("does not reuse missing artifacts or mismatched run provenance", async () => {
  let artifactCalls = 0;
  const result = await findReusableCoverageArtifact({
    repository: "owner/repo",
    token: "test-token",
    candidateSha: "a".repeat(40),
    scope: "node",
    fetchImpl: async (url) => {
      if (url.includes("/workflows/ci.yml/runs?")) return response({ workflow_runs: [
        { id: 3, head_sha: "b".repeat(40), status: "completed", conclusion: "success" },
        { id: 4, head_sha: "a".repeat(40), status: "completed", conclusion: "success" },
      ] });
      artifactCalls += 1;
      return response({ artifacts: [{ name: `web-coverage-evidence-${"a".repeat(40)}`, expired: false }] });
    },
  });
  assert.equal(result.found, false);
  assert.equal(artifactCalls, 1);
});

test("rejects invalid scope and candidate identity before making API calls", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return response({}); };
  await assert.rejects(() => findReusableCoverageArtifact({ repository: "owner/repo", token: "x", candidateSha: "short", scope: "web", fetchImpl }), /exact 40-character candidate SHA/);
  await assert.rejects(() => findReusableCoverageArtifact({ repository: "owner/repo", token: "x", candidateSha: "a".repeat(40), scope: "mobile", fetchImpl }), /Unsupported reusable coverage scope/);
  assert.equal(calls, 0);
});
