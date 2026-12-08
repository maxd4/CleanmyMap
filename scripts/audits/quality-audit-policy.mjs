const QUALITY_AUDIT_POLICIES = Object.freeze({});

export function qualityAuditPolicy(audit) {
  return QUALITY_AUDIT_POLICIES[audit] ?? null;
}

export function isQualityAuditSkippedByPolicy(audit) {
  return qualityAuditPolicy(audit)?.status === "SKIPPED_BY_POLICY";
}
