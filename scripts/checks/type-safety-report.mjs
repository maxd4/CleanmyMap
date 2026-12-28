import { scopeMetadata } from "./quality-scope.mjs";

export function createTypeSafetyReport({ activeScope, activeRoots, startedAt, rules: ruleConfiguration,
  engine, execution, measuredFiles, coverage, findings, exceptions, diagnostics }) {
  findings.sort((left, right) => `${left.file}:${left.line ?? 0}:${left.column ?? 0}:${left.ruleId}`
    .localeCompare(`${right.file}:${right.line ?? 0}:${right.column ?? 0}:${right.ruleId}`));
  const findingsByRule = Object.fromEntries([...new Set(findings.map((finding) => finding.ruleId))].sort()
    .map((ruleId) => [ruleId, findings.filter((finding) => finding.ruleId === ruleId).length]));
  const byFamily = Object.fromEntries(["TYPE_SAFETY", "ASYNC_SAFETY"]
    .map((family) => [family, findings.filter((finding) => finding.family === family).length]));
  const elapsedMs = Math.round((performance.now() - startedAt) * 100) / 100;
  return {
    schemaVersion: 1, kind: "quality-type-safety", status: diagnostics.length ? "FAIL" : "PASS", blocking: false,
    measurementStatus: diagnostics.length ? "MEASUREMENT_FAILED" : "MEASURED_NOT_RATCHETED",
    readProvenance: "WORKTREE_LIVE",
    engine,
    sourceRoots: activeRoots, ...scopeMetadata(activeScope), coverage, execution,
    rules: Object.fromEntries(Object.entries(ruleConfiguration).map(([ruleId, configuration]) => [ruleId, {
      family: configuration.family, severity: configuration.severity,
      enforcement: ruleId === "@typescript-eslint/no-explicit-any"
        ? "selected only where not already emitted by workspace ESLint"
        : "informational measurement; no historical baseline or blocking ratchet",
      coverage: configuration.coverage,
    }])),
    excludedRules: {
      "@typescript-eslint/no-explicit-any": "not duplicated on Web because apps/web/eslint.config.mjs already emits the same warning; selected on Mobile because its scoped config disables it",
    },
    findings, exceptions, diagnostics,
    summary: {
      filesInScope: measuredFiles.length,
      filesMeasured: coverage.reduce((sum, entry) => sum + entry.filesMeasured, 0),
      filesWithTypedCoverage: coverage.filter((entry) => entry.effectiveCoverage === "TYPED").reduce((sum, entry) => sum + entry.filesMeasured, 0),
      filesFailed: coverage.reduce((sum, entry) => sum + entry.filesFailed, 0),
      filesIgnored: coverage.reduce((sum, entry) => sum + entry.filesIgnored, 0),
      measuredFilePaths: coverage.flatMap((entry) => entry.measuredFilePaths ?? []).sort((left, right) => left.localeCompare(right)),
      findings: findings.length, findingsByFamily: byFamily, findingsByRule,
      historicalFindings: findings.filter((finding) => finding.status === "HISTORICAL").length,
      newCandidateFindings: findings.filter((finding) => finding.status === "NEW_CANDIDATE_UNVERIFIED").length,
      documentedExceptions: exceptions.length, elapsedMs,
      filesPerSecond: elapsedMs === 0 ? null : Math.round((measuredFiles.length / (elapsedMs / 1000)) * 100) / 100,
    },
    policy: {
      typeSafety: "TYPE_SAFETY: unsafe assignments, member accesses, calls, returns and scoped any inventory; no-explicit-any is delegated on Web and selected on Mobile.",
      asyncSafety: "ASYNC_SAFETY: floating and misused promises; intentionally discarded promises are accepted only as a documented fire-and-forget escape hatch.",
      historicalDebt: "Current findings are measured before any ratchet; clean committed files are HISTORICAL, dirty/untracked files are NEW_CANDIDATE_UNVERIFIED, and no permissive baseline is created.",
      exceptions: "A suppression is not accepted as an exception without a local -- or : justification; documented exceptions remain visible in the report.",
      contracts: "This audit is observational and does not alter runtime, public types, auth, authorization or data contracts.",
    },
  };
}
