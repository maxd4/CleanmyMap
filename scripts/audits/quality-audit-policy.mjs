const QUALITY_AUDIT_POLICIES = Object.freeze({});

export function qualityAuditPolicy(audit) {
  return QUALITY_AUDIT_POLICIES[audit] ?? null;
}

export function isQualityAuditSkippedByPolicy(audit) {
  return qualityAuditPolicy(audit)?.status === "SKIPPED_BY_POLICY";
}

export function summarizeQualityAuditStatus(manifests) {
  const priority = ["FAIL", "SKIPPED_BY_POLICY", "NOT_MEASURED", "PASS_WITH_GRACE"];
  return priority.find((status) => manifests.some((entry) => entry.status === status)) ?? "PASS";
}
