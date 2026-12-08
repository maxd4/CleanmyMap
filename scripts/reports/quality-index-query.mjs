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
});

const ALL_FINDING_CATEGORIES = Object.freeze([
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

function normalizeText(value) {
  return String(value ?? "").trim().toLowerCase();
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
  return [...ALL_FINDING_CATEGORIES];
}

function findingOrigin(item) {
  if (item?.isNew === true || item?.origin === "new" || item?.classification === "NEW" || item?.delta === "NEW") {
    return "new";
  }
  if (item?.isNew === false || item?.origin === "historical" || item?.historical === true || item?.classification === "KEEP_JUSTIFIED" || item?.classification === "HISTORICAL") {
    return "historical";
  }
  return item?.status === "NEW" ? "new" : "historical";
}

function findingSeverity(category, item) {
  return item?.severity ?? item?.level ?? item?.priority ?? item?.status ?? item?.state ?? category;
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
  if (!architecture) return { dependencies: [], consumers: [] };
  const archFile = (architecture.files ?? []).find((entry) => entry.path === filePath);
  const inlineFile = (index.files ?? []).find((entry) => entry.path === filePath)?.architecture;
  const rawDeps = archFile?.relations?.dependencies ?? inlineFile?.relations?.dependencies ?? [];
  const rawConsumers = archFile?.relations?.dependents ?? inlineFile?.relations?.dependents ?? [];
  const resolveList = (list, direction) => list
    .map((entry) => {
      try {
        return resolveArchitectureEdge(architecture, entry);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .map((edge) => ({
      id: edge.id ?? null,
      path: direction === "dependency" ? edge.to : edge.from,
      domain: direction === "dependency" ? edge.toDomain : edge.fromDomain,
      kind: edge.kind,
      sourceKind: edge.sourceKind,
      line: edge.line,
    }));
  return {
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
      truncated: totalMatched > slice.length || safePage > 1,
      exhaustive: totalMatched === slice.length && safePage === 1,
      hasNextPage: start + slice.length < totalMatched,
      hasPreviousPage: safePage > 1 && totalMatched > 0,
    },
  };
}

function collectFindings(index, options) {
  const categories = categoriesForOptions(options);
  const rows = [];
  for (const file of index.files ?? []) {
    if (!matchesScopeFilters(file.path, options)) continue;
    if (options.domain && !(file.functionalDomains ?? []).some((d) => matchesTextOrValue(d, options.domain))) continue;
    const relations = options.withRelations ? resolveFileRelations(index, file.path) : null;
    for (const cat of categories) {
      const bucket = file.findings?.[cat];
      if (!bucket || (bucket.state !== "PRESENT" && bucket.state !== "STALE_EVIDENCE" && bucket.state !== "NOT_MEASURED")) continue;
      if (bucket.state === "NOT_MEASURED" && !options.status) continue;
      for (const item of bucket.items ?? []) {
        const fn = findingFunctionName(item);
        const sev = findingSeverity(cat, item);
        const orig = findingOrigin(item);
        const status = item?.status ?? item?.state ?? bucket.state;
        if (options.functionName && !matchesTextOrValue(fn, options.functionName)) continue;
        if (options.severity && !matchesTextOrValue(sev, options.severity) && !matchesTextOrValue(status, options.severity)) continue;
        if (options.status && !matchesTextOrValue(status, options.status) && !matchesTextOrValue(bucket.state, options.status)) continue;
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
          status,
          origin: orig,
          detail: item?.message ?? item?.reason ?? item?.classification ?? item?.metric ?? null,
          ...(relations ? { relations } : {}),
        });
      }
    }
  }
  rows.sort((a, b) => a.file.localeCompare(b.file) || a.category.localeCompare(b.category) || String(a.id).localeCompare(String(b.id)));
  return rows;
}

function collectFiles(index, options) {
  const categories = categoriesForOptions(options);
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
    const activeCategories = categories.filter((cat) => file.findings?.[cat]?.state === "PRESENT");
    if (options.status && !categories.some((cat) => matchesTextOrValue(file.findings?.[cat]?.state, options.status))) continue;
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
  let allItems = [];
  if (view === "files") allItems = collectFiles(index, options);
  else if (view === "groups") allItems = collectGroups(index, options);
  else if (view === "relations") allItems = collectRelations(index, options);
  else if (view === "coverage") allItems = collectFiles(index, { ...options, category: null }).map((row) => ({ file: row.file, runtime: row.runtime, domains: row.domains, coverageState: row.coverageState }));
  else if (view === "testability") allItems = (index.audits?.testability?.domains ?? []).filter((d) => !options.domain || matchesTextOrValue(d.domain ?? d.id, options.domain));
  else if (view === "maintainability") allItems = collectFiles(index, { ...options, category: null }).filter((row) => row.maintainabilityState !== "NOT_MEASURED" || options.status === "NOT_MEASURED");
  else if (view === "evolution") allItems = collectEvolution(index, options);
  else allItems = collectFindings(index, options);

  const paged = paginate(allItems, options);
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
      withRelations: Boolean(options.withRelations),
    },
    pagination: paged.pagination,
    items: paged.items,
  };
}

export function formatQualityIndexQueryMarkdown(result) {
  const { provenance, pagination, filters, view, items } = result;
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
    "",
  ];
  if (items.length === 0) {
    lines.push("_Aucun élément correspondant aux filtres._");
  } else if (view === "findings") {
    lines.push("| ID | Catégorie | Fichier | Fonction | Gravité / Statut | Origine |", "| --- | --- | --- | --- | --- | --- |");
    for (const item of items) {
      lines.push(`| \`${item.id}\` | ${item.category} | \`${item.file}\`${item.line ? `:L${item.line}` : ""} | ${item.function ?? "—"} | ${item.severity} / ${item.status} | ${item.origin} |`);
    }
  } else {
    lines.push("```json", JSON.stringify(items, null, 2), "```");
  }
  if (pagination.truncated) {
    lines.push("", `> Résultat paginé (${pagination.returnedCount}/${pagination.totalMatched}) : ne pas interpréter cette page comme exhaustive.${pagination.hasNextPage ? ` Page suivante : \`--page=${pagination.page + 1} --limit=${pagination.limit}\`.` : ""}`);
  }
  return `${lines.join("\n")}\n`;
}
