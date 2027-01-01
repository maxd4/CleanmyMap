import { QUALITY_CONTROL_ROUTES } from "./quality-control-inventory.mjs";
import { qualityVerdict } from "./quality-verdict.mjs";

// The catalog describes producers, including shared inputs and projections.
// Profiles select capabilities. Dependencies determine the execution order.
const definitions = {
  inventory: { internal: true, cost: "low", evidence: "git-tree" },
  "import-graph": { internal: true, dependencies: ["inventory"], scopes: ["web", "mobile"], cost: "high", evidence: "git-tree" },
  "architecture-boundary": { profiles: ["architecture", "integrity"], dependencies: ["import-graph"], scopes: ["web", "mobile"], cost: "low" },
  "public-facades": { profiles: ["architecture", "integrity"], dependencies: ["inventory"], scopes: ["web"], cost: "low" },
  "root-hygiene": { profiles: ["integrity"], dependencies: ["inventory"], cost: "low" },
  "stack-doc-drift": { profiles: ["documentation", "integrity"], dependencies: ["inventory"], cost: "low" },
  "scope-integrity": { profiles: ["architecture", "integrity"], dependencies: ["inventory"], scopes: ["web", "mobile", "node", "python", "sql"], cost: "medium" },
  "file-naming": { profiles: ["architecture", "code", "integrity"], dependencies: ["inventory"], cost: "low" },
  "path-integrity": { profiles: ["architecture", "integrity"], dependencies: ["inventory"], cost: "low" },
  cycles: { profiles: ["architecture", "code"], dependencies: ["import-graph"], scopes: ["web", "mobile"], cost: "medium" },
  structure: { profiles: ["architecture"], dependencies: ["import-graph"], scopes: ["web", "mobile"], cost: "medium" },
  modularity: { profiles: ["architecture", "debt"], dependencies: ["top-heavy", "structure", "cycles", "dead-code", "duplication", "complexity"], scopes: ["web", "mobile"], cost: "low" },
  "top-heavy": { profiles: ["architecture", "code", "complexity-top-heavy"], dependencies: ["inventory"], scopes: ["web", "mobile", "node"], cost: "medium" },
  "dead-code": { profiles: ["code"], scopes: ["web", "mobile"], cost: "high" },
  "over-fragmentation": { profiles: ["code", "architecture", "complexity-top-heavy"], afterIfPlanned: ["dead-code", "duplication"], optionalDependencies: ["dead-code", "duplication"], scopes: ["web", "mobile"], cost: "medium" },
  duplication: { profiles: ["code", "testing"], cost: "high" },
  complexity: { profiles: ["code", "ui", "complexity-top-heavy"], dependencies: ["inventory"], scopes: ["web", "mobile", "node"], cost: "medium" },
  maintainability: { profiles: ["code", "ui"], dependencies: ["complexity"], optionalDependencies: ["complexity"], scopes: ["web", "mobile", "node"], cost: "medium" },
  "type-safety": { profiles: ["code"], scopes: ["web", "mobile"], cost: "high" },
  "workspace-lint": { profiles: ["code"], scopes: ["web", "mobile"], cost: "high" },
  hotspots: { profiles: ["debt"], dependencies: ["complexity", "maintainability", "top-heavy"], cost: "medium" },
  coverage: { profiles: ["testing"], scopes: ["web", "mobile", "node", "python"], afterIfPlanned: ["duplication"], cost: "low", evidence: "attested-coverage" },
  "module-test-metrics": { profiles: ["testing"], cost: "low", evidence: "exact-sha" },
  "identical-tests": { profiles: ["testing"], dependencies: ["inventory"], cost: "medium" },
  mutation: { profiles: ["testing"], cost: "low", evidence: "exact-sha" },
  testability: { profiles: ["testing", "debt"], dependencies: ["module-test-metrics", "mutation"], cost: "low" },
  "coverage-duplication": { profiles: ["testing"], dependencies: ["coverage", "duplication"], scopes: ["web", "mobile", "node", "python"], cost: "low" },
  "ui-density": { profiles: ["ui"], cost: "medium", scopes: ["web", "mobile"] },
  "documentation-maintainability": { profiles: ["documentation", "debt"], dependencies: ["inventory"], cost: "medium" },
  "documentation-governance": { profiles: ["documentation", "integrity"], cost: "medium" },
  "reference-drift": { profiles: ["documentation", "integrity"], dependencies: ["documentation-maintainability"], cost: "low" },
  "route-drift": { profiles: ["documentation", "integrity"], cost: "medium", scopes: ["web"] },
  "quality-integrity": { profiles: ["integrity"], dependencies: ["scope-integrity", "documentation-governance"], cost: "low" },
  "debt-prioritization": { profiles: ["debt"], dependencies: ["hotspots", "testability", "maintainability"], cost: "low" },
};

export const QUALITY_PROFILES = Object.freeze(["all", "architecture", "code", "testing", "debt", "integrity", "documentation", "ui", "changed", "complexity-top-heavy"]);
const ratcheted = new Set(["architecture-boundary", "public-facades", "root-hygiene", "stack-doc-drift", "scope-integrity", "file-naming", "path-integrity", "cycles", "top-heavy", "dead-code", "duplication", "complexity", "workspace-lint", "coverage-duplication", "documentation-maintainability", "documentation-governance", "route-drift"]);
const targets = {
  "import-graph": ["application-code"], "architecture-boundary": ["application-code"], cycles: ["application-code"], structure: ["application-code"],
  modularity: ["application-code"], "top-heavy": ["top-heavy-source"], "dead-code": ["application-code"], duplication: ["code"],
  "over-fragmentation": ["application-code"],
  complexity: ["application-typescript"], maintainability: ["maintainability"], "type-safety": ["application-typed"],
  "workspace-lint": ["workspace-lint"],
  coverage: ["coverage-source"], "module-test-metrics": ["module-source"], "identical-tests": ["test"],
  mutation: ["typescript"], testability: ["module-source"], "coverage-duplication": ["coverage-source"],
  "ui-density": ["ui"], "documentation-maintainability": ["documentation", "code"],
  "documentation-governance": ["documentation", "configuration"], "reference-drift": ["documentation", "code"],
  "route-drift": ["documentation", "ui"], hotspots: ["code"], "debt-prioritization": ["code", "documentation"],
};
// Only these engines can measure independent files without losing their contract.
const selectedFileProducers = new Set(["file-naming", "top-heavy", "complexity", "maintainability", "type-safety", "workspace-lint", "identical-tests", "ui-density"]);
export const QUALITY_CATALOG = Object.freeze(Object.fromEntries(Object.entries(definitions).map(([id, entry]) => [id, Object.freeze({
  id,
  general: true,
  internal: false,
  dependencies: [],
  profiles: [],
  scopes: ["web", "mobile", "node", "python", "sql"],
  policy: ratcheted.has(id) ? "existing-policy" : "informational",
  evidence: "producer-report",
  nativeControl: QUALITY_CONTROL_ROUTES[id] ?? null,
  targets: targets[id] ?? ["any"],
  selectionMode: selectedFileProducers.has(id) ? "SELECTED_FILES" : "GLOBAL",
  scopeSpecific: Object.hasOwn(entry, "scopes"),
  ...entry,
})])));

export function planQualityAudit(profile, { catalog = QUALITY_CATALOG, scope = "all" } = {}) {
  if (!QUALITY_PROFILES.includes(profile) && !catalog[profile]) throw new Error(`Unknown quality audit: ${profile}`);
  const requested = QUALITY_PROFILES.includes(profile)
    ? Object.values(catalog).filter((entry) => entry.general && !entry.internal && (profile === "all" || profile === "changed" || entry.profiles.includes(profile))).map((entry) => entry.id)
    : [profile];
  const ordered = [];
  // Shared inputs may enrich a producer when already requested, without adding
  // expensive analyses to standalone profiles.
  const needed = new Set();
  function include(id) {
    if (needed.has(id)) return;
    const entry = catalog[id];
    if (!entry) throw new Error(`Unknown quality producer dependency: ${id}`);
    needed.add(id);
    for (const dependency of entry.dependencies) include(dependency);
  }
  if (catalog.inventory) include("inventory");
  for (const id of requested) include(id);
  const visiting = new Set();
  const visited = new Set();
  function visit(id) {
    if (visited.has(id)) return;
    if (visiting.has(id)) throw new Error(`Quality producer dependency cycle: ${id}`);
    const entry = catalog[id];
    if (!entry) throw new Error(`Unknown quality producer dependency: ${id}`);
    visiting.add(id);
    for (const dependency of entry.afterIfPlanned ?? []) {
      if (!catalog[dependency]) throw new Error(`Unknown quality producer dependency: ${dependency}`);
      if (needed.has(dependency)) visit(dependency);
    }
    for (const dependency of entry.dependencies) visit(dependency);
    visiting.delete(id);
    visited.add(id);
    const uiScope = profile !== "ui" || ["all", "web", "mobile"].includes(scope);
    ordered.push({ ...entry, applicable: uiScope && (scope === "all" || entry.scopes.includes(scope)) });
  }
  if (catalog.inventory) visit("inventory");
  for (const id of requested) visit(id);
  return { profile, requested, ordered };
}

export function qualityMeasurementStatus(result) {
  if (!result || result.error || result.executionStatus === "FAIL") return "NOT_MEASURED";
  const status = result.measurementStatus;
  if (["EXCLUDED_JUSTIFIED", "NOT_APPLICABLE"].includes(status) && !result.reason) return "NOT_MEASURED";
  if (["EXCLUDED_JUSTIFIED", "NOT_APPLICABLE"].includes(status)) return status;
  if (result.status === "NOT_RUN" || status === "NOT_RUN") return "NOT_RUN";
  if (["NOT_MEASURED", "SKIPPED_BY_POLICY", "MEASUREMENT_FAILED"].includes(result.status)) return "NOT_MEASURED";
  if (status === "MEASUREMENT_FAILED") return "NOT_MEASURED";
  if (["MEASURED", "MEASURED_NOT_RATCHETED", "EXCLUDED_JUSTIFIED", "NOT_APPLICABLE", "STALE", "PARTIAL", "NOT_MEASURED"].includes(status)) return status;
  if (["MIXED", "MEASURED_WITH_LIMITS"].includes(status)) return "PARTIAL";
  return "NOT_MEASURED";
}

export function isCompleteQualityMeasurement(status) {
  return ["MEASURED", "MEASURED_NOT_RATCHETED", "EXCLUDED_JUSTIFIED", "NOT_APPLICABLE"].includes(status);
}

export function normalizeProducerError(error) {
  if (error instanceof Error) {
    const name = typeof error.name === "string" && error.name.trim() ? error.name.trim() : "Error";
    const message = typeof error.message === "string" && error.message.trim()
      ? error.message
      : `${name} was thrown without a message.`;
    return { name, message, code: error.code ?? null };
  }
  if (typeof error === "string") {
    return { name: "NonErrorThrown", message: error.trim() || "Producer threw an empty string.", code: null };
  }
  if (error === undefined) return { name: "NonErrorThrown", message: "Producer threw undefined (non-Error value).", code: null };
  if (error === null) return { name: "NonErrorThrown", message: "Producer threw null (non-Error value).", code: null };
  return { name: "NonErrorThrown", message: `Producer threw a non-Error value of type ${typeof error}.`, code: null };
}

async function runQualityProducer(producer, execute, context, results) {
  try {
    const result = await execute(producer.id, { ...context, results, producer });
    if (!result || typeof result !== "object") throw new Error("Producer returned no report");
    return result;
  } catch (error) {
    const normalizedError = normalizeProducerError(error);
    return { status: "FAIL", executionStatus: "FAIL", measurementStatus: "NOT_MEASURED", error: normalizedError,
      resources: error instanceof Error ? error.resources ?? null : null };
  }
}

export async function executeQualityPlan(plan, execute, context = {}) {
  const results = new Map();
  for (const producer of plan.ordered) {
    const started = performance.now();
    const memoryBefore = process.memoryUsage();
    let result;
    const unavailable = producer.dependencies.filter((id) => !results.has(id) || results.get(id).executionStatus === "FAIL");
    const emptySelection = producer.dependencies.some((id) => results.get(id)?.reason === "EMPTY_SELECTION");
    if (context.fast && ["type-safety", "workspace-lint"].includes(producer.id)) result = {
      status: "NOT_RUN", executionStatus: "NOT_RUN", measurementStatus: "NOT_RUN", reason: "FAST_MODE_OMITS_SLOW_PRODUCER",
    };
    else if (!producer.applicable) result = { measurementStatus: "EXCLUDED_JUSTIFIED", reason: "OUTSIDE_PRODUCER_SCOPE" };
    else if (unavailable.length) result = { executionStatus: "FAIL", measurementStatus: "NOT_MEASURED", error: `Dependency failed: ${unavailable.join(", ")}` };
    else if (emptySelection) result = { measurementStatus: "EXCLUDED_JUSTIFIED", reason: "EMPTY_SELECTION" };
    else if (producer.dependencies.some((id) => results.get(id).measurementStatus === "EXCLUDED_JUSTIFIED" && !producer.optionalDependencies?.includes(id))) {
      result = { measurementStatus: "NOT_MEASURED", reason: "REQUIRED_DEPENDENCY_EXCLUDED" };
    }
    else {
      result = await runQualityProducer(producer, execute, context, results);
    }
    let measurementStatus = qualityMeasurementStatus(result);
    const incompleteDependencies = producer.dependencies.flatMap((id) => {
      const dependency = results.get(id);
      if (!dependency || isCompleteQualityMeasurement(dependency.measurementStatus)
        && (dependency.measurementStatus !== "EXCLUDED_JUSTIFIED" || producer.optionalDependencies?.includes(id))) return [];
      return [{ id, measurementStatus: dependency.measurementStatus }];
    });
    if (incompleteDependencies.length && isCompleteQualityMeasurement(measurementStatus) && measurementStatus !== "EXCLUDED_JUSTIFIED") {
      measurementStatus = "PARTIAL";
    }
    const verdict = qualityVerdict(result, { measurementStatus, complete: isCompleteQualityMeasurement(measurementStatus), informational: producer.policy === "informational" || producer.internal });
    if (verdict.executionStatus === "FAIL") measurementStatus = "NOT_MEASURED";
    results.set(producer.id, { ...result, ...verdict, measurementStatus,
      resources: { parentRssBeforeBytes: memoryBefore.rss, parentRssAfterBytes: process.memoryUsage().rss, parentLifetimeMaxRssBytes: process.resourceUsage().maxRSS * 1024, child: result.resources ?? null },
      ...(incompleteDependencies.length ? { incompleteDependencies } : {}), durationMs: Math.round(performance.now() - started) });
  }
  return results;
}
