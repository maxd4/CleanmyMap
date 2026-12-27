export const DOCUMENTATION_SIZE_BASELINE_PATH = "scripts/audits/documentation-maintainability-baseline.json";

export function documentationSizeLevel(lines, thresholds) {
  if (lines >= thresholds.architectureReview) return "ARCHITECTURE_REVIEW";
  if (lines >= thresholds.reviewRequired) return "REVIEW_REQUIRED";
  if (lines >= thresholds.surveillance) return "SURVEILLANCE";
  return "NONE";
}

export function loadDocumentationSizeRatchet(view, documents, thresholds) {
  const baseline = JSON.parse(view.readBinary(DOCUMENTATION_SIZE_BASELINE_PATH).toString("utf8"));
  if (baseline.version !== 1 || !Array.isArray(baseline.entries)) throw new Error("Baseline de taille documentaire invalide.");
  return evaluateDocumentationSizeRatchet(documents, baseline, thresholds);
}

export function applyDocumentationSizeRatchet(report, view, thresholds) {
  const sizeRatchet = loadDocumentationSizeRatchet(view, report.documents, thresholds);
  return { ...report, status: sizeRatchet.status,
    attentionRequired: report.attentionRequired || sizeRatchet.status === "FAIL", sizeRatchet };
}

export function evaluateDocumentationSizeRatchet(documents, baseline, thresholds) {
  const entries = new Map((baseline?.entries ?? []).map((entry) => [entry.path, entry]));
  const tracked = new Set(documents.map((document) => document.path));
  const oversized = documents.filter((document) => document.lines >= thresholds.reviewRequired);
  const newOversized = oversized.filter((document) => !entries.has(document.path));
  const growth = documents.filter((document) => {
    const entry = entries.get(document.path);
    return entry && document.lines > entry.maxLines;
  }).map((document) => ({ ...document, maxLines: entries.get(document.path).maxLines }));
  const stale = [...entries.values()].filter((entry) => !tracked.has(entry.path));
  const violations = [
    ...newOversized.map((document) => ({ code: "NEW_OVERSIZED_DOCUMENT", path: document.path, lines: document.lines,
      threshold: documentationSizeLevel(document.lines, thresholds) })),
    ...growth.map((document) => ({ code: "DOCUMENT_SIZE_RATCHET_GROWTH", path: document.path, lines: document.lines, maxLines: document.maxLines })),
    ...stale.map((entry) => ({ code: "STALE_DOCUMENT_SIZE_BASELINE", path: entry.path, maxLines: entry.maxLines })),
  ];
  return { status: violations.length ? "FAIL" : "PASS", violations, baselineCount: entries.size };
}

export function formatDocumentationSizeSummary(report) {
  return ["REVIEW_REQUIRED", "ARCHITECTURE_REVIEW"].flatMap((level) => {
    const matches = (report.documents ?? []).filter((document) => documentationSizeLevel(document.lines, report.thresholds) === level)
      .sort((left, right) => right.lines - left.lines || left.path.localeCompare(right.path, "en"));
    const title = level === "REVIEW_REQUIRED" ? "Documents reviewRequired" : "Documents architectureReview";
    return [`${title} (${matches.length}):`, ...matches.map((document) => `- ${document.path}: ${document.lines} lignes`)];
  });
}
