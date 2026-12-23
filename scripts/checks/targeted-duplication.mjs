import { DUPLICATION_SCOPES, isPathAdmissibleForDuplicationScope } from "./duplication-policy.mjs";

// JSCPD must retain every peer in each relevant native corpus to find clones
// across workspace boundaries. Only unrelated native corpora can be skipped.
export function duplicationScopesForFiles(files) {
  return Object.keys(DUPLICATION_SCOPES).filter((scope) =>
    files.some((file) => isPathAdmissibleForDuplicationScope(file, scope)));
}

export function projectDuplicationOccurrences(report, files) {
  const selected = new Set(files);
  const classifications = report.justificationReport?.classifications ?? {};
  const stale = new Set(Array.isArray(report.justificationReport?.stale) ? report.justificationReport.stale : []);
  const validatedJustifications = new Set([
    ...(Array.isArray(classifications.KEEP_INTENTIONAL) ? classifications.KEEP_INTENTIONAL : []),
    ...(Array.isArray(classifications.NO_ACTION_NOISE) ? classifications.NO_ACTION_NOISE : []),
  ].filter((identity) => !stale.has(identity)));
  return { ...report, measurementStatus: "PARTIAL", evidenceScope: "SELECTED_FILES",
    globalAttestation: false, scope: "selected-occurrences", requestedFiles: [...selected].sort(),
    results: (report.results ?? []).map((entry) => {
      const occurrences = (entry.occurrences ?? []).filter(({ occurrenceA, occurrenceB }) =>
        selected.has(occurrenceA?.path) || selected.has(occurrenceB?.path));
      const baseline = report.qualificationBaselines?.[entry.scopeName];
      const selectedFingerprints = [...new Set(occurrences.map(({ fingerprint }) => fingerprint).filter(Boolean))];
      const selectedNewFingerprints = baseline === undefined ? [] : selectedFingerprints.filter((fingerprint) => !baseline.includes(fingerprint));
      const qualifiedNewFingerprints = selectedNewFingerprints.filter((fingerprint) =>
        validatedJustifications.has(`${entry.scopeName}:${fingerprint}`));
      const unqualifiedNewFingerprints = selectedNewFingerprints.filter((fingerprint) => !qualifiedNewFingerprints.includes(fingerprint));
      const measurementValid = Array.isArray(baseline) && entry.execution?.status === "PASS";
      const diagnostics = measurementValid ? [] : [
        ...(entry.execution?.status === "PASS" ? [] : ["native duplication execution was not validated as successful"]),
        ...(Array.isArray(baseline) ? [] : ["native duplication baseline membership is unavailable"]),
      ];
      const failures = [...diagnostics, ...(unqualifiedNewFingerprints.length > 0
        ? [`new selected clone fingerprints detected (${unqualifiedNewFingerprints.length})`] : [])];
      return { ...entry,
      occurrences,
      // Keep only per-fingerprint policy evidence. Aggregate metrics and the
      // complete fingerprint corpus are not part of this selected projection.
      comparison: entry.comparison ? { status: entry.comparison.status,
        failures: Array.isArray(entry.comparison.failures) ? [...entry.comparison.failures] : [] } : null,
      qualifiedNewFingerprints,
      applicationComparison: { status: failures.length > 0 ? "FAIL" : "PASS", failures, diagnostics,
        measurementStatus: measurementValid ? "PASS" : "FAIL", measurementValid,
        newFingerprints: selectedNewFingerprints, qualifiedNewFingerprints,
        transverse: entry.comparison ?? null },
      metrics: null, duplicates: null, fingerprints: null,
    }; }),
  };
}
