import { EVIDENCE_ARTIFACT } from "./run-supabase-sql-proof-config.mjs";
import { sanitizePublicEvidenceText } from "./run-supabase-sql-proof-analysis.mjs";

export function formatSqlProofFailureSummary(report, { maxFailures = 10 } = {}) {
  if (!report || typeof report !== "object") return null;
  const failedRecords = Array.isArray(report.records)
    ? report.records.filter((record) => record?.outcome === "FAIL")
    : [];
  const entries = failedRecords.length > 0
    ? failedRecords
    : (report.firstFailure ? [{ path: report.firstFailure.file, ...report.firstFailure }] : []);
  if (entries.length === 0) return null;
  const bounded = entries.slice(0, Math.max(1, maxFailures));
  const lines = bounded.map((record, index) => {
    const failure = record.failure ?? record;
    const redactField = (value, maxLength) => sanitizePublicEvidenceText(String(value ?? ""))
      .replace(/\b(?:token|secret|password|authorization|bearer|apikey)\s*[:=]\s*[^\s,;]+/gi, "<redacted>")
      .replace(/[\r\n\t]+/g, " ")
      .trim()
      .slice(0, maxLength);
    const fields = [
      `file=${redactField(record.path ?? record.file ?? "unknown", 140)}`,
      failure.category ? `category=${failure.category}` : null,
      failure.phase ? `phase=${failure.phase}` : null,
      failure.sqlstate ? `sqlstate=${failure.sqlstate}` : null,
      failure.sourceLine ?? failure.line ? `line=${failure.sourceLine ?? failure.line}` : null,
      failure.constraint ? `constraint=${redactField(failure.constraint, 80)}` : null,
      failure.routine ?? failure.missingFunction
        ? `routine=${redactField(failure.routine ?? failure.missingFunction, 80)}`
        : null,
      record.counts
        ? `counts=${record.counts.passed ?? 0}/${record.counts.executed ?? 0}(planned=${record.counts.planned ?? "?"},failed=${record.counts.failed ?? 0})`
        : null,
      Array.isArray(failure.failedAssertions) && failure.failedAssertions.length > 0
        ? `assertions=${failure.failedAssertions.slice(0, 10).join(",")}`
        : null,
      `artifact=${record.evidenceArtifact ?? EVIDENCE_ARTIFACT}`,
    ].filter(Boolean);
    return `SUPABASE_SQL_FAILURE[${index + 1}/${entries.length}]: ${fields.join(" ")}`;
  });
  if (entries.length > bounded.length) {
    lines.push(`SUPABASE_SQL_FAILURE_TRUNCATED: omitted=${entries.length - bounded.length} artifact=${EVIDENCE_ARTIFACT}`);
  }
  return lines.join("\n");
}
