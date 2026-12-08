import { COVERAGE_ENFORCEMENT_POLICY, COVERAGE_RISK_FAMILIES, classifyCoverageFile, isInstrumentableCoveragePath } from "../checks/coverage-policy.mjs";
import { resolveArchitectureEdge } from "./quality-index-architecture.mjs";

const METRICS = Object.freeze(["statements", "branches", "functions", "lines"]);
const RUNTIME_PREFIXES = Object.freeze({ web: "apps/web/", mobile: "apps/mobile/" });

function fileMeasurement(file) {
  const coverage = file?.metrics?.coverage;
  const item = coverage?.items?.[0];
  return item?.metrics ? { ...item, state: item.state ?? coverage.state } : null;
}

function aggregate(files) {
  return Object.fromEntries(METRICS.map((name) => {
    const rows = files.map((file) => fileMeasurement(file)?.metrics?.[name]).filter((row) => Number.isInteger(row?.covered) && Number.isInteger(row?.total));
    const covered = rows.reduce((sum, row) => sum + row.covered, 0);
    const total = rows.reduce((sum, row) => sum + row.total, 0);
    return [name, total > 0 ? { covered, total, uncovered: total - covered, pct: Number((100 * covered / total).toFixed(2)), state: "MEASURED" } : { covered: null, total: null, uncovered: null, pct: null, state: "METRIC_UNAVAILABLE" }];
  }));
}

function scopeOf(filePath) {
  return filePath.startsWith("apps/mobile/") ? "mobile" : filePath.startsWith("apps/web/src/") ? "web" : null;
}

function domainParts(domain) {
  const [domainName = "unclassified", ...rest] = String(domain ?? "unclassified").split("/");
  return { domain: domainName, subdomain: rest.join("/") || "root" };
}

function compactRelation(edge, direction) {
  return { path: direction === "dependency" ? edge.to : edge.from, domain: direction === "dependency" ? edge.toDomain : edge.fromDomain, kind: edge.kind, sourceKind: edge.sourceKind, line: edge.line };
}

function targetFor(filePath, runtime) {
  if (runtime === "mobile") return { family: "mobile", target: COVERAGE_ENFORCEMENT_POLICY.scopes.mobile.minimum };
  const classification = classifyCoverageFile(filePath.replace(/^apps\/web\//, ""));
  const family = classification.domain ?? "unclassified";
  return { family, target: COVERAGE_RISK_FAMILIES[family]?.target ?? COVERAGE_RISK_FAMILIES.unclassified.target };
}

function catalogSummary(zones) {
  return {
    zones: zones.length,
    files: zones.reduce((sum, item) => sum + item.files.length, 0),
    measuredFiles: zones.reduce((sum, item) => sum + item.files.filter((file) => ["ZERO", "PARTIAL", "COMPLETE"].includes(file.state)).length, 0),
    unmeasuredFiles: zones.reduce((sum, item) => sum + item.files.filter((file) => ["UNMEASURED", "NOT_IN_REPORT"].includes(file.state)).length, 0),
    outOfInstrumentationFiles: zones.reduce((sum, item) => sum + item.files.filter((file) => file.state === "OUT_OF_INSTRUMENTATION").length, 0),
  };
}

function testAttributionState(architecture, candidateSha) {
  const provenance = architecture?.provenance;
  const graphSha = architecture?.gitSha ?? provenance?.gitRef;
  if (architecture?.state !== "PRESENT" || provenance?.verified !== true
    || !candidateSha || graphSha !== candidateSha || provenance.gitRef !== candidateSha
    || !Number.isInteger(architecture?.graphSummary?.unresolvedInternalImports)) {
    return { state: "UNVERIFIED", unresolvedInternalImports: architecture?.graphSummary?.unresolvedInternalImports ?? null };
  }
  const unresolvedInternalImports = architecture.graphSummary.unresolvedInternalImports;
  return { state: unresolvedInternalImports > 0 ? "INCOMPLETE" : "COMPLETE", unresolvedInternalImports };
}

function statusFor(file, candidateSha) {
  if (!file.instrumentable) return "OUT_OF_INSTRUMENTATION";
  const measurement = fileMeasurement(file);
  if (!measurement) return file?.metrics?.coverage?.state === "NOT_MEASURED" ? "UNMEASURED" : "NOT_IN_REPORT";
  if (candidateSha && measurement.provenance?.auditedSha && measurement.provenance.auditedSha !== candidateSha) return "STALE_EVIDENCE";
  if (measurement.state === "STALE_EVIDENCE") return "STALE_EVIDENCE";
  if (measurement.state !== "MEASURED") return "EVIDENCE_UNVERIFIED";
  const values = METRICS.map((name) => measurement.metrics[name]).filter((metric) => Number.isInteger(metric?.total) && metric.total > 0);
  if (values.length === 0) return "METRIC_UNAVAILABLE";
  return values.every((metric) => metric.covered === 0) ? "ZERO" : values.some((metric) => metric.covered < metric.total) ? "PARTIAL" : "COMPLETE";
}

function zoneFor({ id, runtime, domain, subdomain, files, candidateSha, architecture, testAttribution }) {
  const architectureFileByPath = new Map((architecture?.files ?? []).map((item) => [item.path, item]));
  const resolveEdges = (edges) => (edges ?? []).map((edge) => resolveArchitectureEdge(architecture, edge)).filter(Boolean);
  const members = files.map((file) => {
    const measurement = fileMeasurement(file);
    const runtimePath = file.path.replace(RUNTIME_PREFIXES[runtime], "");
    const instrumentable = isInstrumentableCoveragePath(runtimePath, { scope: runtime });
    const targetInfo = targetFor(file.path, runtime);
    const deficits = Object.fromEntries(METRICS.map((metric) => {
      const target = targetInfo.target?.[metric] ?? null;
      const value = measurement?.metrics?.[metric] ?? null;
      return [metric, { targetPct: target, pct: value?.pct ?? null, deficitPct: Number.isFinite(target) && Number.isFinite(value?.pct) ? Number(Math.max(0, target - value.pct).toFixed(2)) : null }];
    }));
    const archFile = file.architecture?.relations ? file.architecture : architectureFileByPath.get(file.path);
    const dependencies = resolveEdges(archFile?.relations?.dependencies);
    const dependents = resolveEdges(archFile?.relations?.dependents);
    const projected = { ...file, instrumentable };
    return { path: file.path, instrumentable, state: statusFor(projected, candidateSha), riskFamily: targetInfo.family, targets: targetInfo.target, metrics: measurement?.metrics ?? null, deficits, locations: { statements: measurement?.uncoveredStatements ?? null, functions: measurement?.uncoveredFunctions ?? null, branches: measurement?.uncoveredBranchesDetailed ?? null, lines: measurement?.uncoveredLines ?? null }, symbols: measurement?.uncoveredFunctions ?? [], tests: [...dependencies, ...dependents].filter((edge) => edge.sourceKind === "test").map((edge) => ({ path: edge.from === file.path ? edge.to : edge.from, kind: edge.kind })).sort((a, b) => a.path.localeCompare(b.path)), consumers: dependents.map((edge) => compactRelation(edge, "consumer")), dependencies: dependencies.map((edge) => compactRelation(edge, "dependency")), provenance: measurement?.provenance ?? { auditedSha: null, evidenceState: file.metrics?.coverage?.detail ?? file.metrics?.coverage?.state ?? "NOT_MEASURED" } };
  });
  const sharedDependencyPaths = new Set();
  for (const sourceFile of files) {
    const archFile = sourceFile.architecture?.relations ? sourceFile.architecture : architectureFileByPath.get(sourceFile.path);
    const dependencies = resolveEdges(archFile?.relations?.dependencies);
    for (const edge of dependencies.filter((dependency) => dependency.crossDomain)) {
      const dependent = edge.to;
      const targetFile = architectureFileByPath.get(dependent);
      const consumingDomains = new Set(resolveEdges(targetFile?.relations?.dependents).map((dep) => dep.fromDomain).filter(Boolean));
      if (consumingDomains.size > 1) sharedDependencyPaths.add(dependent);
    }
  }
  const evidenceStates = [...new Set(members.map((member) => member.state))];
  const zoneState = evidenceStates.includes("STALE_EVIDENCE") ? "STALE_EVIDENCE" : evidenceStates.includes("EVIDENCE_UNVERIFIED") ? "EVIDENCE_UNVERIFIED" : members.some((member) => member.state === "ZERO" || member.state === "PARTIAL") ? "DEFICIT" : members.every((member) => ["UNMEASURED", "NOT_IN_REPORT", "OUT_OF_INSTRUMENTATION"].includes(member.state)) ? "UNMEASURED" : members.every((member) => member.state === "METRIC_UNAVAILABLE") ? "METRIC_UNAVAILABLE" : "OBSERVED";
  return { id, runtime, domain, subdomain, state: zoneState, testAttribution, metrics: aggregate(files), files: members, sharedDependencies: [...sharedDependencyPaths].sort(), criticalDeficits: members.flatMap((member) => Object.entries(member.deficits).filter(([, value]) => value.deficitPct !== null && value.deficitPct > 0).map(([metric, value]) => ({ path: member.path, metric, targetPct: value.targetPct, observedPct: value.pct, deficitPct: value.deficitPct }))).sort((a, b) => b.deficitPct - a.deficitPct || a.path.localeCompare(b.path)), provenance: { candidateSha, indexSha: candidateSha, evidence: evidenceStates } };
}

export function buildCoverageZoneCatalog(index, { runtime = null, domain = null, subdomain = null, zone = null } = {}) {
  if (!index || !Array.isArray(index.files) || !index.architecture) throw new Error("Le catalogue de zones exige un quality-index avec graphe architectural et inventaire de fichiers.");
  const domains = new Map();
  for (const architectureDomain of index.architecture.domains ?? []) {
    const parts = domainParts(architectureDomain.domain);
    for (const filePath of architectureDomain.files ?? []) {
      const fileRuntime = scopeOf(filePath);
      if (!fileRuntime) continue;
      const key = `${fileRuntime}:${parts.domain}:${parts.subdomain}`;
      if (!domains.has(key)) domains.set(key, { runtime: fileRuntime, ...parts, files: [] });
      const file = index.files.find((entry) => entry.path === filePath);
      if (file && !/\.(?:test|spec)\./.test(filePath)) domains.get(key).files.push(file);
    }
  }
  const assigned = new Set([...domains.values()].flatMap((entry) => entry.files.map((file) => file.path)));
  for (const file of index.files) {
    const fileRuntime = scopeOf(file.path);
    if (!fileRuntime || assigned.has(file.path) || /\.(?:test|spec)\.[^.]+$/.test(file.path)) continue;
    const relative = file.path.replace(RUNTIME_PREFIXES[fileRuntime], "");
    if (!isInstrumentableCoveragePath(relative, { scope: fileRuntime })) continue;
    const key = `${fileRuntime}:unclassified:unmapped`;
    if (!domains.has(key)) domains.set(key, { runtime: fileRuntime, domain: "unclassified", subdomain: "unmapped", files: [] });
    domains.get(key).files.push(file);
  }
  const candidateSha = index.auditedHead ?? index.metadata?.auditedSha ?? index.auditedSha ?? null;
  const testAttribution = testAttributionState(index.architecture, candidateSha);
  const allZones = [...domains.entries()].map(([id, value]) => zoneFor({ id, ...value, candidateSha, architecture: index.architecture, testAttribution }));
  const allContractGroups = buildContractGroups(allZones);
  let zones = allZones;
  if (runtime) zones = zones.filter((item) => item.runtime === runtime);
  if (domain) zones = zones.filter((item) => item.domain === domain);
  if (subdomain) zones = zones.filter((item) => item.subdomain === subdomain);
  if (zone) zones = zones.filter((item) => item.id === zone);
  zones.sort((a, b) => severityRank(a) - severityRank(b) || b.criticalDeficits.length - a.criticalDeficits.length || a.id.localeCompare(b.id));
  const selectedPaths = new Set(zones.flatMap((entry) => entry.files.map((file) => file.path)));
  return { schemaVersion: 1, kind: "cleanmymap-coverage-zone-catalog", enforcement: "INFORMATIONAL_ONLY", candidateSha, provenance: index.provenance ?? null, testAttribution, zones, contractGroups: allContractGroups.filter((group) => group.participants.some((file) => selectedPaths.has(file.path))), summary: catalogSummary(zones) };
}

export function filterCoverageZoneCatalog(catalog, { runtime = null, domain = null, subdomain = null, zone = null } = {}) {
  if (catalog?.kind !== "cleanmymap-coverage-zone-catalog" || !Array.isArray(catalog.zones)) {
    throw new Error("Catalogue de zones invalide.");
  }
  const zones = catalog.zones.filter((item) => (!runtime || item.runtime === runtime)
    && (!domain || item.domain === domain)
    && (!subdomain || item.subdomain === subdomain)
    && (!zone || item.id === zone));
  const selectedPaths = new Set(zones.flatMap((item) => item.files.map((file) => file.path)));
  return {
    ...catalog,
    zones,
    contractGroups: catalog.contractGroups.filter((group) => group.participants.some((file) => selectedPaths.has(file.path))),
    summary: catalogSummary(zones),
  };
}

export function buildCoverageZoneIndex({ candidateSha, architecture, coverage, inventory, sources = {} } = {}) {
  if (!/^[0-9a-f]{40}$/i.test(candidateSha ?? "")) throw new Error("Le catalogue de zones exige un SHA candidat complet.");
  if (!architecture || !Array.isArray(architecture.files) || !Array.isArray(architecture.domains)) {
    throw new Error("Le catalogue de zones exige le graphe architectural du candidat.");
  }
  if (!Array.isArray(inventory)) throw new Error("Le catalogue de zones exige un inventaire de fichiers.");
  const measuredFiles = new Map((coverage?.scopes ?? []).flatMap((scope) => (scope.files ?? []).map((file) => [file.path, { ...file, scope: scope.scope, scopeState: scope.state, scopeProvenance: scope.provenance }])));
  const architectureFiles = new Map(architecture.files.map((file) => [file.path, file]));
  return {
    schemaVersion: 1,
    kind: "coverage-zone-source-projection",
    auditedHead: candidateSha,
    architecture: {
      ...architecture,
      ...(architecture.gitSha === candidateSha && architecture.provenance?.verified === true
        ? { state: "PRESENT" }
        : { state: "UNVERIFIED" }),
      files: architecture.files,
      domains: architecture.domains,
    },
    files: inventory.map((filePath) => {
      const measurement = measuredFiles.get(filePath) ?? null;
      const architectureFile = architectureFiles.get(filePath) ?? null;
      return {
        path: filePath,
        architecture: architectureFile,
        instrumentable: isInstrumentableCoveragePath(filePath.replace(/^apps\/(?:web|mobile)\//, ""), { scope: filePath.startsWith("apps/mobile/") ? "mobile" : "web" }),
        metrics: { coverage: measurement ? {
          state: measurement.state,
          items: [{
            state: measurement.state,
            metrics: measurement.metrics,
            uncoveredBranches: measurement.uncoveredBranches,
            uncoveredBranchLines: measurement.uncoveredBranchLines,
            uncoveredLines: measurement.uncoveredLines ?? null,
            uncoveredStatements: measurement.uncoveredStatements ?? null,
            uncoveredFunctions: measurement.uncoveredDetailedFunctions ?? measurement.uncoveredFunctions ?? null,
            uncoveredBranchesDetailed: measurement.uncoveredDetailedBranches ?? null,
            provenance: { ...(measurement.provenance ?? {}), auditedSha: measurement.scopeProvenance?.auditedSha ?? coverage?.auditedSha ?? null },
          }],
        } : { state: "NOT_MEASURED", detail: sources.coverage?.detail ?? "NO_FRESH_COVERAGE_REPORT", items: [] } },
      };
    }),
    provenance: {
      candidateSha,
      inventory: sources.inventory ?? { state: "UNSPECIFIED" },
      architecture: sources.architecture ?? { state: "UNSPECIFIED" },
      coverage: sources.coverage ?? { state: "NOT_MEASURED" },
    },
  };
}

function severityRank(zone) { return zone.state === "STALE_EVIDENCE" ? 0 : zone.state === "DEFICIT" ? 1 : zone.state === "UNMEASURED" ? 2 : 3; }

function buildContractGroups(zones) {
  const byTest = new Map();
  for (const zone of zones) for (const file of zone.files) for (const test of file.tests) {
    const key = `${zone.runtime}:${test.path}`;
    if (!byTest.has(key)) byTest.set(key, { runtime: zone.runtime, test: test.path, participants: new Map() });
    byTest.get(key).participants.set(file.path, { path: file.path, domain: zone.domain, subdomain: zone.subdomain });
  }
  return [...byTest.values()].filter((group) => group.participants.size > 1)
    .map((group) => ({ id: `contract:${group.runtime}:${group.test}`, runtime: group.runtime, evidence: "shared direct test consumer", test: group.test, participants: [...group.participants.values()].sort((a, b) => a.path.localeCompare(b.path)) }))
    .sort((a, b) => a.id.localeCompare(b.id));
}
