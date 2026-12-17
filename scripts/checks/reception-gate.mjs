import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  COVERAGE_ENFORCEMENT_POLICY,
  COVERAGE_ENFORCEMENT_SUSPENDED,
  COVERAGE_METRICS,
  COVERAGE_PER_FILE_TOLERANCE_PP,
  COVERAGE_RISK_FAMILIES,
  COVERAGE_UNCLASSIFIED_RISK_DOMAIN,
  NODE_PYTHON_RISK_FAMILIES,
  classifyCoverageFile,
  getApplicableCoverageMetrics,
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

function thresholdReached(covered, total, threshold) {
  return covered * 100 >= threshold * total;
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
  try {
    return isInstrumentableCoveragePath(filePath, { scope });
  } catch {
    return false;
  }
}

const SELF_APPROVER_NAMES = new Set(["agent", "ai", "codex", "gemini", "chatgpt", "self", "auto", "bot"]);
const APPROVAL_REF_RE = /^(?:[0-9a-f]{40}|(?:PR|ISSUE|ADR|RFC|REV)-\d+|https?:\/\/\S+)$/i;

export function validateReceptionException(exception, { approvedRegistry = null } = {}) {
  if (!exception || typeof exception !== "object") {
    return { valid: false, error: "EXCEPTION_MUST_BE_OBJECT" };
  }
  const file = typeof exception.file === "string" ? toPosix(exception.file).trim() : "";
  const reason = typeof exception.reason === "string" ? exception.reason.trim() : "";
  const ownerApprovedBy = typeof exception.ownerApprovedBy === "string" ? exception.ownerApprovedBy.trim() : "";
  const approvalRef = typeof exception.approvalRef === "string" ? exception.approvalRef.trim() : "";
  if (!file) return { valid: false, error: "EXCEPTION_FILE_REQUIRED" };
  if (!reason) return { valid: false, error: "EXCEPTION_REASON_REQUIRED" };
  if (!ownerApprovedBy || SELF_APPROVER_NAMES.has(ownerApprovedBy.toLowerCase())) {
    return { valid: false, error: "EXCEPTION_OWNER_APPROVAL_REQUIRED" };
  }
  if (!approvalRef || !APPROVAL_REF_RE.test(approvalRef)) {
    return { valid: false, error: "EXCEPTION_APPROVAL_REF_INVALID" };
  }
  if (Array.isArray(approvedRegistry)) {
    const matched = approvedRegistry.some((entry) => (
      toPosix(entry?.file ?? "") === file
      && String(entry?.ownerApprovedBy ?? "").trim() === ownerApprovedBy
      && String(entry?.approvalRef ?? "").trim() === approvalRef
    ));
    if (!matched) {
      return { valid: false, error: "EXCEPTION_NOT_IN_APPROVED_REGISTRY" };
    }
  }
  if (exception.metric !== undefined && exception.metric !== null && !COVERAGE_METRICS.includes(exception.metric)) {
    return { valid: false, error: `EXCEPTION_INVALID_METRIC:${exception.metric}` };
  }
  return {
    valid: true,
    normalized: {
      file,
      metric: exception.metric ?? null,
      reason,
      ownerApprovedBy,
      approvalRef,
    },
  };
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
    return { valid: true, covered: 0, total: 0, pct: 100 };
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

export function getExpectedRuntimeFilesFromGit({
  repositoryRoot = process.cwd(),
  baseRef,
  currentRef = "HEAD",
} = {}) {
  if (!baseRef) throw new Error("baseRef is required to derive expected runtime files from Git.");
  const diffOutput = execFileSync(
    gitExecutable(),
    ["diff", "--name-only", "--no-renames", "--diff-filter=ACMRTUXB", baseRef, currentRef],
    { cwd: repositoryRoot, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  return [...new Set(diffOutput.split(/\r?\n/).map((line) => toPosix(line).trim()).filter(Boolean))]
    .filter((file) => isInstrumentableRuntimeFile(file))
    .sort((a, b) => a.localeCompare(b, "en"));
}

export function getExpectedTestFilesFromGit({
  repositoryRoot = process.cwd(),
  baseRef,
  currentRef = "HEAD",
} = {}) {
  if (!baseRef) throw new Error("baseRef is required to derive expected test files from Git.");
  const diffOutput = execFileSync(
    gitExecutable(),
    ["diff", "--name-only", "--no-renames", "--diff-filter=ACMRTUXB", baseRef, currentRef],
    { cwd: repositoryRoot, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  return [...new Set(diffOutput.split(/\r?\n/).map((line) => toPosix(line).trim()).filter(Boolean))]
    .filter((file) => /\.(?:test|spec)\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/.test(file) || /(?:^|\/)(?:test_[^/]+|[^/]+_test)\.py$/.test(file))
    .sort((a, b) => a.localeCompare(b, "en"));
}

export function extractNormalizedTestBodies(content, filePath) {
  const isPython = filePath.endsWith(".py");
  const lines = String(content ?? "").split(/\r?\n/);
  const blocks = [];
  if (isPython) {
    for (let i = 0; i < lines.length; i += 1) {
      const match = lines[i].match(/^\s*def\s+(test_[a-zA-Z0-9_]+)\s*\(/);
      if (!match) continue;
      const bodyLines = [];
      const baseIndent = lines[i].match(/^(\s*)/)[1].length;
      for (let j = i + 1; j < lines.length; j += 1) {
        if (lines[j].trim() === "") continue;
        const indent = lines[j].match(/^(\s*)/)[1].length;
        if (indent <= baseIndent && !lines[j].trim().startsWith("#")) break;
        bodyLines.push(lines[j].trim());
      }
      if (bodyLines.length > 0) {
        const normalizedBody = bodyLines.join("\n").replace(/\s+/g, " ").trim();
        const hash = createHash("sha256").update(normalizedBody).digest("hex").slice(0, 16);
        blocks.push({ title: match[1], hash, body: normalizedBody });
      }
    }
    return blocks;
  }

  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(/^\s*(?:it|test)\s*\(\s*(["'`])([\s\S]*?)\1\s*,/);
    if (!match) continue;
    let depth = 0;
    let started = false;
    const bodyLines = [];
    for (let j = i; j < lines.length; j += 1) {
      const line = lines[j];
      for (const ch of line) {
        if (ch === "(" || ch === "{") {
          depth += 1;
          started = true;
        } else if (ch === ")" || ch === "}") {
          depth -= 1;
        }
      }
      bodyLines.push(j === i ? line.replace(/^\s*(?:it|test)\s*\(\s*(["'`])[\s\S]*?\1\s*,\s*/, "") : line);
      if (started && depth <= 0) break;
    }
    const normalizedBody = bodyLines.join("\n").replace(/\s+/g, " ").trim();
    if (normalizedBody.length > 0) {
      const hash = createHash("sha256").update(normalizedBody).digest("hex").slice(0, 16);
      blocks.push({ title: match[2], hash, body: normalizedBody });
    }
  }
  return blocks;
}

export function detectIdenticalNewTests({
  repositoryRoot = process.cwd(),
  testFiles = [],
  readFile = (rel) => fs.readFileSync(path.join(repositoryRoot, ...rel.split("/")), "utf8"),
} = {}) {
  const byHash = new Map();
  const duplicates = [];
  for (const filePath of [...new Set((testFiles ?? []).map(toPosix).filter(Boolean))]) {
    let content;
    try {
      content = readFile(filePath);
    } catch {
      continue;
    }
    for (const block of extractNormalizedTestBodies(content, filePath)) {
      const existing = byHash.get(block.hash);
      if (existing) {
        duplicates.push({
          hash: block.hash,
          fileA: existing.file,
          titleA: existing.title,
          fileB: filePath,
          titleB: block.title,
        });
      } else {
        byHash.set(block.hash, { file: filePath, title: block.title });
      }
    }
  }
  return duplicates;
}

export function evaluateReception({
  candidateSha = null,
  expectedCandidateSha = null,
  baseRef = null,
  expectedFiles = null,
  files = [],
  scenarios = [],
  criticalScenariosPending = [],
  isCriticalFix = false,
  discriminatingProof = null,
  integrationProofs = [],
  exceptions = [],
  approvedRegistry = null,
  duplication = undefined,
  duplicationRequired = undefined,
  policyOverrides = null,
} = {}) {
  const staleProofs = [];
  if (!candidateSha || !FULL_SHA_RE.test(candidateSha)) {
    staleProofs.push({ code: "CANDIDATE_SHA_MISSING_OR_INVALID", candidateSha: candidateSha ?? null, expectedCandidateSha: expectedCandidateSha ?? null });
  } else if (expectedCandidateSha && FULL_SHA_RE.test(expectedCandidateSha) && candidateSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) {
    staleProofs.push({ code: "CANDIDATE_SHA_MISMATCH", candidateSha, expectedCandidateSha });
  }

  const authorizedExceptions = [];
  const unauthorizedExceptions = [];
  for (const exception of exceptions ?? []) {
    const validation = validateReceptionException(exception, { approvedRegistry });
    if (validation.valid) {
      authorizedExceptions.push(validation.normalized);
    } else {
      unauthorizedExceptions.push({ exception, error: validation.error });
    }
  }

  const fileMap = new Map();
  const fileResults = [];
  const filesUnderTarget = [];
  const missingMetrics = [];

  for (const entry of files ?? []) {
    const normalizedPath = toPosix(entry?.path);
    if (!normalizedPath) continue;
    fileMap.set(normalizedPath, entry);

    if (entry.proofSha && expectedCandidateSha && entry.proofSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) {
      staleProofs.push({ code: "FILE_PROOF_STALE", file: normalizedPath, proofSha: entry.proofSha, expectedCandidateSha });
    }
    if (entry.proofStatus === "STALE") {
      staleProofs.push({ code: "FILE_PROOF_MARKED_STALE", file: normalizedPath });
    }

    const scope = entry.scope ?? inferRuntimeScope(normalizedPath);
    if (!scope) continue;

    const classification = scope === "mobile"
      ? { scope: "mobile", domain: "mobile-global", normalizedPath }
      : classifyCoverageFile(normalizedPath, { scope });
    const minimum = resolveMinimumThresholds(scope, classification.domain);
    const applicableMetrics = getApplicableCoverageMetrics(scope);

    const metricsReport = {};
    const fileFailures = [];
    const fileTolerated = [];
    const fileExceptions = [];

    const linesTotal = entry.after?.lines?.total;
    const hasPositiveLines = Number.isInteger(linesTotal) && linesTotal > 0;

    for (const metric of COVERAGE_METRICS) {
      if (!applicableMetrics.includes(metric)) {
        metricsReport[metric] = {
          before: { status: "NOT_MEASURED", reason: scope === "python" ? "COBERTURA_METRIC_NOT_PUBLISHED" : "METRIC_NOT_APPLICABLE" },
          after: { status: "NOT_MEASURED", reason: scope === "python" ? "COBERTURA_METRIC_NOT_PUBLISHED" : "METRIC_NOT_APPLICABLE" },
          status: "NOT_APPLICABLE",
        };
        continue;
      }

      const allowZeroDenominator = (metric === "branches" || metric === "functions") && hasPositiveLines;
      const afterEval = evaluateMetricRecord(entry.after?.[metric], { allowZeroDenominator });
      const beforeEval = entry.before?.[metric] ? evaluateMetricRecord(entry.before[metric], { allowZeroDenominator }) : null;
      const nominalTarget = minimum[metric];
      const acceptedFloor = Math.max(0, nominalTarget - COVERAGE_PER_FILE_TOLERANCE_PP);

      if (!afterEval.valid) {
        missingMetrics.push({ file: normalizedPath, metric, code: afterEval.code, reason: afterEval.reason });
        fileFailures.push({ metric, code: afterEval.code });
        metricsReport[metric] = {
          before: beforeEval?.valid ? { covered: beforeEval.covered, total: beforeEval.total, pct: beforeEval.pct } : { status: "NOT_MEASURED" },
          after: { status: "NOT_MEASURED", reason: afterEval.reason },
          nominalTarget,
          acceptedFloor,
          status: "NOT_MEASURED",
        };
        continue;
      }

      const progressed = beforeEval?.valid ? afterEval.pct > beforeEval.pct : null;
      let metricStatus = "PASS";

      if (!thresholdReached(afterEval.covered, afterEval.total, acceptedFloor)) {
        const waivedBy = authorizedExceptions.find(
          (ex) => ex.file === normalizedPath && (ex.metric === null || ex.metric === metric),
        );
        if (waivedBy) {
          metricStatus = "AUTHORIZED_EXCEPTION";
          fileExceptions.push({ metric, ...waivedBy });
        } else {
          metricStatus = "UNDER_TARGET";
          const deficit = {
            file: normalizedPath,
            scope,
            domain: classification.domain,
            metric,
            covered: afterEval.covered,
            total: afterEval.total,
            pct: afterEval.pct,
            nominalTarget,
            acceptedFloor,
            progressed,
            code: "UNDER_TARGET",
          };
          filesUnderTarget.push(deficit);
          fileFailures.push(deficit);
        }
      } else if (!thresholdReached(afterEval.covered, afterEval.total, nominalTarget)) {
        metricStatus = "PASS_WITH_TOLERANCE";
        fileTolerated.push({ metric, pct: afterEval.pct, nominalTarget, acceptedFloor });
      }

      metricsReport[metric] = {
        before: beforeEval?.valid ? { covered: beforeEval.covered, total: beforeEval.total, pct: beforeEval.pct } : { status: "NOT_MEASURED" },
        after: { covered: afterEval.covered, total: afterEval.total, pct: afterEval.pct },
        nominalTarget,
        acceptedFloor,
        progressed,
        status: metricStatus,
      };
    }

    const fileStatus = fileFailures.length > 0
      ? "FAIL"
      : fileExceptions.length > 0
        ? "AUTHORIZED_EXCEPTION"
        : fileTolerated.length > 0
          ? "PASS_WITH_TOLERANCE"
          : "PASS";

    fileResults.push({
      path: normalizedPath,
      scope,
      domain: classification.domain,
      status: fileStatus,
      metrics: metricsReport,
      toleratedMetrics: fileTolerated,
      authorizedExceptions: fileExceptions,
      failures: fileFailures,
    });
  }

  const omittedFiles = [];
  if (Array.isArray(expectedFiles)) {
    const instrumentableExpected = [...new Set(expectedFiles.map((f) => toPosix(f)).filter((f) => isInstrumentableRuntimeFile(f)))]
      .sort((a, b) => a.localeCompare(b, "en"));
    for (const expectedFile of instrumentableExpected) {
      if (!fileMap.has(expectedFile)) {
        omittedFiles.push(expectedFile);
      }
    }
  }

  const unvalidatedCriticalScenarios = [...(criticalScenariosPending ?? [])];
  const hasRuntimeFiles = fileResults.length > 0 || omittedFiles.length > 0;
  const executedScenarios = (Array.isArray(scenarios) ? scenarios : []).filter((s) => (
    typeof s === "string"
      ? s.trim().length > 0
      : s && typeof s === "object" && (s.status === undefined || s.status === "PASS")
  ));
  const nonExecutedScenarios = (Array.isArray(scenarios) ? scenarios : []).filter((s) => (
    s && typeof s === "object" && s.status !== undefined && s.status !== "PASS"
  ));
  if (hasRuntimeFiles && executedScenarios.length === 0) {
    unvalidatedCriticalScenarios.push("NO_BEHAVIORAL_SCENARIOS_EXECUTED");
  }
  for (const pendingScenario of nonExecutedScenarios) {
    unvalidatedCriticalScenarios.push(`SCENARIO_NOT_EXECUTED:${pendingScenario.id ?? pendingScenario.name ?? "unknown"}:${pendingScenario.status}`);
  }
  if (isCriticalFix && !discriminatingProof?.verified) {
    unvalidatedCriticalScenarios.push("MISSING_DISCRIMINATING_PROOF");
  }

  const effectiveDuplicationRequired = duplicationRequired !== undefined
    ? Boolean(duplicationRequired)
    : hasRuntimeFiles;

  const blockingReasons = [];
  if (staleProofs.length > 0) blockingReasons.push("STALE_PROOF");
  if (omittedFiles.length > 0) blockingReasons.push("OMITTED_FILES");
  if (filesUnderTarget.length > 0) blockingReasons.push("FILES_UNDER_TARGET");
  if (missingMetrics.length > 0) blockingReasons.push("MISSING_METRICS");
  if (unvalidatedCriticalScenarios.length > 0) blockingReasons.push("UNVALIDATED_CRITICAL_SCENARIOS");
  if (unauthorizedExceptions.length > 0) blockingReasons.push("UNAUTHORIZED_EXCEPTIONS");

  const duplicationFindings = [];
  const hasDuplicationPayload = duplication !== undefined && duplication !== null;
  if (policyOverrides && typeof policyOverrides === "object" && Object.keys(policyOverrides).length > 0) {
    blockingReasons.push("MANIPULATED_METRICS_OR_POLICY");
    duplicationFindings.push({ code: "MANIPULATED_METRICS_OR_POLICY", reason: "Artificial threshold, exclusion, or baseline overrides are forbidden." });
  }
  if (effectiveDuplicationRequired && !hasDuplicationPayload) {
    blockingReasons.push("DUPLICATION_NOT_MEASURED");
    duplicationFindings.push({ code: "DUPLICATION_NOT_MEASURED", reason: "Attested duplication report is required for reception." });
  } else if (hasDuplicationPayload) {
    if (typeof duplication !== "object" || Array.isArray(duplication) || Object.keys(duplication).length === 0) {
      blockingReasons.push("DUPLICATION_NOT_MEASURED");
      duplicationFindings.push({ code: "DUPLICATION_NOT_MEASURED", reason: "Duplication proof object is empty or malformed." });
    } else {
      if (!duplication.proofSha || !FULL_SHA_RE.test(duplication.proofSha)) {
        staleProofs.push({ code: "DUPLICATION_PROOF_MISSING_SHA", proofSha: duplication.proofSha ?? null, expectedCandidateSha });
        duplicationFindings.push({ code: "DUPLICATION_PROOF_MISSING_SHA" });
      } else if (expectedCandidateSha && duplication.proofSha.toLowerCase() !== expectedCandidateSha.toLowerCase()) {
        staleProofs.push({ code: "DUPLICATION_PROOF_STALE", proofSha: duplication.proofSha, expectedCandidateSha });
        duplicationFindings.push({ code: "DUPLICATION_PROOF_STALE" });
      }
      if (!["MEASURED", "REUSED_PROOF"].includes(duplication.proofStatus)) {
        if (duplication.proofStatus === "STALE") {
          staleProofs.push({ code: "DUPLICATION_PROOF_STALE", proofSha: duplication.proofSha ?? null, expectedCandidateSha });
          duplicationFindings.push({ code: "DUPLICATION_PROOF_STALE" });
        } else {
          blockingReasons.push("DUPLICATION_NOT_MEASURED");
          duplicationFindings.push({ code: "DUPLICATION_NOT_MEASURED", status: duplication.proofStatus ?? "MISSING" });
        }
      }
      for (const scopeMetrics of Object.values(duplication.scopes ?? {})) {
        if (!scopeMetrics || typeof scopeMetrics !== "object") continue;
        const { lines, tokens, duplicatedLines, duplicatedTokens, newClones } = scopeMetrics;
        if (
          (lines !== undefined && (!Number.isInteger(lines) || lines < 0))
          || (tokens !== undefined && (!Number.isInteger(tokens) || tokens < 0))
          || (duplicatedLines !== undefined && (!Number.isInteger(duplicatedLines) || duplicatedLines < 0 || (Number.isInteger(lines) && duplicatedLines > lines)))
          || (duplicatedTokens !== undefined && (!Number.isInteger(duplicatedTokens) || duplicatedTokens < 0 || (Number.isInteger(tokens) && duplicatedTokens > tokens)))
          || (newClones !== undefined && (!Number.isInteger(newClones) || newClones < 0))
        ) {
          blockingReasons.push("MANIPULATED_METRICS_OR_POLICY");
          duplicationFindings.push({ code: "MANIPULATED_DUPLICATION_METRICS" });
          break;
        }
      }
      if (duplication.newCloneFingerprints === undefined || duplication.newCloneFingerprints === null) {
        blockingReasons.push("DUPLICATION_NOT_MEASURED");
        duplicationFindings.push({ code: "MISSING_NEW_CLONE_FINGERPRINTS_COUNTER" });
      } else {
        const newCloneCount = Array.isArray(duplication.newCloneFingerprints)
          ? duplication.newCloneFingerprints.length
          : Number(duplication.newCloneFingerprints);
        if (!Number.isInteger(newCloneCount) || newCloneCount < 0) {
          blockingReasons.push("MANIPULATED_METRICS_OR_POLICY");
          duplicationFindings.push({ code: "INVALID_NEW_CLONE_COUNT" });
        } else if (newCloneCount > 0) {
          blockingReasons.push("NEW_CLONE_FINGERPRINTS");
          duplicationFindings.push({ code: "NEW_CLONE_FINGERPRINTS", count: newCloneCount });
        }
      }
      if (duplication.identicalNewTests === undefined || duplication.identicalNewTests === null) {
        blockingReasons.push("DUPLICATION_NOT_MEASURED");
        duplicationFindings.push({ code: "MISSING_IDENTICAL_TESTS_COUNTER" });
      } else {
        const identicalTestsCount = Array.isArray(duplication.identicalNewTests)
          ? duplication.identicalNewTests.length
          : Number(duplication.identicalNewTests);
        if (!Number.isInteger(identicalTestsCount) || identicalTestsCount < 0) {
          blockingReasons.push("MANIPULATED_METRICS_OR_POLICY");
        } else if (identicalTestsCount > 0) {
          blockingReasons.push("IDENTICAL_NEW_TESTS");
          duplicationFindings.push({ code: "IDENTICAL_NEW_TESTS", count: identicalTestsCount });
        }
      }
      if (duplication.unjustifiedModifiedFileClones === undefined || duplication.unjustifiedModifiedFileClones === null) {
        blockingReasons.push("DUPLICATION_NOT_MEASURED");
        duplicationFindings.push({ code: "MISSING_MODIFIED_FILE_CLONES_COUNTER" });
      } else {
        const modifiedDupCount = Array.isArray(duplication.unjustifiedModifiedFileClones)
          ? duplication.unjustifiedModifiedFileClones.length
          : Number(duplication.unjustifiedModifiedFileClones);
        if (!Number.isInteger(modifiedDupCount) || modifiedDupCount < 0) {
          blockingReasons.push("MANIPULATED_METRICS_OR_POLICY");
        } else if (modifiedDupCount > 0) {
          blockingReasons.push("UNJUSTIFIED_MODIFIED_FILE_DUPLICATION");
          duplicationFindings.push({ code: "UNJUSTIFIED_MODIFIED_FILE_DUPLICATION", count: modifiedDupCount });
        }
      }
    }
  }

  if (staleProofs.length > 0 && !blockingReasons.includes("STALE_PROOF")) {
    blockingReasons.push("STALE_PROOF");
  }

  const uniqueBlockingReasons = [...new Set(blockingReasons)];
  const isReceived = uniqueBlockingReasons.length === 0;

  return {
    verdict: isReceived ? "TERMINÉ" : "PARTIEL",
    receptionStatus: isReceived ? "RECEPTIONNE" : "PARTIEL",
    candidateSha: candidateSha ?? null,
    expectedCandidateSha: expectedCandidateSha ?? null,
    baseRef: baseRef ?? null,
    blockingReasons: uniqueBlockingReasons,
    files: fileResults,
    filesUnderTarget,
    omittedFiles,
    missingMetrics,
    staleProofs,
    unvalidatedCriticalScenarios,
    authorizedExceptions,
    unauthorizedExceptions,
    duplication: {
      status: !hasDuplicationPayload ? (effectiveDuplicationRequired ? "NOT_MEASURED" : "NOT_PROVIDED") : duplicationFindings.length > 0 ? "FAIL" : "PASS",
      findings: duplicationFindings,
      improvementTargets: DUPLICATION_IMPROVEMENT_TARGETS,
      historicalOutOfScopeIgnored: true,
    },
    scenariosExecuted: Array.isArray(scenarios) ? scenarios : [],
    discriminatingProof: discriminatingProof ?? null,
    integrationProofs: Array.isArray(integrationProofs) ? integrationProofs : [],
    publicationPolicy: {
      coverageEnforcementSuspended: COVERAGE_ENFORCEMENT_SUSPENDED,
      gitPublicationBlockedByCoverage: false,
      note: "Git publication (commit / npm run publish:main) remains unblocked by numeric coverage thresholds during COVERAGE_ENFORCEMENT_SUSPENDED=true; reception requires all targets and proofs.",
    },
  };
}
