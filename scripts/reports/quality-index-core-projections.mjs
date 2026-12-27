import { evaluatePolicy } from "../checks/check-top-heavy-files.mjs";
import { FILE_KIND_POLICY, isAboveHard, isAboveReview } from "../checks/top-heavy-policy.mjs";
import { normalizePath, stableId, state } from "./quality-index-primitives.mjs";
import { addDomain, addFinding, ensureFile, normalizeOccurrence, summarizeEvaluation } from "./quality-index-projection-shared.mjs";

export function deriveTopHeavyEvaluation(report) {
  if (!Array.isArray(report?.rows) || !report.baseline?.allowed || !report.baseline?.review) {
    return { state: "NOT_MEASURED", detail: "baseline top-heavy absente du rapport historique" };
  }
  const baseline = {
    allowed: new Map(report.baseline.allowed.map((entry) => [entry.path, entry])),
    review: new Map(report.baseline.review.map((entry) => [entry.path, entry])),
  };
  const evaluation = evaluatePolicy({ rows: report.rows, baseline });
  return {
    state: "PRESENT",
    status: evaluation.blockingFindings.length ? "FAIL" : "PASS",
    blockingFindings: [...evaluation.blockingFindings],
    counts: {
      reviewRatchetViolations: evaluation.reviewRatchetViolations.length,
      ratchetViolations: evaluation.ratchetViolations.length,
      newReviewOffenders: evaluation.newReviewOffenders.length,
      improvedReviewRegressions: evaluation.improvedReviewRegressions.length,
    },
    findings: {
      reviewRatchetViolations: evaluation.reviewRatchetViolations,
      ratchetViolations: evaluation.ratchetViolations,
      newReviewOffenders: evaluation.newReviewOffenders,
      improvedReviewRegressions: evaluation.improvedReviewRegressions,
    },
  };
}

export function topHeavyFinding(item, type, provenance, report) {
  const filePath = item.file ?? item.path;
  const row = report.rows?.find((candidate) => candidate.file === filePath) ?? null;
  const policy = row ? FILE_KIND_POLICY[row.kind] ?? FILE_KIND_POLICY.runtime : null;
  const ratified = [...(report.baseline?.allowed ?? []), ...(report.baseline?.review ?? [])].find((entry) => entry.path === filePath) ?? null;
  return {
    type,
    provenance,
    file: filePath,
    kind: row?.kind ?? item.kind ?? null,
    lines: row?.lines ?? item.lines ?? null,
    bytes: row?.bytes ?? item.bytes ?? null,
    limits: {
      policy: policy ? { review: policy.review ?? null, hard: policy.hard ?? null } : null,
      ratified: ratified ? { maxLines: ratified.maxLines ?? null, maxBytes: ratified.maxBytes ?? null, status: ratified.status ?? null, reviewedRef: ratified.reviewedRef ?? null } : null,
    },
    ...item,
  };
}

export function addTopHeavy(report, files, auditCategories) {
  if (report.error) {
    return {
      state: "NOT_MEASURED",
      status: "FAIL",
      error: report.error,
      initialVerdict: { status: "FAIL", evaluation: { state: "NOT_MEASURED", detail: "rapport top-heavy en erreur", counts: {} } },
      derivedReevaluation: { state: "NOT_MEASURED", detail: "rapport top-heavy en erreur" },
      measuredFiles: 0,
    };
  }
  const evaluation = report.evaluation;
  const findingKeys = [
    "hardOffenders", "newHardOffenders", "ratchetViolations", "reviewWarnings",
    "newReviewOffenders", "reviewRatchetViolations", "improvedReviewRegressions",
    "reviewImprovements", "acquiredReviewImprovements", "staleBaselineEntries", "staleReviewBaselineEntries",
  ];
  const rows = new Map();
  for (const row of report.rows) {
    const file = ensureFile(files, row.file);
    rows.set(row.file, file);
    const policy = FILE_KIND_POLICY[row.kind] ?? FILE_KIND_POLICY.runtime;
    file.topHeavy.measurements = {
      lines: row.lines,
      bytes: row.bytes,
      kind: row.kind,
      generated: Boolean(row.generated),
      limits: policy.review ? { review: policy.review, hard: policy.hard } : { review: null, hard: null },
      aboveReview: isAboveReview(row),
      aboveHard: isAboveHard(row),
    };
  }
  for (const entry of [...(report.baseline?.allowed ?? []), ...(report.baseline?.review ?? [])]) {
    const file = ensureFile(files, entry.path);
    if (file) file.topHeavy.exceptions.push({ ...entry });
  }
  for (const key of findingKeys) {
    for (const item of evaluation?.[key] ?? []) {
      const file = ensureFile(files, item.file ?? item.path);
      const findingId = addFinding(file, "topHeavy", topHeavyFinding(item, key, "INITIAL", report), "top-heavy");
      addDomain(auditCategories, "top-heavy", "seuils, plafonds et ratchets de taille", file, findingId);
    }
  }
  const derivedReevaluation = deriveTopHeavyEvaluation(report);
  const derivedFindings = derivedReevaluation.findings ?? {};
  for (const [key, items] of Object.entries(derivedFindings)) {
    for (const item of items) {
      const file = ensureFile(files, item.file ?? item.path);
      const findingId = addFinding(file, "topHeavy", topHeavyFinding(item, key, "DERIVED", report), "top-heavy");
      addDomain(auditCategories, "top-heavy", "seuils, plafonds et ratchets de taille", file, findingId);
    }
  }
  return {
    state: "PRESENT",
    initialVerdict: { status: report.status, evaluation: summarizeEvaluation(evaluation) },
    derivedReevaluation,
    findingViews: {
      initial: { count: findingKeys.reduce((sum, key) => sum + (evaluation?.[key]?.length ?? 0), 0) },
      derived: { count: Object.values(derivedFindings).reduce((sum, items) => sum + items.length, 0) },
    },
    measuredFiles: rows.size,
  };
}

export function addComplexity(report, files, domains) {
  if (report.error) return { state: "NOT_MEASURED", status: "FAIL", error: report.error, measuredFunctions: 0, measuredFiles: 0, findingCounts: {} };
  const measured = new Map();
  for (const metric of report.metrics ?? []) {
    const file = ensureFile(files, metric.path);
    const item = file.complexity;
    item.metrics.push({
      metric: metric.metric,
      value: metric.value,
      line: metric.line ?? null,
      endLine: metric.endLine ?? null,
      functionIdentity: metric.functionIdentity ?? null,
      functionStartLine: metric.functionStartLine ?? null,
      functionEndLine: metric.functionEndLine ?? null,
      category: metric.category ?? null,
    });
    measured.set(metric.path, (measured.get(metric.path) ?? 0) + 1);
  }
  for (const key of ["failures", "reviews", "improvements", "stale"]) {
    for (const metric of report.result?.[key] ?? []) {
      const file = ensureFile(files, metric.path);
      const domain = metric.metric === "functionLength" ? "functionLength" : "complexity";
      const findingId = addFinding(file, "complexity", { type: key, ...metric }, domain, stableId(`complexity:${key}`, metric));
      addDomain(domains, domain, metric.metric === "functionLength" ? "longueur des fonctions (top-length)" : "complexité des fonctions", file, findingId);
    }
  }
  return {
    state: "PRESENT",
    status: report.status,
    measuredFunctions: report.metrics?.length ?? 0,
    measuredFiles: measured.size,
    findingCounts: Object.fromEntries(["failures", "reviews", "improvements", "stale"].map((key) => [key, report.result?.[key]?.length ?? 0])),
  };
}

export function buildMetricRelationIndex(metrics) {
  const byFunction = new Map();
  const byPath = new Map();
  for (const metric of metrics) {
    const functionKey = `${metric.path}\u0000${metric.functionIdentity}`;
    const functionMetrics = byFunction.get(functionKey) ?? [];
    functionMetrics.push(metric);
    byFunction.set(functionKey, functionMetrics);
    const pathMetrics = byPath.get(metric.path) ?? [];
    pathMetrics.push(metric);
    byPath.set(metric.path, pathMetrics);
  }
  return { byFunction, byPath };
}

export function metricRelation(item, relationIndex) {
  const sameFunction = relationIndex.byFunction.get(`${item.path}\u0000${item.functionIdentity}`) ?? [];
  const sameRange = (relationIndex.byPath.get(item.path) ?? []).filter((metric) =>
    typeof metric.functionStartLine === "number"
    && typeof metric.functionEndLine === "number"
    && metric.functionStartLine <= (item.functionEndLine ?? item.line)
    && metric.functionEndLine >= (item.functionStartLine ?? item.line));
  const candidates = sameFunction.length > 0 ? sameFunction : sameRange;
  const pick = (metric) => candidates.find((entry) => entry.metric === metric) ?? null;
  const complexity = pick("complexity");
  const functionLength = pick("functionLength");
  return {
    status: candidates.length > 0 ? "PRESENT" : "NOT_MEASURED",
    cyclomaticComplexity: complexity ? { value: complexity.value, category: complexity.category ?? null, line: complexity.line ?? null } : null,
    functionLength: functionLength ? { value: functionLength.value, category: functionLength.category ?? null, line: functionLength.line ?? null } : null,
  };
}

export function addMaintainability(report, files, domains, complexityReport) {
  if (!report || report.error) return { state: "NOT_MEASURED", status: report?.error ? "FAIL" : "NOT_MEASURED", error: report?.error ?? null, measuredFunctions: 0, measuredFiles: 0, findingCounts: {} };
  const complexityMetrics = complexityReport?.metrics ?? [];
  const complexityIndex = buildMetricRelationIndex(complexityMetrics);
  const cognitiveMetrics = report.metrics ?? [];
  const cognitiveByFunction = new Map(cognitiveMetrics.map((metric) => [`${metric.path}\u0000${metric.functionIdentity}`, metric]));
  const related = (item) => item.relation ?? metricRelation(item, complexityIndex);
  for (const metric of report.metrics ?? []) {
    const file = ensureFile(files, metric.path);
    const enrichedMetric = { ...metric, relation: related(metric) };
    file.maintainability.cognitiveMetrics.push(enrichedMetric);
    if (metric.value > (metric.thresholdTarget ?? Number.POSITIVE_INFINITY)) {
      const findingId = addFinding(file, "maintainability", {
        type: "above-target-informative",
        ...enrichedMetric,
        severity: "informational",
      }, "cognitive-complexity", stableId("maintainability:cognitive-complexity", enrichedMetric));
      addDomain(domains, "cognitive-complexity", "complexité cognitive au-dessus de la cible informative", file, findingId);
    }
  }
  for (const profile of report.controlFlowProfiles ?? []) {
    const file = ensureFile(files, profile.path);
    const cognitive = cognitiveByFunction.get(`${profile.path}\u0000${profile.functionIdentity}`);
    const relation = {
      ...related(profile),
      cognitiveComplexity: profile.relation?.cognitiveComplexity ?? (cognitive ? {
        value: cognitive.value,
        line: cognitive.line ?? null,
        thresholdTarget: cognitive.thresholdTarget ?? null,
      } : null),
    };
    if (file) {
      const { decisionLocations: _locations, decisionSubtrees: _subtrees, ...compactProfile } = profile;
      file.maintainability.controlFlowProfiles.push({ ...compactProfile, relation });
    }
  }
  for (const status of report.controlFlowStatuses ?? []) {
    const file = ensureFile(files, status.path);
    if (file) file.maintainability.controlFlowStatus = { status: status.status, reason: status.reason ?? null };
  }
  for (const status of report.maintainabilityStatuses ?? []) {
    const file = ensureFile(files, status.path);
    if (file) file.maintainability.measurementStatus = { status: status.status, reason: status.reason ?? null };
  }
  for (const finding of report.findings ?? []) {
    const file = ensureFile(files, finding.file);
    const domain = finding.category === "cognitive-complexity" ? "cognitive-complexity" : "local-maintainability";
    const findingId = addFinding(file, "maintainability", { ...finding, relation: related(finding) }, domain, stableId(`maintainability:${finding.ruleId}`, finding));
    addDomain(domains, domain, domain === "cognitive-complexity" ? "complexité cognitive des fonctions" : "défauts locaux de maintenabilité sélectionnés", file, findingId);
  }
  const controlFlowProfiles = report.controlFlowProfiles ?? [];
  const maintainabilityStatuses = report.maintainabilityStatuses ?? [];
  const measuredFiles = maintainabilityStatuses.length > 0
    ? maintainabilityStatuses.filter((entry) => entry.status === "PRESENT").length
    : new Set([...cognitiveMetrics, ...controlFlowProfiles].map((metric) => metric.path)).size;
  return {
    state: "PRESENT",
    status: report.status,
    measurementStatus: report.measurementStatus ?? "MEASURED_NOT_RATCHETED",
    measuredFunctions: cognitiveMetrics.length,
    measuredFiles,
    filesNotMeasured: maintainabilityStatuses.filter((entry) => entry.status === "NOT_MEASURED").length,
    controlFlowFunctions: controlFlowProfiles.length,
    controlFlowDecisionPoints: controlFlowProfiles.reduce((sum, profile) => sum + (profile.decisionPoints ?? 0), 0),
    controlFlowNestedDecisionFunctions: controlFlowProfiles.filter((profile) => (profile.nestedDecisionCount ?? 0) > 0).length,
    controlFlowFilesNotMeasured: (report.controlFlowStatuses ?? []).filter((entry) => entry.status === "NOT_MEASURED").length,
    findingCounts: {
      cognitiveComplexity: cognitiveMetrics.filter((metric) => metric.value > (metric.thresholdTarget ?? Number.POSITIVE_INFINITY)).length,
      localMaintainability: report.findings?.length ?? 0,
      byRule: report.summary?.findingsByRule ?? {},
    },
    rules: report.rules ?? {},
    summary: report.summary ?? null,
  };
}

export function addTypeSafety(report, files, domains) {
  if (!report || report.error) return { state: "NOT_MEASURED", status: report?.error ? "FAIL" : "NOT_MEASURED", error: report?.error ?? null, measuredFiles: 0, findingCounts: {} };
  const coverageEntries = Array.isArray(report.coverage) ? report.coverage : [];
  const hasCoverageInventory = coverageEntries.some((entry) => Array.isArray(entry.scopedFilePaths) && Array.isArray(entry.measuredFilePaths));
  if (hasCoverageInventory) {
    for (const entry of coverageEntries) {
      const measuredPaths = new Set(entry.measuredFilePaths);
      for (const filePath of entry.scopedFilePaths) {
        const file = ensureFile(files, filePath);
        if (!file) continue;
        const typed = entry.effectiveCoverage === "TYPED" && measuredPaths.has(filePath);
        const notMeasuredReason = entry.notMeasuredFileReasons?.[filePath]
          ?? entry.reason
          ?? "UNSUPPORTED_CONFIGURATION";
        file.typeSafety.coverage = typed
          ? { state: "TYPED", workspace: entry.workspace, effectiveCoverage: entry.effectiveCoverage, reason: null }
          : { state: "NOT_MEASURED", workspace: entry.workspace, effectiveCoverage: entry.effectiveCoverage, reason: notMeasuredReason };
      }
    }
  }
  for (const finding of report.findings ?? []) {
    const file = ensureFile(files, finding.file);
    const domain = finding.family === "ASYNC_SAFETY" ? "async-safety" : "type-safety";
    const findingId = addFinding(file, "typeSafety", finding, domain, stableId(`type-safety:${finding.ruleId}`, finding));
    addDomain(domains, domain, domain === "async-safety" ? "promesses flottantes et callbacks asynchrones mal utilisés" : "contournements et opérations non sûres du système de types", file, findingId);
  }
  return {
    state: "PRESENT",
    status: report.status,
    measurementStatus: report.measurementStatus ?? "MEASURED_NOT_RATCHETED",
    measuredFiles: report.summary?.filesMeasured ?? 0,
    filesInScope: report.summary?.filesInScope ?? 0,
    typedFiles: report.summary?.filesWithTypedCoverage ?? 0,
    findingCounts: {
      typeSafety: report.summary?.findingsByFamily?.TYPE_SAFETY ?? 0,
      asyncSafety: report.summary?.findingsByFamily?.ASYNC_SAFETY ?? 0,
      byRule: report.summary?.findingsByRule ?? {},
    },
    coverage: report.coverage ?? [],
    diagnostics: report.diagnostics ?? [],
    summary: report.summary ?? null,
  };
}

export function addHotspots(report, files, domains, architecture) {
  if (!report || report.error) return { state: "NOT_MEASURED", status: report?.error ? "FAIL" : "NOT_MEASURED", error: report?.error ?? null, measuredFiles: 0, findingCounts: {} };
  const architectureByFile = new Map((architecture?.files ?? []).map((entry) => [normalizePath(entry.path), entry]));
  for (const item of report.files ?? []) {
    const file = ensureFile(files, item.file);
    if (!file) continue;
    const coupling = architectureByFile.get(item.file)?.metrics ?? null;
    file.hotspots.measurement = {
      activity: item.activity,
      structuralDebt: item.structuralDebt,
      regressionRecurrence: item.regressionRecurrence,
      coupling: coupling ? { state: "PRESENT", value: coupling } : { state: "NOT_MEASURED", reason: "ARCHITECTURE_PROJECTION_ABSENT" },
      provenance: item.provenance,
    };
    if (item.hotspotCandidate) {
      const findingId = addFinding(file, "hotspots", {
        type: "activity-structural-debt-candidate",
        file: item.file,
        position: item.position,
        activity: item.activity,
        structuralDebt: item.structuralDebt,
        severity: item.severity,
        relation: "correlation only; not a new gate finding",
      }, "hotspots", stableId("hotspots:candidate", item));
      addDomain(domains, "hotspots", "activité Git et dette structurelle corrélées", file, findingId);
    }
  }
  return {
    state: "PRESENT",
    status: report.status,
    measurementStatus: report.measurementStatus,
    trackedFilesExamined: report.summary?.trackedFilesExamined ?? null,
    filesReported: report.summary?.filesReported ?? report.summary?.filesMeasured ?? report.files?.length ?? 0,
    measuredFiles: report.summary?.filesReported ?? report.summary?.filesMeasured ?? report.files?.length ?? 0,
    structuralDebtAvailability: report.structuralDebtAvailability ?? null,
    findingCounts: {
      hotspotCandidates: report.summary?.hotspotCandidates ?? 0,
      highActivityFiles: report.summary?.highActivityFiles ?? 0,
      structuralDebtFiles: report.summary?.structuralDebtFiles ?? 0,
    },
    methodology: report.methodology,
    summary: report.summary,
    diagnostics: report.diagnostics ?? [],
  };
}

export function addTestability(report, domains) {
  if (!report || report.error) return { state: "NOT_MEASURED", status: report?.error ? "FAIL" : "NOT_MEASURED", error: report?.error ?? null, measuredDomains: 0, findingCounts: {} };
  for (const item of report.domains ?? []) {
    const id = `testability:${item.domain}`;
    const domain = domains.get(id) ?? { id, responsibility: "qualité des preuves de test", files: new Set(), findingIds: new Set(), candidateGroups: new Set() };
    domain.testability = item;
    domains.set(id, domain);
  }
  return {
    state: report.measurementStatus === "NOT_MEASURED" ? "NOT_MEASURED" : "PRESENT",
    status: report.status,
    measurementStatus: report.measurementStatus,
    measuredDomains: report.summary?.domainsMeasured ?? report.domains?.length ?? 0,
    criticalDomainsWithoutSufficientEvidence: report.summary?.criticalDomainsWithoutSufficientEvidence ?? null,
    sources: report.sources,
    methodology: report.methodology,
    summary: report.summary,
    diagnostics: report.diagnostics ?? [],
  };
}

export function addCoverage(report, files, domains) {
  if (!report || report.error) return { state: "NOT_MEASURED", status: report?.error ? "FAIL" : "NOT_MEASURED", error: report?.error ?? null, scopes: [], warnings: [], findingCounts: {} };
  const coverageFiles = [];
  for (const scope of report.scopes ?? []) {
    for (const item of scope.files ?? []) {
      const file = ensureFile(files, item.path);
      if (!file) continue;
      file.coverage.measurement = {
        scope: item.scope,
        state: scope.state,
        metrics: item.metrics,
        uncoveredBranches: item.uncoveredBranches,
        uncoveredBranchLines: item.uncoveredBranchLines,
        uncoveredLines: item.uncoveredLines ?? null,
        uncoveredStatements: item.uncoveredStatements ?? null,
        uncoveredFunctions: item.uncoveredDetailedFunctions ?? item.uncoveredFunctions ?? null,
        uncoveredBranchesDetailed: item.uncoveredDetailedBranches ?? null,
        decisionPoints: item.decisionPoints ?? [],
        priority: item.priority,
        provenance: { ...item.provenance, auditedSha: scope.provenance?.auditedSha ?? null, evidenceState: scope.provenance?.evidenceState ?? scope.state },
      };
      coverageFiles.push(item);
      if (item.uncoveredBranches > 0) {
        const finding = {
          type: "uncovered-branches",
          scope: item.scope,
          file: item.path,
          uncoveredBranches: item.uncoveredBranches,
          uncoveredBranchLines: item.uncoveredBranchLines,
          priority: item.priority,
          severity: "informational",
          relation: "branch ranking from canonical coverage report; no verdict or ratchet change",
        };
        const findingId = addFinding(file, "coverage", finding, "coverage", stableId("coverage:uncovered-branches", finding));
        addDomain(domains, "coverage", "couverture détaillée et branches non couvertes", file, findingId);
      }
    }
  }
  for (const warning of report.warnings ?? []) {
    const domain = warning.code === "DUPLICATION_ABOVE_TARGET" ? "duplication-warning" : "coverage-warning";
    addDomain(domains, domain, warning.code === "DUPLICATION_ABOVE_TARGET" ? "alerte informative de duplication" : "alerte informative de couverture", null, stableId(`coverage:${warning.code}`, warning));
  }
  return {
    state: report.measurementStatus === "NOT_MEASURED" ? "NOT_MEASURED" : "PRESENT",
    status: report.status,
    measurementStatus: report.measurementStatus,
    thresholds: report.thresholds,
    scopes: report.scopes ?? [],
    duplication: report.duplication,
    warnings: report.warnings ?? [],
    diagnostics: report.diagnostics ?? [],
    measuredFiles: coverageFiles.length,
    findingCounts: {
      uncoveredBranchFiles: coverageFiles.filter((item) => item.uncoveredBranches > 0).length,
      warnings: report.warnings?.length ?? 0,
    },
  };
}
