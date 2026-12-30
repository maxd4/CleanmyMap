#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { normalizeCoverageInsightsScope } from "../checks/check-coverage-insights.mjs";
import {
  DUPLICATION_SCOPES,
  duplicationRuntimeForPath,
  readJscpdFingerprints,
  readJscpdMetrics,
  readJscpdOccurrences,
  resolveDuplicationPath,
} from "../checks/duplication-policy.mjs";
import { validateDuplicationPublicationProof } from "../ci/duplication-publication.mjs";
import { gitExecutable } from "../ci/git-executable.mjs";

export const RUNTIMES = Object.freeze(["web", "mobile", "node", "python"]);
export const CRITICALITY_WEIGHTS = Object.freeze({
  security: 100,
  "security-authz-integrity": 100,
  "ci-migrations-publication": 100,
  business: 60,
  "api-persistence": 60,
  "business-api-persistence": 60,
  "other-node-python": 30,
  "new-code-non-critical": 30,
  "ui-presentational": 20,
  unclassified: 20,
  "mobile-global": 40,
});

export function normalizePath(file) {
  return String(file ?? "").replaceAll("\\", "/").replace(/^\.\//, "").trim();
}

export function defaultGit(args, root) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }).trim();
}

export function resolveSelectedFiles({
  root = process.cwd(),
  scope = "all",
  files = null,
  hasExplicitFiles = false,
  baseRef = null,
  changed = false,
  gitRunner = defaultGit,
} = {}) {
  const activeScope = normalizeCoverageInsightsScope(scope);
  const explicitList = Array.isArray(files) ? files.map(normalizePath).filter(Boolean) : [];
  const selectionRequested = hasExplicitFiles || explicitList.length > 0 || Boolean(baseRef) || Boolean(changed);
  if (!selectionRequested) return null;

  let candidates = [...new Set(explicitList)];
  if (!hasExplicitFiles && explicitList.length === 0 && baseRef) {
    const diffOut = gitRunner(["diff", "--name-only", "--no-renames", "--diff-filter=ACMRTUXB", `${baseRef}..HEAD`], root);
    candidates = diffOut.split(/\r?\n/).map(normalizePath).filter(Boolean);
  } else if (!hasExplicitFiles && explicitList.length === 0 && changed) {
    const statusOut = gitRunner(["status", "--porcelain"], root);
    candidates = statusOut
      .split(/\r?\n/)
      .filter((line) => line.length >= 4)
      .map((line) => normalizePath(line.slice(3).split(" -> ").pop()))
      .filter(Boolean);
  }

  const unique = [...new Set(candidates)].sort((a, b) => a.localeCompare(b, "en"));
  if (activeScope === "all") return unique;
  return unique.filter((filePath) => duplicationRuntimeForPath(filePath, root) === activeScope);
}

function mergeLineRanges(intervals) {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);
  const merged = [{ startLine: sorted[0].startLine, endLine: sorted[0].endLine }];
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = merged[merged.length - 1];
    const next = sorted[i];
    if (next.startLine <= prev.endLine) {
      prev.endLine = Math.max(prev.endLine, next.endLine);
    } else {
      merged.push({ startLine: next.startLine, endLine: next.endLine });
    }
  }
  return merged;
}

export function mergeDuplicationIntervals(occurrences = []) {
  if (!Array.isArray(occurrences) || occurrences.length === 0) {
    return {
      duplicatedLines: 0,
      duplicatedTokens: 0,
      rawCloneTokens: 0,
      tokenMeasurementMode: "EXACT",
      mergedIntervals: [],
    };
  }
  const sorted = [...occurrences]
    .filter((occ) => Number.isInteger(occ?.startLine) && Number.isInteger(occ?.endLine) && occ.endLine >= occ.startLine)
    .sort((a, b) => a.startLine - b.startLine || a.endLine - b.endLine);

  if (sorted.length === 0) {
    return {
      duplicatedLines: 0,
      duplicatedTokens: 0,
      rawCloneTokens: 0,
      tokenMeasurementMode: "EXACT",
      mergedIntervals: [],
    };
  }

  let coveredMerged = [];
  let totalTokens = 0;
  let rawCloneTokens = 0;
  let hasOverlap = false;

  for (const occ of sorted) {
    const spanLines = occ.endLine - occ.startLine + 1;
    let overlappingLines = 0;
    for (const prev of coveredMerged) {
      const overlapStart = Math.max(occ.startLine, prev.startLine);
      const overlapEnd = Math.min(occ.endLine, prev.endLine);
      if (overlapEnd >= overlapStart) {
        overlappingLines += overlapEnd - overlapStart + 1;
      }
    }
    if (overlappingLines > 0) hasOverlap = true;
    const uncoveredLines = Math.max(0, spanLines - overlappingLines);
    const occTokens = Number.isFinite(occ.tokens) ? occ.tokens : 0;
    rawCloneTokens += occTokens;
    totalTokens += spanLines > 0 ? Math.round((uncoveredLines / spanLines) * occTokens) : 0;
    coveredMerged = mergeLineRanges([...coveredMerged, { startLine: occ.startLine, endLine: occ.endLine }]);
  }

  const duplicatedLines = coveredMerged.reduce((sum, interval) => sum + (interval.endLine - interval.startLine + 1), 0);
  return {
    duplicatedLines,
    duplicatedTokens: totalTokens,
    rawCloneTokens,
    tokenMeasurementMode: hasOverlap ? "ESTIMATED_UNIFORM_OVERLAP" : "EXACT",
    mergedIntervals: coveredMerged,
  };
}

export function resolveNeededDuplicationScopes({ scope, targetFiles }) {
  if (!targetFiles || targetFiles.length === 0) {
    if (scope === "all") return Object.keys(DUPLICATION_SCOPES);
    return ["runtime", "tests", "fixtures/data"];
  }
  const needed = new Set();
  for (const filePath of targetFiles) {
    if (filePath.endsWith(".sql")) {
      needed.add("sql-tests");
    } else if (/\.(test|spec)\./.test(filePath) || /(?:^|\/)(?:test_[^/]+|[^/]+_test|conftest)\.py$/.test(filePath)) {
      needed.add("tests");
    } else if (/(?:^|\/)(?:data|fixtures|mocks)(?:\/|$)|\.(?:fixtures|test-fixtures|mocks)\./.test(filePath)) {
      needed.add("fixtures/data");
    } else {
      needed.add("runtime");
    }
  }
  return needed.size > 0 ? [...needed] : ["runtime", "tests"];
}

export function loadDuplicationFromProof({ root, auditedSha, fsApi = fs, proofValidator = validateDuplicationPublicationProof }) {
  if (!auditedSha) return null;
  try {
    const validated = proofValidator({ repositoryRoot: root, candidateSha: auditedSha });
    const proofDir = path.dirname(validated.proofFile);
    const results = [];
    for (const scopeEntry of validated.proof.scopes) {
      const jsonPath = path.join(proofDir, ...scopeEntry.report.jsonPath.split("/"));
      const sarifPath = path.join(proofDir, ...scopeEntry.report.sarifPath.split("/"));
      const report = JSON.parse(fsApi.readFileSync(jsonPath, "utf8"));
      const sarif = JSON.parse(fsApi.readFileSync(sarifPath, "utf8"));
      const occurrences = readJscpdOccurrences(report, sarif, scopeEntry.name);
      results.push({
        scopeName: scopeEntry.name,
        metrics: readJscpdMetrics(report),
        duplicates: report.duplicates ?? [],
        fingerprints: new Set(scopeEntry.fingerprints ?? readJscpdFingerprints(sarif)),
        occurrences,
        execution: scopeEntry.execution ?? null,
        qualifiedNewFingerprints: scopeEntry.qualifiedNewFingerprints ?? [],
        comparison: { status: scopeEntry.ratchetStatus, failures: scopeEntry.failures ?? [] },
      });
    }
    return {
      source: "PUBLICATION_PROOF",
      readProvenance: "COMMITTED_SNAPSHOT",
      proofFile: validated.proofFile,
      results,
      qualificationBaselines: validated.qualificationBaselines,
      justificationReport: validated.justificationReport ?? { status: "NOT_EXPOSED_BY_VALIDATED_PROOF", classifications: {}, stale: [] },
    };
  } catch {
    return null;
  }
}

export function collectDuplicationByFile({ root, results }) {
  const byFile = new Map();
  const addOccurrence = (filePath, occ) => {
    const resolved = resolveDuplicationPath(filePath, root);
    if (!resolved) return;
    const list = byFile.get(resolved) ?? [];
    list.push(occ);
    byFile.set(resolved, list);
  };

  for (const scopeResult of results ?? []) {
    const scopeName = scopeResult.scopeName;
    const duplicates = scopeResult.duplicates ?? [];
    const occurrences = scopeResult.occurrences ?? [];
    occurrences.forEach((occ, index) => {
      const rawDup = duplicates[index] ?? null;
      const pathA = resolveDuplicationPath(occ.occurrenceA.path, root);
      const pathB = resolveDuplicationPath(occ.occurrenceB.path, root);
      const runtimeA = duplicationRuntimeForPath(pathA, root);
      const runtimeB = duplicationRuntimeForPath(pathB, root);
      const isCrossRuntime = runtimeA !== runtimeB;
      const tokens = Number.isInteger(rawDup?.tokens) ? rawDup.tokens : 0;

      addOccurrence(pathA, {
        scope: scopeName,
        fingerprint: occ.fingerprint,
        startLine: occ.occurrenceA.startLine,
        endLine: occ.occurrenceA.endLine,
        tokens,
        peerPath: pathB,
        peerStartLine: occ.occurrenceB.startLine,
        peerEndLine: occ.occurrenceB.endLine,
        peerRuntime: runtimeB,
        isCrossRuntime,
      });
      addOccurrence(pathB, {
        scope: scopeName,
        fingerprint: occ.fingerprint,
        startLine: occ.occurrenceB.startLine,
        endLine: occ.occurrenceB.endLine,
        tokens,
        peerPath: pathA,
        peerStartLine: occ.occurrenceA.startLine,
        peerEndLine: occ.occurrenceA.endLine,
        peerRuntime: runtimeA,
        isCrossRuntime,
      });
    });
  }
  return byFile;
}
