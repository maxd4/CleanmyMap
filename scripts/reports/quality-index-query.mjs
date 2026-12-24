import { resolveArchitectureEdge } from "./quality-index-architecture.mjs";
import { deadCodeKey } from "./quality-file-index.mjs";

const AUDIT_TO_CATEGORIES = Object.freeze({
  "dead-code": ["deadCode"],
  duplication: ["duplication"],
  "top-heavy": ["topHeavy"],
  complexity: ["complexity", "functionLength"],
  cycles: ["cycles"],
  maintainability: ["cognitiveComplexity", "localMaintainability"],
  "type-safety": ["typeSafety", "asyncSafety"],
  coverage: ["coverage"],
  hotspots: ["hotspots"],
  testability: ["testability"],
  documentation: ["documentation"],
  structure: ["structure"],
  "ui-density": ["uiDensity"],
});

const FILE_FINDING_CATEGORIES = Object.freeze([
  "topHeavy",
  "complexity",
  "functionLength",
  "cognitiveComplexity",
  "localMaintainability",
  "typeSafety",
  "asyncSafety",
  "coverage",
  "hotspots",
  "testability",
  "deadCode",
  "duplication",
  "cycles",
  "documentation",
]);

const VALID_CATEGORIES = new Set([...FILE_FINDING_CATEGORIES, "structure", "uiDensity"]);
const VALID_VIEWS = new Set(["findings", "files", "groups", "relations", "coverage", "testability", "maintainability", "evolution"]);
const VALID_ORIGINS = new Set(["new", "historical", "unknown"]);
const VALID_RUNTIMES = new Set(["web", "mobile"]);
const FINDING_SORT_FIELDS = new Set(["priority", "severity", "policy-impact", "baseline-status", "disposition", "origin", "status", "category", "file"]);
const FINDING_GROUP_FIELDS = new Set(["priority", "severity", "policy-impact", "baseline-status", "disposition", "origin", "status", "category", "runtime"]);
const ORDERED_VALUES = Object.freeze({
  priority: ["P0", "P1", "P2", "P3", "REVIEW_REQUIRED", "NOT_ASSESSED"],
  severity: ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFORMATIONAL", "NOT_MEASURED"],
  policyImpact: ["BLOCKING", "WARNING", "INFORMATIONAL", "UNKNOWN"],
  baselineStatus: ["NEW", "HISTORICAL", "NOT_APPLICABLE", "UNKNOWN"],
  disposition: ["ACTIONABLE", "UNCLASSIFIED", "INFORMATIONAL", "JUSTIFIED", "FALSE_POSITIVE"],
});

const SUPPORTED_FILTERS_BY_VIEW = Object.freeze({
  findings: new Set(["audit", "category", "runtime", "domain", "file", "dir", "functionName", "severity", "status", "origin", "withRelations", "sortBy", "groupBy"]),
  files: new Set(["audit", "category", "runtime", "domain", "file", "dir", "functionName", "status", "withRelations"]),
  groups: new Set(["group", "domain", "runtime", "file", "dir", "audit"]),
  relations: new Set(["runtime", "domain", "file", "dir"]),
  coverage: new Set(["runtime", "domain", "file", "dir", "status"]),
  testability: new Set(["domain", "status", "runtime"]),
  maintainability: new Set(["runtime", "domain", "file", "dir", "functionName", "status"]),
  evolution: new Set(["runtime", "file", "dir", "functionName", "evolution"]),
});

function normalizeText(value) {
  return String(value ?? "").trim().toLowerCase();
}

function matchesExactValue(candidate, filterValue) {
  if (!filterValue) return true;
  return normalizeText(candidate) === normalizeText(filterValue);
}

function runtimeOfPath(filePath) {
  const normalized = String(filePath ?? "");
  if (normalized.startsWith("apps/mobile/")) return "mobile";
  if (normalized.startsWith("apps/web/")) return "web";
  return "shared";
}

function matchesScopeFilters(filePath, { runtime = null, file = null, dir = null } = {}) {
  if (runtime && runtimeOfPath(filePath) !== runtime) return false;
  if (file && !normalizeText(filePath).includes(normalizeText(file))) return false;
  if (dir) {
    const prefix = dir.replace(/\\/g, "/").replace(/\/+$/, "");
    if (!filePath.startsWith(`${prefix}/`) && filePath !== prefix) return false;
  }
  return true;
}

function categoriesForOptions({ audit = null, category = null } = {}) {
  if (category) return [category];
  if (audit && AUDIT_TO_CATEGORIES[audit]) return AUDIT_TO_CATEGORIES[audit];
  return [...FILE_FINDING_CATEGORIES];
}

function classifyFindingOrigin(item, category = null) {
  if (item?.isNew === true || item?.origin === "new" || item?.classification === "NEW" || item?.delta === "NEW" || item?.type === "failures" || item?.type === "NEW_FINDING" || item?.status === "NEW" || item?.provenance === "NEW") {
    return "new";
  }
  if (category === "deadCode") {
    if (item?.classification === "historical-debt") return "historical";
    if ((item?.baselineId ?? null) !== null || (item?.justification ?? null) !== null) return "historical";
    if (item && Object.prototype.hasOwnProperty.call(item, "baselineId")) return "new";
    if (item?.type === "new") return "new";
    if (item?.type === "historicalActionable" || item?.type === "keepJustified" || item?.type === "resolved" || item?.type === "staleJustification") {
      return "historical";
    }
    return "unknown";
  }
  if (
    item?.isNew === false
    || item?.origin === "historical"
    || item?.historical === true
    || item?.classification === "KEEP_JUSTIFIED"
    || item?.classification === "KEEP_INTENTIONAL"
    || item?.classification === "NO_ACTION_NOISE"
    || item?.classification === "HISTORICAL"
    || item?.status === "HISTORICAL"
    || item?.provenance === "HISTORICAL"
    || item?.type === "above-target-informative"
    || item?.type === "reviewRatchetViolations"
    || (item?.baselineId ?? null) !== null
    || (item?.justification ?? null) !== null
  ) {
    return "historical";
  }
  return "unknown";
}

function deadCodeStatus(item, bucket) {
  if (item?.status && item.status !== "PRESENT") return item.status;
  if (
    item?.comparisonBucket === "resolved"
    || item?.type === "resolved"
    || item?.resolved === true
    || String(item?.id ?? "").startsWith("dead-code:resolved:")
  ) {
    return "RESOLVED";
  }
  if (
    item?.comparisonBucket === "keepJustified"
    || item?.type === "keepJustified"
    || item?.classification === "KEEP_JUSTIFIED"
    || item?.justification?.classification === "KEEP_JUSTIFIED"
    || (item?.justification ?? null) !== null
    || String(item?.id ?? "").startsWith("dead-code:keepJustified:")
  ) {
    return "JUSTIFIED";
  }
  if (
    item?.comparisonBucket === "staleJustification"
    || item?.type === "staleJustification"
    || String(item?.id ?? "").startsWith("dead-code:staleJustification:")
  ) {
    return "STALE_JUSTIFICATION";
  }
  if (bucket?.state === "NOT_MEASURED" || bucket?.state === "STALE_EVIDENCE") return bucket.state;
  return "ACTIVE";
}

function findingSeverity(_category, item) {
  return item?.severity ?? item?.level ?? "NOT_MEASURED";
}

function qualificationValue(item, field, fallback) {
  return item?.[field] ?? item?.qualification?.[field] ?? fallback;
}

function triagePriority(index, item, category, filePath) {
  const candidates = index.triage?.decision?.candidates ?? [];
  const candidate = candidates.find((entry) => entry.findingId === item?.id
    && (!entry.auditCategory || entry.auditCategory === category)
    && (!entry.files?.length || entry.files.includes(filePath)));
  return candidate?.proposedPriority ?? "NOT_ASSESSED";
}

function sortRank(field, value) {
  const orderKey = field === "policy-impact" ? "policyImpact" : field === "baseline-status" ? "baselineStatus" : field;
  const order = ORDERED_VALUES[orderKey];
  if (!order) return 0;
  const rank = order.indexOf(String(value).toUpperCase());
  return rank < 0 ? order.length : rank;
}

function compareFindingValues(field, left, right) {
  const key = field === "policy-impact" ? "policyImpact" : field === "baseline-status" ? "baselineStatus" : field;
  const a = left[key] ?? "UNKNOWN";
  const b = right[key] ?? "UNKNOWN";
  const rank = sortRank(field, a) - sortRank(field, b);
  return rank || String(a).localeCompare(String(b), "en", { sensitivity: "base" });
}

function findingComparator(options) {
  const fields = [options.groupBy, options.sortBy].filter(Boolean);
  return (a, b) => {
    for (const field of fields) {
      const compared = compareFindingValues(field, a, b);
      if (compared) return compared;
    }
    return a.file.localeCompare(b.file) || a.category.localeCompare(b.category) || String(a.id).localeCompare(String(b.id));
  };
}

function summarizeFindingGroups(items, groupBy) {
  if (!groupBy) return null;
  const key = groupBy === "policy-impact" ? "policyImpact" : groupBy === "baseline-status" ? "baselineStatus" : groupBy;
  const counts = new Map();
  for (const item of items) {
    const value = String(item[key] ?? "UNKNOWN");
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return { by: groupBy, totalMatched: items.length, groups: [...counts].map(([value, count]) => ({ value, count })) };
}

function findingFunctionName(item) {
  return item?.functionIdentity ?? item?.functionName ?? item?.symbol ?? item?.name ?? null;
}

function matchesTextOrValue(candidate, filterValue) {
  if (!filterValue) return true;
  return normalizeText(candidate).includes(normalizeText(filterValue));
}

function resolveFileRelations(index, filePath) {
  const architecture = index.architecture;
  if (!architecture) return { state: "NOT_MEASURED", dependencies: [], consumers: [] };
  const archFile = (architecture.files ?? []).find((entry) => entry.path === filePath);
  const inlineFile = (index.files ?? []).find((entry) => entry.path === filePath)?.architecture;
  const rawDeps = archFile?.relations?.dependencies ?? inlineFile?.relations?.dependencies ?? null;
  const rawConsumers = archFile?.relations?.dependents ?? inlineFile?.relations?.dependents ?? null;
  if (!rawDeps && !rawConsumers) return { state: "NOT_MEASURED", dependencies: [], consumers: [] };
  const resolveList = (list, direction) => (list ?? []).map((entry) => {
    const edge = resolveArchitectureEdge(architecture, entry);
    if (!edge) throw new Error(`Relation architecturale invalide pour '${filePath}'.`);
    return {
      id: edge.id ?? null,
      path: direction === "dependency" ? edge.to : edge.from,
      domain: direction === "dependency" ? edge.toDomain : edge.fromDomain,
      kind: edge.kind,
      sourceKind: edge.sourceKind,
      line: edge.line,
    };
  });
  return {
    state: "PRESENT",
    dependencies: resolveList(rawDeps, "dependency"),
    consumers: resolveList(rawConsumers, "consumer"),
  };
}

function paginate(items, { page = 1, limit = 25 } = {}) {
  const safeLimit = Math.max(1, Math.min(200, Number.isInteger(limit) ? limit : Number.parseInt(String(limit ?? 25), 10) || 25));
  const safePage = Math.max(1, Number.isInteger(page) ? page : Number.parseInt(String(page ?? 1), 10) || 1);
  const totalMatched = items.length;
  const totalPages = Math.max(1, Math.ceil(totalMatched / safeLimit));
  const start = (safePage - 1) * safeLimit;
  const slice = items.slice(start, start + safeLimit);
  return {
    items: slice,
    pagination: {
      page: safePage,
      limit: safeLimit,
      totalMatched,
      totalPages,
      returnedCount: slice.length,
      truncated: totalMatched > slice.length || (safePage > 1 && totalMatched > 0),
      exhaustive: totalMatched === slice.length && safePage === 1,
      hasNextPage: start + slice.length < totalMatched,
      hasPreviousPage: safePage > 1 && totalMatched > 0,
    },
  };
}

function validateQueryOptions(options, effectiveView) {
  if (options.audit && !AUDIT_TO_CATEGORIES[options.audit]) {
    throw new Error(`Audit inconnu: '${options.audit}'. Valeurs acceptées : ${Object.keys(AUDIT_TO_CATEGORIES).join(", ")}.`);
  }
  if (options.category && !VALID_CATEGORIES.has(options.category)) {
    throw new Error(`Catégorie inconnue: '${options.category}'. Valeurs acceptées : ${[...VALID_CATEGORIES].join(", ")}.`);
  }
  if (options.runtime && !VALID_RUNTIMES.has(options.runtime)) {
    throw new Error(`Runtime inconnu: '${options.runtime}'. Valeurs acceptées : web, mobile.`);
  }
  if (options.origin && !VALID_ORIGINS.has(options.origin)) {
    throw new Error(`Origine inconnue: '${options.origin}'. Valeurs acceptées : new, historical, unknown.`);
  }
  if (!VALID_VIEWS.has(effectiveView)) {
    throw new Error(`Vue inconnue: '${effectiveView}'. Valeurs acceptées : ${[...VALID_VIEWS].join(", ")}.`);
  }
  if (options.sortBy && !FINDING_SORT_FIELDS.has(options.sortBy)) throw new Error(`Tri inconnu: '${options.sortBy}'.`);
  if (options.groupBy && !FINDING_GROUP_FIELDS.has(options.groupBy)) throw new Error(`Regroupement inconnu: '${options.groupBy}'.`);
  const supported = SUPPORTED_FILTERS_BY_VIEW[effectiveView];
  const providedFilters = [
    ["audit", options.audit],
    ["category", options.category],
    ["runtime", options.runtime],
    ["domain", options.domain],
    ["file", options.file],
    ["dir", options.dir],
    ["functionName", options.functionName],
    ["severity", options.severity],
    ["status", options.status],
    ["origin", options.origin],
    ["group", options.group],
    ["withRelations", options.withRelations],
    ["sortBy", options.sortBy],
    ["groupBy", options.groupBy],
  ].filter(([, value]) => Boolean(value)).map(([name]) => name);
  const unsupported = providedFilters.filter((name) => !supported.has(name));
  if (unsupported.length > 0) {
    throw new Error(`Filtre(s) non supporté(s) pour la vue '${effectiveView}': ${unsupported.join(", ")}.`);
  }
  if (options.audit === "structure" || options.category === "structure") {
    const bad = ["domain", "functionName"].filter((f) => Boolean(options[f]));
    if (bad.length > 0) {
      throw new Error(`Filtre(s) non supporté(s) pour 'structure': ${bad.join(", ")}.`);
    }
  }
  if (options.audit === "ui-density" || options.category === "uiDensity") {
    const bad = ["domain", "functionName"].filter((f) => Boolean(options[f]));
    if (bad.length > 0) {
      throw new Error(`Filtre(s) non supporté(s) pour 'ui-density': ${bad.join(", ")}.`);
    }
  }
}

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

function collectFindings(index, options) {
  const categories = categoriesForOptions(options);
  const rows = [];
  if (categories.includes("structure")) rows.push(...collectStructureFindings(index, options));
  if (categories.includes("uiDensity")) rows.push(...collectUiDensityFindings(index, options));
  const fileCategories = categories.filter((c) => FILE_FINDING_CATEGORIES.includes(c));
  if (fileCategories.length > 0) {
    for (const file of index.files ?? []) {
      if (!matchesScopeFilters(file.path, options)) continue;
      if (options.domain && !(file.functionalDomains ?? []).some((d) => matchesTextOrValue(d, options.domain))) continue;
      const relations = options.withRelations ? resolveFileRelations(index, file.path) : null;
      for (const cat of fileCategories) {
        const bucket = file.findings?.[cat];
        if (!bucket || (bucket.state !== "PRESENT" && bucket.state !== "STALE_EVIDENCE" && bucket.state !== "NOT_MEASURED")) continue;
        if (bucket.state === "NOT_MEASURED" && !options.status) continue;
        let items = bucket.items ?? [];
        if (cat === "deadCode") {
          const canonicalKeys = new Set(
            items
              .filter((it) => it && Object.prototype.hasOwnProperty.call(it, "baselineId"))
              .map(deadCodeKey),
          );
          if (canonicalKeys.size > 0) {
            const seenCanonical = new Set();
            items = items.filter((it) => {
              if (!it) return false;
              if (it.classification === "historical-debt") return true;
              const key = deadCodeKey(it);
              if (Object.prototype.hasOwnProperty.call(it, "baselineId")) {
                if (seenCanonical.has(key)) return false;
                seenCanonical.add(key);
                return true;
              }
              return !canonicalKeys.has(key);
            });
          }
        }
        for (const item of items) {
          const fn = findingFunctionName(item);
          const sev = findingSeverity(cat, item);
          const orig = classifyFindingOrigin(item, cat);
          const status = cat === "deadCode" ? deadCodeStatus(item, bucket) : (item?.status ?? item?.state ?? bucket.state);
          const statusMatchesBucket = cat === "deadCode"
            ? (bucket.state !== "PRESENT" && matchesExactValue(bucket.state, options.status))
            : matchesExactValue(bucket.state, options.status);
          if (options.functionName && !matchesTextOrValue(fn, options.functionName)) continue;
          if (options.severity && !matchesExactValue(sev, options.severity)) continue;
          if (options.status && !matchesExactValue(status, options.status) && !statusMatchesBucket) continue;
          if (options.origin && orig !== options.origin) continue;
          rows.push({
            id: item?.id ?? `${cat}:${file.path}`,
            category: cat,
            file: file.path,
            runtime: runtimeOfPath(file.path),
            domains: file.functionalDomains ?? [],
            function: fn,
            line: item?.line ?? item?.startLine ?? item?.functionStartLine ?? null,
            severity: sev,
            priority: triagePriority(index, item, cat, file.path),
            policyImpact: qualificationValue(item, "policyImpact", "UNKNOWN"),
            baselineStatus: qualificationValue(item, "baselineStatus", "UNKNOWN"),
            disposition: qualificationValue(item, "disposition", "UNCLASSIFIED"),
            ratchetViolation: qualificationValue(item, "ratchetViolation", null),
            status,
            origin: orig,
            detail: item?.message ?? item?.reason ?? item?.classification ?? item?.metric ?? null,
            ...(relations ? { relations } : {}),
          });
        }
      }
    }
  }
  rows.sort(findingComparator(options));
  return rows;
}

function collectFiles(index, options) {
  const categories = categoriesForOptions(options).filter((c) => FILE_FINDING_CATEGORIES.includes(c));
  const rows = [];
  for (const file of index.files ?? []) {
    if (!matchesScopeFilters(file.path, options)) continue;
    if (options.domain && !(file.functionalDomains ?? []).some((d) => matchesTextOrValue(d, options.domain))) continue;
    if (options.audit && !(file.auditCategories ?? []).includes(options.audit) && categories.every((cat) => file.findings?.[cat]?.state !== "PRESENT")) continue;
    if (options.functionName) {
      const hasFn = (file.metrics?.complexity?.items ?? []).some((item) => matchesTextOrValue(findingFunctionName(item), options.functionName))
        || (file.metrics?.cognitiveComplexity?.items ?? []).some((item) => matchesTextOrValue(findingFunctionName(item), options.functionName))
        || categories.some((cat) => (file.findings?.[cat]?.items ?? []).some((item) => matchesTextOrValue(findingFunctionName(item), options.functionName)));
      if (!hasFn) continue;
    }
    if (options.status && !categories.some((cat) => matchesExactValue(file.findings?.[cat]?.state, options.status))) continue;
    const activeCategories = categories.filter((cat) => file.findings?.[cat]?.state === "PRESENT");
    const relations = options.withRelations ? resolveFileRelations(index, file.path) : null;
    rows.push({
      file: file.path,
      runtime: runtimeOfPath(file.path),
      domains: file.functionalDomains ?? [],
      auditCategories: file.auditCategories ?? [],
      activeCategories,
      coverageState: file.metrics?.coverage?.state ?? "NOT_MEASURED",
      maintainabilityState: file.metrics?.cognitiveComplexity?.state ?? "NOT_MEASURED",
      ...(relations ? { relations } : {}),
    });
  }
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

function formatRelationsSummary(relations) {
  if (!relations) return "—";
  if (relations.state === "NOT_MEASURED") return "NOT_MEASURED";
  const deps = relations.dependencies.slice(0, 2).map((d) => d.path).join(", ");
  const cons = relations.consumers.slice(0, 2).map((c) => c.path).join(", ");
  return `deps=${relations.dependencies.length}${deps ? ` (${deps})` : ""}; cons=${relations.consumers.length}${cons ? ` (${cons})` : ""}`;
}

export function formatQualityIndexQueryMarkdown(result) {
  const { provenance, pagination, filters, view, items } = result;
  const metadata = result.metadata ?? result.measurement;
  const activeFilters = Object.entries(filters)
    .filter(([, v]) => v !== null && v !== false)
    .map(([k, v]) => `${k}=${v}`)
    .join(", ") || "aucun";
  const lines = [
    `# Quality Index Query — vue \`${view}\``,
    "",
    `- SHA audité : \`${provenance.auditedHead ?? "inconnu"}\` | runId : \`${provenance.runId ?? "inconnu"}\` | provenance : **${provenance.sourceProvenance ?? "inconnu"}**`,
    `- Filtres : ${activeFilters}`,
    `- Résultats : **${pagination.returnedCount}** affichés sur **${pagination.totalMatched}** correspondances (page **${pagination.page}/${pagination.totalPages}**, limite **${pagination.limit}**)`,
    `- Complétude de page : **${pagination.exhaustive ? "EXHAUSTIVE" : "PAGINATED_TRUNCATED"}**`,
  ];
  if (metadata) {
    const statusLabel = metadata.measurementStatus ?? metadata.state ?? metadata.availability ?? "NOT_MEASURED";
    const availSuffix = metadata.availability && metadata.availability !== statusLabel ? ` | disponibilité : **${metadata.availability}**` : "";
    lines.push(`- État de mesure de la vue : **${statusLabel}**${metadata.reason ? ` (${metadata.reason})` : ""}${availSuffix}`);
  }
  lines.push("");
  if (items.length === 0) {
    lines.push("_Aucun élément correspondant aux filtres._");
  } else if (view === "findings") {
    if (result.grouping) {
      lines.push(`## Regroupement par ${result.grouping.by} (toutes les correspondances : ${result.grouping.totalMatched})`, "", "| Valeur | Findings |", "| --- | ---: |");
      for (const group of result.grouping.groups) lines.push(`| ${group.value} | ${group.count} |`);
      lines.push("");
    }
    if (filters.withRelations) {
      lines.push("| ID | Priorité | Gravité mesurée | Impact politique | Baseline | Disposition | Catégorie | Fichier | Fonction | Statut | Origine | Relations |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
      for (const item of items) {
        lines.push(`| \`${item.id}\` | ${item.priority} | ${item.severity} | ${item.policyImpact} | ${item.baselineStatus} | ${item.disposition} | ${item.category} | \`${item.file}\`${item.line ? `:L${item.line}` : ""} | ${item.function ?? "—"} | ${item.status} | ${item.origin} | ${formatRelationsSummary(item.relations)} |`);
      }
    } else {
      lines.push("| ID | Priorité | Gravité mesurée | Impact politique | Baseline | Disposition | Catégorie | Fichier | Fonction | Statut | Origine |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
      for (const item of items) {
        lines.push(`| \`${item.id}\` | ${item.priority} | ${item.severity} | ${item.policyImpact} | ${item.baselineStatus} | ${item.disposition} | ${item.category} | \`${item.file}\`${item.line ? `:L${item.line}` : ""} | ${item.function ?? "—"} | ${item.status} | ${item.origin} |`);
      }
    }
  } else {
    lines.push("```json", JSON.stringify(items, null, 2), "```");
  }
  if (pagination.truncated) {
    lines.push("", `> Résultat paginé (${pagination.returnedCount}/${pagination.totalMatched}) : ne pas interpréter cette page comme exhaustive.${pagination.hasNextPage ? ` Page suivante : \`--page=${pagination.page + 1} --limit=${pagination.limit}\`.` : ""}`);
  }
  return `${lines.join("\n")}\n`;
}
