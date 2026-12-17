#!/usr/bin/env node

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { validateCoveragePublicationProof } from "../ci/coverage-publication.mjs";
import { validateDuplicationPublicationProof } from "../ci/duplication-publication.mjs";
import { gitExecutable } from "../ci/git-executable.mjs";
import { resolvePathWithinRoot } from "../ci/safe-paths.mjs";
import { validateCoverageEvidence } from "./coverage-evidence.mjs";
import { normalizeCoverageSourcePath } from "./coverage-source-paths.mjs";
import {
  DUPLICATION_SCOPES,
  DUPLICATION_TOOL_VERSION,
  listGitCandidateFiles,
  nativeBaselineFingerprintCount,
  readJscpdFingerprints,
  readJscpdOccurrences,
  resolveDuplicationPath,
  validateDuplicationJustificationsRegistry,
} from "./duplication-policy.mjs";
import {
  evaluateIdenticalNewTests,
  evaluateReception,
  getExpectedRuntimeFilesFromGit,
  getExpectedTestFilesFromGit,
  inferRuntimeScope,
} from "./reception-gate.mjs";

const defaultRepositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function defaultResolveSha(ref, repositoryRoot) {
  return execFileSync(gitExecutable(), ["rev-parse", "--verify", `${ref}^{commit}`], {
    cwd: repositoryRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

function defaultIsAncestor(baseSha, candidateSha, repositoryRoot) {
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

function readGitCandidateText(repositoryRoot, candidateSha, relativePath) {
  return execFileSync(gitExecutable(), ["show", `${candidateSha}:${relativePath}`], {
    cwd: repositoryRoot,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
}

function readSummaryMetricsByFile(rootDir, scope) {
  const summaryMap = new Map();
  if (scope === "python") {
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
    const toRec = (m) => (m && Number.isInteger(m.covered) && Number.isInteger(m.total) ? { covered: m.covered, total: m.total } : null);
    summaryMap.set(normalized, {
      statements: toRec(entry.statements),
      lines: toRec(entry.lines),
      functions: toRec(entry.functions),
      branches: toRec(entry.branches),
    });
  }
  return summaryMap;
}

function defaultValidateCoverageProof({ repositoryRoot, scope, candidateSha }) {
  let rootDir = repositoryRoot;
  if (scope === "web" || scope === "mobile") {
    try {
      const pub = validateCoveragePublicationProof({ repositoryRoot, candidateSha, scope });
      rootDir = pub.root;
    } catch {
      validateCoverageEvidence({
        repositoryRoot,
        scope,
        expectedCandidateSha: candidateSha,
        candidateRef: candidateSha,
      });
      rootDir = repositoryRoot;
    }
  } else {
    const pub = validateCoveragePublicationProof({ repositoryRoot, candidateSha, scope });
    rootDir = pub.root;
  }
  return {
    status: "PASS",
    root: rootDir,
    metricsByFile: readSummaryMetricsByFile(rootDir, scope),
  };
}

function loadExternalApprovedRegistry(repositoryRoot, candidateSha) {
  if (!candidateSha) return [];
  try {
    const raw = JSON.parse(readGitCandidateText(repositoryRoot, candidateSha, "scripts/checks/reception-exceptions.json"));
    return Array.isArray(raw?.exceptions) ? raw.exceptions : [];
  } catch {
    return [];
  }
}

const NATIVE_BASELINE_FILES = Object.freeze({
  runtime: "duplication-runtime-baseline.json",
  tests: "duplication-tests-baseline.json",
  "fixtures/data": "duplication-data-baseline.json",
  "sql-tests": "duplication-sql-tests-baseline.json",
});

function loadNativeBaselinesByScope(repositoryRoot, candidateSha) {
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

function sha256File(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function requiredDuplicationScopesForFiles(files) {
  const needed = new Set();
  for (const filePath of files) {
    if (filePath.endsWith(".sql")) needed.add("sql-tests");
    else if (/\.(test|spec)\./.test(filePath) || /(?:^|\/)(?:test_[^/]+|[^/]+_test|conftest)\.py$/.test(filePath)) needed.add("tests");
    else if (/(?:^|\/)(?:data|fixtures|mocks)(?:\/|$)|\.(?:fixtures|test-fixtures|mocks)\./.test(filePath)) needed.add("fixtures/data");
    else needed.add("runtime");
  }
  return [...needed];
}

function readVerifiedProofOccurrences({ repositoryRoot, proof, proofFile, candidateFiles }) {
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

function readVerifiedScopedRunOccurrences({ repositoryRoot, covDup, expectedCandidateSha, requiredScopes, candidateFiles }) {
  if (!covDup?.auditedSha || covDup.auditedSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) {
    throw new Error("JSCPD_SCOPED_RUN auditedSha mismatch.");
  }
  const dupProv = covDup.provenance?.duplication;
  if (!dupProv?.candidateSha || dupProv.candidateSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) {
    throw new Error("JSCPD_SCOPED_RUN provenance.duplication.candidateSha mismatch.");
  }
  const expectedTreeSha = defaultResolveTreeSha(expectedCandidateSha, repositoryRoot);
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
    occurrencesByScope[artifact.scope] = readJscpdOccurrences(jsonReport, sarifReport, artifact.scope, { repositoryRoot, candidateFiles });
    fingerprintsByScope[artifact.scope] = readJscpdFingerprints(sarifReport);
  }
  for (const neededScope of requiredScopes) {
    if (!seenScopes.has(neededScope)) {
      throw new Error(`JSCPD_SCOPED_RUN missing required scope: ${neededScope}.`);
    }
  }
  return { occurrencesByScope, fingerprintsByScope };
}

function createArtifactVerifier(repositoryRoot) {
  return (record, expectedCandidateSha) => {
    if (!record?.artifactPath || !/^[0-9a-f]{64}$/i.test(String(record.artifactSha256 ?? ""))) {
      return false;
    }
    try {
      const absPath = resolvePathWithinRoot(repositoryRoot, record.artifactPath, { label: "execution artifact" });
      if (!existsSync(absPath)) return false;
      if (sha256File(absPath) !== record.artifactSha256.toLowerCase()) return false;
      if (absPath.toLowerCase().endsWith(".json")) {
        const parsed = JSON.parse(readFileSync(absPath, "utf8"));
        const boundSha = parsed?.candidateSha ?? parsed?.auditedSha ?? parsed?.gitHead ?? parsed?.proofSha ?? null;
        if (expectedCandidateSha && (!boundSha || String(boundSha).toLowerCase() !== expectedCandidateSha.toLowerCase())) {
          return false;
        }
        const statusUpper = String(parsed?.status ?? "").toUpperCase();
        const verdictUpper = String(parsed?.verdict ?? "").toUpperCase();
        const hasFailureSignal = ["FAIL", "FAILED", "ERROR", "BLOCKED", "NOT_RUN", "SKIPPED", "PARTIEL", "PARTIAL"].includes(statusUpper)
          || ["FAIL", "PARTIEL", "PARTIAL"].includes(verdictUpper)
          || (parsed?.exitCode !== undefined && parsed.exitCode !== 0)
          || parsed?.ok === false
          || parsed?.passed === false
          || parsed?.blocking === true;
        if (hasFailureSignal) {
          return false;
        }
        const hasPassingSignal = ["PASS", "PASSED", "OK", "TERMINÉ", "TERMINE"].includes(statusUpper)
          || parsed?.exitCode === 0
          || parsed?.ok === true
          || parsed?.passed === true;
        if (!hasPassingSignal) {
          return false;
        }
      }
      return true;
    } catch {
      return false;
    }
  };
}

function parseArg(argv, prefix) {
  return argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) ?? null;
}

export function runReceptionCheck({
  repositoryRoot = defaultRepositoryRoot,
  argv = process.argv.slice(2),
  resolveSha = (ref) => defaultResolveSha(ref, repositoryRoot),
  isAncestor = (baseSha, candidateSha) => defaultIsAncestor(baseSha, candidateSha, repositoryRoot),
  validateDupProof = validateDuplicationPublicationProof,
  validateCovProof = defaultValidateCoverageProof,
} = {}) {
  const reportPath = parseArg(argv, "--report=");
  const covDupReportPath = parseArg(argv, "--coverage-duplication-report=");
  const cliBaseRef = parseArg(argv, "--base-ref=");
  const currentRef = parseArg(argv, "--current-ref=") ?? "HEAD";
  const jsonOutput = argv.includes("--json");
  const strict = argv.includes("--strict");

  const expectedCandidateSha = resolveSha(currentRef);
  let input = {};
  if (reportPath) {
    input = JSON.parse(readFileSync(path.resolve(repositoryRoot, reportPath), "utf8"));
  }

  const extraBlockingReasons = [];
  const resolvedBaseRef = cliBaseRef ?? input.baseRef ?? null;
  let baseSha = null;
  if (!resolvedBaseRef) {
    extraBlockingReasons.push("BASE_REF_REQUIRED");
  } else {
    try {
      baseSha = resolveSha(resolvedBaseRef);
      if (baseSha.toLowerCase() === expectedCandidateSha.toLowerCase() || !isAncestor(baseSha, expectedCandidateSha)) {
        extraBlockingReasons.push("INVALID_BASE_REF");
        baseSha = null;
      }
    } catch {
      extraBlockingReasons.push("INVALID_BASE_REF");
      baseSha = null;
    }
  }

  const expectedFiles = baseSha
    ? getExpectedRuntimeFilesFromGit({ repositoryRoot, baseRef: baseSha, currentRef: expectedCandidateSha })
    : [];
  const expectedTestFiles = baseSha
    ? getExpectedTestFilesFromGit({ repositoryRoot, baseRef: baseSha, currentRef: expectedCandidateSha })
    : [];

  let files = [];
  let duplication = undefined;

  if (Array.isArray(input.expectedFiles) && input.expectedFiles.length < expectedFiles.length) {
    extraBlockingReasons.push("ARTIFICIALLY_REDUCED_PERIMETER");
  }

  if (covDupReportPath) {
    const covDup = JSON.parse(readFileSync(path.resolve(repositoryRoot, covDupReportPath), "utf8"));
    const attestedCoverageFiles = (covDup.files ?? []).filter((f) => f.instrumentable && f.coverage?.state === "MEASURED");
    const requiredScopes = new Set([
      ...expectedFiles.map((f) => inferRuntimeScope(f)).filter(Boolean),
      ...attestedCoverageFiles.map((f) => f.runtime ?? inferRuntimeScope(f.path)).filter(Boolean),
    ]);
    let coverageProofVerified = covDup.auditedSha?.toLowerCase() === expectedCandidateSha.toLowerCase()
      && covDup.measurementStatus === "MEASURED";
    const verifiedMetricsByFile = new Map();
    if (coverageProofVerified && requiredScopes.size > 0) {
      for (const scope of requiredScopes) {
        try {
          const validatedCov = validateCovProof({ repositoryRoot, scope, candidateSha: expectedCandidateSha });
          const scopeMap = validatedCov?.metricsByFile instanceof Map
            ? validatedCov.metricsByFile
            : readSummaryMetricsByFile(validatedCov?.root ?? repositoryRoot, scope);
          for (const [filePath, metrics] of scopeMap.entries()) {
            verifiedMetricsByFile.set(filePath, { scope, metrics });
          }
        } catch {
          coverageProofVerified = false;
          extraBlockingReasons.push("COVERAGE_EVIDENCE_UNVERIFIED");
          break;
        }
      }
    }

    if (coverageProofVerified && verifiedMetricsByFile.size > 0) {
      for (const decl of attestedCoverageFiles) {
        const verifiedEntry = verifiedMetricsByFile.get(decl.path);
        if (!verifiedEntry) {
          extraBlockingReasons.push("COVERAGE_METRICS_TAMPERED");
          coverageProofVerified = false;
          break;
        }
        for (const m of ["statements", "lines", "functions", "branches"]) {
          const declRec = decl.coverage?.[m];
          const verRec = verifiedEntry.metrics?.[m];
          if (verRec && declRec && (declRec.covered !== verRec.covered || declRec.total !== verRec.total)) {
            extraBlockingReasons.push("COVERAGE_METRICS_TAMPERED");
            coverageProofVerified = false;
            break;
          }
        }
        if (!coverageProofVerified) break;
      }
    }

    const candidateRuntimeFiles = expectedFiles.length > 0
      ? expectedFiles
      : attestedCoverageFiles.map((f) => f.path);
    files = coverageProofVerified
      ? candidateRuntimeFiles
        .filter((filePath) => verifiedMetricsByFile.has(filePath))
        .map((filePath) => {
          const { scope, metrics } = verifiedMetricsByFile.get(filePath);
          return {
            path: filePath,
            scope,
            proofSha: expectedCandidateSha,
            proofStatus: "MEASURED",
            after: metrics,
          };
        })
      : attestedCoverageFiles.map((f) => ({
        path: f.path,
        scope: f.runtime,
        proofSha: covDup.auditedSha,
        proofStatus: "STALE",
        after: {
          statements: f.coverage?.statements?.total !== null && f.coverage?.statements?.total !== undefined ? { covered: f.coverage.statements.covered, total: f.coverage.statements.total } : null,
          lines: f.coverage?.lines?.total !== null && f.coverage?.lines?.total !== undefined ? { covered: f.coverage.lines.covered, total: f.coverage.lines.total } : null,
          functions: f.coverage?.functions?.total !== null && f.coverage?.functions?.total !== undefined ? { covered: f.coverage.functions.covered, total: f.coverage.functions.total } : null,
          branches: f.coverage?.branches?.total !== null && f.coverage?.branches?.total !== undefined ? { covered: f.coverage.branches.covered, total: f.coverage.branches.total } : null,
        },
      }));

    const dupSource = covDup.provenance?.duplication?.source;
    let dupProofVerified = false;
    let occurrencesByScope = {};
    let fingerprintsByScope = {};
    const candidateFiles = listGitCandidateFiles(repositoryRoot, expectedCandidateSha);
    if (dupSource === "PUBLICATION_PROOF") {
      try {
        const validated = validateDupProof({ repositoryRoot, candidateSha: expectedCandidateSha });
        ({ occurrencesByScope, fingerprintsByScope } = readVerifiedProofOccurrences({
          repositoryRoot,
          proof: validated.proof,
          proofFile: validated.proofFile,
          candidateFiles,
        }));
        dupProofVerified = true;
      } catch {
        dupProofVerified = false;
      }
    } else if (dupSource === "JSCPD_SCOPED_RUN") {
      try {
        const requiredDupScopes = requiredDuplicationScopesForFiles([...expectedFiles, ...expectedTestFiles]);
        ({ occurrencesByScope, fingerprintsByScope } = readVerifiedScopedRunOccurrences({
          repositoryRoot,
          covDup,
          expectedCandidateSha,
          requiredScopes: requiredDupScopes,
          candidateFiles,
        }));
        dupProofVerified = true;
      } catch {
        dupProofVerified = false;
      }
    }

    const nativeBaselinesByScope = loadNativeBaselinesByScope(repositoryRoot, expectedCandidateSha);
    const qualifiedByScope = new Set();
    if (dupProofVerified && candidateFiles.has("scripts/checks/duplication-justifications.json")) {
      try {
        const justifications = JSON.parse(readGitCandidateText(repositoryRoot, expectedCandidateSha, "scripts/checks/duplication-justifications.json"));
        const allScopesPresent = Object.keys(NATIVE_BASELINE_FILES).every((s) => nativeBaselinesByScope[s] && fingerprintsByScope[s]);
        if (allScopesPresent) {
          const justReport = validateDuplicationJustificationsRegistry(justifications, {
            nativeBaselines: nativeBaselinesByScope,
            currentFingerprintsByScope: fingerprintsByScope,
            currentOccurrencesByScope: occurrencesByScope,
            reviewedRefValidation: {
              auditedSha: expectedCandidateSha,
              gitRunner: (args) => execFileSync(gitExecutable(), args, { cwd: repositoryRoot, stdio: "ignore" }),
            },
          });
          for (const id of Object.values(justReport.classifications).flat()) {
            qualifiedByScope.add(id);
          }
        }
      } catch {
        dupProofVerified = false;
      }
    }

    const modifiedFilesSet = new Set([...expectedFiles, ...expectedTestFiles]);
    const newFingerprints = [];
    const unjustifiedModifiedClones = [];
    if (dupProofVerified) {
      for (const [scopeName, occurrences] of Object.entries(occurrencesByScope)) {
        const scopeBaselineFps = nativeBaselinesByScope[scopeName]?.fingerprints ?? {};
        for (const occ of occurrences) {
          const pathA = resolveDuplicationPath(occ.occurrenceA.path, repositoryRoot);
          const pathB = resolveDuplicationPath(occ.occurrenceB.path, repositoryRoot);
          const touchesModified = modifiedFilesSet.size === 0 || modifiedFilesSet.has(pathA) || modifiedFilesSet.has(pathB);
          if (!touchesModified) continue;
          const isBaselined = Object.hasOwn(scopeBaselineFps, occ.fingerprint);
          const isQualified = qualifiedByScope.has(`${scopeName}:${occ.fingerprint}`);
          if (!isBaselined && !isQualified) {
            newFingerprints.push(occ.fingerprint);
            const file = modifiedFilesSet.has(pathA) ? pathA : pathB;
            unjustifiedModifiedClones.push({ file, scope: scopeName, fingerprint: occ.fingerprint });
          }
        }
      }
    }

    const identicalEval = baseSha
      ? evaluateIdenticalNewTests({
        repositoryRoot,
        candidateRef: expectedCandidateSha,
        baseRef: baseSha,
        testFiles: expectedTestFiles,
      })
      : { status: "NOT_MEASURED", duplicates: null };
    if (identicalEval.status !== "MEASURED") {
      extraBlockingReasons.push("IDENTICAL_TESTS_NOT_MEASURED");
    }

    duplication = {
      proofSha: covDup.auditedSha,
      proofStatus: dupProofVerified ? (dupSource === "PUBLICATION_PROOF" ? "REUSED_PROOF" : "MEASURED") : "NOT_MEASURED",
      newCloneFingerprints: [...new Set(newFingerprints)],
      identicalNewTests: identicalEval.status === "MEASURED" ? identicalEval.duplicates : null,
      unjustifiedModifiedFileClones: unjustifiedModifiedClones,
    };
  } else {
    if (input.duplication || (Array.isArray(input.files) && input.files.length > 0)) {
      extraBlockingReasons.push("UNATTESTED_DECLARATIVE_REPORT");
    }
    if (baseSha && expectedTestFiles.length > 0) {
      const identicalEval = evaluateIdenticalNewTests({
        repositoryRoot,
        candidateRef: expectedCandidateSha,
        baseRef: baseSha,
        testFiles: expectedTestFiles,
      });
      if (identicalEval.status !== "MEASURED") {
        extraBlockingReasons.push("IDENTICAL_TESTS_NOT_MEASURED");
      } else if (identicalEval.duplicates.length > 0) {
        duplication = {
          proofSha: expectedCandidateSha,
          proofStatus: "NOT_MEASURED",
          newCloneFingerprints: [],
          identicalNewTests: identicalEval.duplicates,
          unjustifiedModifiedFileClones: [],
        };
      }
    }
  }

  const externalApprovedRegistry = loadExternalApprovedRegistry(repositoryRoot, expectedCandidateSha);
  const { approvedRegistry: _ignoredAgentRegistry, ...safeInput } = input;
  const result = evaluateReception({
    ...safeInput,
    candidateSha: input.candidateSha ?? expectedCandidateSha,
    expectedCandidateSha,
    baseRef: baseSha ?? resolvedBaseRef,
    expectedFiles,
    files,
    duplication,
    duplicationRequired: true,
    approvedRegistry: externalApprovedRegistry,
    verifyExecutionArtifact: createArtifactVerifier(repositoryRoot),
  });

  if (extraBlockingReasons.length > 0) {
    result.blockingReasons = [...new Set([...result.blockingReasons, ...extraBlockingReasons])];
    result.verdict = "PARTIEL";
    result.receptionStatus = "PARTIEL";
  }

  return { result, jsonOutput, strict };
}

function main() {
  const { result, jsonOutput, strict } = runReceptionCheck();
  if (jsonOutput) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`RECEPTION_VERDICT: ${result.verdict} (${result.receptionStatus})`);
    console.log(`CANDIDATE_SHA: ${result.candidateSha}`);
    console.log(`GIT_PUBLICATION_BLOCKED_BY_COVERAGE: ${result.publicationPolicy.gitPublicationBlockedByCoverage}`);
    if (result.blockingReasons.length > 0) {
      console.log(`BLOCKING_REASONS: ${result.blockingReasons.join(", ")}`);
    }
    console.log(`FILES_UNDER_TARGET: ${result.filesUnderTarget.length}`);
    console.log(`OMITTED_FILES: ${result.omittedFiles.length}`);
    console.log(`MISSING_METRICS: ${result.missingMetrics.length}`);
    console.log(`STALE_PROOFS: ${result.staleProofs.length}`);
    console.log(`UNVALIDATED_CRITICAL_SCENARIOS: ${result.unvalidatedCriticalScenarios.length}`);
    console.log(`UNAUTHORIZED_EXCEPTIONS: ${result.unauthorizedExceptions.length}`);
    console.log(`AUTHORIZED_EXCEPTIONS: ${result.authorizedExceptions.length}`);
    console.log(`DUPLICATION_STATUS: ${result.duplication?.status ?? "NOT_PROVIDED"}`);
  }

  if (strict && result.verdict !== "TERMINÉ") {
    process.exitCode = 1;
  }
}

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMainModule) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
