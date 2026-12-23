import { findingId } from "../checks/dead-code-policy.mjs";
import fs from "node:fs";
import path from "node:path";
import { DUPLICATION_SCOPES, nativeBaselineFingerprintCount } from "../checks/duplication-policy.mjs";

const BASELINES = new Set(["NEW", "HISTORICAL", "NOT_APPLICABLE", "UNKNOWN"]);
const IMPACTS = new Set(["BLOCKING", "WARNING", "INFORMATIONAL", "UNKNOWN"]);
const EXCLUDED = new Set(["JUSTIFIED", "FALSE_POSITIVE", "INFORMATIONAL"]);
const WITHOUT_BASELINE = new Set(["maintainability", "type-safety", "ui-density", "documentation-maintainability",
  "coverage", "hotspots", "testability", "debt-prioritization"]);
const known = (set, value, fallback) => set.has(value) ? value : fallback;
const deadCodeContexts = new WeakMap();
const duplicationContexts = new WeakMap();
const boundaryContexts = new WeakMap();
const complexityContexts = new WeakMap();
function complexityBaselineKeys(result) {
  if (!complexityContexts.has(result)) {
    complexityContexts.set(result, new Set(result.baseline.entries.map((entry) =>
      `${entry.metric}:${entry.path}:${entry.functionIdentity}`)));
  }
  return complexityContexts.get(result);
}

// Capture the same native baseline files around the synchronous detector.
// Changed, missing or malformed inputs leave membership unverified.
export function captureDuplicationBaselines(root) {
  try {
    return Object.fromEntries(Object.keys(DUPLICATION_SCOPES).map((scope) => {
      const name = scope === "fixtures/data" ? "data" : scope;
      const bytes = fs.readFileSync(path.join(root, "scripts/checks", `duplication-${name}-baseline.json`));
      nativeBaselineFingerprintCount(JSON.parse(bytes));
      return [scope, bytes];
    }));
  } catch {
    return null;
  }
}

export function attachDuplicationBaselines(result, before, after) {
  if (!before || !after || Object.keys(before).some((scope) => !after[scope]?.equals(before[scope]))) return result;
  const qualificationBaselines = {};
  for (const entry of result.results ?? []) {
    if (!before[entry.scopeName] || entry.execution?.status !== "PASS" || !(entry.fingerprints instanceof Set)) continue;
    const baseline = JSON.parse(before[entry.scopeName]).fingerprints;
    qualificationBaselines[entry.scopeName] = [...entry.fingerprints].filter((fingerprint) => Object.hasOwn(baseline, fingerprint));
  }
  return { ...result, qualificationBaselines };
}

function duplicationContext(result) {
  if (!duplicationContexts.has(result)) {
    const registry = result.justificationReport;
    const justifications = new Set(["KEEP_INTENTIONAL", "NO_ACTION_NOISE"].flatMap((kind) => registry?.classifications?.[kind] ?? []));
    for (const stale of registry?.stale ?? []) justifications.delete(stale);
    duplicationContexts.set(result, {
      baselines: Object.fromEntries(Object.entries(result.qualificationBaselines ?? {}).map(([scope, fingerprints]) => [scope, new Set(fingerprints)])),
      entries: new Map((result.results ?? []).map((entry) => [entry.scopeName, entry])),
      justifications,
    });
  }
  return duplicationContexts.get(result);
}

function deadCodeContext(result) {
  if (!deadCodeContexts.has(result)) {
    deadCodeContexts.set(result, {
      historical: new Set((result.baseline?.findings ?? []).map((entry) => entry.id)),
      added: new Set((result.comparison?.newFindings ?? []).map(findingId)),
      justified: new Set((result.comparison?.keepJustifiedFindings ?? []).map(findingId)),
      registry: new Map((result.justifications?.justifications ?? []).map((entry) => [entry.id, entry])),
    });
  }
  return deadCodeContexts.get(result);
}

// Qualification is separate from finding identity. Only native comparisons and
// validated registries establish baseline membership or an exception.
export function qualifyQualityFinding(finding, producer, result = {}) {
  const native = finding.qualification ?? {};
  const q = {
    baselineStatus: known(BASELINES, native.baselineStatus, "UNKNOWN"),
    policyImpact: known(IMPACTS, native.policyImpact, "UNKNOWN"),
    disposition: ["ACTIONABLE", "INFORMATIONAL"].includes(native.disposition)
      ? native.disposition : "UNCLASSIFIED",
    ratchetViolation: typeof native.ratchetViolation === "boolean" ? native.ratchetViolation : null,
    justificationRef: null,
  };
  if (q.baselineStatus === "UNKNOWN" && WITHOUT_BASELINE.has(producer)) q.baselineStatus = "NOT_APPLICABLE";
  if (producer === "maintainability" && finding.file && finding.ruleId) {
    q.disposition = "ACTIONABLE";
    q.policyImpact = ["WARNING", "warning"].includes(finding.severity) ? "WARNING" : "INFORMATIONAL";
    q.ratchetViolation = false;
  }
  if (["public-facades", "root-hygiene", "stack-doc-drift"].includes(producer)) {
    q.baselineStatus = "NOT_APPLICABLE";
    q.policyImpact = "BLOCKING";
    q.disposition = "ACTIONABLE";
    q.ratchetViolation = false;
  }
  if (producer === "architecture-boundary" && finding.signature && result.boundary) {
    const boundary = result.boundary;
    if (!boundaryContexts.has(boundary)) boundaryContexts.set(boundary, {
      added: new Set([...(boundary.newViolations ?? []), ...(boundary.reintroduced ?? [])].map((entry) => entry.signature)),
      exceptions: new Map((boundary.historicalExceptions ?? []).map((entry) => [entry.signature, entry])),
    });
    const context = boundaryContexts.get(boundary);
    const added = context.added.has(finding.signature);
    const exception = context.exceptions.get(finding.signature);
    if (added) {
      q.baselineStatus = "NEW";
      q.policyImpact = "BLOCKING";
      q.disposition = "ACTIONABLE";
      q.ratchetViolation = false;
    } else if (exception && Array.isArray(boundary.registryValidation) && !boundary.registryValidation.length
      && typeof exception.reason === "string" && exception.reason.trim() && /^[0-9a-f]{40}$/i.test(exception.reviewedRef ?? "")) {
      q.baselineStatus = "HISTORICAL";
      q.policyImpact = "INFORMATIONAL";
      q.disposition = "JUSTIFIED";
      q.ratchetViolation = false;
      q.justificationRef = `scripts/checks/architecture-import-boundary-baseline.json#${exception.id}`;
    }
  }
  if (["file-naming", "path-integrity"].includes(producer)) {
    const file = finding.file ?? finding.path;
    const exception = result.qualityAcceptedExceptions?.find((entry) => entry.path === file && entry.rule === finding.rule)?.exception;
    if (exception?.path === file && exception.rule === finding.rule) {
      q.baselineStatus = "HISTORICAL";
      q.policyImpact = "INFORMATIONAL";
      q.ratchetViolation = false;
    }
    if (exception && exception.path === file && exception.rule === finding.rule && typeof exception.reason === "string"
      && exception.reason.trim() && typeof exception.evidence === "string" && exception.evidence.trim()
      && /^[0-9a-f]{40}$/i.test(exception.reviewedRef ?? "")) {
      q.baselineStatus = "HISTORICAL";
      q.disposition = exception.classification === "FALSE_POSITIVE" ? "FALSE_POSITIVE" : "JUSTIFIED";
      q.policyImpact = "INFORMATIONAL";
      q.justificationRef = `scripts/checks/file-naming-baseline.json#${file}:${finding.rule}`;
    }
    if (!exception && Array.isArray(result.qualityAcceptedExceptions) && !finding.classification) {
      q.baselineStatus = "NEW";
      q.policyImpact = "BLOCKING";
      q.disposition = "ACTIONABLE";
      q.ratchetViolation = false;
    }
  }
  if (producer === "dead-code" && Array.isArray(result.baseline?.findings)
    && Array.isArray(result.comparison?.newFindings)) {
    const id = findingId(finding);
    const context = deadCodeContext(result);
    const historical = context.historical.has(id);
    const isNew = context.added.has(id);
    if (historical || isNew) {
      q.baselineStatus = historical ? "HISTORICAL" : "NEW";
      q.disposition = "ACTIONABLE";
      q.ratchetViolation = isNew;
      q.policyImpact = isNew ? "BLOCKING" : "INFORMATIONAL";
    }
    const entry = context.registry.get(id);
    const exception = historical && context.justified.has(id) && entry?.classification === "KEEP_JUSTIFIED"
      && entry.reason && entry.evidence && /^[0-9a-f]{40}$/i.test(entry.reviewedRef ?? "");
    if (exception) {
      q.disposition = "JUSTIFIED";
      q.policyImpact = "INFORMATIONAL";
      q.justificationRef = `scripts/checks/dead-code-justifications.json#${id}`;
    }
  }
  if (producer === "duplication" && finding.scope && finding.fingerprint) {
    const context = duplicationContext(result);
    const entry = context.entries.get(finding.scope);
    const comparison = entry?.applicationComparison;
    const baseline = context.baselines[finding.scope];
    if (baseline && entry?.execution?.status === "PASS") {
      const isNew = !baseline.has(finding.fingerprint);
      q.baselineStatus = isNew ? "NEW" : "HISTORICAL";
      q.disposition = "ACTIONABLE";
      q.policyImpact = "INFORMATIONAL";
      if (!isNew) q.ratchetViolation = false;
      if (isNew && !entry.qualifiedNewFingerprints?.includes(finding.fingerprint)
        && entry.comparison?.failures?.some((failure) => failure.startsWith("new clone fingerprints detected"))) {
        q.ratchetViolation = true;
        q.policyImpact = "BLOCKING";
      }
    }
    if (comparison?.measurementValid === true && Array.isArray(comparison.newFingerprints)) {
      const isNew = comparison.newFingerprints.includes(finding.fingerprint);
      q.baselineStatus = isNew ? "NEW" : "HISTORICAL";
      q.disposition = "ACTIONABLE";
      q.ratchetViolation = isNew;
      q.policyImpact = isNew ? "BLOCKING" : "INFORMATIONAL";
    }
    const identity = `${finding.scope}:${finding.fingerprint}`;
    if (context.justifications.has(identity)) {
      q.disposition = "JUSTIFIED";
      q.policyImpact = "INFORMATIONAL";
      q.ratchetViolation = false;
      q.justificationRef = `scripts/checks/duplication-justifications.json#${identity}`;
    }
  }
  if (producer === "complexity") {
    if (finding.rule === "ACTIVE_DEBT" && ["HISTORICAL_DEBT", "EXISTING_DEBT"].includes(finding.classification)) {
      q.baselineStatus = finding.classification === "HISTORICAL_DEBT" ? "HISTORICAL" : "NEW";
      q.disposition = "ACTIONABLE";
      q.policyImpact = "INFORMATIONAL";
      q.ratchetViolation = finding.classification === "HISTORICAL_DEBT" ? false : null;
    } else if (finding.rule === "failures") {
      q.policyImpact = "BLOCKING";
      q.disposition = "ACTIONABLE";
      if (Array.isArray(result.baseline?.entries)) {
        q.baselineStatus = complexityBaselineKeys(result).has(finding.key) ? "HISTORICAL" : "NEW";
        q.ratchetViolation = q.baselineStatus === "HISTORICAL";
      }
    }
  }
  if (producer === "top-heavy") {
    if (["newHardOffenders", "newReviewOffenders"].includes(finding.rule)) {
      q.baselineStatus = "NEW";
      q.policyImpact = "BLOCKING";
      q.disposition = "ACTIONABLE";
      q.ratchetViolation = false;
    }
    if (["ratchetViolations", "reviewRatchetViolations", "improvedReviewRegressions"].includes(finding.rule)) {
      q.baselineStatus = "HISTORICAL";
      q.ratchetViolation = true;
      q.policyImpact = "BLOCKING";
      q.disposition = "ACTIONABLE";
    }
    if (finding.rule === "ACTIVE_DEBT" && finding.classification === "HISTORICAL_DEBT") {
      q.baselineStatus = "HISTORICAL";
      q.disposition = "ACTIONABLE";
      q.policyImpact = "INFORMATIONAL";
      q.ratchetViolation = false;
    }
  }
  if (producer === "cycles" && Array.isArray(result.comparison?.added) && typeof finding.fingerprint === "string") {
    const isNew = result.comparison.added.includes(finding.fingerprint);
    if (isNew || result.baseline?.cycles?.includes(finding.fingerprint)) {
      q.baselineStatus = isNew ? "NEW" : "HISTORICAL";
      q.disposition = "ACTIONABLE";
      q.ratchetViolation = isNew;
      q.policyImpact = isNew ? "BLOCKING" : "INFORMATIONAL";
    }
  }
  if (finding.classification === "INFORMATIONAL" && q.policyImpact !== "BLOCKING") {
    q.disposition = "INFORMATIONAL";
    q.policyImpact = "INFORMATIONAL";
  }
  if (q.policyImpact === "UNKNOWN" && ["WARNING", "warning"].includes(finding.severity)) q.policyImpact = "WARNING";
  return q;
}

export function mergeQualityQualifications(values) {
  const unique = (key, fallback) => {
    const set = new Set(values.map((value) => value[key]).filter((value) => value !== fallback && value !== null));
    return set.size === 1 ? [...set][0] : fallback;
  };
  const dispositions = values.map((value) => value.disposition);
  // A second source with unresolved evidence keeps the defect active.
  let disposition = dispositions.includes("ACTIONABLE") ? "ACTIONABLE"
    : dispositions.includes("UNCLASSIFIED") ? "UNCLASSIFIED"
      : unique("disposition", "UNCLASSIFIED");
  const justificationRef = unique("justificationRef", null);
  if (["JUSTIFIED", "FALSE_POSITIVE"].includes(disposition) && !justificationRef) disposition = "UNCLASSIFIED";
  const baselineValues = new Set(values.map((value) => value.baselineStatus).filter((value) => ["NEW", "HISTORICAL"].includes(value)));
  return {
    baselineStatus: baselineValues.size === 1 ? [...baselineValues][0]
      : baselineValues.size > 1 ? "UNKNOWN"
        : values.every((value) => value.baselineStatus === "NOT_APPLICABLE") ? "NOT_APPLICABLE" : "UNKNOWN",
    policyImpact: values.some((value) => value.policyImpact === "BLOCKING") ? "BLOCKING" : unique("policyImpact", "UNKNOWN"),
    disposition,
    ratchetViolation: values.some((value) => value.ratchetViolation === true) ? true : unique("ratchetViolation", null),
    justificationRef: EXCLUDED.has(disposition) ? justificationRef : null,
  };
}

export function summarizeQualityFindings(findings, available = true) {
  if (!available) return null;
  const summary = { raw: 0, rawOccurrences: 0, active: 0, new: 0, historicalActive: 0, ratchetViolations: 0,
    justified: 0, falsePositives: 0, informational: 0, unqualified: 0 };
  for (const finding of findings) {
    summary.raw++;
    summary.rawOccurrences += finding.provenance?.length ?? 1;
    const active = !EXCLUDED.has(finding.disposition);
    if (active) summary.active++;
    if (finding.baselineStatus === "NEW") summary.new++;
    if (active && finding.baselineStatus === "HISTORICAL") summary.historicalActive++;
    if (finding.ratchetViolation === true) summary.ratchetViolations++;
    if (finding.disposition === "JUSTIFIED") summary.justified++;
    if (finding.disposition === "FALSE_POSITIVE") summary.falsePositives++;
    if (finding.disposition === "INFORMATIONAL") summary.informational++;
    if (finding.disposition === "UNCLASSIFIED") summary.unqualified++;
  }
  return summary;
}

export function qualityExceptionReviews(results) {
  const reviews = [];
  for (const [producer, result] of results) {
    for (const review of result.exceptionReviews ?? []) reviews.push({ producer, ...review });
    if (producer === "architecture-boundary" && result.boundary) {
      for (const entry of result.boundary.staleExceptions ?? []) reviews.push({ producer, status: "STALE", identity: entry.id ?? null });
      for (const entry of result.boundary.invalidExceptions ?? []) reviews.push({ producer, status: "INVALID", identity: entry.id ?? null, reason: entry.code });
    }
    const stale = producer === "dead-code" ? result.comparison?.staleKeepJustifications
      : producer === "duplication" ? result.justificationReport?.stale
        : result.staleExceptions;
    for (const entry of Array.isArray(stale) ? stale : []) {
      reviews.push({ producer, status: "STALE", identity: typeof entry === "string" ? entry : entry.id ?? null });
    }
  }
  return reviews;
}

export function reviewPathExceptions(exceptions, violations) {
  const identities = new Set(violations.map((entry) => `${entry.path}\0${entry.rule}`));
  const seen = new Set();
  return (exceptions ?? []).flatMap((entry) => {
    const identity = typeof entry?.path === "string" && typeof entry?.rule === "string"
      ? `${entry.path}\0${entry.rule}` : null;
    const status = !identity || !entry.path || !entry.rule || /[*?]/.test(entry.path) || entry.path.endsWith("/") ? "TOO_BROAD"
      : seen.has(identity) ? "DUPLICATE"
        : !identities.has(identity) ? "ORPHANED"
          : typeof entry.reason !== "string" || !entry.reason.trim() || typeof entry.evidence !== "string" || !entry.evidence.trim()
            || !/^[0-9a-f]{40}$/i.test(entry.reviewedRef ?? "") ? "INCOMPLETE" : null;
    if (identity) seen.add(identity);
    return status ? [{ identity: identity?.replace("\0", ":") ?? null, status }] : [];
  });
}

export function qualityDebtProgress(results) {
  const deadCode = results.get("dead-code");
  const comparison = deadCode?.comparison;
  const nativeResolved = [];
  if (comparison?.baselineFresh === true && Array.isArray(comparison.resolvedFindings)
    && Array.isArray(comparison.newFindings) && Array.isArray(deadCode.justifications?.justifications)) {
    const justified = new Set(deadCode.justifications.justifications.map((entry) => entry.id));
    nativeResolved.push({ producer: "dead-code", noLongerDetected: comparison.resolvedFindings.length,
      previouslyJustified: comparison.resolvedFindings.filter((entry) => justified.has(entry.id)).length,
      newlyDetected: comparison.newFindings.length });
  }
  return {
    status: nativeResolved.length ? "PARTIAL" : "NOT_MEASURED",
    reason: "COMPATIBLE_PREVIOUS_DEBT_SNAPSHOT_REQUIRED",
    nativeResolved,
  };
}
