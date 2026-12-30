export const CANDIDATE_MARKER = ".cleanmymap-candidate.json";

export const ARTIFACT_STORAGE_LIMITS = Object.freeze({
  targetInactiveBytes: 3 * 1024 ** 3,
  blockInactiveBytes: 3 * 1024 ** 3,
  minimumFreeBytesBeforeHeavyRun: 15 * 1024 ** 3,
  maximumTemporaryRunBytes: 10 * 1024 ** 3,
  stopRunBelowFreeBytes: 3 * 1024 ** 3,
});

const MIB = 1024 ** 2;

export const ARTIFACT_FAMILY_POLICIES = Object.freeze({
  validation: { maximumRetainedBytes: 1024 * MIB, maximumActiveRunBytes: 10 * 1024 ** 3, retentionDays: 1, maximumRunsPerType: 1 },
  ci: { maximumRetainedBytes: 768 * MIB, retentionDays: 7, maximumRunsPerType: 2, typeRules: { diagnostics: { retentionDays: 30, maximumRuns: 2 }, "quality-evidence": { maximumRuns: 32 }, "security-evidence": { maximumRuns: 32 } } },
  playwright: { maximumRetainedBytes: 512 * MIB, retentionDays: 7, maximumRunsPerType: 2 },
  "quality-analysis-cache": { maximumRetainedBytes: 80 * MIB, retentionDays: 3, maximumRunsPerType: 3, maximumFiles: 3 },
  "quality-audits": { maximumRetainedBytes: 1024 * MIB, retentionDays: 7, maximumRunsPerType: 1, retainRecentShaCount: 1, retainLatestComplete: true },
  "coverage-publication": { maximumRetainedBytes: 384 * MIB, retentionDays: null, maximumRunsPerType: 2, retainCurrentSha: true, retainRecentShaCount: 3 },
  "duplication-publication": { maximumRetainedBytes: 128 * MIB, retentionDays: null, maximumRunsPerType: 2, retainRecentShaCount: 2 },
  reports: { maximumRetainedBytes: 768 * MIB, retentionDays: 30, maximumRunsPerType: 3 },
  logs: { maximumRetainedBytes: 512 * MIB, retentionDays: 7, maximumRunsPerType: null, maximumFileBytes: 32 * MIB, maximumTypeBytes: 128 * MIB },
  backups: { maximumRetainedBytes: 1024 * MIB, retentionDays: null, protected: true },
  exports: { maximumRetainedBytes: 1024 * MIB, retentionDays: 30, maximumRunsPerType: 3 },
});

export const ARTIFACT_LEGACY_RETENTION_POLICIES = Object.freeze({
  "quality-structure": { maximumRetainedBytes: 128 * MIB, retentionDays: 7, maximumRunsPerType: 3 },
  "audit-runs": { maximumRetainedBytes: 128 * MIB, retentionDays: 7, maximumRunsPerType: 3 },
  "architecture-import-graph": { maximumRetainedBytes: 128 * MIB, retentionDays: 3, maximumRunsPerType: 3 },
  "repository-inventory": { maximumRetainedBytes: 256 * MIB, retentionDays: 30, maximumRunsPerType: 3 },
  "audit-exports": { maximumRetainedBytes: 256 * MIB, retentionDays: 30, maximumRunsPerType: 3 },
  "quality-hardening": { maximumRetainedBytes: 128 * MIB, retentionDays: 14, maximumRunsPerType: 3 },
  "classification-comparison": { maximumRetainedBytes: 64 * MIB, retentionDays: 14, maximumRunsPerType: 3 },
});

export const ARTIFACT_AD_HOC_RETENTION_POLICY = Object.freeze({
  retentionDays: 7,
  maximumEntries: 3,
  maximumRetainedBytes: 128 * MIB,
});

export const ARTIFACT_TEMP_RETENTION_POLICY = Object.freeze({
  retentionDays: 1,
  maximumEntries: 1,
  maximumRetainedBytes: 64 * MIB,
});

export const CANDIDATE_FAMILIES = Object.freeze({
  PREPUSH: "prepush-candidate",
  PLAYWRIGHT_NEXT: "playwright-next",
  SUPABASE_INSPECTION: "supabase-inspection",
});

const DAY_MS = 24 * 60 * 60 * 1000;
export const RAW_RETENTION_MS = 7 * DAY_MS;
export const DIAGNOSTIC_RETENTION_MS = ARTIFACT_FAMILY_POLICIES.ci.typeRules.diagnostics.retentionDays * DAY_MS;
export const DIAGNOSTIC_MAX_RUNS_PER_TYPE = ARTIFACT_FAMILY_POLICIES.ci.typeRules.diagnostics.maximumRuns;
export const PUBLICATION_ARCHIVE_RETENTION_MS = ARTIFACT_FAMILY_POLICIES["coverage-publication"].retentionDays * DAY_MS;
export const PUBLICATION_ARCHIVE_KEEP_RECENT_SHA_COUNT = ARTIFACT_FAMILY_POLICIES["coverage-publication"].retainRecentShaCount;
