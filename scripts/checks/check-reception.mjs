#!/usr/bin/env node

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { validateCoveragePublicationProof } from "../ci/coverage-publication.mjs";
import { findRetainedTargetedCoverage, selectTargetedTests, validateTargetedRuntimeCoverage } from "../ci/targeted-runtime-coverage.mjs";
import { verifyBehavioralValidationProof } from "../ci/behavioral-validation-proof.mjs";
import { verifyPublishedCommitAttributions } from "../ci/publish-commit-attribution.mjs";
import { verifyDynamicCandidateMaterialization } from "../ci/validation-evidence.mjs";
import { validateDuplicationPublicationProof } from "../ci/duplication-publication.mjs";
import { gitExecutable } from "../ci/git-executable.mjs";
import { resolvePathWithinRoot } from "../ci/safe-paths.mjs";
import { validateCoverageEvidence } from "./coverage-evidence.mjs";
import { verifyExecutionEvidence } from "./execution-evidence.mjs";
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

export function readSummaryMetricsByFile(rootDir, scope) {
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

export function provenEmptyMetrics(rootDir, scope, file) {
  if (scope === "python") {
    try {
      const xml = readFileSync(path.join(rootDir, "maintenance/python/coverage.xml"), "utf8");
      if (!/\bbranches-valid="\d+"/.test(xml)) return [];
      for (const match of xml.matchAll(/<class\b[^>]*filename="([^"]+)"[^>]*>([\s\S]*?)<\/class>/g)) {
        const source = match[1].replaceAll("\\", "/").replace(/^\.\//, "");
        const normalized = source.startsWith("maintenance/python/") ? source : `maintenance/python/${source}`;
        if (normalized === file && /<line\b[^>]*hits="\d+"/.test(match[2]) && !/\b(?:branch="true"|condition-coverage=)/.test(match[2]))
          return ["branches"];
      }
    } catch { /* Missing XML cannot establish non-applicability. */ }
    return [];
  }
  const relative = scope === "web" ? "apps/web/coverage/lcov.info"
    : scope === "mobile" ? "apps/mobile/coverage/lcov.info" : "scripts/coverage/lcov.info";
  try {
    const lcov = readFileSync(path.join(rootDir, relative), "utf8");
    for (const record of lcov.split("end_of_record")) {
      const source = record.match(/^SF:(.+)$/m)?.[1]?.trim();
      if (!source || normalizeCoverageSourcePath(source, { repositoryRoot: rootDir,
        sourceRoot: scope === "web" ? "apps/web" : scope === "mobile" ? "apps/mobile" : "scripts" }) !== file) continue;
      if (!/^LF:[1-9]\d*$/m.test(record)) return [];
      return [
        ...(/^FNF:0$/m.test(record) && !/^FN:/m.test(record) ? ["functions"] : []),
        ...(/^BRF:0$/m.test(record) && !/^BRDA:/m.test(record) ? ["branches"] : []),
      ];
    }
  } catch { /* Missing LCOV cannot establish non-applicability. */ }
  return [];
}

function defaultValidateCoverageProof({ repositoryRoot, scope, candidateSha, publicationRoot = null }) {
  let rootDir;
  let attestedCandidateSha = candidateSha;
  if (scope === "web" || scope === "mobile") {
    try {
      const pub = validateCoveragePublicationProof({ repositoryRoot, candidateSha, scope, publicationRoot });
      rootDir = pub.root;
      attestedCandidateSha = pub.proof.candidateSha;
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
    const pub = validateCoveragePublicationProof({ repositoryRoot, candidateSha, scope, publicationRoot });
    rootDir = pub.root;
    attestedCandidateSha = pub.proof.candidateSha;
  }
  return {
    status: "PASS",
    root: rootDir,
    attestedCandidateSha,
    source: "PUBLICATION_PROOF",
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

export function readVerifiedScopedRunOccurrences({ repositoryRoot, covDup, expectedCandidateSha, requiredScopes, candidateFiles }) {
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
  const validateProof = (validator, options) => {
    if (!jsonOutput) return validator(options);
    const log = console.log;
    try {
      console.log = () => {};
      return validator(options);
    } finally {
      console.log = log;
    }
  };

  const expectedCandidateSha = resolveSha(currentRef);
  let input = {};
  if (reportPath) {
    input = JSON.parse(readFileSync(path.resolve(repositoryRoot, reportPath), "utf8"));
  }

  const extraBlockingReasons = [];
  const proofDiagnostics = [];
  const diagnose = (code, error, scope = null) => {
    proofDiagnostics.push({ code, scope, reason: String(error instanceof Error ? error.message : error).slice(0, 500) });
  };
  let evidenceRoot = repositoryRoot;
  if (process.env.CMM_VALIDATION_SCOPE === "DYNAMIC_CANDIDATE") {
    const canonicalRoot = process.env.CMM_CANONICAL_REPO_ROOT;
    const materialization = canonicalRoot && verifyDynamicCandidateMaterialization({
      repositoryRoot: canonicalRoot, candidateRoot: repositoryRoot, candidateSha: expectedCandidateSha,
    });
    if (materialization?.verified) evidenceRoot = path.resolve(canonicalRoot);
    else {
      extraBlockingReasons.push("DYNAMIC_CANDIDATE_MATERIALIZATION_UNVERIFIED");
      diagnose("DYNAMIC_CANDIDATE_MATERIALIZATION_UNVERIFIED", materialization?.reason ?? "Canonical root missing");
    }
  }
  const coveragePublicationRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT
    ?? (evidenceRoot !== repositoryRoot ? path.join(evidenceRoot, "artifacts/coverage-publication") : null);
  const duplicationPublicationRoot = process.env.CMM_DUPLICATION_PUBLICATION_ROOT
    ?? (evidenceRoot !== repositoryRoot ? path.join(evidenceRoot, "artifacts/duplication-publication") : null);
  const resolvedBaseRef = cliBaseRef;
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

  let perimeter = null;
  if (baseSha) {
    try {
      const inventory = verifyPublishedCommitAttributions({
        repositoryRoot: evidenceRoot, remoteSha: baseSha, candidateSha: expectedCandidateSha,
      });
      const changedFiles = execFileSync(gitExecutable(), [
        "diff", "--name-only", "--no-renames", baseSha, expectedCandidateSha, "--",
      ], { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
        .split(/\r?\n/).filter(Boolean);
      const attributed = new Set(inventory.flatMap((commit) => commit.changedPaths ?? []));
      if (!inventory.length || inventory.some((commit) => commit.attested !== true)
        || changedFiles.some((file) => !attributed.has(file))) throw new Error("Unattributed changes");
      perimeter = { verified: true, baseSha, candidateSha: expectedCandidateSha, changedFiles, expectedFiles };
    } catch (error) {
      extraBlockingReasons.push("GIT_ATTRIBUTION_UNVERIFIED");
      diagnose("GIT_ATTRIBUTION_UNVERIFIED", error);
    }
  }

  const verifiedCoverage = new Map();
  for (const scope of new Set(expectedFiles.map(inferRuntimeScope).filter(Boolean))) {
    try {
      let validatedProofs;
      try {
        validatedProofs = [validateProof(validateCovProof, { repositoryRoot, scope, candidateSha: expectedCandidateSha,
          publicationRoot: coveragePublicationRoot })];
      } catch (error) {
        if (!["node", "mobile", "python"].includes(scope)) throw error;
        const files = expectedFiles.filter((file) => inferRuntimeScope(file) === scope);
        const options = { repositoryRoot, evidenceRoot, scope, candidateSha: expectedCandidateSha, files,
          pythonExecutable: process.platform === "win32" && existsSync(path.join(repositoryRoot, "maintenance/python/.venv/Scripts/python.exe"))
            ? path.join(repositoryRoot, "maintenance/python/.venv/Scripts/python.exe") : "python" };
        try {
          const validated = validateTargetedRuntimeCoverage(options);
          validatedProofs = [{ ...validated, source: "TARGETED_COVERAGE", metricsByFile: readSummaryMetricsByFile(validated.root, scope) }];
        } catch (targetedError) {
          const retained = findRetainedTargetedCoverage(options);
          validatedProofs = retained.proofs.map((proof) => ({ ...proof, source: "TARGETED_COVERAGE", metricsByFile: readSummaryMetricsByFile(proof.root, scope) }));
          if (retained.missing.length) {
            extraBlockingReasons.push("COVERAGE_EVIDENCE_UNVERIFIED");
            diagnose("COVERAGE_EVIDENCE_UNVERIFIED", `${targetedError.message}; missing: ${retained.missing.join(", ")}; ${retained.rejected.join("|")}`, scope);
          }
        }
      }
      for (const validated of validatedProofs) {
        if (validated?.status !== "PASS" || !(validated.metricsByFile instanceof Map)) throw new Error("Invalid coverage proof");
        for (const [file, metrics] of validated.metricsByFile) {
          if (inferRuntimeScope(file) === scope && (!validated.files || validated.files.includes(file)))
            verifiedCoverage.set(file, { metrics, notApplicableMetrics: provenEmptyMetrics(validated.root, scope, file),
              provenance: { source: validated.source ?? "PUBLICATION_PROOF", attestedCandidateSha: validated.attestedCandidateSha ?? null } });
        }
      }
    } catch (error) {
      extraBlockingReasons.push("COVERAGE_EVIDENCE_UNVERIFIED");
      diagnose("COVERAGE_EVIDENCE_UNVERIFIED", error, scope);
    }
  }
  let files = expectedFiles.filter((file) => verifiedCoverage.has(file)).map((file) => ({
    path: file, scope: inferRuntimeScope(file), proofSha: expectedCandidateSha,
    proofStatus: "MEASURED", after: verifiedCoverage.get(file).metrics,
  }));
  let duplication = undefined;

  if (Array.isArray(input.expectedFiles) && input.expectedFiles.length < expectedFiles.length) {
    extraBlockingReasons.push("ARTIFICIALLY_REDUCED_PERIMETER");
  }

  let automaticDup = null;
  if (!covDupReportPath && (expectedFiles.length || expectedTestFiles.length)) {
    try {
      const validated = validateProof(validateDupProof, { repositoryRoot, candidateSha: expectedCandidateSha,
        publicationRoot: duplicationPublicationRoot });
      automaticDup = { auditedSha: expectedCandidateSha, provenance: { duplication: { source: "PUBLICATION_PROOF" } }, validated };
    } catch (error) {
      extraBlockingReasons.push("DUPLICATION_EVIDENCE_UNVERIFIED");
      diagnose("DUPLICATION_EVIDENCE_UNVERIFIED", error);
    }
  }
  if (covDupReportPath || automaticDup) {
    const covDup = automaticDup ?? JSON.parse(readFileSync(path.resolve(repositoryRoot, covDupReportPath), "utf8"));
    for (const declaration of covDup.files ?? []) {
      const verified = verifiedCoverage.get(declaration.path)?.metrics;
      if (!verified || !declaration.coverage) continue;
      for (const metric of ["statements", "lines", "functions", "branches"]) {
        const claimed = declaration.coverage[metric];
        if (claimed && (claimed.covered !== verified[metric]?.covered || claimed.total !== verified[metric]?.total)) {
          extraBlockingReasons.push("COVERAGE_METRICS_TAMPERED");
        }
      }
    }
    const dupSource = covDup.provenance?.duplication?.source;
    let dupProofVerified = false;
    let occurrencesByScope = {};
    let fingerprintsByScope = {};
    const candidateFiles = listGitCandidateFiles(repositoryRoot, expectedCandidateSha);
    if (dupSource === "PUBLICATION_PROOF" || dupSource === "JSCPD_SCOPED_RUN") {
      try {
        if (dupSource === "JSCPD_SCOPED_RUN") {
          readVerifiedScopedRunOccurrences({
            repositoryRoot, covDup, expectedCandidateSha,
            requiredScopes: requiredDuplicationScopesForFiles([...expectedFiles, ...expectedTestFiles]), candidateFiles,
          });
        }
        // Scoped declarations also require the canonical publication attestation.
        const validated = automaticDup?.validated ?? validateProof(validateDupProof, { repositoryRoot,
          candidateSha: expectedCandidateSha, publicationRoot: duplicationPublicationRoot });
        ({ occurrencesByScope, fingerprintsByScope } = readVerifiedProofOccurrences({
          repositoryRoot,
          proof: validated.proof,
          proofFile: validated.proofFile,
          candidateFiles,
        }));
        dupProofVerified = true;
      } catch (error) {
        dupProofVerified = false;
        diagnose("DUPLICATION_EVIDENCE_UNVERIFIED", error);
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
  const selectedTestsByFile = new Map();
  const behaviorallyCoveredFiles = new Set();
  const verifyScopedExecution = (record, sha) => {
    if (!verifyExecutionEvidence(evidenceRoot, record, sha, { gitRepositoryRoot: repositoryRoot })) return false;
    try {
      // The dependency selectors read the checkout. Never use a different
      // checkout to establish the candidate's behavioral scope.
      if (defaultResolveSha("HEAD", repositoryRoot) !== sha || execFileSync(gitExecutable(), [
        "status", "--porcelain", "--untracked-files=normal", "--", "scripts", "apps/web/scripts",
        "apps/web/src", "apps/mobile", "maintenance/python", "package.json", "package-lock.json",
      ], { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()) return false;
      const artifact = JSON.parse(readFileSync(resolvePathWithinRoot(evidenceRoot, record.artifactPath), "utf8"));
      const argv = artifact.argv.map((arg) => String(arg).replaceAll("\\", "/"));
      const executable = path.posix.basename(argv[0]).toLowerCase();
      const nodeTests = /^node(?:\.exe)?$/.test(executable) && argv[1] === "--test";
      const pythonTests = /^python(?:3|\.exe|3\.exe)?$/.test(executable) && argv[1] === "-m" && argv[2] === "pytest";
      const vitestTests = /^node(?:\.exe)?$/.test(executable) && argv[1]?.endsWith("/vitest.mjs")
        && ["run", "related"].includes(argv[2]);
      if (!nodeTests && !pythonTests && !vitestTests) return false;
      const matches = (file) => argv.some((arg) => arg === file || arg === file.replace(/^apps\/mobile\//, "")
        || arg.endsWith("/" + file));
      let matched = false;
      for (const file of expectedFiles) {
        const scope = inferRuntimeScope(file);
        if (scope === "mobile" && argv.includes("related") && matches(file)) {
          behaviorallyCoveredFiles.add(file);
          matched = true;
        }
        if (scope !== "node" && scope !== "python") continue;
        if (!selectedTestsByFile.has(file)) {
          const python = process.platform === "win32" && existsSync(path.join(repositoryRoot, "maintenance/python/.venv/Scripts/python.exe"))
            ? path.join(repositoryRoot, "maintenance/python/.venv/Scripts/python.exe") : "python";
          selectedTestsByFile.set(file, selectTargetedTests({ repositoryRoot, scope, files: [file], pythonExecutable: python }).tests);
        }
        if (selectedTestsByFile.get(file).some(matches)) {
          behaviorallyCoveredFiles.add(file);
          matched = true;
        }
      }
      // Web's canonical related-test proof binds the executed tests to this exact range.
      if (expectedFiles.some((file) => inferRuntimeScope(file) === "web") && baseSha) {
        const proof = verifyBehavioralValidationProof({ repositoryRoot: evidenceRoot, candidateSha: sha, baseSha });
        if (proof.verified === true && proof.proof.testFiles.some(({ path: file }) => matches(file))) {
          for (const file of expectedFiles.filter((target) => inferRuntimeScope(target) === "web")) behaviorallyCoveredFiles.add(file);
          matched = true;
        }
      }
      return matched;
    } catch { return false; }
  };
  const verifyIntegration = (record, sha) => {
    if (!verifyScopedExecution(record, sha)) return false;
    try {
      const artifact = JSON.parse(readFileSync(resolvePathWithinRoot(evidenceRoot, record.artifactPath), "utf8"));
      return artifact.argv.some((argument) => {
        const file = String(argument).replaceAll("\\", "/").replace(/^.*?((?:scripts|apps|maintenance)\/)/, "$1");
        if (!/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(file)) return false;
        const source = readGitCandidateText(repositoryRoot, sha, file);
        return /\.integration\.(?:test|spec)\./.test(file)
          || (file === "scripts/checks/reception-gate.test.mjs" && /runReceptionCheck\(/.test(source));
      });
    } catch { return false; }
  };
  const verifyDiscriminating = (record, base, candidate) => {
    if (!base || base === candidate || !Array.isArray(record.argv)
      || !verifyExecutionEvidence(evidenceRoot, record.baseline, base, { expectedStatus: "FAIL", expectedArgv: record.argv, gitRepositoryRoot: repositoryRoot })) return false;
    try {
      const output = ["stdout", "stderr"].map((stream) => readFileSync(
        resolvePathWithinRoot(repositoryRoot, `${record.baseline.artifactPath}.${stream}`, { label: "baseline output" }), "utf8",
      )).join("\n");
      return /AssertionError|\bnot ok\b|\bFAILED\b/.test(output);
    } catch { return false; }
  };
  const result = evaluateReception({
    ...safeInput,
    candidateSha: input.candidateSha ?? expectedCandidateSha,
    expectedCandidateSha,
    baseRef: baseSha ?? resolvedBaseRef,
    expectedFiles,
    files,
    duplication,
    duplicationRequired: expectedFiles.length > 0 || expectedTestFiles.length > 0,
    approvedRegistry: externalApprovedRegistry,
    verifyExecutionArtifact: verifyScopedExecution,
    verifyIntegrationArtifact: verifyIntegration,
    verifyBehavioralScope: () => expectedFiles.every((file) => behaviorallyCoveredFiles.has(file)),
    verifyDiscriminatingArtifact: verifyDiscriminating,
    verifyPerimeter: () => perimeter,
    verifyCoverageArtifact: (file) => verifiedCoverage.get(file) ?? null,
    verifyDuplicationArtifact: (record) => record === duplication && ["MEASURED", "REUSED_PROOF"].includes(record?.proofStatus),
    // Registry text alone cannot establish the identity or authorization of an owner.
    verifyOwnerApproval: () => false,
  });

  if (extraBlockingReasons.length > 0) {
    result.blockingReasons = [...new Set([...result.blockingReasons, ...extraBlockingReasons])];
    result.verdict = "PARTIEL";
    result.receptionStatus = "PARTIEL";
  }
  result.proofDiagnostics = proofDiagnostics;
  result.coverageProvenance = [...verifiedCoverage.entries()]
    .filter(([file]) => expectedFiles.includes(file))
    .map(([file, proof]) => ({ file, verifiedCandidateSha: expectedCandidateSha, ...proof.provenance }));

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
    for (const diagnostic of result.proofDiagnostics) console.log(`PROOF_DIAGNOSTIC: ${JSON.stringify(diagnostic)}`);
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
