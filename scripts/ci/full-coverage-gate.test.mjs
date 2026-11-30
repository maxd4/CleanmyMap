import assert from "node:assert/strict";
import test from "node:test";

import {
  assertFullCoverageCandidateIdentity,
  assertFullCoverageJobs,
  parseCoverageJobResults,
  validateFullCoverageArtifacts,
} from "./full-coverage-gate.mjs";
import { COVERAGE_ENFORCEMENT_POLICY } from "../checks/coverage-policy.mjs";

const successJobs = Object.fromEntries([
  ["web-tests", "success"],
  ["web-coverage", "success"],
  ["mobile-validation", "success"],
  ["node-coverage", "success"],
  ["python-validation", "success"],
].map(([id, result]) => [id, { result }]));

test("FULL candidate identity remains fail-closed independently of coverage policy", () => {
  const candidateSha = "a".repeat(40);
  assert.equal(assertFullCoverageCandidateIdentity({ candidateSha, resolvedCandidateSha: candidateSha }), candidateSha);
  assert.throws(() => assertFullCoverageCandidateIdentity({ candidateSha, resolvedCandidateSha: "b".repeat(40) }), /identity mismatch/);
});

test("FULL requires Web, mobile, Node and Python jobs to succeed", () => {
  assert.equal(assertFullCoverageJobs(successJobs).length, 5);
  for (const failedJob of ["web-tests", "web-coverage", "mobile-validation", "node-coverage", "python-validation"]) {
    const jobs = structuredClone(successJobs);
    jobs[failedJob].result = "failure";
    assert.throws(() => assertFullCoverageJobs(jobs), new RegExp(failedJob));
  }
});

test("FULL rejects skipped, cancelled, missing and malformed job results", () => {
  for (const status of ["skipped", "cancelled", undefined]) {
    const jobs = structuredClone(successJobs);
    if (status === undefined) delete jobs["node-coverage"];
    else jobs["node-coverage"].result = status;
    assert.throws(() => assertFullCoverageJobs(jobs), /node-coverage/);
  }
  assert.throws(() => parseCoverageJobResults("not-json"), /valid GitHub needs/);
});

test("FULL validates each canonical report exactly once after job success", () => {
  const proofCalls = [];
  const reportCalls = [];
  const result = validateFullCoverageArtifacts({
    candidateSha: "a".repeat(40),
    jobResults: successJobs,
    policy: { ...COVERAGE_ENFORCEMENT_POLICY, suspension: { active: false } },
    validateProof: ({ scope }) => {
      proofCalls.push(scope);
      return { proof: { candidateSha: "a".repeat(40), scope } };
    },
    validateReports: ({ reports }) => {
      reportCalls.push(reports[0].scope);
      return [{ scope: reports[0].scope, files: 1 }];
    },
  });
  assert.deepEqual(proofCalls, ["web", "mobile", "node", "python"]);
  assert.deepEqual(reportCalls, proofCalls);
  assert.equal(result.reports.length, 4);
});

test("la politique suspendue conserve les jobs de tests mais ne rend pas les artefacts V8 bloquants", () => {
  const result = validateFullCoverageArtifacts({
    candidateSha: "a".repeat(40),
    jobResults: successJobs,
    validateProof: () => { throw new Error("V8 proof should be informational while suspended"); },
    validateReports: () => { throw new Error("V8 report should be informational while suspended"); },
  });
  assert.equal(result.coverageEnforcement, "SUSPENDED");
  assert.deepEqual(result.reports, []);
  assert.equal(result.jobs.length, 5);
});

test("FULL keeps report, provenance and artifact failures fail-closed", () => {
  for (const failure of [
    new Error("report is missing"),
    new Error("report is empty"),
    new Error("report changed or falsified"),
    new Error("not attached to the analyzed SHA/run"),
  ]) {
    assert.throws(
      () => validateFullCoverageArtifacts({
        candidateSha: "b".repeat(40),
        jobResults: successJobs,
        policy: { ...COVERAGE_ENFORCEMENT_POLICY, suspension: { active: false } },
        validateProof: () => { throw failure; },
        validateReports: () => [{ scope: "web", files: 1 }],
      }),
      new RegExp(failure.message.split(" ")[0]),
    );
  }
});
