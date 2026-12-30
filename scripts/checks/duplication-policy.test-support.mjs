import assert from "node:assert/strict";

import { execFileSync } from "node:child_process";

import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

import os from "node:os";

import path from "node:path";

import {
  buildJscpdArguments,
  canonicalizeJscpdOccurrencePath,
  canonicalizeJscpdReports,
  classifyCloneRuntimeAttribution,
  compareDuplicationMetrics,
  computeDuplicationPolicyFingerprint,
  DUPLICATION_GRACE,
  DUPLICATION_MIN_LINES,
  DUPLICATION_MIN_TOKENS,
  DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING,
  DUPLICATION_POLICY_FINGERPRINT,
  DUPLICATION_POLICY_VERSION,
  DUPLICATION_SCOPES,
  DUPLICATION_TARGET_PERCENTAGE,
  DUPLICATION_TOOL,
  DUPLICATION_TOOL_VERSION,
  duplicationRuntimeForPath,
  evaluateDuplicationTarget,
  findDuplicationPathMatches,
  isPathAdmissibleForDuplicationScope,
  listGitCandidateFiles,
  listGitUntrackedFilesForScope,
  nativeBaselineFingerprintCount,
  readJscpdFingerprints,
  readJscpdMetrics,
  readJscpdOccurrences,
  resolveDuplicationPath,
  summarizeDuplicationByRuntime,
  validateDuplicationJustificationsRegistry,
  validateDuplicationMetricsBaseline,
} from "./duplication-policy.mjs";

import { formatDuplicationReport, parseExecutedJscpdVersion, runDuplicationPolicy, runScope, verifyExecutedJscpdVersion } from "./check-duplication.mjs";

export const BASELINE = {
  schemaVersion: 2,
  sourceCommit: "0edc4931d06764998018372b4df7a2b0ca2349ce",
  tool: DUPLICATION_TOOL,
  toolVersion: DUPLICATION_TOOL_VERSION,
  minLines: DUPLICATION_MIN_LINES,
  minTokens: DUPLICATION_MIN_TOKENS,
  policyFingerprint: DUPLICATION_POLICY_FINGERPRINT,
  scopes: {
    runtime: { files: 10, lines: 1000, tokens: 10000, clones: 2, fingerprints: 2, duplicatedLines: 20, duplicatedTokens: 200, percentage: 2, percentageTokens: 2 },
    tests: { files: 10, lines: 10000, tokens: 100000, clones: 3, fingerprints: 3, duplicatedLines: 300, duplicatedTokens: 3000, percentage: 3, percentageTokens: 3 },
    "fixtures/data": { files: 1, lines: 100, tokens: 1000, clones: 0, fingerprints: 0, duplicatedLines: 0, duplicatedTokens: 0, percentage: 0, percentageTokens: 0 },
    "sql-tests": { files: 2, lines: 200, tokens: 2000, clones: 0, fingerprints: 0, duplicatedLines: 0, duplicatedTokens: 0, percentage: 0, percentageTokens: 0 },
  },
};

export const NATIVE_BASELINES = {
  runtime: { version: 1, fingerprints: { "a1b2c3d4e5f60718": 1 } },
  tests: { version: 1, fingerprints: { "b1c2d3e4f5061728": 1, "c1d2e3f405162738": 1 } },
  "fixtures/data": { version: 1, fingerprints: {} },
  "sql-tests": { version: 1, fingerprints: {} },
};

export const CURRENT_JUSTIFICATIONS = JSON.parse(readFileSync(path.join(import.meta.dirname, "duplication-justifications.json"), "utf8"));

export {
  DUPLICATION_GRACE,
  DUPLICATION_MIN_LINES,
  DUPLICATION_MIN_TOKENS,
  DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING,
  DUPLICATION_POLICY_FINGERPRINT,
  DUPLICATION_POLICY_VERSION,
  DUPLICATION_SCOPES,
  DUPLICATION_TARGET_PERCENTAGE,
  DUPLICATION_TOOL,
  DUPLICATION_TOOL_VERSION,
  assert,
  buildJscpdArguments,
  canonicalizeJscpdOccurrencePath,
  canonicalizeJscpdReports,
  classifyCloneRuntimeAttribution,
  compareDuplicationMetrics,
  computeDuplicationPolicyFingerprint,
  duplicationRuntimeForPath,
  evaluateDuplicationTarget,
  execFileSync,
  findDuplicationPathMatches,
  formatDuplicationReport,
  isPathAdmissibleForDuplicationScope,
  listGitCandidateFiles,
  listGitUntrackedFilesForScope,
  mkdirSync,
  mkdtempSync,
  nativeBaselineFingerprintCount,
  os,
  parseExecutedJscpdVersion,
  path,
  readFileSync,
  readJscpdFingerprints,
  readJscpdMetrics,
  readJscpdOccurrences,
  resolveDuplicationPath,
  rmSync,
  runDuplicationPolicy,
  runScope,
  summarizeDuplicationByRuntime,
  validateDuplicationJustificationsRegistry,
  validateDuplicationMetricsBaseline,
  verifyExecutedJscpdVersion,
  writeFileSync,
};
