import crypto from "node:crypto";
import path from "node:path";
import {
  DUPLICATION_TARGET_PERCENTAGE, DUPLICATION_TOOL, DUPLICATION_TOOL_VERSION,
  DUPLICATION_MIN_LINES, DUPLICATION_MIN_TOKENS, DUPLICATION_GRACE, DUPLICATION_SCOPES,
  DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING, DUPLICATION_POLICY_VERSION,
} from "./duplication-policy-config.mjs";

export function computeDuplicationPolicyFingerprint(policyDescriptor) {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(policyDescriptor))
    .digest("hex");
}

const DUPLICATION_POLICY_DESCRIPTOR = {
  version: DUPLICATION_POLICY_VERSION,
  tool: DUPLICATION_TOOL,
  toolVersion: DUPLICATION_TOOL_VERSION,
  minLines: DUPLICATION_MIN_LINES,
  minTokens: DUPLICATION_MIN_TOKENS,
  newCloneFingerprintsBlocking: DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING,
  scopes: DUPLICATION_SCOPES,
  grace: DUPLICATION_GRACE,
};

export const DUPLICATION_POLICY_FINGERPRINT = computeDuplicationPolicyFingerprint(DUPLICATION_POLICY_DESCRIPTOR);

const DUPLICATION_METRICS_POLICY_FINGERPRINT = computeDuplicationPolicyFingerprint({
  tool: DUPLICATION_TOOL,
  toolVersion: DUPLICATION_TOOL_VERSION,
  minLines: DUPLICATION_MIN_LINES,
  minTokens: DUPLICATION_MIN_TOKENS,
  newCloneFingerprintsBlocking: DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING,
  grace: DUPLICATION_GRACE,
});

// The checked-in metrics baseline predates corpus membership corrections. It
// remains the historical ratchet anchor when all measurement policy inputs
// still match; detector version/threshold, blocking, or grace changes still invalidate it.
const COMPATIBLE_METRICS_BASELINE_FINGERPRINTS = new Map([
  ["0fc22738430e4a2c38f01ad69ec8ae18bba9683c30487a0c1d7d7da7f89057da", "8e55c8799492b608960a488fd95c2fe6a8681cbbda71d602fd5db6101663105b"],
]);

const DUPLICATION_METRICS_BASELINE_SCHEMA_VERSION = 2;

export function buildJscpdArguments(scopeName, baselinePath, outputDirectory, reporters = "json", repositoryRoot = null, excludedUntrackedFiles = []) {
  const scope = DUPLICATION_SCOPES[scopeName];
  if (!scope) throw new Error(`Unknown duplication scope: ${scopeName}`);
  if (typeof reporters !== "string" || reporters.trim().length === 0) {
    throw new Error("Duplication reporters must be a non-empty string.");
  }
  // Canonical baselines live in <repository>/scripts/checks. Callers using a
  // standalone baseline can supply the root explicitly.
  const baselineDirectory = path.dirname(path.resolve(baselinePath));
  const canonicalBaseline = path.basename(baselineDirectory) === "checks"
    && path.basename(path.dirname(baselineDirectory)) === "scripts";
  const root = path.resolve(repositoryRoot ?? (canonicalBaseline ? path.resolve(baselineDirectory, "../..") : process.cwd()))
    .replaceAll("\\", "/");
  if (/[,\[\]{}*?]/.test(root)) {
    throw new Error("Duplication repository root cannot contain jscpd glob or list delimiters.");
  }
  const untrackedIgnorePatterns = excludedUntrackedFiles.map((file) => {
    const normalized = String(file).replaceAll("\\", "/").replace(/^\.\//, "");
    if (!normalized || normalized.startsWith("/") || normalized.split("/").includes("..") || normalized.includes(",")) {
      throw new Error(`Untracked duplication path cannot be represented safely: ${file}`);
    }
    const escaped = ["*", "?", "[", "]", "{", "}"].reduce(
      (value, character) => value.replaceAll(character, `\\${character}`),
      normalized,
    );
    return `${root}/${escaped}`;
  });
  const corpusIgnorePatterns = scopeName === "runtime"
    ? [...scope.ignores, "**/*.test-support.*"]
    : scope.ignores;
  return [
    ...scope.paths,
    "--pattern", scope.pattern,
    "--min-lines", String(DUPLICATION_MIN_LINES),
    "--min-tokens", String(DUPLICATION_MIN_TOKENS),
    // JSCPD 5 matches ignores against absolute paths. Anchor this one to the
    // scanned root so an artifacts directory above the repository cannot hide it.
    "--ignore", [...corpusIgnorePatterns.map((ignore) => ignore === "**/artifacts/**"
      ? `${root}/**/artifacts/**` : ignore), ...untrackedIgnorePatterns].join(","),
    "--baseline", baselinePath,
    "--reporters", reporters,
    "--output", outputDirectory,
    "--absolute",
    "--silent",
    "--no-colors",
    "--no-tips",
  ];
}

export function validateDuplicationMetricsBaseline(baseline) {
  validateDuplicationBaselineIdentity(baseline);
  for (const scopeName of Object.keys(DUPLICATION_SCOPES)) {
    validateDuplicationBaselineScope(scopeName, baseline.scopes?.[scopeName]);
  }
  return baseline;
}

function validateDuplicationBaselineIdentity(baseline) {
  if (!baseline || baseline.schemaVersion !== DUPLICATION_METRICS_BASELINE_SCHEMA_VERSION) {
    throw new Error("duplication metrics baseline malformed: schemaVersion 2 required.");
  }
  if (typeof baseline.sourceCommit !== "string" || !/^[0-9a-f]{40}$/i.test(baseline.sourceCommit)) {
    throw new Error("duplication metrics baseline malformed: full sourceCommit required.");
  }
  if (baseline.tool !== DUPLICATION_TOOL || baseline.toolVersion !== DUPLICATION_TOOL_VERSION) {
    throw new Error("duplication metrics baseline stale: tool version mismatch.");
  }
  if (baseline.minLines !== DUPLICATION_MIN_LINES || baseline.minTokens !== DUPLICATION_MIN_TOKENS) {
    throw new Error("duplication metrics baseline stale: detector thresholds mismatch.");
  }
  if (typeof baseline.policyFingerprint !== "string" || !/^[0-9a-f]{64}$/i.test(baseline.policyFingerprint)) {
    throw new Error("duplication metrics baseline malformed: policy fingerprint must be a SHA-256 hex string.");
  }
  const compatibleMetricsFingerprint = COMPATIBLE_METRICS_BASELINE_FINGERPRINTS.get(baseline.policyFingerprint);
  if (baseline.policyFingerprint !== DUPLICATION_POLICY_FINGERPRINT
    && compatibleMetricsFingerprint !== DUPLICATION_METRICS_POLICY_FINGERPRINT) {
    throw new Error("duplication metrics baseline stale: policy fingerprint mismatch.");
  }
}

function validateDuplicationBaselineScope(scopeName, scope) {
  if (!scope || !Number.isInteger(scope.files) || !Number.isInteger(scope.lines) || !Number.isInteger(scope.tokens)) {
    throw new Error(`duplication metrics baseline malformed: missing ${scopeName} scope.`);
  }
  for (const field of ["clones", "fingerprints", "duplicatedLines", "duplicatedTokens"]) {
    if (!Number.isInteger(scope[field]) || scope[field] < 0) {
      throw new Error(`duplication metrics baseline malformed: invalid ${scopeName}.${field}.`);
    }
  }
}

function percentagePointDelta(currentValue, currentTotal, baselineValue, baselineTotal) {
  return (currentValue / currentTotal - baselineValue / baselineTotal) * 100;
}

export function compareDuplicationMetrics(current, baseline, scopeName = "runtime") {
  const grace = DUPLICATION_GRACE[scopeName];
  if (!grace) throw new Error(`Unknown duplication scope: ${scopeName}`);

  const deltas = {
    duplicatedLines: current.duplicatedLines - baseline.duplicatedLines,
    duplicatedTokens: current.duplicatedTokens - baseline.duplicatedTokens,
    linePercentagePoints: percentagePointDelta(
      current.duplicatedLines,
      current.lines,
      baseline.duplicatedLines,
      baseline.lines,
    ),
    tokenPercentagePoints: percentagePointDelta(
      current.duplicatedTokens,
      current.tokens,
      baseline.duplicatedTokens,
      baseline.tokens,
    ),
  };
  const hasRegression = Object.values(deltas).some((delta) => delta > 0);
  const failures = [];
  if (DUPLICATION_NEW_CLONE_FINGERPRINTS_BLOCKING && (current.newClones ?? 0) > 0) {
    failures.push(`new clone fingerprints detected (${current.newClones})`);
  }
  const epsilon = 1e-9;
  const limits = [
    ["duplicatedLines", grace.maxDuplicatedLinesIncrease],
    ["duplicatedTokens", grace.maxDuplicatedTokensIncrease],
    ["linePercentagePoints", grace.maxLinePercentagePointIncrease],
    ["tokenPercentagePoints", grace.maxTokenPercentagePointIncrease],
  ];
  for (const [field, limit] of limits) {
    if (deltas[field] > limit + epsilon) {
      failures.push(`${field} exceeded grace (${deltas[field]} > ${limit})`);
    }
  }

  return {
    status: failures.length > 0 ? "FAIL" : hasRegression ? "PASS_WITH_GRACE" : "PASS",
    failures,
    deltas,
  };
}

export function evaluateDuplicationTarget(metrics, target = DUPLICATION_TARGET_PERCENTAGE) {
  const lines = Number(metrics?.lines);
  const tokens = Number(metrics?.tokens);
  const duplicatedLines = Number(metrics?.duplicatedLines);
  const duplicatedTokens = Number(metrics?.duplicatedTokens);
  if (![lines, tokens, duplicatedLines, duplicatedTokens].every((value) => Number.isInteger(value) && value >= 0)) {
    throw new Error("duplication target evaluation requires non-negative integer metrics.");
  }
  if (lines === 0 || tokens === 0 || duplicatedLines > lines || duplicatedTokens > tokens) {
    throw new Error("duplication target evaluation requires positive totals and valid duplicated counts.");
  }
  const lineRatio = duplicatedLines / lines;
  const tokenRatio = duplicatedTokens / tokens;
  return {
    targetPercentage: target * 100,
    lineRatio,
    tokenRatio,
    lineStatus: lineRatio <= target ? "TARGET_MET" : "NOT_READY_FOR_3_PERCENT_ENFORCEMENT",
    tokenStatus: tokenRatio <= target ? "TARGET_MET" : "NOT_READY_FOR_3_PERCENT_ENFORCEMENT",
    status: lineRatio <= target && tokenRatio <= target ? "TARGET_MET" : "NOT_READY_FOR_3_PERCENT_ENFORCEMENT",
  };
}

export function readJscpdMetrics(report) {
  const total = report?.statistics?.total;
  if (!total || !Number.isInteger(total.sources) || !Number.isInteger(total.lines) || !Number.isInteger(total.tokens)) {
    throw new Error("jscpd report malformed: statistics.total is required.");
  }
  const metricFields = [
    "lines", "tokens", "clones", "duplicatedLines", "duplicatedTokens", "percentage", "percentageTokens",
  ];
  return {
    files: total.sources,
    ...Object.fromEntries(metricFields.map((field) => [field, total[field]])),
    newClones: total.newClones ?? 0,
  };
}

export function nativeBaselineFingerprintCount(baseline) {
  if (!baseline || baseline.version !== 1 || !baseline.fingerprints || typeof baseline.fingerprints !== "object") {
    throw new Error("jscpd baseline malformed: version 1 fingerprints are required.");
  }
  return Object.keys(baseline.fingerprints).length;
}

export function readJscpdFingerprints(sarifReport) {
  const results = sarifReport?.runs?.[0]?.results;
  if (!Array.isArray(results)) {
    throw new Error("jscpd SARIF report malformed: runs[0].results is required.");
  }

  const fingerprints = new Set();
  for (const result of results) {
    const fingerprint = result?.partialFingerprints?.["jscpdCloneHash/v1"];
    if (typeof fingerprint !== "string" || fingerprint.length === 0) {
      throw new Error("jscpd SARIF report malformed: jscpdCloneHash/v1 is required.");
    }
    fingerprints.add(fingerprint);
  }
  return fingerprints;
}
