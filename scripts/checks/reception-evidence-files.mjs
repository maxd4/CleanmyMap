import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { normalizeCoverageSourcePath } from "./coverage-source-paths.mjs";
import { resolvePathWithinRoot } from "../ci/safe-paths.mjs";
import { DUPLICATION_SCOPES, DUPLICATION_TOOL_VERSION, nativeBaselineFingerprintCount, readJscpdFingerprints, readJscpdOccurrences } from "./duplication-policy.mjs";
import { gitExecutable } from "../ci/git-executable.mjs";

function readPythonCoverageSummary(rootDir) {
  const summaryMap = new Map();
  const xmlPath = path.join(rootDir, "maintenance/python/coverage.xml");
  if (!existsSync(xmlPath)) return summaryMap;
  const xml = readFileSync(xmlPath, "utf8");
  const classRe = /<class\b[^>]*filename="([^"]+)"[^>]*>([\s\S]*?)<\/class>/g;
  for (const match of xml.matchAll(classRe)) {
    const rel = match[1].replaceAll("\\", "/").replace(/^\.\//, "");
    const filePath = rel.startsWith("maintenance/python/") ? rel : `maintenance/python/${rel}`;
    const lineRe = /<line\b[^>]*number="(\d+)"[^>]*hits="(\d+)"([^>]*)\/?>/g;
    let linesTotal = 0;
    let linesCovered = 0;
    let branchesTotal = 0;
    let branchesCovered = 0;
    for (const lm of match[2].matchAll(lineRe)) {
      linesTotal += 1;
      if (Number.parseInt(lm[2], 10) > 0) linesCovered += 1;
      const cc = lm[3].match(/condition-coverage="\d+%\s*\((\d+)\/(\d+)\)"/);
      if (cc) {
        branchesCovered += Number.parseInt(cc[1], 10);
        branchesTotal += Number.parseInt(cc[2], 10);
      }
    }
    summaryMap.set(filePath, {
      statements: null,
      lines: { covered: linesCovered, total: linesTotal },
      functions: null,
      branches: { covered: branchesCovered, total: branchesTotal },
    });
  }
  return summaryMap;
}

function validSummaryMetric(metric) {
  if (!metric || !Number.isInteger(metric.covered) || !Number.isInteger(metric.total)) return null;
  return { covered: metric.covered, total: metric.total };
}

export function readSummaryMetricsByFile(rootDir, scope) {
  if (scope === "python") return readPythonCoverageSummary(rootDir);
  const summaryMap = new Map();
  const summaryRel = scope === "web"
    ? "apps/web/coverage/coverage-summary.json"
    : scope === "mobile"
      ? "apps/mobile/coverage/coverage-summary.json"
      : "scripts/coverage/coverage-summary.json";
  const summaryPath = path.join(rootDir, ...summaryRel.split("/"));
  if (!existsSync(summaryPath)) return summaryMap;
  const raw = JSON.parse(readFileSync(summaryPath, "utf8"));
  const sourceRoot = scope === "web" ? "apps/web" : scope === "mobile" ? "apps/mobile" : "scripts";
  for (const [key, entry] of Object.entries(raw)) {
    if (key === "total" || !entry || typeof entry !== "object") continue;
    const normalized = normalizeCoverageSourcePath(key, { repositoryRoot: rootDir, sourceRoot });
    if (!normalized) continue;
    summaryMap.set(normalized, {
      statements: validSummaryMetric(entry.statements),
      lines: validSummaryMetric(entry.lines),
      functions: validSummaryMetric(entry.functions),
      branches: validSummaryMetric(entry.branches),
    });
  }
  return summaryMap;
}

function provenEmptyPythonMetrics(rootDir, file) {
  try {
    const xml = readFileSync(path.join(rootDir, "maintenance/python/coverage.xml"), "utf8");
    if (!/\bbranches-valid="\d+"/.test(xml)) return [];
    for (const match of xml.matchAll(/<class\b[^>]*filename="([^"]+)"[^>]*>([\s\S]*?)<\/class>/g)) {
      const source = match[1].replaceAll("\\", "/").replace(/^\.\//, "");
      const normalized = source.startsWith("maintenance/python/") ? source : `maintenance/python/${source}`;
      const hasLineData = /<line\b[^>]*hits="\d+"/.test(match[2]);
      const hasBranchData = /\b(?:branch="true"|condition-coverage=)/.test(match[2]);
      if (normalized === file && hasLineData && !hasBranchData) return ["branches"];
    }
  } catch { /* Missing XML cannot establish non-applicability. */ }
  return [];
}

function coverageSourceRoot(scope) {
  if (scope === "web") return "apps/web";
  if (scope === "mobile") return "apps/mobile";
  return "scripts";
}

function coverageLcovPath(scope) {
  if (scope === "web") return "apps/web/coverage/lcov.info";
  if (scope === "mobile") return "apps/mobile/coverage/lcov.info";
  return "scripts/coverage/lcov.info";
}

function provenEmptyLcovMetrics(rootDir, scope, file) {
  try {
    const lcov = readFileSync(path.join(rootDir, coverageLcovPath(scope)), "utf8");
    for (const record of lcov.split("end_of_record")) {
      const source = record.match(/^SF:(.+)$/m)?.[1]?.trim();
      if (!source || normalizeCoverageSourcePath(source, { repositoryRoot: rootDir, sourceRoot: coverageSourceRoot(scope) }) !== file) continue;
      if (!/^LF:[1-9]\d*$/m.test(record)) return [];
      return [
        ...(/^FNF:0$/m.test(record) && !/^FN:/m.test(record) ? ["functions"] : []),
        ...(/^BRF:0$/m.test(record) && !/^BRDA:/m.test(record) ? ["branches"] : []),
      ];
    }
  } catch { /* Missing LCOV cannot establish non-applicability. */ }
  return [];
}

export function provenEmptyMetrics(rootDir, scope, file) {
  return scope === "python"
    ? provenEmptyPythonMetrics(rootDir, file)
    : provenEmptyLcovMetrics(rootDir, scope, file);
}

function sha256File(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

export function requiredDuplicationScopesForFiles(files) {
  const needed = new Set();
  for (const filePath of files) {
    if (filePath.endsWith(".sql")) needed.add("sql-tests");
    else if (/\.(test|spec)\./.test(filePath) || /(?:^|\/)(?:test_[^/]+|[^/]+_test|conftest)\.py$/.test(filePath)) needed.add("tests");
    else if (/(?:^|\/)(?:data|fixtures|mocks)(?:\/|$)|\.(?:fixtures|test-fixtures|mocks)\./.test(filePath)) needed.add("fixtures/data");
    else needed.add("runtime");
  }
  return [...needed];
}

export function readVerifiedProofOccurrences({ repositoryRoot, proof, proofFile, candidateFiles }) {
  const proofDir = path.dirname(proofFile);
  const occurrencesByScope = {};
  const fingerprintsByScope = {};
  for (const scopeEntry of proof?.scopes ?? []) {
    const jsonPath = path.join(proofDir, ...String(scopeEntry.report?.jsonPath ?? "").split("/"));
    const sarifPath = path.join(proofDir, ...String(scopeEntry.report?.sarifPath ?? "").split("/"));
    const jsonReport = JSON.parse(readFileSync(jsonPath, "utf8"));
    const sarifReport = JSON.parse(readFileSync(sarifPath, "utf8"));
    occurrencesByScope[scopeEntry.name] = readJscpdOccurrences(jsonReport, sarifReport, scopeEntry.name, { repositoryRoot, candidateFiles });
    fingerprintsByScope[scopeEntry.name] = readJscpdFingerprints(sarifReport);
  }
  return { occurrencesByScope, fingerprintsByScope };
}

function verifiedScopedRunArtifacts(covDup, expectedCandidateSha, repositoryRoot, resolveTreeSha) {
  if (!covDup?.auditedSha || covDup.auditedSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) {
    throw new Error("JSCPD_SCOPED_RUN auditedSha mismatch.");
  }
  const dupProv = covDup.provenance?.duplication;
  if (!dupProv?.candidateSha || dupProv.candidateSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) {
    throw new Error("JSCPD_SCOPED_RUN provenance.duplication.candidateSha mismatch.");
  }
  const expectedTreeSha = resolveTreeSha(expectedCandidateSha, repositoryRoot);
  if (!dupProv?.candidateTreeSha || String(dupProv.candidateTreeSha).toLowerCase() !== expectedTreeSha.toLowerCase()) {
    throw new Error("JSCPD_SCOPED_RUN candidateTreeSha mismatch.");
  }
  if (dupProv.candidateTreeVerified !== true) {
    throw new Error("JSCPD_SCOPED_RUN candidateTreeVerified must be true (clean candidate tree).");
  }
  const toolActual = typeof dupProv.toolVersion === "object" ? dupProv.toolVersion?.actual : dupProv.toolVersion;
  if (toolActual !== DUPLICATION_TOOL_VERSION) {
    throw new Error(`JSCPD_SCOPED_RUN toolVersion mismatch: expected ${DUPLICATION_TOOL_VERSION}.`);
  }
  if (covDup.measurementStatus !== "MEASURED" || covDup.status === "FAIL") {
    throw new Error("JSCPD_SCOPED_RUN measurement status is not passing.");
  }
  const artifacts = dupProv.reportArtifacts;
  if (!Array.isArray(artifacts) || artifacts.length === 0) {
    throw new Error("JSCPD_SCOPED_RUN requires verifiable reportArtifacts.");
  }
  return artifacts;
}

function readVerifiedScopedArtifact(artifact, repositoryRoot, candidateFiles) {
  if (!artifact.execution || artifact.execution.status !== "PASS" || artifact.execution.exitCode !== 0 || artifact.execution.signal !== null) {
    throw new Error(`JSCPD_SCOPED_RUN execution was not successful for ${artifact.scope}.`);
  }
  if (!artifact.jsonPath || !artifact.sarifPath || !/^[0-9a-f]{64}$/i.test(artifact.jsonSha256 ?? "") || !/^[0-9a-f]{64}$/i.test(artifact.sarifSha256 ?? "")) {
    throw new Error("JSCPD_SCOPED_RUN report artifact entry is incomplete.");
  }
  const jsonPath = resolvePathWithinRoot(repositoryRoot, artifact.jsonPath, { label: "JSCPD_SCOPED_RUN jsonPath" });
  const sarifPath = resolvePathWithinRoot(repositoryRoot, artifact.sarifPath, { label: "JSCPD_SCOPED_RUN sarifPath" });
  if (sha256File(jsonPath) !== artifact.jsonSha256 || sha256File(sarifPath) !== artifact.sarifSha256) {
    throw new Error(`JSCPD_SCOPED_RUN report hash mismatch for ${artifact.scope}.`);
  }
  const jsonReport = JSON.parse(readFileSync(jsonPath, "utf8"));
  const sarifReport = JSON.parse(readFileSync(sarifPath, "utf8"));
  return {
    occurrences: readJscpdOccurrences(jsonReport, sarifReport, artifact.scope, { repositoryRoot, candidateFiles }),
    fingerprints: readJscpdFingerprints(sarifReport),
  };
}

export function readVerifiedScopedRunOccurrences({ repositoryRoot, covDup, expectedCandidateSha, requiredScopes, candidateFiles, resolveTreeSha = defaultResolveTreeSha }) {
  const artifacts = verifiedScopedRunArtifacts(covDup, expectedCandidateSha, repositoryRoot, resolveTreeSha);
  const occurrencesByScope = {};
  const fingerprintsByScope = {};
  const seenScopes = new Set();
  for (const artifact of artifacts) {
    if (!artifact?.scope || !Object.hasOwn(DUPLICATION_SCOPES, artifact.scope)) {
      throw new Error(`JSCPD_SCOPED_RUN unknown scope: ${artifact?.scope ?? "<missing>"}.`);
    }
    if (seenScopes.has(artifact.scope)) {
      throw new Error(`JSCPD_SCOPED_RUN duplicate scope: ${artifact.scope}.`);
    }
    seenScopes.add(artifact.scope);
    const report = readVerifiedScopedArtifact(artifact, repositoryRoot, candidateFiles);
    occurrencesByScope[artifact.scope] = report.occurrences;
    fingerprintsByScope[artifact.scope] = report.fingerprints;
  }
  for (const neededScope of requiredScopes) {
    if (!seenScopes.has(neededScope)) {
      throw new Error(`JSCPD_SCOPED_RUN missing required scope: ${neededScope}.`);
    }
  }
  return { occurrencesByScope, fingerprintsByScope };
}

export function defaultResolveSha(ref, repositoryRoot) {
  return execFileSync(gitExecutable(), ["rev-parse", "--verify", `${ref}^{commit}`], {
    cwd: repositoryRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

export function defaultIsAncestor(baseSha, candidateSha, repositoryRoot) {
  try {
    execFileSync(gitExecutable(), ["merge-base", "--is-ancestor", baseSha, candidateSha], {
      cwd: repositoryRoot,
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

function defaultResolveTreeSha(ref, repositoryRoot) {
  return execFileSync(gitExecutable(), ["rev-parse", "--verify", `${ref}^{tree}`], {
    cwd: repositoryRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

export function readGitCandidateText(repositoryRoot, candidateSha, relativePath) {
  return execFileSync(gitExecutable(), ["show", `${candidateSha}:${relativePath}`], {
    cwd: repositoryRoot,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
}

export function loadExternalApprovedRegistry(repositoryRoot, candidateSha) {
  if (!candidateSha) return [];
  try {
    const raw = JSON.parse(readGitCandidateText(repositoryRoot, candidateSha, "scripts/checks/reception-exceptions.json"));
    return Array.isArray(raw?.exceptions) ? raw.exceptions : [];
  } catch {
    return [];
  }
}

export const NATIVE_BASELINE_FILES = Object.freeze({
  runtime: "duplication-runtime-baseline.json",
  tests: "duplication-tests-baseline.json",
  "fixtures/data": "duplication-data-baseline.json",
  "sql-tests": "duplication-sql-tests-baseline.json",
});

export function loadNativeBaselinesByScope(repositoryRoot, candidateSha) {
  const baselines = {};
  if (!candidateSha) return baselines;
  for (const [scopeName, fileName] of Object.entries(NATIVE_BASELINE_FILES)) {
    try {
      const raw = JSON.parse(readGitCandidateText(repositoryRoot, candidateSha, `scripts/checks/${fileName}`));
      nativeBaselineFingerprintCount(raw);
      baselines[scopeName] = raw;
    } catch {
      // Missing or malformed baseline is excluded so no fingerprint is falsely waived
    }
  }
  return baselines;
}
