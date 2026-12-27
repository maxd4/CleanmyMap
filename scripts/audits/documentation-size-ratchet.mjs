export const DOCUMENTATION_SIZE_BASELINE_PATH = "scripts/audits/documentation-maintainability-baseline.json";

export function documentationSizeLevel(lines, thresholds) {
  if (lines >= thresholds.architectureReview) return "ARCHITECTURE_REVIEW";
  if (lines >= thresholds.reviewRequired) return "REVIEW_REQUIRED";
  if (lines >= thresholds.surveillance) return "SURVEILLANCE";
  return "NONE";
}

export function loadDocumentationSizeRatchet(view, documents, thresholds) {
  const baseline = JSON.parse(view.readBinary(DOCUMENTATION_SIZE_BASELINE_PATH).toString("utf8"));
  if (baseline.version !== 2 || !Array.isArray(baseline.currentGrowth) || !Array.isArray(baseline.existingOversized)) throw new Error("Baseline de taille documentaire invalide.");
  return evaluateDocumentationSizeRatchet(documents, baseline, thresholds);
}

export function applyDocumentationSizeRatchet(report, view, thresholds) {
  const sizeRatchet = loadDocumentationSizeRatchet(view, report.documents, thresholds);
  return { ...report, status: sizeRatchet.status,
    attentionRequired: report.attentionRequired || sizeRatchet.status === "FAIL", sizeRatchet };
}

export function evaluateDocumentationSizeRatchet(documents, baseline, thresholds) {
  const entries = new Map((baseline?.currentGrowth ?? []).map((entry) => [entry.path, entry]));
  const existing = new Set((baseline?.existingOversized ?? []).map((entry) => entry.path));
  const tracked = new Set(documents.map((document) => document.path));
  const historical = (document) => (document.lifecycle?.statuses ?? []).some((status) => ["AUDIT", "HISTORY", "SNAPSHOT", "ADR", "GENERATED", "PLAN"].includes(status));
  const oversized = documents.filter((document) => document.classification !== "CANDIDATE" && document.lines >= thresholds.reviewRequired);
  const newOversized = oversized.filter((document) => !existing.has(document.path) && !entries.has(document.path) && !historical(document));
  const growth = documents.filter((document) => {
    const entry = entries.get(document.path);
    return entry && document.lifecycle?.statuses?.length === 1 && document.lifecycle.statuses[0] === "CURRENT" && document.lines > entry.maxLines;
  }).map((document) => ({ ...document, maxLines: entries.get(document.path).maxLines }));
  const stale = [...entries.values()].filter((entry) => !tracked.has(entry.path));
  const violations = [
    ...newOversized.map((document) => ({ code: "NEW_OVERSIZED_DOCUMENT", path: document.path, lines: document.lines,
      threshold: documentationSizeLevel(document.lines, thresholds) })),
    ...growth.map((document) => ({ code: "DOCUMENT_SIZE_RATCHET_GROWTH", path: document.path, lines: document.lines, maxLines: document.maxLines })),
    ...stale.map((entry) => ({ code: "STALE_DOCUMENT_SIZE_BASELINE", path: entry.path, maxLines: entry.maxLines })),
  ];
  return { status: violations.length ? "FAIL" : "PASS", violations, baselineCount: entries.size + existing.size };
}

export function formatDocumentationSizeSummary(report) {
  return ["REVIEW_REQUIRED", "ARCHITECTURE_REVIEW"].flatMap((level) => {
    const matches = (report.documents ?? []).filter((document) => document.classification !== "CANDIDATE" && documentationSizeLevel(document.lines, report.thresholds) === level)
      .sort((left, right) => right.lines - left.lines || left.path.localeCompare(right.path, "en"));
    const title = level === "REVIEW_REQUIRED" ? "Documents reviewRequired" : "Documents architectureReview";
    return [`${title} (${matches.length}):`, ...matches.map((document) => `- ${document.path}: ${document.lines} lignes`)];
  });
}
