import { resolveArchitectureEdge } from "./quality-index-architecture.mjs";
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

export const FILE_FINDING_CATEGORIES = Object.freeze([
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

export function normalizeText(value) {
  return String(value ?? "").trim().toLowerCase();
}

export function matchesExactValue(candidate, filterValue) {
  if (!filterValue) return true;
  return normalizeText(candidate) === normalizeText(filterValue);
}

export function runtimeOfPath(filePath) {
  const normalized = String(filePath ?? "");
  if (normalized.startsWith("apps/mobile/")) return "mobile";
  if (normalized.startsWith("apps/web/")) return "web";
  return "shared";
}

export function matchesScopeFilters(filePath, { runtime = null, file = null, dir = null } = {}) {
  if (runtime && runtimeOfPath(filePath) !== runtime) return false;
  if (file && !normalizeText(filePath).includes(normalizeText(file))) return false;
  if (dir) {
    const prefix = dir.replace(/\\/g, "/").replace(/\/+$/, "");
    if (!filePath.startsWith(`${prefix}/`) && filePath !== prefix) return false;
  }
  return true;
}

export function categoriesForOptions({ audit = null, category = null } = {}) {
  if (category) return [category];
  if (audit && AUDIT_TO_CATEGORIES[audit]) return AUDIT_TO_CATEGORIES[audit];
  return [...FILE_FINDING_CATEGORIES];
}

function isNewFinding(item) {
  if (item?.isNew === true
    || item?.origin === "new"
    || item?.classification === "NEW"
    || item?.delta === "NEW"
    || ["failures", "NEW_FINDING"].includes(item?.type)
    || item?.status === "NEW"
    || item?.provenance === "NEW") return true;
  return false;
}

function isDeadCodeHistory(item) {
  if (item?.classification === "historical-debt") return true;
  if ((item?.baselineId ?? null) !== null || (item?.justification ?? null) !== null) return true;
  return ["historicalActionable", "keepJustified", "resolved", "staleJustification"].includes(item?.type);
}

function isHistoricalFinding(item) {
  if (item?.isNew === false
    || item?.origin === "historical"
    || item?.historical === true
    || ["KEEP_JUSTIFIED", "KEEP_INTENTIONAL", "NO_ACTION_NOISE", "HISTORICAL"].includes(item?.classification)
    || item?.status === "HISTORICAL"
    || item?.provenance === "HISTORICAL"
    || ["above-target-informative", "reviewRatchetViolations"].includes(item?.type)
    || (item?.baselineId ?? null) !== null
    || (item?.justification ?? null) !== null) return true;
  return false;
}

export function classifyFindingOrigin(item, category = null) {
  if (isNewFinding(item)) return "new";
  if (category === "deadCode") {
    if (item?.classification === "historical-debt") return "historical";
    if ((item?.baselineId ?? null) !== null || (item?.justification ?? null) !== null) return "historical";
    if (item && Object.prototype.hasOwnProperty.call(item, "baselineId")) return "new";
    if (item?.type === "new") return "new";
    return isDeadCodeHistory(item) ? "historical" : "unknown";
  }
  return isHistoricalFinding(item) ? "historical" : "unknown";
}

export function deadCodeStatus(item, bucket) {
  if (item?.status && item.status !== "PRESENT") return item.status;
  if (hasDeadCodeState(item, "resolved")) return "RESOLVED";
  if (hasDeadCodeState(item, "keepJustified")) return "JUSTIFIED";
  if (hasDeadCodeState(item, "staleJustification")) return "STALE_JUSTIFICATION";
  if (bucket?.state === "NOT_MEASURED" || bucket?.state === "STALE_EVIDENCE") return bucket.state;
  return "ACTIVE";
}

function hasDeadCodeState(item, state) {
  const identifier = String(item?.id ?? "");
  if (state === "resolved") return item?.comparisonBucket === state || item?.type === state
    || item?.resolved === true || identifier.startsWith("dead-code:resolved:");
  if (state === "keepJustified") return item?.comparisonBucket === state || item?.type === state
    || item?.classification === "KEEP_JUSTIFIED" || item?.justification?.classification === "KEEP_JUSTIFIED"
    || (item?.justification ?? null) !== null || identifier.startsWith("dead-code:keepJustified:");
  return item?.comparisonBucket === state || item?.type === state
    || identifier.startsWith("dead-code:staleJustification:");
}

export function triagePriority(index, item, category, filePath) {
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

export function findingComparator(options) {
  const fields = [options.groupBy, options.sortBy].filter(Boolean);
  return (a, b) => {
    for (const field of fields) {
      const compared = compareFindingValues(field, a, b);
      if (compared) return compared;
    }
    return a.file.localeCompare(b.file) || a.category.localeCompare(b.category) || String(a.id).localeCompare(String(b.id));
  };
}

export function summarizeFindingGroups(items, groupBy) {
  if (!groupBy) return null;
  const key = groupBy === "policy-impact" ? "policyImpact" : groupBy === "baseline-status" ? "baselineStatus" : groupBy;
  const counts = new Map();
  for (const item of items) {
    const value = String(item[key] ?? "UNKNOWN");
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return { by: groupBy, totalMatched: items.length, groups: [...counts].map(([value, count]) => ({ value, count })) };
}

export function matchesTextOrValue(candidate, filterValue) {
  if (!filterValue) return true;
  return normalizeText(candidate).includes(normalizeText(filterValue));
}

export function resolveFileRelations(index, filePath) {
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

export function paginate(items, { page = 1, limit = 25 } = {}) {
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

function validateEnumOptions(options, effectiveView) {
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
}

function validateSortOptions(options) {
  if (options.sortBy && !FINDING_SORT_FIELDS.has(options.sortBy)) throw new Error(`Tri inconnu: '${options.sortBy}'.`);
  if (options.groupBy && !FINDING_GROUP_FIELDS.has(options.groupBy)) throw new Error(`Regroupement inconnu: '${options.groupBy}'.`);
}

function validateSupportedFilters(options, effectiveView) {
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
}

function validateSpecialViewFilters(options) {
  const specialView = options.audit === "structure" || options.category === "structure"
    ? "structure"
    : options.audit === "ui-density" || options.category === "uiDensity"
      ? "ui-density"
      : null;
  if (!specialView) return;
  const bad = ["domain", "functionName"].filter((field) => Boolean(options[field]));
  if (bad.length > 0) {
    throw new Error(`Filtre(s) non supporté(s) pour '${specialView}': ${bad.join(", ")}.`);
  }
}

export function validateQueryOptions(options, effectiveView) {
  validateEnumOptions(options, effectiveView);
  validateSortOptions(options);
  validateSupportedFilters(options, effectiveView);
  validateSpecialViewFilters(options);
}
