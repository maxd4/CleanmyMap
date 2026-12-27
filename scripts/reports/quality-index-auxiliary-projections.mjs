import { QUALITY_ARCHITECTURE_DOMAIN_PREFIX, QUALITY_INDEX_AUDITS, compareLexical, normalizePath, stableId, state } from "./quality-index-primitives.mjs";
import { addDomain, addFinding, ensureFile, normalizeOccurrence, summarizeEvaluation } from "./quality-index-projection-shared.mjs";

export function deadCodeKey(finding) {
  return JSON.stringify({
    type: finding?.type,
    file: normalizePath(finding?.file),
    name: finding?.name ?? null,
    namespace: finding?.namespace ?? null,
    kind: finding?.kind ?? null,
    specifier: finding?.specifier ?? null,
    symbols: finding?.symbols ?? null,
  });
}

export function deadCodeStatusForBucket(bucket) {
  if (bucket === "resolved") return "RESOLVED";
  if (bucket === "keepJustified") return "JUSTIFIED";
  if (bucket === "staleJustification") return "STALE_JUSTIFICATION";
  return "ACTIVE";
}

export function addDeadCode(report, files, domains) {
  if (!report || report.error) return { state: "NOT_MEASURED", status: "FAIL", error: report?.error ?? { code: "DEAD_CODE_REPORT_ABSENT", message: "Rapport dead-code absent." }, currentCount: null, findingCounts: {}, justifications: [] };
  const baselineByKey = new Map((report.baseline?.findings ?? []).map((finding) => [deadCodeKey(finding), finding]));
  const justificationsById = new Map((report.justifications?.justifications ?? []).map((entry) => [entry.id, entry]));
  for (const finding of report.currentFindings ?? []) {
    const file = ensureFile(files, finding.file);
    const baseline = baselineByKey.get(deadCodeKey(finding));
    const justification = baseline ? justificationsById.get(baseline.id) : null;
    const status = justification ? "JUSTIFIED" : "ACTIVE";
    const findingId = addFinding(
      file,
      "deadCode",
      { type: "current", ...finding, baselineId: baseline?.id ?? null, justification: justification ?? null, status },
      "dead-code",
      stableId("dead-code:current", finding),
    );
    if (justification) file.deadCode.exceptions.push({ ...justification });
    addDomain(domains, "dead-code", "exports, fichiers et symboles non consommés", file, findingId);
  }
  for (const [key, entries] of Object.entries({
    new: report.comparison?.newFindings,
    historicalActionable: report.comparison?.historicalActionableFindings,
    keepJustified: report.comparison?.keepJustifiedFindings,
    resolved: report.comparison?.resolvedFindings,
    staleJustification: report.comparison?.staleKeepJustifications,
  })) {
    for (const finding of entries ?? []) {
      const file = ensureFile(files, finding.file);
      const findingId = addFinding(
        file,
        "deadCode",
        { type: key, ...finding, comparisonBucket: key, status: finding.status ?? deadCodeStatusForBucket(key) },
        "dead-code",
        stableId(`dead-code:${key}`, finding),
      );
      if (file && (finding.classification === "KEEP_JUSTIFIED" || key === "keepJustified")) file.deadCode.exceptions.push({ ...finding });
      addDomain(domains, "dead-code", "exports, fichiers et symboles non consommés", file, findingId);
    }
  }
  return {
    state: "PRESENT",
    status: report.status,
    currentCount: report.comparison?.currentCount ?? report.currentFindings?.length ?? 0,
    findingCounts: Object.fromEntries(["newFindings", "historicalActionableFindings", "keepJustifiedFindings", "resolvedFindings", "staleKeepJustifications"].map((key) => [key, report.comparison?.[key]?.length ?? 0])),
    justifications: report.justifications?.justifications ?? [],
  };
}

export function addDuplication(report, files, domains, candidateGroups) {
  if (report.error) return { state: "NOT_MEASURED", status: "FAIL", error: report.error, scopes: [], fingerprints: [], classificationCounts: {} };
  const global = [];
  for (const result of report.results ?? []) {
    const scope = result.scopeName;
    const classifications = new Map([
      ...((report.justificationReport?.classifications?.KEEP_INTENTIONAL ?? []).map((value) => [value, "KEEP_INTENTIONAL"])),
      ...((report.justificationReport?.classifications?.NO_ACTION_NOISE ?? []).map((value) => [value, "NO_ACTION_NOISE"])),
    ]);
    for (const occurrence of result.occurrences ?? []) {
      const fingerprint = occurrence.fingerprint;
      const relationId = stableId(`duplication:${scope}`, fingerprint);
      const classification = classifications.get(`${scope}:${fingerprint}`) ?? null;
      const pair = { occurrenceA: normalizeOccurrence(occurrence.occurrenceA), occurrenceB: normalizeOccurrence(occurrence.occurrenceB) };
      const item = { scope, fingerprint, classification, occurrences: [pair], relationId };
      for (const occurrencePath of [pair.occurrenceA.path, pair.occurrenceB.path]) {
        const file = ensureFile(files, occurrencePath);
        const findingId = addFinding(file, "duplication", item, `duplication:${scope}`, relationId);
        addDomain(domains, `duplication:${scope}`, `duplication ${scope}`, file, findingId, relationId);
      }
      const existing = global.find((entry) => entry.relationId === relationId);
      if (existing) existing.occurrences.push(pair);
      else global.push(item);
      const group = candidateGroups.get(relationId) ?? { id: relationId, domain: `duplication:${scope}`, basis: "fingerprint partagé", files: new Set(), relations: [] };
      group.files.add(pair.occurrenceA.path);
      group.files.add(pair.occurrenceB.path);
      group.relations.push(pair);
      candidateGroups.set(relationId, group);
    }
  }
  return {
    state: "PRESENT",
    status: report.status,
    scopes: (report.results ?? []).map((result) => ({ scope: result.scopeName, metrics: result.metrics, uniqueFingerprintCount: result.fingerprints?.length ?? 0, occurrencePairCount: result.occurrences?.length ?? 0 })),
    fingerprints: global,
    classificationCounts: report.justificationReport?.classificationCounts ?? {},
  };
}

export function addCycles(report, files, domains, candidateGroups) {
  if (report.error) return { state: "NOT_MEASURED", status: "FAIL", error: report.error, cycles: [] };
  if (report.status === "SKIPPED_BY_POLICY") {
    return { state: "SKIPPED_BY_POLICY", status: report.status, reason: report.reason ?? "contrôle suspendu par la politique du dépôt", cycles: [] };
  }
  if (report.status === "FAIL" && report.report && (report.report.enumeration !== "complete" || report.report.completeness === "PARTIAL_UNRESOLVED_IMPORTS")) {
    return { state: "NOT_MEASURED", status: "FAIL", reason: report.report.completeness ?? "INCOMPLETE_GRAPH", cycles: [] };
  }
  const cycles = [];
  for (const cycle of report.cycleObjects ?? []) {
    const cycleFiles = [...new Set((cycle.files ?? []).map(normalizePath).filter(Boolean))].sort(compareLexical);
    const cycleId = stableId("cycle", cycleFiles);
    const item = { id: cycleId, files: cycleFiles, cycle };
    cycles.push(item);
    const group = { id: cycleId, domain: "cycles", basis: "participants du même cycle", files: new Set(cycleFiles), relations: [{ files: cycleFiles }] };
    candidateGroups.set(cycleId, group);
    for (const filePath of cycleFiles) {
      const file = ensureFile(files, filePath);
      const findingId = addFinding(file, "cycles", item, "cycles", cycleId);
      addDomain(domains, "cycles", "cycles d'import", file, findingId, cycleId);
    }
  }
  return {
    state: cycles.length > 0 ? "PRESENT" : "NONE",
    status: report.status,
    cycles,
    ...(report.report?.counts ? { classificationCounts: report.report.counts } : {}),
  };
}

export function addDocumentation(report, files, domains) {
  if (!report) {
    return { state: "NOT_MEASURED", status: "NOT_MEASURED", reason: "HISTORICAL_ABSENCE", detail: "run historique sans dimension documentaire", documents: [], ranking: [], contractReviews: [], contractInventory: { sqlMigrations: { status: "NOT_MEASURED" }, excludedCandidateSources: { status: "NOT_MEASURED", items: [] } }, findingCounts: {} };
  }
  if (report.status === "NOT_MEASURED" || report.error) {
    const reason = report.reason ?? (report.error ? "MEASUREMENT_FAILED" : "HISTORICAL_ABSENCE");
    return { state: "NOT_MEASURED", status: "NOT_MEASURED", reason, detail: reason === "MEASUREMENT_FAILED" ? "mesure documentaire échouée" : "run historique sans dimension documentaire", error: report.error ?? null, documents: [], ranking: [], contractReviews: [], contractInventory: { sqlMigrations: { status: "NOT_MEASURED" }, excludedCandidateSources: { status: "NOT_MEASURED", items: [] } }, findingCounts: {} };
  }
  const findingCounts = {
    surveillance: 0,
    reviewRequired: 0,
    architectureReview: 0,
    invalidReferences: 0,
    criticalContracts: report.summary?.criticalContracts ?? report.contractReviews?.length ?? 0,
    documentedContracts: report.summary?.documentedContracts ?? (report.contractReviews ?? []).filter((review) => review.status === "DOCUMENTED").length,
    reviewRequiredContracts: report.summary?.reviewRequiredContracts ?? (report.contractReviews ?? []).filter((review) => review.status === "REVIEW_REQUIRED").length,
    notMeasuredContracts: report.summary?.notMeasuredContracts ?? (report.contractReviews ?? []).filter((review) => review.status === "NOT_MEASURED").length,
  };
  for (const document of report.documents ?? []) {
    const file = ensureFile(files, document.path);
    if (!file) continue;
    file.documentation.measurements = {
      lines: document.lines,
      bytes: document.bytes,
      headingCount: document.headingCount,
      maxHeadingDepth: document.maxHeadingDepth,
      sections: document.sections,
      largestSection: document.largestSection,
      internalLinks: document.internalLinks,
      level: document.level,
    };
    file.documentation.lifecycle = document.lifecycle;
    file.documentation.domain = document.domain;
    const domainId = document.domain;
    const domain = domains.get(domainId) ?? {
      id: domainId,
      responsibility: "maintenabilité des documents Markdown et MDX",
      files: new Set(),
      findingIds: new Set(),
      candidateGroups: new Set(),
      statuses: new Map(),
      levels: new Map(),
      invalidReferences: 0,
    };
    domain.files.add(document.path);
    for (const status of document.lifecycle?.statuses ?? []) domain.statuses.set(status, (domain.statuses.get(status) ?? 0) + 1);
    domain.levels.set(document.level, (domain.levels.get(document.level) ?? 0) + 1);
    domain.invalidReferences += document.internalLinks?.invalid?.length ?? 0;
    domains.set(domainId, domain);
    if (document.level === "SURVEILLANCE") findingCounts.surveillance += 1;
    if (document.level === "REVIEW_REQUIRED") findingCounts.reviewRequired += 1;
    if (document.level === "ARCHITECTURE_REVIEW") findingCounts.architectureReview += 1;
    findingCounts.invalidReferences += document.internalLinks?.invalid?.length ?? 0;
    const signals = document.level === "NONE" && (document.internalLinks?.invalid?.length ?? 0) === 0
      ? []
      : [{
        type: "documentation-maintainability",
        path: document.path,
        level: document.level,
        lines: document.lines,
        bytes: document.bytes,
        largestSection: document.largestSection,
        invalidReferences: document.internalLinks?.invalid ?? [],
        lifecycle: document.lifecycle,
      }];
    for (const finding of signals) {
      const findingId = addFinding(file, "documentation", finding, domainId, stableId("documentation-maintainability", finding));
      addDomain(domains, domainId, "maintenabilité des documents Markdown et MDX", file, findingId);
    }
  }
  for (const review of report.contractReviews ?? []) {
    const file = ensureFile(files, review.path);
    if (!file) continue;
    file.documentation.contractReviews.push(review);
    if (review.status !== "REVIEW_REQUIRED") continue;
    const domainId = "documentation:critical-contracts";
    if (!domains.has(domainId)) {
      domains.set(domainId, {
        id: domainId,
        responsibility: "traçabilité des contrats critiques et owners existants",
        files: new Set(),
        findingIds: new Set(),
        candidateGroups: new Set(),
        statuses: new Map(),
        levels: new Map(),
        invalidReferences: 0,
      });
    }
    const finding = {
      type: "documentation-contract-review",
      path: review.path,
      kind: review.kind,
      symbols: review.symbols,
      responsibility: review.responsibility,
      status: review.status,
      reasons: review.reasons,
      documentsExamined: review.documentsExamined,
      evidence: review.evidence,
    };
    const findingId = addFinding(file, "documentation", finding, domainId, stableId("documentation-contract-review", finding));
    addDomain(domains, domainId, "traçabilité des contrats critiques et owners existants", file, findingId);
  }
  return {
    state: "PRESENT",
    status: report.status,
    attentionRequired: Boolean(report.attentionRequired),
    thresholds: report.thresholds,
    summary: report.summary,
    contractInventory: {
      sqlMigrations: {
        status: report.contractInventory?.sqlMigrations?.status ?? "NOT_MEASURED",
        runtimePresence: report.contractInventory?.sqlMigrations?.runtimePresence ?? "NOT_MEASURED",
        runtimeReason: report.contractInventory?.sqlMigrations?.runtimeReason ?? "HISTORICAL_REPORT_HAS_NO_SQL_MIGRATION_INVENTORY",
        occurrenceCount: report.summary?.sqlMigrationOccurrences ?? null,
        dropCount: report.summary?.sqlMigrationDrops ?? null,
        sourceCandidateCount: report.summary?.sqlSourceCandidates ?? null,
        sourceConflictCount: report.summary?.sqlMigrationSourceConflicts ?? null,
      },
      excludedCandidateSources: report.contractInventory?.excludedCandidateSources ?? { status: "NOT_MEASURED", items: [] },
    },
    findingCounts,
    documents: report.documents ?? [],
    ranking: report.ranking ?? [],
    contractReviews: report.contractReviews ?? [],
  };
}

export function attachArchitectureFile(architectureFile, domainIdsByName, files) {
  const file = ensureFile(files, architectureFile.path);
  file.architecture = {
    path: architectureFile.path,
    domain: architectureFile.domain,
    layer: architectureFile.layer,
    effectiveLayer: architectureFile.effectiveLayer,
    sourceKind: architectureFile.sourceKind,
    clientEntry: architectureFile.clientEntry,
    clientReachable: architectureFile.clientReachable,
    serverBoundary: architectureFile.serverBoundary,
    publicFacade: architectureFile.publicFacade,
    facadeOwner: architectureFile.facadeOwner,
    metrics: architectureFile.metrics,
    findings: {
      boundaryViolations: architectureFile.findings?.boundaryViolations ?? { state: "NONE", detail: "", items: [] },
      unresolvedInternal: architectureFile.findings?.unresolvedInternal ?? { state: "NONE", detail: "", items: [] },
    },
  };
  file.functionalDomains.add(domainIdsByName.get(architectureFile.domain) ?? `${QUALITY_ARCHITECTURE_DOMAIN_PREFIX}${architectureFile.domain}`);
}

export function mergeArchitectureDomain(architectureDomain, domains) {
  const domain = domains.get(architectureDomain.id) ?? {
    id: architectureDomain.id,
    responsibility: architectureDomain.responsibility,
    files: new Set(),
    findingIds: new Set(),
    candidateGroups: new Set(),
    coupling: null,
  };
  for (const file of architectureDomain.files) domain.files.add(file);
  domain.coupling = architectureDomain.metrics;
  domains.set(architectureDomain.id, domain);
}

export function addArchitecture(architecture, files, domains) {
  if (architecture?.state !== "PRESENT") return;
  const domainIdsByName = new Map((architecture.domains ?? []).map((domain) => [domain.domain, domain.id]));
  for (const architectureFile of architecture.files) attachArchitectureFile(architectureFile, domainIdsByName, files);
  for (const architectureDomain of architecture.domains) mergeArchitectureDomain(architectureDomain, domains);
}
