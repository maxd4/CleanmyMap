import { normalizePath, stableId, state } from "./quality-index-primitives.mjs";

export const QUALITY_MANIFEST_PROJECTION_FIELDS = Object.freeze([
  "schemaVersion",
  "audit",
  "runId",
  "auditedHead",
  "originMain",
  "readProvenance",
  "resultClass",
  "status",
  "attentionRequired",
  "generatedAt",
]);

export function projectManifest(manifest) {
  return Object.fromEntries(QUALITY_MANIFEST_PROJECTION_FIELDS
    .filter((field) => manifest[field] !== undefined)
    .map((field) => [field, manifest[field]]));
}

export function ensureFile(files, filePath) {
  const normalized = normalizePath(filePath);
  if (!normalized) return null;
  if (!files.has(normalized)) {
    files.set(normalized, {
      path: normalized,
      auditCategories: new Set(),
      functionalDomains: new Set(),
      topHeavy: { measurements: null, findings: new Map(), exceptions: [] },
      complexity: { metrics: [], findings: new Map() },
      maintainability: { cognitiveMetrics: [], controlFlowProfiles: [], controlFlowStatus: null, measurementStatus: null, findings: new Map() },
      typeSafety: { findings: new Map(), coverage: null },
      hotspots: { measurement: null, findings: new Map() },
      testability: { measurement: null, findings: new Map() },
      coverage: { measurement: null, findings: new Map() },
      deadCode: { findings: new Map(), exceptions: [] },
      duplication: { findings: new Map() },
      cycles: { findings: new Map() },
      documentation: { measurements: null, findings: new Map(), lifecycle: null, domain: null, contractReviews: [] },
      architecture: null,
    });
  }
  return files.get(normalized);
}

export function addFinding(file, category, finding, domain, key = stableId(category, finding)) {
  if (!file) return;
  const target = file[category].findings;
  if (!target.has(key)) target.set(key, { id: key, ...finding });
  file.auditCategories.add(domain);
  return key;
}

export function addDomain(domains, id, responsibility, file, findingId, relationId = null) {
  if (!domains.has(id)) domains.set(id, { id, responsibility, files: new Set(), findingIds: new Set(), candidateGroups: new Set() });
  const domain = domains.get(id);
  if (file) domain.files.add(file.path);
  if (findingId) domain.findingIds.add(findingId);
  if (relationId) domain.candidateGroups.add(relationId);
}

export function normalizeOccurrence(occurrence) {
  return {
    path: normalizePath(occurrence?.path),
    startLine: occurrence?.startLine ?? null,
    endLine: occurrence?.endLine ?? null,
  };
}

export function summarizeEvaluation(evaluation) {
  if (!evaluation) return { state: "NOT_MEASURED", detail: "évaluation top-heavy absente" };
  const keys = [
    "hardOffenders", "reviewWarnings", "newHardOffenders", "ratchetViolations",
    "newReviewOffenders", "reviewRatchetViolations", "improvedReviewRegressions",
    "reviewImprovements", "acquiredReviewImprovements", "staleBaselineEntries",
    "staleReviewBaselineEntries",
  ];
  const counts = Object.fromEntries(keys.map((key) => [key, evaluation[key]?.length ?? 0]));
  return {
    state: "PRESENT",
    status: evaluation.blockingFindings?.length ? "FAIL" : "PASS",
    blockingFindings: [...(evaluation.blockingFindings ?? [])],
    counts,
  };
}
