import { formatDocumentationSizeSummary } from "./documentation-size-ratchet.mjs";

function referenceProvenance(document, referencePath = "") {
  const pathValue = `${document.path} ${referencePath}`.toLowerCase();
  if (/(?:^|[\\/._-])(?:vendor|third-party|third_party)(?:[\\/._-]|$)/.test(pathValue)) return "vendor";
  const statuses = document.lifecycle?.statuses ?? [];
  if (statuses.includes("CURRENT") && statuses.length === 1) return "active";
  if (statuses.some((status) => ["HISTORY", "AUDIT", "SNAPSHOT", "ADR", "GENERATED", "PLAN"].includes(status))) return "historical";
  return "unstated";
}

function documentReferenceRows(documents, key) {
  return documents.flatMap((document) => (document.internalLinks?.[key] ?? []).map((reference) => ({
    ...reference,
    documentPath: document.path,
    provenance: referenceProvenance(document, reference.resolvedPath ?? reference.target ?? ""),
  })));
}

export function formatDocumentationAuditSummary(report, { maxDetails = 6 } = {}) {
  const lines = [
    "Documentation audit — synthèse humaine",
    `SHA: ${report?.auditedHead ?? "NOT_MEASURED"} | scope: documentation | runId: ${report?.runId ?? "NOT_MEASURED"}`,
    `Statut: ${report?.status ?? "NOT_MEASURED"} | attention requise: ${report?.attentionRequired ?? "NOT_MEASURED"} | écriture: aucune`,
  ];
  if (!report || report.status === "NOT_MEASURED") {
    lines.push(`Raison: ${report?.reason ?? "NOT_MEASURED"}`);
    return lines.join("\n");
  }

  const summary = report.summary ?? {};
  lines.push(
    `Documents: ${summary.trackedDocuments ?? "NOT_MEASURED"} | contrats critiques: ${summary.criticalContracts ?? "NOT_MEASURED"} (DOCUMENTED ${summary.documentedContracts ?? "NOT_MEASURED"}, REVIEW_REQUIRED ${summary.reviewRequiredContracts ?? "NOT_MEASURED"}, NOT_MEASURED ${summary.notMeasuredContracts ?? "NOT_MEASURED"})`,
  );
  const contractInventory = report.contractInventory ?? {};
  const sqlMigrations = contractInventory.sqlMigrations ?? {};
  const candidateSources = contractInventory.excludedCandidateSources?.items ?? [];
  lines.push(`Historique SQL versionné: ${summary.sqlMigrationOccurrences ?? "NOT_MEASURED"} définitions, ${summary.sqlMigrationDrops ?? "NOT_MEASURED"} suppressions; ${summary.sqlSourceCandidates ?? "NOT_MEASURED"} dernières signatures source. Présence PostgreSQL: ${sqlMigrations.runtimePresence ?? "NOT_MEASURED"}.`);
  lines.push(`Candidats TS/TSX non intégrés exclus du runtime: ${candidateSources.length} (provenance conservée).`);
  for (const candidate of candidateSources.slice(0, Math.min(3, maxDetails))) lines.push(`- ${candidate.path} — ${candidate.provenance}; ${candidate.reason}.`);

  const documents = report.documents ?? [];
  const longDocuments = documents.filter((document) => document.level !== "NONE" && document.classification !== "CANDIDATE")
    .sort((left, right) => right.lines - left.lines || left.path.localeCompare(right.path, "en"));
  const historicalDocuments = documents.filter((document) => (document.lifecycle?.statuses ?? []).some((status) => ["HISTORY", "AUDIT", "SNAPSHOT", "ADR", "GENERATED", "PLAN"].includes(status)));
  const vendorDocuments = documents.filter((document) => /(?:^|[\\/._-])(?:vendor|third-party|third_party)(?:[\\/._-]|$)/i.test(document.path));
  lines.push(`Provenance des documents: historiques/PLAN ${historicalDocuments.length} | vendor ${vendorDocuments.length}`);
  lines.push(`Documents longs: ${longDocuments.length} (surveillance ${summary.surveillance ?? "NOT_MEASURED"}, REVIEW_REQUIRED ${summary.reviewRequired ?? "NOT_MEASURED"}, ARCHITECTURE_REVIEW ${summary.architectureReview ?? "NOT_MEASURED"})`);
  for (const document of longDocuments.slice(0, maxDetails)) {
    const section = document.largestSection ? `${document.largestSection.title} (L${document.largestSection.startLine}-${document.largestSection.endLine})` : "NOT_MEASURED";
    lines.push(`- ${document.path} (${document.lines} lignes, ${document.level}) — preuve: section la plus longue ${section}; raison: volume documentaire; décision attendue: confirmer la lisibilité ou une découpe éditoriale.`);
  }
  if (longDocuments.length > maxDetails) lines.push(`- … ${longDocuments.length - maxDetails} autres documents dans le JSON.`);
  lines.push(...formatDocumentationSizeSummary(report));

  const invalid = documentReferenceRows(documents, "invalid");
  const invalidCounts = Object.fromEntries(["active", "historical", "vendor", "candidate", "unstated"].map((source) => [source, invalid.filter((reference) => reference.provenance === source).length]));
  const unverified = documentReferenceRows(documents, "unverified");
  const unverifiedCounts = Object.fromEntries(["active", "historical", "vendor", "candidate", "unstated"].map((source) => [source, unverified.filter((reference) => reference.provenance === source).length]));
  const allReferences = documents.flatMap((document) => document.internalLinks?.items ?? []);
  const targetKindCounts = Object.fromEntries(["FILE_MISSING", "DIRECTORY", "APPLICATION_ROUTE", "UNVERIFIABLE_REFERENCE"].map((kind) => [kind, allReferences.filter((reference) => reference.targetKind === kind).length]));
  lines.push(`Liens actifs invalides: ${invalidCounts.active} | historiques: ${invalidCounts.historical} | vendor: ${invalidCounts.vendor} | candidats: ${invalidCounts.candidate} | provenance non établie: ${invalidCounts.unstated} | non vérifiables: ${unverified.length} (vendor ${unverifiedCounts.vendor}, candidats ${unverifiedCounts.candidate}, historiques ${unverifiedCounts.historical}, provenance inconnue ${unverifiedCounts.unstated})`);
  lines.push(`Nature des références: fichiers absents ${targetKindCounts.FILE_MISSING} | liens vers dossiers ${targetKindCounts.DIRECTORY} | routes applicatives reconnues ${targetKindCounts.APPLICATION_ROUTE} | cibles non vérifiables ${targetKindCounts.UNVERIFIABLE_REFERENCE}.`);
  for (const reference of invalid.filter((entry) => entry.provenance === "active").slice(0, maxDetails)) lines.push(`- ${reference.documentPath}:L${reference.line} → ${reference.resolvedPath ?? reference.target ?? "cible inconnue"} (${reference.reason}) — corriger ou confirmer la destination CURRENT.`);
  if (invalidCounts.active > maxDetails) lines.push(`- … ${invalidCounts.active - maxDetails} autres liens actifs invalides dans le JSON.`);
  for (const reference of unverified.slice(0, Math.min(3, maxDetails))) lines.push(`- Référence non vérifiable: ${reference.documentPath}:L${reference.line} → ${reference.target ?? "cible inconnue"} (${reference.reason}) — vérifier manuellement la syntaxe/provenance.`);
  if (unverified.length > Math.min(3, maxDetails)) lines.push(`- … ${unverified.length - Math.min(3, maxDetails)} autres références non vérifiables dans le JSON.`);

  const contracts = report.contractReviews ?? [];
  const reviewRequired = contracts.filter((review) => review.status === "REVIEW_REQUIRED");
  const reviewPriority = (review) => ["AUTHORIZATION", "PRIVILEGED_RPC", "RPC_PUBLIC", "RPC_AUTHENTICATED", "RPC_PRIVILEGE_UNESTABLISHED"].includes(review.kind) ? 0 : review.kind === "SCIENTIFIC_CALCULATION" ? 1 : 2;
  const prioritizedReviews = [...reviewRequired].sort((left, right) => reviewPriority(left) - reviewPriority(right)
    || left.path.localeCompare(right.path, "en") || String(left.symbol ?? "").localeCompare(String(right.symbol ?? ""), "en"));
  const notMeasuredContracts = contracts.filter((review) => review.status === "NOT_MEASURED");
  const sqlSourceContracts = contracts.filter((review) => review.sourceLifecycle?.kind === "SQL_MIGRATION_CANDIDATE");
  const noCodeTestReferences = contracts.filter((review) => review.evidence?.tests?.code?.status === "NO_CODE_TEST_REFERENCE_FOUND").length;
  const noTestDocumentation = contracts.filter((review) => review.evidence?.tests?.documentation?.status === "NO_TEST_DOCUMENTATION_EVIDENCE").length;
  const contractAttribution = (review) => review.documentsExamined?.flatMap((document) => (document.attributions ?? []).map((entry) => `${document.path}:L${entry.line}`))[0];
  lines.push(`Contrats: ${summary.documentedContracts ?? "NOT_MEASURED"} DOCUMENTED | ${reviewRequired.length} REVIEW_REQUIRED | ${notMeasuredContracts.length} NOT_MEASURED.`);
  lines.push(`Preuves de tests distinctes: ${noCodeTestReferences} contrats sans référence vers un fichier de test dans le code; ${noTestDocumentation} sans preuve de test attribuée dans la documentation. Une référence de code ne prouve pas l'exécution.`);
  lines.push(`Décision attendue: traiter les ${reviewRequired.length} REVIEW_REQUIRED avec attribution et preuve CURRENT.`);
  if (notMeasuredContracts.length > 0) lines.push(`Les ${notMeasuredContracts.length} NOT_MEASURED restent sans conclusion tant qu'une attribution/preuve vérifiable manque.`);
  for (const review of prioritizedReviews.slice(0, maxDetails)) {
    const label = `${review.path}${review.symbol ? `#${review.symbol}` : ""}`;
    lines.push(`- ${label} — raison: ${(review.reasons ?? []).slice(0, 2).join(" / ") || "preuve insuffisante"}; référence: ${contractAttribution(review) ?? "aucune attribution précise"}.`);
  }
  if (prioritizedReviews.length > maxDetails) lines.push(`- … ${prioritizedReviews.length - maxDetails} autres contrats REVIEW_REQUIRED dans le JSON.`);
  for (const review of notMeasuredContracts.slice(0, Math.min(2, maxDetails))) {
    const label = `${review.path}${review.symbol ? `#${review.symbol}` : ""}`;
    lines.push(`- NOT_MEASURED ${label} — ${(review.reasons ?? []).slice(0, 2).join(" / ") || "aucune preuve attribuable"}; référence: ${contractAttribution(review) ?? "aucune attribution précise"}.`);
  }
  for (const review of sqlSourceContracts.slice(0, Math.min(3, maxDetails))) {
    const latest = review.sourceLifecycle.latestDefinition;
    const historyCount = review.sourceLifecycle.history?.length ?? 0;
    lines.push(`Candidat SQL non déclaré actif ${review.evidence.codeSymbol}(${review.sourceLifecycle.signature}) — ${review.databasePresence?.status ?? "NOT_MEASURED"}; dernière définition ${latest.path}:L${latest.line}, ${historyCount} événement(s) de migration versionné(s).`);
  }
  lines.push("Preuves détaillées: documents, liens, attributions et preuves dimensionnelles dans le rapport JSON.");
  return lines.join("\n");
}
