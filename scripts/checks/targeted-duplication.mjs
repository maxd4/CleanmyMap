import { DUPLICATION_SCOPES, isPathAdmissibleForDuplicationScope } from "./duplication-policy.mjs";

// JSCPD must retain every peer in each relevant native corpus to find clones
// across workspace boundaries. Only unrelated native corpora can be skipped.
export function duplicationScopesForFiles(files) {
  return Object.keys(DUPLICATION_SCOPES).filter((scope) =>
    files.some((file) => isPathAdmissibleForDuplicationScope(file, scope)));
}

export function projectDuplicationOccurrences(report, files) {
  const selected = new Set(files);
  return { ...report, measurementStatus: "PARTIAL", evidenceScope: "SELECTED_FILES",
    globalAttestation: false, requestedFiles: [...selected].sort(),
    results: (report.results ?? []).map((entry) => ({ ...entry,
      occurrences: (entry.occurrences ?? []).filter(({ occurrenceA, occurrenceB }) =>
        selected.has(occurrenceA?.path) || selected.has(occurrenceB?.path)),
      // Keep only per-fingerprint policy evidence. Aggregate metrics and the
      // complete fingerprint corpus are not part of this selected projection.
      comparison: entry.comparison ? { status: entry.comparison.status,
        failures: Array.isArray(entry.comparison.failures) ? [...entry.comparison.failures] : [] } : null,
      qualifiedNewFingerprints: Array.isArray(entry.qualifiedNewFingerprints) ? [...entry.qualifiedNewFingerprints] : [],
      metrics: null, duplicates: null, fingerprints: null,
    })),
  };
}
