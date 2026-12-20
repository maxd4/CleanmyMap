function increment(counts, key) {
  const label = typeof key === "string" && key ? key : "UNKNOWN";
  counts[label] = (counts[label] ?? 0) + 1;
}

function csvCell(value) {
  let text = value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function qualityExportProjection(report, metadata = {}) {
  const findings = Array.isArray(report?.findings) ? report.findings : [];
  const counts = { producer: Object.create(null), domain: Object.create(null), rule: Object.create(null),
    severity: Object.create(null), classification: Object.create(null) };
  const files = Object.create(null);
  for (const finding of findings) {
    for (const producer of finding.sources ?? []) increment(counts.producer, producer);
    const file = finding.file;
    const domain = typeof file === "string" ? file.split("/").slice(0, 3).join("/") : null;
    increment(counts.domain, domain);
    increment(counts.rule, finding.rule ?? finding.cause);
    increment(counts.severity, finding.severity);
    increment(counts.classification, finding.classification);
    if (typeof file === "string") increment(files, file);
  }
  const contract = report?.contract ?? metadata ?? {};
  const findingsAvailable = Array.isArray(report?.findings);
  const summary = { schemaVersion: 1, findingsAvailable, findingCount: findingsAvailable ? findings.length : null, counts,
    executionStatus: report?.executionStatus ?? contract.executionStatus ?? "UNVERIFIED",
    policyStatus: report?.policyStatus ?? contract.policyStatus ?? "NOT_MEASURED",
    completeness: report?.completeness ?? contract.completeness ?? "UNVERIFIED",
    durationMs: contract.durationMs ?? null, requestedScope: contract.requestedScope ?? null,
    analyzedScope: contract.analyzedScope ?? null, selection: report?.selection?.targeted ? report.selection : null,
    limits: contract.limits ?? [], exclusions: contract.exclusions ?? [],
    producers: report?.producers ?? [],
    priorityFiles: Object.entries(files).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 20) };
  const columns = ["id", "file", "line", "rule", "cause", "severity", "classification", "measuredValue", "threshold", "sources", "locations"];
  const csv = [columns.join(","), ...findings.map((finding) => columns.map((key) => csvCell(finding[key])).join(","))].join("\n") + "\n";
  const table = (values) => Object.entries(values).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([key, count]) => `- ${key.replaceAll("\n", " ")} — ${count}`).join("\n") || "- Aucun élément disponible";
  const markdown = `# Synthèse de l’audit qualité

- Exécution : ${summary.executionStatus}
- Politique : ${summary.policyStatus}
- Complétude : ${summary.completeness}
- Durée (ms) : ${summary.durationMs ?? "UNKNOWN"}
- Findings disponibles : ${summary.findingCount ?? "indisponibles"}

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

## Limites et exclusions
${JSON.stringify({ limits: summary.limits, exclusions: summary.exclusions }, null, 2)}

Les catégories inconnues restent UNKNOWN. Un total par producteur peut compter
une occurrence liée à plusieurs sources. Les fichiers prioritaires sont classés
par nombre de findings, sans estimation de criticité.
`;
  return { summary, findings, csv, markdown };
}
