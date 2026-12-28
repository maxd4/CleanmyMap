import { deadCodeKey } from "./quality-file-index.mjs";
import {
  FILE_FINDING_CATEGORIES,
  normalizeText,
  runtimeOfPath,
  deadCodeStatus,
  matchesExactValue,
  matchesScopeFilters,
  categoriesForOptions,
  classifyFindingOrigin,
  triagePriority,
  findingComparator,
  summarizeFindingGroups,
  matchesTextOrValue,
  resolveFileRelations,
  paginate,
  validateQueryOptions,
} from "./quality-index-query-helpers.mjs";
import { formatQualityIndexQueryMarkdown } from "./quality-index-query-markdown.mjs";
export { formatQualityIndexQueryMarkdown };

function collectStructureFindings(index, options) {
  const folders = index.architecture?.structure?.folders ?? [];
  const rows = [];
  for (const folder of folders) {
    if (!matchesScopeFilters(folder.path, options)) continue;
    const status = folder.review?.recommendation ?? index.architecture?.structure?.status ?? "MEASURED";
    const severity = folder.review?.severity ?? "NOT_MEASURED";
    const orig = folder.humanDecision ? "historical" : "unknown";
    if (options.severity && !matchesExactValue(severity, options.severity)) continue;
    if (options.status && !matchesExactValue(status, options.status)) continue;
    if (options.origin && orig !== options.origin) continue;
    rows.push({
      id: `structure:${folder.path}`,
      category: "structure",
      file: folder.path,
      runtime: runtimeOfPath(folder.path),
      domains: [],
      function: null,
      line: null,
      severity,
      status,
      origin: orig,
      detail: folder.review?.reason ?? null,
    });
  }
  return rows.sort((a, b) => a.file.localeCompare(b.file));
}

function collectUiDensityFindings(index, options) {
  const ui = index.audits?.uiDensity;
  if (!ui) return [];
  const entries = ui.files ?? [];
  const rows = [];
  if (entries.length === 0) {
    if (options.file || options.dir || options.runtime) {
      throw new Error("Filtre(s) fichier/dossier/runtime non supporté(s) pour 'ui-density' sans projection par fichier.");
    }
    const status = ui.measurementStatus ?? ui.state ?? "NOT_MEASURED";
    const severity = "NOT_MEASURED";
    if (options.severity && !matchesExactValue(severity, options.severity)) return [];
    if (options.status && !matchesExactValue(status, options.status)) return [];
    if (options.origin && options.origin !== "unknown") return [];
    return [{
      id: "uiDensity:summary",
      category: "uiDensity",
      file: null,
      runtime: null,
      domains: [],
      function: null,
      line: null,
      severity,
      status,
      origin: "unknown",
      detail: `componentsMeasured=${ui.componentsMeasured ?? 0} reviewSignals=${ui.reviewSignals ?? 0}`,
    }];
  }
  for (const entry of entries) {
    const filePath = entry.path ?? entry.file;
    if (!filePath || !matchesScopeFilters(filePath, options)) continue;
    const status = entry.status ?? index.audits?.uiDensity?.state ?? "PRESENT";
    const severity = entry.severity ?? "NOT_MEASURED";
    if (options.severity && !matchesExactValue(severity, options.severity)) continue;
    if (options.status && !matchesExactValue(status, options.status)) continue;
    if (options.origin && options.origin !== "unknown") continue;
    rows.push({
      id: `uiDensity:${filePath}`,
      category: "uiDensity",
      file: filePath,
      runtime: runtimeOfPath(filePath),
      domains: [],
      function: null,
      line: null,
      severity,
      status,
      origin: "unknown",
      detail: (entry.staticTextCharacters ?? null) !== null ? `${entry.staticTextCharacters} chars` : null,
    });
  }
  return rows.sort((a, b) => a.file.localeCompare(b.file));
}

function canonicalDeadCodeItems(items) {
  const canonicalKeys = new Set(
    items.filter((item) => item && Object.hasOwn(item, "baselineId")).map(deadCodeKey),
  );
  if (canonicalKeys.size === 0) return items;
  const seenCanonical = new Set();
  return items.filter((item) => {
    if (!item || item.classification === "historical-debt") return Boolean(item);
    const key = deadCodeKey(item);
    if (!Object.hasOwn(item, "baselineId")) return !canonicalKeys.has(key);
    if (seenCanonical.has(key)) return false;
    seenCanonical.add(key);
    return true;
  });
}

function findingMatchesFilters({ item, category, bucket, options, status, severity, origin }) {
  const fn = item?.functionIdentity ?? item?.functionName ?? item?.symbol ?? item?.name ?? null;
  if (options.functionName && !matchesTextOrValue(fn, options.functionName)) return false;
  if (options.severity && !matchesExactValue(severity, options.severity)) return false;
  const bucketMatch = category === "deadCode" && bucket.state !== "PRESENT"
    && matchesExactValue(bucket.state, options.status);
  if (options.status && !matchesExactValue(status, options.status) && !bucketMatch) return false;
  return !options.origin || origin === options.origin;
}

function findingClassification(item, category, bucket) {
  const severity = item?.severity ?? item?.level ?? "NOT_MEASURED";
  const origin = classifyFindingOrigin(item, category);
  const status = category === "deadCode"
    ? deadCodeStatus(item, bucket)
    : item?.status ?? item?.state ?? bucket.state;
  return { severity, origin, status };
}

function findingLocation(item) {
  return {
    function: item?.functionIdentity ?? item?.functionName ?? item?.symbol ?? item?.name ?? null,
    line: item?.line ?? item?.startLine ?? item?.functionStartLine ?? null,
  };
}

function findingQualification(item) {
  return {
    policyImpact: item?.policyImpact ?? item?.qualification?.policyImpact ?? "UNKNOWN",
    baselineStatus: item?.baselineStatus ?? item?.qualification?.baselineStatus ?? "UNKNOWN",
    disposition: item?.disposition ?? item?.qualification?.disposition ?? "UNCLASSIFIED",
    ratchetViolation: item?.ratchetViolation ?? item?.qualification?.ratchetViolation ?? null,
  };
}

function findingDescription(item) {
  return {
    detail: item?.message ?? item?.reason ?? item?.classification ?? item?.metric ?? null,
  };
}

function findingIdentity(file, category, item) {
  return {
    id: item?.id ?? `${category}:${file.path}`,
    category,
    file: file.path,
    runtime: runtimeOfPath(file.path),
    domains: file.functionalDomains ?? [],
    ...findingLocation(item),
    ...findingQualification(item),
    ...findingDescription(item),
  };
}

function matchingFindingClassification(item, category, bucket, options) {
  const classification = findingClassification(item, category, bucket);
  return findingMatchesFilters({ item, category, bucket, options, ...classification })
    ? classification
    : null;
}

function findingRecord(index, file, category, item, classification) {
  return {
    ...findingIdentity(file, category, item),
    ...classification,
    priority: triagePriority(index, item, category, file.path),
  };
}

function createFindingRow(index, file, category, bucket, item, relations, options) {
  const classification = matchingFindingClassification(item, category, bucket, options);
  if (!classification) return null;
  return {
    ...findingRecord(index, file, category, item, classification),
    ...(relations ? { relations } : {}),
  };
}

function collectBucketFindings(index, file, category, options, relations) {
  const bucket = file.findings?.[category];
  if (!bucket || !["PRESENT", "STALE_EVIDENCE", "NOT_MEASURED"].includes(bucket.state)) return [];
  if (bucket.state === "NOT_MEASURED" && !options.status) return [];
  const items = category === "deadCode" ? canonicalDeadCodeItems(bucket.items ?? []) : bucket.items ?? [];
  return items.map((item) => createFindingRow(index, file, category, bucket, item, relations, options)).filter(Boolean);
}

function collectFileFindings(index, file, categories, options) {
  if (!matchesScopeFilters(file.path, options)) return [];
  if (options.domain && !(file.functionalDomains ?? []).some((domain) => matchesTextOrValue(domain, options.domain))) return [];
  const relations = options.withRelations ? resolveFileRelations(index, file.path) : null;
  return categories.flatMap((category) => collectBucketFindings(index, file, category, options, relations));
}

function collectFindings(index, options) {
  const categories = categoriesForOptions(options);
  const rows = [];
  if (categories.includes("structure")) rows.push(...collectStructureFindings(index, options));
  if (categories.includes("uiDensity")) rows.push(...collectUiDensityFindings(index, options));
  const fileCategories = categories.filter((category) => FILE_FINDING_CATEGORIES.includes(category));
  for (const file of index.files ?? []) rows.push(...collectFileFindings(index, file, fileCategories, options));
  rows.sort(findingComparator(options));
  return rows;
}

function fileHasFunction(file, categories, functionName) {
  const matches = (item) => {
    const name = item?.functionIdentity ?? item?.functionName ?? item?.symbol ?? item?.name ?? null;
    return matchesTextOrValue(name, functionName);
  };
  return (file.metrics?.complexity?.items ?? []).some(matches)
    || (file.metrics?.cognitiveComplexity?.items ?? []).some(matches)
    || categories.some((category) => (file.findings?.[category]?.items ?? []).some(matches));
}

function fileMatchesQuery(file, categories, options) {
  if (!matchesScopeFilters(file.path, options)) return false;
  if (options.domain && !(file.functionalDomains ?? []).some((d) => matchesTextOrValue(d, options.domain))) return false;
  const audited = (file.auditCategories ?? []).includes(options.audit);
  const hasAuditFinding = categories.some((category) => file.findings?.[category]?.state === "PRESENT");
  if (options.audit && !audited && !hasAuditFinding) return false;
  if (options.functionName && !fileHasFunction(file, categories, options.functionName)) return false;
  return !options.status || categories.some((category) => matchesExactValue(file.findings?.[category]?.state, options.status));
}

function createFileSummary(index, file, categories, options) {
  const activeCategories = categories.filter((category) => file.findings?.[category]?.state === "PRESENT");
  const relations = options.withRelations ? resolveFileRelations(index, file.path) : null;
  return {
      file: file.path,
      runtime: runtimeOfPath(file.path),
      domains: file.functionalDomains ?? [],
      auditCategories: file.auditCategories ?? [],
      activeCategories,
      coverageState: file.metrics?.coverage?.state ?? "NOT_MEASURED",
      maintainabilityState: file.metrics?.cognitiveComplexity?.state ?? "NOT_MEASURED",
    ...(relations ? { relations } : {}),
  };
}

function collectFiles(index, options) {
  const categories = categoriesForOptions(options).filter((category) => FILE_FINDING_CATEGORIES.includes(category));
  const rows = (index.files ?? [])
    .filter((file) => fileMatchesQuery(file, categories, options))
    .map((file) => createFileSummary(index, file, categories, options));
  rows.sort((a, b) => a.file.localeCompare(b.file));
  return rows;
}

function collectGroups(index, options) {
  const groups = (index.candidateGroups ?? []).filter((group) => {
    if (options.audit) {
      const target = normalizeText(options.audit);
      const domain = normalizeText(group.domain);
      if (domain !== target && !domain.startsWith(`${target}:`)) return false;
    }
    if (options.group && !matchesTextOrValue(group.id, options.group) && !matchesTextOrValue(group.domain, options.group)) return false;
    if (options.domain && !matchesTextOrValue(group.domain, options.domain)) return false;
    if (options.runtime || options.file || options.dir) {
      return (group.files ?? []).some((f) => matchesScopeFilters(f, options));
    }
    return true;
  });
  return [...groups].sort((a, b) => a.id.localeCompare(b.id));
}

function collectRelations(index, options) {
  const rows = [];
  const archFiles = index.architecture?.files ?? [];
  for (const archFile of archFiles) {
    if (!matchesScopeFilters(archFile.path, options)) continue;
    const fileEntry = (index.files ?? []).find((f) => f.path === archFile.path);
    if (options.domain && !(fileEntry?.functionalDomains ?? []).some((d) => matchesTextOrValue(d, options.domain))) continue;
    const rel = resolveFileRelations(index, archFile.path);
    if (rel.dependencies.length === 0 && rel.consumers.length === 0) continue;
    rows.push({
      file: archFile.path,
      domain: archFile.domain ?? null,
      dependencies: rel.dependencies,
      consumers: rel.consumers,
    });
  }
  rows.sort((a, b) => a.file.localeCompare(b.file));
  return rows;
}

function collectTestability(index, options) {
  const fromAuditCategories = (index.auditCategories ?? [])
    .filter((entry) => entry.testability)
    .map((entry) => entry.testability);
  const rawDomains = fromAuditCategories.length > 0
    ? fromAuditCategories
    : (index.audits?.testability?.domains ?? []);
  return rawDomains.filter((d) => {
    const name = d.domain ?? d.module ?? d.id ?? "";
    if (options.domain && !matchesTextOrValue(name, options.domain)) return false;
    if (options.runtime === "mobile" && !name.startsWith("mobile/")) return false;
    if (options.runtime === "web" && (name.startsWith("mobile/") || name.startsWith("scripts/"))) return false;
    if (options.status && !matchesExactValue(d.criticalEvidence ?? d.coverage?.state ?? "NOT_MEASURED", options.status)) return false;
    return true;
  }).sort((a, b) => String(a.domain ?? a.id).localeCompare(String(b.domain ?? b.id)));
}

function collectEvolution(index, options) {
  const comparison = index.comparison ?? index.triage?.decision?.historicalComparison ?? null;
  if (!comparison) return [];
  const candidates = (comparison.candidates ?? []).filter((c) => {
    if (!matchesScopeFilters(c.path, options)) return false;
    if (options.functionName && !matchesTextOrValue(c.functionIdentity, options.functionName)) return false;
    return true;
  });
  return candidates.sort((a, b) => a.path.localeCompare(b.path) || a.functionIdentity.localeCompare(b.functionIdentity));
}

export function queryQualityIndex(index, options = {}) {
  const view = options.view ?? (options.group ? "groups" : options.evolution ? "evolution" : options.withRelations && !options.audit && !options.category ? "relations" : "findings");
  validateQueryOptions(options, view);

  let allItems = [];
  let metadata;
  if (view === "files") {
    allItems = collectFiles(index, options);
    metadata = { availability: allItems.length === 0 ? "NO_MATCH" : "MEASURED" };
  } else if (view === "groups") {
    allItems = collectGroups(index, options);
    metadata = { availability: allItems.length === 0 ? "NO_MATCH" : "MEASURED" };
  } else if (view === "relations") {
    allItems = collectRelations(index, options);
    metadata = {
      availability: !index.architecture || index.architecture.state === "NOT_MEASURED"
        ? "PROJECTION_UNAVAILABLE"
        : allItems.length === 0
          ? "NO_MATCH"
          : "MEASURED",
    };
  } else if (view === "coverage") {
    allItems = collectFiles(index, { ...options, category: null, status: null })
      .filter((row) => !options.status || matchesExactValue(row.coverageState, options.status))
      .map((row) => ({ file: row.file, runtime: row.runtime, domains: row.domains, coverageState: row.coverageState }));
    const covState = index.audits?.coverage?.state ?? "NOT_MEASURED";
    metadata = {
      state: covState,
      measurementStatus: index.audits?.coverage?.measurementStatus ?? "NOT_MEASURED",
      scopes: index.audits?.coverage?.scopes ?? [],
      availability: covState === "NOT_MEASURED" ? "NOT_MEASURED" : allItems.length === 0 ? "NO_MATCH" : "MEASURED",
    };
  } else if (view === "testability") {
    allItems = collectTestability(index, options);
    const testState = index.audits?.testability?.state ?? "NOT_MEASURED";
    metadata = {
      state: testState,
      measurementStatus: index.audits?.testability?.measurementStatus ?? "NOT_MEASURED",
      measuredDomains: index.audits?.testability?.measuredDomains ?? allItems.length,
      diagnostics: index.audits?.testability?.diagnostics ?? [],
      availability: testState === "NOT_MEASURED" ? "NOT_MEASURED" : allItems.length === 0 ? "NO_MATCH" : "MEASURED",
    };
  } else if (view === "maintainability") {
    allItems = collectFiles(index, { ...options, category: null, status: null })
      .filter((row) => (options.status ? matchesExactValue(row.maintainabilityState, options.status) : row.maintainabilityState !== "NOT_MEASURED"));
    const maintState = index.audits?.maintainability?.state ?? "NOT_MEASURED";
    metadata = {
      state: maintState,
      availability: maintState === "NOT_MEASURED" ? "NOT_MEASURED" : allItems.length === 0 ? "NO_MATCH" : "MEASURED",
    };
  } else if (view === "evolution") {
    allItems = collectEvolution(index, options);
    const comp = index.comparison ?? index.triage?.decision?.historicalComparison ?? null;
    const compState = comp?.state ?? "NOT_MEASURED";
    metadata = {
      state: compState,
      comparability: comp?.comparability ?? "NOT_COMPARABLE",
      reason: comp?.reason ?? "NOT_MEASURED",
      debt: comp?.debt ?? { state: "NOT_MEASURED", comparability: "NOT_COMPARABLE", reason: "COMPATIBLE_PREVIOUS_DEBT_SNAPSHOT_REQUIRED",
        summary: { new: "NOT_MEASURED", persistent: "NOT_MEASURED", resolved: "NOT_MEASURED", renamed: "NOT_MEASURED", ambiguous: "NOT_MEASURED", potentiallyReappeared: "NOT_MEASURED" } },
      availability: compState === "NOT_MEASURED" ? "NOT_MEASURED" : allItems.length === 0 ? "NO_MATCH" : "MEASURED",
    };
  } else {
    allItems = collectFindings(index, options);
    if (options.audit === "structure" || options.category === "structure") {
      const hasStruct = Boolean(index.architecture?.structure);
      metadata = {
        state: index.architecture?.structure?.status ?? "NOT_MEASURED",
        availability: !hasStruct ? "PROJECTION_UNAVAILABLE" : allItems.length === 0 ? "NO_MATCH" : "MEASURED",
      };
    } else if (options.audit === "ui-density" || options.category === "uiDensity") {
      const ui = index.audits?.uiDensity;
      const uiState = ui?.state ?? "NOT_MEASURED";
      metadata = {
        state: uiState,
        measurementStatus: ui?.measurementStatus ?? uiState,
        availability: !ui || uiState === "NOT_MEASURED"
          ? "NOT_MEASURED"
          : !(ui.files?.length)
            ? (allItems.length === 0 ? "NO_MATCH" : "SUMMARY_ONLY")
            : (allItems.length === 0 ? "NO_MATCH" : "MEASURED"),
      };
    } else {
      metadata = { availability: allItems.length === 0 ? "NO_MATCH" : "MEASURED" };
    }
  }

  if (view === "findings") {
    allItems = allItems.map((item) => ({
      ...item,
      severity: item.severity ?? "NOT_MEASURED",
      priority: item.priority ?? "NOT_ASSESSED",
      policyImpact: item.policyImpact ?? "UNKNOWN",
      baselineStatus: item.baselineStatus ?? "UNKNOWN",
      disposition: item.disposition ?? "UNCLASSIFIED",
      ratchetViolation: item.ratchetViolation ?? null,
    }));
  }

  const paged = paginate(allItems, options);
  const grouping = view === "findings" ? summarizeFindingGroups(allItems, options.groupBy) : null;
  return {
    schemaVersion: 1,
    kind: "quality-index-query-result",
    view,
    provenance: {
      auditedHead: index.auditedHead ?? index.auditedSha ?? null,
      runId: index.runId ?? null,
      indexSchemaVersion: index.schemaVersion ?? null,
      sourceProvenance: index.source?.provenance ?? null,
    },
    ...(view === "files" ? { metadata } : { measurement: metadata }),
    filters: {
      audit: options.audit ?? null,
      category: options.category ?? null,
      runtime: options.runtime ?? null,
      domain: options.domain ?? null,
      file: options.file ?? null,
      dir: options.dir ?? null,
      function: options.functionName ?? null,
      severity: options.severity ?? null,
      status: options.status ?? null,
      origin: options.origin ?? null,
      group: options.group ?? null,
      sortBy: options.sortBy ?? null,
      groupBy: options.groupBy ?? null,
      withRelations: Boolean(options.withRelations),
    },
    pagination: paged.pagination,
    ...(grouping ? { grouping } : {}),
    items: paged.items,
  };
}
