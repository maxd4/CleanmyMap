import { existsSync } from "node:fs";
import path from "node:path";
import { validateCoveragePublicationProof } from "../ci/coverage-publication.mjs";
import { findRetainedTargetedCoverage, validateTargetedRuntimeCoverage } from "../ci/targeted-runtime-coverage.mjs";
import { validateCoverageEvidence } from "./coverage-evidence.mjs";

export function resolveReceptionProfile(argv) {
  const requested = argv.find((argument) => argument.startsWith("--profile="))?.slice("--profile=".length);
  const profile = argv.includes("--strict") || argv.includes("--full") || requested === "full" ? "full" : requested ?? "development";
  if (profile !== "development" && profile !== "full") throw new Error(`Unsupported reception profile: ${profile}.`);
  return profile;
}

export function omittedCoverageFiles(profile, validPerimeter, attributedFiles, fileMap, isInstrumentableRuntimeFile) {
  if (profile !== "full" || !validPerimeter) return [];
  return [...new Set(attributedFiles.filter(isInstrumentableRuntimeFile))].sort((a, b) => a.localeCompare(b, "en"))
    .filter((file) => !fileMap.has(file));
}

export function profileRequirements(profile, validPerimeter, attributedFiles, fileResults, isInstrumentableRuntimeFile, inferRuntimeScope, classifyCoverageFile) {
  if (profile !== "development" && profile !== "full") throw new Error(`Unsupported reception profile: ${profile}.`);
  const critical = new Set(["security", "security-authz-integrity", "ci-migrations-publication", "api-persistence", "business-api-persistence"]);
  const criticalByOwner = fileResults.some((file) => critical.has(file.domain)) || (validPerimeter && attributedFiles.some((file) => {
    const scope = inferRuntimeScope(file);
    return scope && critical.has(classifyCoverageFile(file, { scope }).domain);
  }));
  return { criticalByOwner, hasRuntimeFiles: fileResults.length > 0 || attributedFiles.some(isInstrumentableRuntimeFile) };
}

export function validateReceptionCoverage({ repositoryRoot, scope, candidateSha, publicationRoot = null, allowTargetedFallback = true, readMetricsByFile }) {
  let rootDir;
  let attestedCandidateSha = candidateSha;
  if (scope === "web" || scope === "mobile") {
    try {
      const pub = validateCoveragePublicationProof({ repositoryRoot, candidateSha, scope, publicationRoot });
      rootDir = pub.root;
      attestedCandidateSha = pub.proof.candidateSha;
    } catch (error) {
      if (!allowTargetedFallback) throw error;
      validateCoverageEvidence({ repositoryRoot, scope, expectedCandidateSha: candidateSha, candidateRef: candidateSha });
      rootDir = repositoryRoot;
    }
  } else {
    const pub = validateCoveragePublicationProof({ repositoryRoot, candidateSha, scope, publicationRoot });
    rootDir = pub.root;
    attestedCandidateSha = pub.proof.candidateSha;
  }
  return { status: "PASS", root: rootDir, attestedCandidateSha, source: "PUBLICATION_PROOF", metricsByFile: readMetricsByFile(rootDir, scope) };
}

export function collectReceptionCoverage({ profile, expectedFiles, candidateSha, repositoryRoot, evidenceRoot, publicationRoot,
  covDupReportPath, validateProof, validateCoverageProof, readMetricsByFile, provenEmptyMetrics, inferRuntimeScope,
  extraBlockingReasons, diagnose }) {
  const verifiedCoverage = new Map();
  let status = profile === "development" ? "NOT_REQUIRED_IN_DEV" : "NOT_MEASURED";
  for (const scope of new Set(expectedFiles.map(inferRuntimeScope).filter(Boolean))) {
    const root = publicationRoot ?? path.join(repositoryRoot, "artifacts/coverage-publication");
    const proofPresent = Boolean(publicationRoot) || existsSync(path.join(root, candidateSha, scope, "coverage-publication-proof.json"));
    if (profile === "development" && !covDupReportPath && !proofPresent) continue;
    try {
      let proofs;
      try {
        proofs = [validateProof(validateCoverageProof, { repositoryRoot, scope, candidateSha, publicationRoot,
          allowTargetedFallback: profile === "full" })];
      } catch (error) {
        if (profile === "development" || !["node", "mobile", "python"].includes(scope)) throw error;
        const files = expectedFiles.filter((file) => inferRuntimeScope(file) === scope);
        const options = { repositoryRoot, evidenceRoot, scope, candidateSha, files,
          pythonExecutable: process.platform === "win32" && existsSync(path.join(repositoryRoot, "maintenance/python/.venv/Scripts/python.exe"))
            ? path.join(repositoryRoot, "maintenance/python/.venv/Scripts/python.exe") : "python" };
        try {
          const proof = validateTargetedRuntimeCoverage(options);
          proofs = [{ ...proof, source: "TARGETED_COVERAGE", metricsByFile: readMetricsByFile(proof.root, scope) }];
        } catch (targetedError) {
          const retained = findRetainedTargetedCoverage(options);
          proofs = retained.proofs.map((proof) => ({ ...proof, source: "TARGETED_COVERAGE", metricsByFile: readMetricsByFile(proof.root, scope) }));
          if (retained.missing.length) {
            extraBlockingReasons.push("COVERAGE_EVIDENCE_UNVERIFIED");
            diagnose("COVERAGE_EVIDENCE_UNVERIFIED", `${targetedError.message}; missing: ${retained.missing.join(", ")}; ${retained.rejected.join("|")}`, scope);
          }
        }
      }
      for (const proof of proofs) {
        if (proof?.status !== "PASS" || !(proof.metricsByFile instanceof Map)) throw new Error("Invalid coverage proof");
        if (profile === "development" && expectedFiles.some((file) => inferRuntimeScope(file) === scope && !proof.metricsByFile.has(file))) {
          throw new Error(`Coverage proof omitted changed files for ${scope}.`);
        }
        status = "MEASURED";
        for (const [file, metrics] of proof.metricsByFile) if (inferRuntimeScope(file) === scope && (!proof.files || proof.files.includes(file))) {
          verifiedCoverage.set(file, { metrics, notApplicableMetrics: provenEmptyMetrics(proof.root, scope, file),
            provenance: { source: proof.source ?? "PUBLICATION_PROOF", attestedCandidateSha: proof.attestedCandidateSha ?? null } });
        }
      }
    } catch (error) {
      if (profile === "development" && !covDupReportPath && !proofPresent && /missing|unavailable/i.test(String(error))) continue;
      status = /stale|mismatch|incompatible|hash/i.test(String(error)) ? "STALE" : "INVALID";
      extraBlockingReasons.push(status === "STALE" ? "STALE_PROOF" : "COVERAGE_EVIDENCE_UNVERIFIED");
      diagnose(status === "STALE" ? "COVERAGE_PROOF_STALE" : "COVERAGE_EVIDENCE_UNVERIFIED", error, scope);
    }
  }
  return { verifiedCoverage, status };
}

export function coverageStatus(profile, evidenceStatus, staleProofs, fileResults, missingMetrics, omittedFiles) {
  if (evidenceStatus) return evidenceStatus;
  if (profile === "full") return missingMetrics.length || omittedFiles.length || !fileResults.length ? "NOT_MEASURED" : "MEASURED";
  return staleProofs.some(({ code }) => /COVERAGE|FILE_PROOF/.test(code)) ? "STALE" : fileResults.length ? "MEASURED" : "NOT_REQUIRED_IN_DEV";
}

export function duplicationStatus(profile, evidenceStatus, hasPayload, required, findings) {
  if (evidenceStatus) return evidenceStatus;
  if (hasPayload) return findings.length ? "FAIL" : "PASS";
  if (profile === "development") return "NOT_REQUIRED_IN_DEV";
  return required ? "NOT_MEASURED" : "NOT_PROVIDED";
}
