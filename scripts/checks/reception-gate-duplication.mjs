const FULL_SHA_RE = /^[0-9a-f]{40}$/i;

export function evaluateDuplicationEvidence({ duplication, expectedCandidateSha, required, policyOverrides }) {
  const findings = [];
  const blockingReasons = [];
  const staleProofs = [];
  const hasPayload = duplication !== undefined && duplication !== null;
  if (policyOverrides && typeof policyOverrides === "object" && Object.keys(policyOverrides).length > 0) {
    blockingReasons.push("MANIPULATED_METRICS_OR_POLICY");
    findings.push({ code: "MANIPULATED_METRICS_OR_POLICY", reason: "Artificial threshold, exclusion, or baseline overrides are forbidden." });
  }
  if (required && !hasPayload) {
    addMissingDuplication(blockingReasons, findings);
  } else if (hasPayload) {
    inspectDuplicationPayload({ duplication, expectedCandidateSha, blockingReasons, findings, staleProofs });
  }
  return { findings, blockingReasons, staleProofs, hasPayload };
}

function addMissingDuplication(blockingReasons, findings) {
  blockingReasons.push("DUPLICATION_NOT_MEASURED");
  findings.push({ code: "DUPLICATION_NOT_MEASURED", reason: "Attested duplication report is required for reception." });
}

function inspectDuplicationPayload({ duplication, expectedCandidateSha, blockingReasons, findings, staleProofs }) {
  if (typeof duplication !== "object" || Array.isArray(duplication) || Object.keys(duplication).length === 0) {
    addMissingDuplication(blockingReasons, findings);
    return;
  }
  inspectDuplicationIdentity(duplication, expectedCandidateSha, blockingReasons, findings, staleProofs);
  if (hasInvalidScopeMetrics(duplication.scopes)) {
    blockingReasons.push("MANIPULATED_METRICS_OR_POLICY");
    findings.push({ code: "MANIPULATED_DUPLICATION_METRICS" });
  }
  inspectCountFields(duplication, blockingReasons, findings);
}

function inspectDuplicationIdentity(duplication, expectedCandidateSha, blockingReasons, findings, staleProofs) {
  if (!duplication.proofSha || !FULL_SHA_RE.test(duplication.proofSha)) {
    staleProofs.push({ code: "DUPLICATION_PROOF_MISSING_SHA", proofSha: duplication.proofSha ?? null, expectedCandidateSha });
    findings.push({ code: "DUPLICATION_PROOF_MISSING_SHA" });
  } else if (expectedCandidateSha && duplication.proofSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) {
    staleProofs.push({ code: "DUPLICATION_PROOF_STALE", proofSha: duplication.proofSha, expectedCandidateSha });
    findings.push({ code: "DUPLICATION_PROOF_STALE" });
  }
  if (["MEASURED", "REUSED_PROOF"].includes(duplication.proofStatus)) return;
  if (duplication.proofStatus === "STALE") {
    staleProofs.push({ code: "DUPLICATION_PROOF_STALE", proofSha: duplication.proofSha ?? null, expectedCandidateSha });
    findings.push({ code: "DUPLICATION_PROOF_STALE" });
  } else {
    blockingReasons.push("DUPLICATION_NOT_MEASURED");
    findings.push({ code: "DUPLICATION_NOT_MEASURED", status: duplication.proofStatus ?? "MISSING" });
  }
}

function hasInvalidScopeMetrics(scopes = {}) {
  return Object.values(scopes).some((metrics) => {
    if (!metrics || typeof metrics !== "object") return false;
    const { lines, tokens, duplicatedLines, duplicatedTokens, newClones } = metrics;
    return isInvalidScopeMetricCount(lines) || isInvalidScopeMetricCount(tokens)
      || isInvalidScopeMetricCount(duplicatedLines, lines)
      || isInvalidScopeMetricCount(duplicatedTokens, tokens) || isInvalidScopeMetricCount(newClones);
  });
}

function isInvalidScopeMetricCount(value, total) {
  if (value === undefined) return false;
  if (!Number.isInteger(value) || value < 0) return true;
  return Number.isInteger(total) && value > total;
}

function inspectCountFields(duplication, blockingReasons, findings) {
  const fields = [
    ["newCloneFingerprints", "MISSING_NEW_CLONE_FINGERPRINTS_COUNTER", "NEW_CLONE_FINGERPRINTS"],
    ["identicalNewTests", "MISSING_IDENTICAL_TESTS_COUNTER", "IDENTICAL_NEW_TESTS"],
    ["unjustifiedModifiedFileClones", "MISSING_MODIFIED_FILE_CLONES_COUNTER", "UNJUSTIFIED_MODIFIED_FILE_DUPLICATION"],
  ];
  for (const [field, missingCode, positiveCode] of fields) {
    const result = evaluateCountField(duplication[field]);
    if (result === "MISSING") {
      blockingReasons.push("DUPLICATION_NOT_MEASURED");
      findings.push({ code: missingCode });
    } else if (result === "INVALID") {
      blockingReasons.push("MANIPULATED_METRICS_OR_POLICY");
      if (field === "newCloneFingerprints") findings.push({ code: "INVALID_NEW_CLONE_COUNT" });
    } else if (result > 0) {
      blockingReasons.push(positiveCode);
      findings.push({ code: positiveCode, count: result });
    }
  }
}

function evaluateCountField(value) {
  if (value === undefined || value === null) return "MISSING";
  const count = Array.isArray(value) ? value.length : Number(value);
  return Number.isInteger(count) && count >= 0 ? count : "INVALID";
}
