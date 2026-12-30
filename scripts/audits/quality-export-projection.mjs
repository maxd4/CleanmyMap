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

export function qualitySummaryFindingLines(result) {
  const findings = Array.isArray(result?.findings) ? result.findings
    : Array.isArray(result?.qualityFindings) ? result.qualityFindings : null;
  const findingsAvailable = findings !== null;
  const byFile = new Map();
  for (const finding of findings ?? []) {
    const file = finding.file ?? finding.path ?? finding.folder;
    if (typeof file === "string" && file) byFile.set(file, (byFile.get(file) ?? 0) + 1);
  }
  const files = [...byFile].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const lines = [`- Distinct finding files: ${findingsAvailable ? files.length : "NOT_MEASURED"}`,
    `- Top finding files: ${findingsAvailable ? files.slice(0, 10).map(([file, count]) => `${file} (${count})`).join("; ") || "aucun" : "NOT_MEASURED"}`];
  if (findingsAvailable && findings.length <= 20) {
    const inline = findings.map((finding) => `${finding.file ?? finding.path ?? finding.folder ?? "UNKNOWN"} — ${finding.rule ?? finding.cause ?? finding.id ?? "finding"}`).join("; ");
    lines.push(`- Inline findings (${findings.length}): ${inline}`);
  }
  return lines;
}

const MAX_ACTIONABLE_BYTES = 250 * 1024;
const MAX_ACTIONABLE_FINDINGS = 500;
const MAX_TRIAGE_BYTES = 15 * 1024;

function actionable(finding) {
  return finding.classification === "POLICY_VIOLATION" || finding.policyImpact === "BLOCKING"
    || finding.baselineStatus === "NEW" || finding.ratchetViolation === true
    || ["ratchetViolations", "reviewRatchetViolations"].includes(finding.rule);
}

function findingFile(finding) {
  if (typeof finding.file === "string" && finding.file) return finding.file;
  if (typeof finding.folder === "string" && finding.folder) return finding.folder;
  return "UNKNOWN";
}

function compactActionableFindings(findings, findingsAvailable) {
  const grouped = new Map();
  const seen = new Set();
  for (const finding of findings) {
    if (!actionable(finding)) continue;
    const file = findingFile(finding);
    const identity = `${file}\0${finding.id ?? `${finding.rule ?? finding.cause ?? "UNKNOWN"}\0${finding.line ?? ""}\0${finding.message ?? ""}`}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    if (!grouped.has(file)) grouped.set(file, []);
    grouped.get(file).push({ id: finding.id ?? null, rule: finding.rule ?? finding.cause ?? null,
      severity: finding.severity ?? null, classification: finding.classification ?? null,
      policyImpact: finding.policyImpact ?? null, baselineStatus: finding.baselineStatus ?? null,
      ratchetViolation: finding.ratchetViolation ?? null, line: finding.line ?? null,
      message: typeof finding.message === "string" ? finding.message.slice(0, 320) : null });
  }
  const ordered = [...grouped].sort(([a], [b]) => a.localeCompare(b));
  const candidates = ordered.flatMap(([file, entries]) => entries.map((finding) => ({ file, ...finding })));
  const selected = [];
  let bytes = 0;
  for (const finding of candidates.slice(0, MAX_ACTIONABLE_FINDINGS)) {
    const serialized = Buffer.byteLength(JSON.stringify(finding));
    if (bytes + serialized > MAX_ACTIONABLE_BYTES - 1024) break;
    selected.push(finding);
    bytes += serialized;
  }
  const selectedByFile = new Map();
  for (const finding of selected) {
    if (!selectedByFile.has(finding.file)) selectedByFile.set(finding.file, []);
    const { file, ...detail } = finding;
    selectedByFile.get(file).push(detail);
  }
  const document = { schemaVersion: 1, findingsAvailable, totalActionableFindings: findingsAvailable ? candidates.length : null,
    includedFindings: selected.length, omittedFindings: candidates.length - selected.length,
    files: [...selectedByFile].map(([file, entries]) => ({ file, count: entries.length, findings: entries })) };
  // The explicit omission counters remain present even when many large rows are dropped.
  while (Buffer.byteLength(JSON.stringify(document, null, 2)) > MAX_ACTIONABLE_BYTES && document.files.length) {
    const last = document.files.at(-1);
    document.includedFindings -= last.findings.length;
    document.omittedFindings += last.findings.length;
    document.files.pop();
  }
  return document;
}

function findingArea(file) {
  if (file === "apps/mobile" || file.startsWith("apps/mobile/")) return "apps/mobile";
  for (const area of ["apps/web/src/app", "apps/web/src/components", "apps/web/src/lib", "scripts"]) {
    if (file === area || file.startsWith(`${area}/`)) return area;
  }
  return "autre";
}

function uniqueFindingValues(findings, key) {
  const values = new Set();
  for (const finding of findings) {
    const value = finding[key];
    if (Array.isArray(value)) {
      for (const entry of value) if (typeof entry === "string" && entry) values.add(entry);
    } else if (typeof value === "string" && value) values.add(value);
  }
  return [...values].sort((a, b) => a.localeCompare(b));
}

function truncateUtf8(value, maxBytes, suffix) {
  const suffixBytes = Buffer.byteLength(suffix);
  let output = "";
  let bytes = 0;
  for (const character of value) {
    const characterBytes = Buffer.byteLength(character);
    if (bytes + characterBytes > maxBytes - suffixBytes) break;
    output += character;
    bytes += characterBytes;
  }
  return output + suffix;
}

function buildTriageMarkdown(summary, actionableFindings, findings) {
  const detailsByFile = new Map();
  const areaCounts = new Map(["apps/mobile", "apps/web/src/app", "apps/web/src/components", "apps/web/src/lib", "scripts", "autre"]
    .map((area) => [area, 0]));
  for (const finding of findings) {
    const file = findingFile(finding);
    areaCounts.set(findingArea(file), areaCounts.get(findingArea(file)) + 1);
    if (!detailsByFile.has(file)) detailsByFile.set(file, []);
    detailsByFile.get(file).push(finding);
  }
  const top = summary.priorityFiles.slice(0, 10).map(([file, counts]) => {
    const entries = detailsByFile.get(file) ?? [];
    const producers = uniqueFindingValues(entries, "sources");
    const rules = uniqueFindingValues(entries, "rule").concat(uniqueFindingValues(entries, "cause"))
      .filter((value, index, values) => values.indexOf(value) === index).sort((a, b) => a.localeCompare(b));
    return `- ${file} — ${counts.blocking} bloquant(s), ${counts.informational} informatif(s), ${counts.total} total`
      + ` — producteurs: ${producers.join(", ") || "inconnus"} — règles: ${rules.join(", ") || "inconnues"}`;
  });
  const lines = ["# Triage des findings qualité", "", `- Findings consolidés : ${summary.findingCount ?? "NOT_MEASURED"}`,
    `- Findings actionnables : ${actionableFindings.findingsAvailable ? actionableFindings.totalActionableFindings : "NOT_MEASURED"}`,
    `- Fichiers actionnables inclus : ${actionableFindings.files.length}`,
    `- Findings omis du JSON compact : ${actionableFindings.omittedFindings}`,
    `- Mesure de progression de dette : ${summary.debtProgress.status ?? "NOT_MEASURED"}`,
    "", "## Répartition par grand lot", "", ...[...areaCounts].map(([area, count]) => `- ${area} — ${count}`),
    "", "## Fichiers prioritaires", "", ...(top.length ? top : ["- Aucun finding disponible"]),
    "", "Les exports findings.json et findings.csv conservent tous les findings, y compris historiques et informatifs.", ""];
  let markdown = lines.join("\n");
  if (Buffer.byteLength(markdown) > MAX_TRIAGE_BYTES) markdown = truncateUtf8(markdown, MAX_TRIAGE_BYTES, "\n\n[Résumé tronqué]\n");
  return markdown;
}

export function qualityExportProjection(report, metadata = {}) {
  const findings = Array.isArray(report?.findings) ? report.findings.map((finding) =>
    ({ ...qualifyQualityFinding({}, null), ...finding })) : [];
  const counts = { producer: Object.create(null), domain: Object.create(null), rule: Object.create(null),
    severity: Object.create(null), classification: Object.create(null) };
  const files = Object.create(null);
  const blockingFiles = Object.create(null);
  const informationalFiles = Object.create(null);
  for (const finding of findings) {
    for (const producer of finding.sources ?? []) increment(counts.producer, producer);
    const file = finding.file;
    const location = typeof file === "string" && file ? file : finding.folder;
    const segments = typeof location === "string" && location ? location.split("/") : [];
    const sourceIndex = segments.indexOf("src");
    const isFolder = !(typeof file === "string" && file) && typeof finding.folder === "string";
    const domainDepth = sourceIndex >= 0 ? Math.min(sourceIndex + 2, segments.length)
      : isFolder ? segments.length : Math.max(1, segments.length - 1);
    const domain = segments.length ? segments.slice(0, domainDepth).join("/") : null;
    increment(counts.domain, domain);
    increment(counts.rule, finding.rule ?? finding.cause);
    increment(counts.severity, finding.severity);
    increment(counts.classification, finding.classification);
    const fileKey = findingFile(finding);
    increment(files, fileKey);
    if (finding.policyImpact === "BLOCKING" || finding.classification === "POLICY_VIOLATION" || finding.ratchetViolation === true) increment(blockingFiles, fileKey);
    else increment(informationalFiles, fileKey);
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
    priorityFiles: Object.entries(files).map(([file, total]) => [file, { total,
      blocking: blockingFiles[file] ?? 0, informational: informationalFiles[file] ?? 0 }])
      .sort((a, b) => b[1].blocking - a[1].blocking || b[1].total - a[1].total || a[0].localeCompare(b[0])).slice(0, 20) };
  const actionableFindings = compactActionableFindings(findings, findingsAvailable);
  const triageMarkdown = buildTriageMarkdown(summary, actionableFindings, findings);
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
- Mesure de progression de dette : ${summary.debtProgress.status ?? "NOT_MEASURED"}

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

## Fichiers prioritaires (bloquants avant informatifs)
${summary.priorityFiles.map(([file, counts]) => `- ${file.replaceAll("\n", " ")} — ${counts.blocking} bloquant(s), ${counts.informational} informatif(s), ${counts.total} total`).join("\n") || "- Aucun fichier disponible"}

## Producteurs et mesures
${summary.producers.map((producer) => `- ${producer.id} — ${producer.measurementStatus} ; politique ${producer.policyStatus} ; ${producer.durationMs ?? "UNKNOWN"} ms`).join("\n") || "- Rapport indisponible"}

## Contrôles spécialisés référencés
${summary.specializedControls.map((control) => `- ${control.tool} — ${control.qualityFullStatus} ; ${control.command} ; rapport : ${control.report}`).join("\n") || "- Aucun contrôle spécialisé référencé"}

## Limites et exclusions
${JSON.stringify({ limits: summary.limits, exclusions: summary.exclusions }, null, 2)}

Les catégories inconnues restent UNKNOWN. Un total par producteur peut compter
une occurrence liée à plusieurs sources. La priorité distingue les findings
bloquants des signaux informatifs.
`;
  return { summary, findings, csv, markdown, actionableFindings, triageMarkdown };
}
