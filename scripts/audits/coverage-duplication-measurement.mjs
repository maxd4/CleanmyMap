import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { COVERAGE_METRICS, COVERAGE_PER_FILE_TOLERANCE_PP, COVERAGE_RISK_FAMILIES, COVERAGE_UNCLASSIFIED_RISK_DOMAIN, NODE_PYTHON_RISK_FAMILIES, classifyCoverageFile, getApplicableCoverageMetrics } from "../checks/coverage-policy.mjs";
import { inferRuntimeScope } from "../checks/reception-gate.mjs";
import { readOfflineQualityRun } from "../reports/quality-file-index.mjs";
import { CRITICALITY_WEIGHTS, RUNTIMES, defaultGit, normalizePath } from "./coverage-duplication-evidence.mjs";

export function runTargetedCoverageProducers({
  root,
  auditedSha,
  scope,
  coverageReport,
  targetFiles,
  baseRef,
  spawnFn = spawnSync,
  nodeExecutable = process.execPath,
}) {
  const targetRuntimes = scope === "all"
    ? (targetFiles
      ? [...new Set(targetFiles.map((f) => inferRuntimeScope(f)).filter(Boolean))]
      : RUNTIMES)
    : [scope];
  const actions = [];

  for (const runtime of targetRuntimes) {
    const existing = coverageReport.scopes?.find((entry) => entry.scope === runtime);
    if (existing?.state === "MEASURED") {
      actions.push({ runtime, status: "REUSED_ATTESTED", reason: "Fresh attested coverage already available." });
      continue;
    }

    let scriptPath = null;
    let args = [];
    if (runtime === "web") {
      scriptPath = path.join(root, "scripts", "ci", "run-targeted-web-coverage.mjs");
      const effectiveBaseRef = baseRef || auditedSha;
      const webFiles = (targetFiles ?? []).filter((f) => inferRuntimeScope(f) === "web");
      if (effectiveBaseRef && /^[0-9a-f]{40}$/i.test(effectiveBaseRef)) {
        args.push(`--base-ref=${effectiveBaseRef}`);
      }
      if (webFiles.length > 0) {
        args.push(`--zone-files=${webFiles.join(",")}`, "--measure-only");
      }
    } else if (runtime === "mobile") {
      scriptPath = path.join(root, "scripts", "ci", "run-mobile-coverage.mjs");
      args = ["--measure"];
    } else if (runtime === "node") {
      scriptPath = path.join(root, "scripts", "ci", "run-node-coverage.mjs");
      args = ["--measure"];
    } else if (runtime === "python") {
      scriptPath = path.join(root, "scripts", "ci", "run-python-coverage.mjs");
      args = ["--measure"];
    }

    if (!scriptPath) continue;
    const started = performance.now();
    const res = spawnFn(nodeExecutable, [scriptPath, ...args], {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    });
    const elapsedMs = Math.round(performance.now() - started);
    const ok = res.status === 0 && !res.error;
    actions.push({
      runtime,
      status: ok ? "MEASURED" : "FAILED",
      exitCode: res.status ?? null,
      elapsedMs,
      script: normalizePath(path.relative(root, scriptPath)),
      args,
    });
  }
  return actions;
}

export function resolveFileTargets(filePath, runtime) {
  if (!RUNTIMES.includes(runtime)) return { riskCategory: null, minimum: null };
  const classification = runtime === "mobile"
    ? { domain: "mobile-global" }
    : classifyCoverageFile(filePath, { scope: runtime });
  const domain = classification.domain;
  if (runtime === "mobile") {
    return { riskCategory: domain, minimum: { statements: 80, lines: 80, branches: 70, functions: 80 } };
  }
  if (runtime === "node" || runtime === "python") {
    return {
      riskCategory: domain,
      minimum: NODE_PYTHON_RISK_FAMILIES[domain]?.minimum ?? NODE_PYTHON_RISK_FAMILIES["other-node-python"].minimum,
    };
  }
  const family = domain === COVERAGE_UNCLASSIFIED_RISK_DOMAIN
    ? COVERAGE_RISK_FAMILIES["new-code-non-critical"]
    : (COVERAGE_RISK_FAMILIES[domain] ?? COVERAGE_RISK_FAMILIES["new-code-non-critical"]);
  return { riskCategory: domain, minimum: family.minimum };
}

export function buildCoverageBreakdown(coverageEntry, runtime, minimum) {
  const applicable = getApplicableCoverageMetrics(runtime);
  const metrics = {};
  for (const name of COVERAGE_METRICS) {
    if (!applicable.includes(name)) {
      metrics[name] = { covered: null, total: null, pct: null, nominalTarget: null, acceptedFloor: null, status: "NOT_APPLICABLE" };
      continue;
    }
    const raw = coverageEntry?.metrics?.[name];
    const target = minimum?.[name] ?? null;
    const floor = target !== null ? Math.max(0, target - COVERAGE_PER_FILE_TOLERANCE_PP) : null;
    if (!raw || raw.state !== "MEASURED" || !Number.isInteger(raw.total)) {
      metrics[name] = {
        covered: null,
        total: null,
        pct: null,
        nominalTarget: target,
        acceptedFloor: floor,
        status: raw?.state ?? "NOT_MEASURED",
      };
      continue;
    }
    const status = floor !== null && raw.pct < floor
      ? "UNDER_TARGET"
      : target !== null && raw.pct < target
        ? "PASS_WITH_TOLERANCE"
        : "PASS";
    metrics[name] = {
      covered: raw.covered,
      total: raw.total,
      pct: raw.pct,
      nominalTarget: target,
      acceptedFloor: floor,
      status,
    };
  }
  return metrics;
}

const EXCLUDED_DUPLICATION_PATH = /(?:^|\/)(?:node_modules|\.next|\.expo|\.turbo|dist|build|generated|vendor|coverage|__snapshots__|\.venv|venv|__pycache__|\.pytest_cache|artifacts|documentation|CANDIDATS_LOT_[^/]+|candidates)(?:\/|$)/;
const SUPPORTED_DUPLICATION_ROOTS = Object.freeze([
  "apps/web/src/", "apps/web/scripts/", "apps/web/data/", "apps/mobile/",
  "scripts/", "maintenance/python/", "e2e/",
]);
const FIXTURE_DATA_ROOTS = Object.freeze([
  "apps/web/data/", "apps/web/src/data/", "apps/web/src/lib/data/", "apps/web/src/fixtures/",
  "scripts/data/", "maintenance/python/src/fixtures/", "apps/web/src/__tests__/support/",
  "apps/mobile/tests/support/",
]);

export function isFileInAnalyzedDuplicationPerimeter(filePath, neededDupScopes = []) {
  const normalized = normalizePath(filePath);
  if (!normalized || EXCLUDED_DUPLICATION_PATH.test(normalized) || /\.snap$/.test(normalized)) return false;
  if (normalized.endsWith(".sql")) {
    return neededDupScopes.includes("sql-tests")
      && (normalized.startsWith("apps/web/supabase/tests/") || normalized.startsWith("e2e/"));
  }
  if (!/\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|py)$/.test(normalized)
    || !SUPPORTED_DUPLICATION_ROOTS.some((root) => normalized.startsWith(root))) return false;
  if (/\.(?:test|spec)\./.test(normalized) || /(?:^|\/)(?:test_[^/]+|[^/]+_test|conftest)\.py$/.test(normalized)) {
    return neededDupScopes.includes("tests");
  }
  if (FIXTURE_DATA_ROOTS.some((root) => normalized.startsWith(root))) return neededDupScopes.includes("fixtures/data");
  return neededDupScopes.includes("runtime");
}

export function validateRefreshedCoverageActions(actions, coverageReport) {
  for (const action of actions) {
    if (action.status !== "MEASURED") continue;
    const refreshed = coverageReport.scopes?.find((entry) => entry.scope === action.runtime);
    if (!refreshed || refreshed.state !== "MEASURED") action.status = "PRODUCER_REPORT_INVALID";
  }
}

function indexPreviousCoverage(map, scopes) {
  for (const scope of scopes) {
    for (const file of scope.files ?? []) {
      if (!map.has(file.path)) map.set(file.path, file);
    }
  }
}

export function readPreviousCoverageMap({ root, auditedSha, baseRef = null, fsApi = fs, gitRunner = defaultGit }) {
  const auditsDir = path.join(root, "artifacts", "quality-audits");
  if (!fsApi.existsSync(auditsDir)) return { map: new Map(), referenceSha: null };
  const prevMap = new Map();
  try {
    const candidateShas = [];
    if (baseRef) {
      const resolvedBase = gitRunner(["rev-parse", "--verify", `${baseRef}^{commit}`], root);
      if (resolvedBase && resolvedBase !== auditedSha) candidateShas.push(resolvedBase);
    } else if (auditedSha && /^[0-9a-f]{40}$/i.test(auditedSha)) {
      const ancestors = gitRunner(["rev-list", "--max-count=10", `${auditedSha}^`], root)
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter((s) => /^[0-9a-f]{40}$/i.test(s));
      candidateShas.push(...ancestors);
    }
    for (const prevSha of candidateShas) {
      if (!fsApi.existsSync(path.join(auditsDir, prevSha))) continue;
      const run = readOfflineQualityRun({ root, auditedHead: prevSha, fsApi });
      const cov = run?.reports?.coverage;
      if (!cov?.scopes) continue;
      indexPreviousCoverage(prevMap, cov.scopes);
      if (prevMap.size > 0) return { map: prevMap, referenceSha: prevSha };
    }
  } catch {
    return { map: new Map(), referenceSha: null };
  }
  return { map: prevMap, referenceSha: null };
}

export function readSeparateAuditTimings({ root, auditedSha, fsApi = fs }) {
  if (!auditedSha) return { status: "NOT_MEASURED", reason: "No audited SHA" };
  const shaRoot = path.join(root, "artifacts", "quality-audits", auditedSha);
  if (!fsApi.existsSync(shaRoot)) return { status: "NOT_MEASURED", reason: "No prior audit manifests for SHA" };
  const latestByAudit = {};
  for (const name of fsApi.readdirSync(shaRoot)) {
    const match = name.match(/^(coverage|duplication|all)--(.+)--manifest\.json$/);
    if (!match) continue;
    try {
      const manifest = JSON.parse(fsApi.readFileSync(path.join(shaRoot, name), "utf8"));
      const auditName = match[1];
      const existing = latestByAudit[auditName];
      if (!existing || String(manifest.generatedAt ?? "") > String(existing.generatedAt ?? "")) {
        latestByAudit[auditName] = manifest;
      }
    } catch {
      // Ignore malformed manifest
    }
  }
  return {
    status: Object.keys(latestByAudit).length > 0 ? "OBSERVED" : "NOT_MEASURED",
    manifestsFound: Object.keys(latestByAudit),
  };
}

export function computePriorityScore({ riskCategory, coverageMetrics, receptionVerdict, duplication }) {
  const crit = CRITICALITY_WEIGHTS[riskCategory] ?? 20;
  let covDeficit = 0;
  if (receptionVerdict === "FAIL") covDeficit += 50;
  else if (receptionVerdict === "PASS_WITH_TOLERANCE") covDeficit += 15;
  else if (receptionVerdict === "NOT_MEASURED") covDeficit += 10;

  const pcts = Object.values(coverageMetrics)
    .map((m) => m.pct)
    .filter((v) => typeof v === "number");
  if (pcts.length > 0) {
    const minPct = Math.min(...pcts);
    covDeficit += Math.max(0, 100 - minPct) * 0.5;
  }

  const dupScore = Math.min(50, (duplication.duplicatedLines ?? 0) * 1.5)
    + (duplication.cloneCount ?? 0) * 5
    + (duplication.occurrences?.some((o) => o.isCrossRuntime) ? 15 : 0);

  return Math.round((crit + covDeficit + dupScore) * 100) / 100;
}
