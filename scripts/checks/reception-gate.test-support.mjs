import assert from "node:assert/strict";

import { createHash } from "node:crypto";

import { execFileSync } from "node:child_process";

import { initializeTemporaryRepository, writeTemporaryRepositoryFile } from "../ci/test-repository-environment.mjs";

import fs from "node:fs";

import os from "node:os";

import path from "node:path";

import test from "node:test";

import { runWithExecutionEvidence } from "./execution-evidence.mjs";

import { prepareCommitAttributionIntent, finalizeCommitAttribution } from "../ci/publish-commit-attribution.mjs";

import { fileURLToPath } from "node:url";

import {
  COVERAGE_ENFORCEMENT_POLICY,
  COVERAGE_ENFORCEMENT_SUSPENDED,
  NODE_PYTHON_RISK_FAMILIES,
  classifyCoverageFile,
  evaluateCandidateFileCoverage,
  getApplicableCoverageMetrics,
} from "./coverage-policy.mjs";

import {
  DUPLICATION_IMPROVEMENT_TARGETS,
  detectIdenticalNewTests,
  evaluateReception,
  extractNormalizedTestBodies,
  inferRuntimeScope,
  isInstrumentableRuntimeFile,
  validateReceptionException,
} from "./reception-gate.mjs";

import { provenEmptyMetrics, readSummaryMetricsByFile, readVerifiedScopedRunOccurrences, runReceptionCheck } from "./check-reception.mjs";

import { DUPLICATION_TOOL_VERSION } from "./duplication-policy.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const SHA_A = "a".repeat(40);

const SHA_B = "b".repeat(40);

function initializeReceptionRepository(root) {
  const git = initializeTemporaryRepository(root);
  return (args) => git(...args);
}

function installReceptionCliFixture(fixtureRoot) {
  const visited = new Set();
  function copyModule(source) {
    if (visited.has(source)) return;
    visited.add(source);
    const relative = path.relative(repositoryRoot, source);
    const destination = path.join(fixtureRoot, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    const contents = fs.readFileSync(source, "utf8");
    fs.writeFileSync(destination, contents);
    for (const match of contents.matchAll(/(?:from\s*|import\s*\(\s*|import\s*)["'](\.[^"']+\.mjs)["']/g)) {
      copyModule(path.resolve(path.dirname(source), match[1]));
    }
  }
  const cli = path.join(repositoryRoot, "scripts/checks/check-reception.mjs");
  copyModule(cli);
  fs.symlinkSync(path.join(repositoryRoot, "node_modules"), path.join(fixtureRoot, "node_modules"), "junction");
  fs.appendFileSync(path.join(fixtureRoot, ".git/info/exclude"), "\n/scripts/\n/node_modules/\n");
  return path.join(fixtureRoot, path.relative(repositoryRoot, cli));
}

function metric(covered, total) {
  return { covered, total };
}

function fullMetrics(covered, total = 100) {
  return {
    statements: metric(covered, total),
    lines: metric(covered, total),
    functions: metric(covered, total),
    branches: metric(covered, total),
  };
}

const PASS_SCENARIO = (name, proofSha = SHA_A) => ({
  name,
  status: "PASS",
  command: `node --test ${name}.test.mjs`,
  exitCode: 0,
  proofSha,
  artifactPath: `artifacts/${name}.json`,
  artifactSha256: "a".repeat(64),
});

function evaluateTrustedReception(input) {
  const paths = input.expectedFiles;
  const entries = input.files.map((file) => ({ ...file, proofSha: SHA_A, proofStatus: "MEASURED" }));
  return evaluateReception({
    ...input, files: entries, baseRef: SHA_B,
    verifyPerimeter: () => ({ verified: true, baseSha: SHA_B, candidateSha: SHA_A, changedFiles: paths, expectedFiles: paths }),
    verifyCoverageArtifact: (file) => ({ metrics: entries.find((entry) => entry.path === file).after }),
    verifyDuplicationArtifact: () => true,
    verifyDiscriminatingArtifact: () => true,
    verifyBehavioralScope: () => true,
    verifyIntegrationArtifact: () => true,
  });
}

export { assert, createHash, execFileSync, initializeTemporaryRepository, writeTemporaryRepositoryFile, fs, os, path, test, runWithExecutionEvidence, prepareCommitAttributionIntent, finalizeCommitAttribution, fileURLToPath, COVERAGE_ENFORCEMENT_POLICY, COVERAGE_ENFORCEMENT_SUSPENDED, NODE_PYTHON_RISK_FAMILIES, classifyCoverageFile, evaluateCandidateFileCoverage, getApplicableCoverageMetrics, DUPLICATION_IMPROVEMENT_TARGETS, detectIdenticalNewTests, evaluateReception, extractNormalizedTestBodies, inferRuntimeScope, isInstrumentableRuntimeFile, validateReceptionException, provenEmptyMetrics, readSummaryMetricsByFile, readVerifiedScopedRunOccurrences, runReceptionCheck, DUPLICATION_TOOL_VERSION, repositoryRoot, SHA_A, SHA_B, initializeReceptionRepository, installReceptionCliFixture, metric, fullMetrics, PASS_SCENARIO, evaluateTrustedReception };
