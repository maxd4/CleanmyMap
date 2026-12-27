import { qualifyQualityFinding, summarizeQualityFindings } from "./quality-finding-qualification.mjs";

function increment(counts, key) {
  const label = typeof key === "string" && key ? key : "UNKNOWN";
  counts[label] = (counts[label] ?? 0) + 1;
}

export const QUALITY_FINDING_CSV_COLUMNS_V2 = ["id", "file", "line", "rule", "cause", "severity", "classification",
  "baselineStatus", "policyImpact", "disposition", "ratchetViolation", "justificationRef", "measuredValue", "threshold",
  "sources", "locations", "folder", "symbol", "message", "informationStatus", "historicalReference", "finding", "provenance"];
export const QUALITY_FINDING_CSV_COLUMNS = [...QUALITY_FINDING_CSV_COLUMNS_V2, "defectId", "identityBasis", "legacyIds"];

export function qualityCsvValue(value) {
  let text = value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return text;
}

function csvCell(value) {
  const text = qualityCsvValue(value);
  return '"' + text.replaceAll('"', '""') + '"';
}

function producerMetadata(producers) {
  return producers.map(({ id, measurementStatus, policyStatus, durationMs }) => ({ id, measurementStatus, policyStatus, durationMs }));
}

export function qualityExportProjection(report, metadata = {}) {
  const findings = Array.isArray(report?.findings) ? report.findings.map((finding) =>
    ({ ...qualifyQualityFinding({}, null), ...finding })) : [];
  const counts = { producer: Object.create(null), domain: Object.create(null), rule: Object.create(null),
    severity: Object.create(null), classification: Object.create(null) };
  const files = Object.create(null);
  for (const finding of findings) {
    for (const producer of finding.sources ?? []) increment(counts.producer, producer);
    const file = finding.file;
    const segments = typeof file === "string" ? file.split("/") : [];
    const sourceIndex = segments.indexOf("src");
    const domainDepth = sourceIndex >= 0 ? Math.min(sourceIndex + 2, segments.length - 1) : Math.min(3, segments.length - 1);
    const domain = segments.length ? segments.slice(0, domainDepth).join("/") : null;
    increment(counts.domain, domain);
    increment(counts.rule, finding.rule ?? finding.cause);
    increment(counts.severity, finding.severity);
    increment(counts.classification, finding.classification);
    if (typeof file === "string") increment(files, file);
  }
  const contract = report?.contract ?? metadata ?? {};
  const findingsAvailable = Array.isArray(report?.findings);
  const summary = { schemaVersion: 4, findingsAvailable, findingCount: findingsAvailable ? findings.length : null, counts,
    identitySummary: report?.identitySummary ?? null,
    debt: findingsAvailable ? { ...summarizeQualityFindings(findings), completeness: report?.completeness ?? "UNVERIFIED",
      basis: "OBSERVED_CONSOLIDATED_FINDINGS" } : null,
    debtProgress: report?.debtProgress ?? { status: "NOT_MEASURED", reason: "COMPATIBLE_PREVIOUS_DEBT_SNAPSHOT_REQUIRED", nativeResolved: [] },
    exceptionReviews: report?.exceptionReviews ?? [],
    executionStatus: report?.executionStatus ?? contract.executionStatus ?? "UNVERIFIED",
    policyStatus: report?.policyStatus ?? contract.policyStatus ?? "NOT_MEASURED",
    completeness: report?.completeness ?? contract.completeness ?? "UNVERIFIED",
    durationMs: contract.durationMs ?? null, requestedScope: contract.requestedScope ?? null,
    analyzedScope: contract.analyzedScope ?? null, selection: report?.selection?.targeted ? report.selection : null,
    limits: contract.limits ?? [], exclusions: contract.exclusions ?? [],
    producers: producerMetadata(report?.producers ?? []),
    specializedControls: report?.specializedControls ?? contract.specializedControls ?? [],
    priorityFiles: Object.entries(files).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 20) };
  const columns = QUALITY_FINDING_CSV_COLUMNS;
  const csv = [columns.join(","), ...findings.map((finding) => columns.map((key) => csvCell(finding[key])).join(","))].join("\n") + "\n";
  const table = (values) => Object.entries(values).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([key, count]) => `- ${key.replaceAll("\n", " ")} — ${count}`).join("\n") || "- Aucun élément disponible";
  const markdown = `# Synthèse de l’audit qualité

- Exécution : ${summary.executionStatus}
- Politique : ${summary.policyStatus}
- Complétude : ${summary.completeness}
- Durée (ms) : ${summary.durationMs ?? "UNKNOWN"}
- Findings disponibles : ${summary.findingCount ?? "indisponibles"}

## Dette et non-régression

- Non-régression : ${summary.policyStatus}
- Dette observée : ${summary.debt ? JSON.stringify(summary.debt) : "indisponible"}
- Progression : ${summary.debtProgress.status} (${summary.debtProgress.reason ?? "comparaison disponible"})
- Réexamens des exceptions : ${summary.exceptionReviews.length}

Les findings historiques et non qualifiés restent actifs. Les exceptions et
signaux informatifs restent traçables. Un résultat PASS ne garantit pas une
dette active nulle. Les compteurs portent sur les findings consolidés observés.

## Par producteur
${table(counts.producer)}

## Par domaine
${table(counts.domain)}

## Par règle
${table(counts.rule)}

## Par sévérité
${table(counts.severity)}

## Classification
${table(counts.classification)}

## Fichiers prioritaires par nombre de findings
${summary.priorityFiles.map(([file, count]) => `- ${file.replaceAll("\n", " ")} — ${count}`).join("\n") || "- Aucun fichier disponible"}

## Producteurs et mesures
${summary.producers.map((producer) => `- ${producer.id} — ${producer.measurementStatus} ; politique ${producer.policyStatus} ; ${producer.durationMs ?? "UNKNOWN"} ms`).join("\n") || "- Rapport indisponible"}

## Contrôles spécialisés référencés
${summary.specializedControls.map((control) => `- ${control.tool} — ${control.qualityFullStatus} ; ${control.command} ; rapport : ${control.report}`).join("\n") || "- Aucun contrôle spécialisé référencé"}

## Limites et exclusions
${JSON.stringify({ limits: summary.limits, exclusions: summary.exclusions }, null, 2)}

Les catégories inconnues restent UNKNOWN. Un total par producteur peut compter
une occurrence liée à plusieurs sources. Les fichiers prioritaires sont classés
par nombre de findings, sans estimation de criticité.
`;
  return { summary, findings, csv, markdown };
}
