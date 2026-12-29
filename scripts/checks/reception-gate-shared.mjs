import { execFileSync } from "node:child_process";
import {
  COVERAGE_ENFORCEMENT_POLICY,
  COVERAGE_METRICS,
  COVERAGE_RISK_FAMILIES,
  COVERAGE_UNCLASSIFIED_RISK_DOMAIN,
  NODE_PYTHON_RISK_FAMILIES,
  isInstrumentableCoveragePath,
} from "./coverage-policy.mjs";
import { gitExecutable } from "../ci/git-executable.mjs";

const FULL_SHA_RE = /^[0-9a-f]{40}$/i;

export const DUPLICATION_IMPROVEMENT_TARGETS = Object.freeze({
  runtime: Object.freeze({ maxPercentage: 1.0, goal: "REDUCE_BELOW_1_PERCENT" }),
  tests: Object.freeze({ maxPercentage: 3.0, goal: "REDUCE_BELOW_3_PERCENT" }),
  "fixtures/data": Object.freeze({ maxNewClones: 0, goal: "ZERO_UNJUSTIFIED_REGRESSION" }),
});

function toPosix(filePath) {
  return String(filePath ?? "").replaceAll("\\", "/").replace(/^\.\//, "");
}


export function inferRuntimeScope(filePath) {
  const normalized = toPosix(filePath);
  if (normalized.startsWith("apps/web/src/")) return "web";
  if (normalized.startsWith("apps/mobile/")) return "mobile";
  if (normalized.startsWith("scripts/") || normalized.startsWith("apps/web/scripts/")) return "node";
  if (normalized.startsWith("maintenance/python/")) return "python";
  return null;
}

export function isInstrumentableRuntimeFile(filePath) {
  const scope = inferRuntimeScope(filePath);
  if (!scope) return false;
  try { return isInstrumentableCoveragePath(filePath, { scope }); }
  catch { return false; }
}

const SELF_APPROVER_NAMES = new Set(["agent", "ai", "codex", "gemini", "chatgpt", "self", "auto", "bot"]);
const APPROVAL_REF_RE = /^(?:[0-9a-f]{40}|(?:PR|ISSUE|ADR|RFC|REV)-\d+|https?:\/\/\S+)$/i;
const PLACEHOLDER_APPROVAL_REF_RE = /\b(?:example\.(?:com|org|net)|localhost|127\.0\.0\.1|fake|dummy|placeholder)\b/i;

function normalizeExceptionFields(exception) {
  const file = typeof exception.file === "string" ? toPosix(exception.file).trim() : "";
  const reason = typeof exception.reason === "string" ? exception.reason.trim() : "";
  const ownerApprovedBy = typeof exception.ownerApprovedBy === "string" ? exception.ownerApprovedBy.trim() : "";
  const approvalRef = typeof exception.approvalRef === "string" ? exception.approvalRef.trim() : "";
  if (!file) return { error: "EXCEPTION_FILE_REQUIRED" };
  if (!reason) return { error: "EXCEPTION_REASON_REQUIRED" };
  if (!ownerApprovedBy || SELF_APPROVER_NAMES.has(ownerApprovedBy.toLowerCase())) return { error: "EXCEPTION_OWNER_APPROVAL_REQUIRED" };
  if (!approvalRef || !APPROVAL_REF_RE.test(approvalRef) || PLACEHOLDER_APPROVAL_REF_RE.test(approvalRef)) return { error: "EXCEPTION_APPROVAL_REF_INVALID" };
  return { file, reason, ownerApprovedBy, approvalRef };
}

function findApprovedException(fields, registry) {
  if (!Array.isArray(registry)) return { error: "EXCEPTION_EXTERNAL_REGISTRY_REQUIRED" };
  const matched = registry.find((entry) => toPosix(entry?.file ?? "") === fields.file
    && String(entry?.ownerApprovedBy ?? "").trim() === fields.ownerApprovedBy
    && String(entry?.approvalRef ?? "").trim() === fields.approvalRef);
  return matched ? { matched } : { error: "EXCEPTION_NOT_IN_APPROVED_REGISTRY" };
}

function validateExceptionMetric(exception, matched) {
  if (exception.metric !== undefined && exception.metric !== null && !COVERAGE_METRICS.includes(exception.metric)) return "EXCEPTION_INVALID_METRIC:" + exception.metric;
  if (matched.metric !== undefined && matched.metric !== null && (exception.metric ?? null) !== matched.metric) return "EXCEPTION_METRIC_SCOPE_MISMATCH";
  return null;
}

export function validateReceptionException(exception, { approvedRegistry = null } = {}) {
  if (!exception || typeof exception !== "object") return { valid: false, error: "EXCEPTION_MUST_BE_OBJECT" };
  const fields = normalizeExceptionFields(exception);
  if (fields.error) return { valid: false, error: fields.error };
  const approval = findApprovedException(fields, approvedRegistry);
  if (approval.error) return { valid: false, error: approval.error };
  const metricError = validateExceptionMetric(exception, approval.matched);
  if (metricError) return { valid: false, error: metricError };
  return { valid: true, normalized: { ...fields, metric: exception.metric ?? null } };
}

function evaluateMetricRecord(record, { allowZeroDenominator = false } = {}) {
  if (!record || typeof record !== "object") {
    return { valid: false, code: "MISSING_METRIC", reason: "Metric record is missing." };
  }
  const { covered, total } = record;
  if (!Number.isInteger(covered) || !Number.isInteger(total) || covered < 0 || total < 0 || covered > total) {
    return { valid: false, code: "INVALID_METRIC_NUMERATORS", reason: "covered and total must be non-negative integers with covered <= total." };
  }
  if (total === 0) {
    if (!allowZeroDenominator) {
      return { valid: false, code: "INVALID_ZERO_DENOMINATOR", reason: "0/0 metric denominator is not valid for this metric." };
    }
    return { valid: true, covered: 0, total: 0, pct: null };
  }
  return { valid: true, covered, total, pct: Number(((covered / total) * 100).toFixed(2)) };
}

function resolveMinimumThresholds(scope, domain) {
  if (scope === "mobile") {
    return COVERAGE_ENFORCEMENT_POLICY.scopes.mobile.minimum;
  }
  if (scope === "node" || scope === "python") {
    return NODE_PYTHON_RISK_FAMILIES[domain]?.minimum ?? NODE_PYTHON_RISK_FAMILIES["other-node-python"].minimum;
  }
  if (domain === COVERAGE_UNCLASSIFIED_RISK_DOMAIN) {
    return COVERAGE_RISK_FAMILIES["new-code-non-critical"].minimum;
  }
  return COVERAGE_RISK_FAMILIES[domain]?.minimum ?? COVERAGE_RISK_FAMILIES["new-code-non-critical"].minimum;
}

function changedFilesFromGit({ repositoryRoot = process.cwd(), baseRef, currentRef = "HEAD" } = {}) {
  if (!baseRef) throw new Error("baseRef is required to derive expected files from Git.");
  const diffOutput = execFileSync(
    gitExecutable(),
    ["diff", "--name-only", "--no-renames", "--diff-filter=ACMRTUXB", baseRef, currentRef],
    { cwd: repositoryRoot, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  return [...new Set(diffOutput.split(/\r?\n/).map((line) => toPosix(line).trim()).filter(Boolean))];
}

export function getExpectedRuntimeFilesFromGit(options = {}) {
  return changedFilesFromGit(options)
    .filter((file) => isInstrumentableRuntimeFile(file))
    .sort((a, b) => a.localeCompare(b, "en"));
}

export function getExpectedTestFilesFromGit(options = {}) {
  return changedFilesFromGit(options)
    .filter((file) => /\.(?:test|spec)\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/.test(file) || /(?:^|\/)(?:test_[^/]+|[^/]+_test)\.py$/.test(file))
    .sort((a, b) => a.localeCompare(b, "en"));
}


export { FULL_SHA_RE, toPosix, evaluateMetricRecord, resolveMinimumThresholds };
