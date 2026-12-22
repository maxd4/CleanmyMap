#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";

import { gitExecutable } from "../ci/git-executable.mjs";
import { createRepositoryView, normalizeRepositoryPath } from "../checks/repository-view.mjs";
import {
  classifyRepositoryFile,
  normalizeQualityScope,
} from "../checks/quality-scope.mjs";
import { isInstrumentableCoveragePath, parseLcovLineCoverage } from "../checks/coverage-policy.mjs";
import { REPORT_DEFINITIONS, parseCobertura } from "../checks/prepare-sonarqube-coverage.mjs";
import { validateCoveragePublicationProof } from "../ci/coverage-publication.mjs";
import { createAuditPaths } from "./quality-audit-storage.mjs";
import { parseExplicitFileOptions } from "./quality-audit-options.mjs";
import {
  DUPLICATION_SCOPES,
  isPathAdmissibleForDuplicationScope,
} from "../checks/duplication-policy.mjs";
import { classifyFile as classifyNamingFile } from "../checks/check-file-naming.mjs";
import { SOURCE_ROOTS as MAINTAINABILITY_SOURCE_ROOTS } from "../checks/check-maintainability.mjs";
import { isScannable as isTypeSafetySource } from "../checks/check-type-safety.mjs";
import { workspaceLintPath } from "../checks/check-workspace-lint.mjs";
import { WEB_INSTRUMENTATION_FILES } from "../checks/quality-workspace-paths.mjs";
import { inventorySqlProofs } from "../ci/run-supabase-sql-proof.mjs";

export const SCOPE_INTEGRITY_TOOLS = Object.freeze([
  "coverage",
  "duplication",
  "naming",
  "import-graph-cycles",
  "complexity-maintainability",
  "structure",
  "knip",
  "test-selection-sql",
  "type-safety",
  "workspace-lint",
]);

export const SCOPE_INTEGRITY_STATUSES = Object.freeze([
  "MEASURED",
  "EXCLUDED_JUSTIFIED",
  "NOT_MEASURED",
  "UNCLASSIFIED",
  "INCONSISTENT",
]);

export const BLIND_SPOT_CODES = Object.freeze({
  EXECUTABLE_UNCOVERED_BY_ANY_TOOL: "EXECUTABLE_UNCOVERED_BY_ANY_TOOL",
  RUNTIME_CLASSIFIED_AS_FIXTURE_OR_DATA: "RUNTIME_CLASSIFIED_AS_FIXTURE_OR_DATA",
  TEST_HELPER_CLASSIFIED_AS_RUNTIME: "TEST_HELPER_CLASSIFIED_AS_RUNTIME",
  FORGOTTEN_EXTENSION: "FORGOTTEN_EXTENSION",
  CONTRADICTORY_EXCLUSION: "CONTRADICTORY_EXCLUSION",
  INCOMPATIBLE_MULTI_CATEGORY_SELECTION: "INCOMPATIBLE_MULTI_CATEGORY_SELECTION",
  CONFIG_INVENTORY_DRIFT: "CONFIG_INVENTORY_DRIFT",
  UNCOVERED_NEW_FILE: "UNCOVERED_NEW_FILE",
  OBSOLETE_REFERENCE_OR_ENTRYPOINT: "OBSOLETE_REFERENCE_OR_ENTRYPOINT",
});

const SUPPORTED_SCOPES = new Set(["web", "mobile", "node", "python", "sql", "all"]);
const SOURCE_CONTENT_INSPECT_RE = /\.(?:[cm]?[jt]sx?)$/i;
const MAINTAINABILITY_EXT_RE = /\.(?:mjs|js|ts|tsx)$/;
const IMPORT_GRAPH_EXT_RE = /\.(?:[cm]?[jt]sx?)$/i;
const IMPORT_GRAPH_ROOTS = Object.freeze(["apps/web/src", "apps/mobile", "scripts", "e2e"]);
const COMPLEXITY_EXT_RE = /\.(?:[cm]?[jt]sx?)$/i;
const COMPLEXITY_ROOTS = Object.freeze(["apps/web/src", "apps/mobile", "scripts"]);
const STRUCTURE_EXT_RE = /\.(?:[cm]?[jt]sx?)$/i;
const STRUCTURE_ROOTS = Object.freeze(["apps/web/src", "apps/mobile", "scripts"]);
const IGNORED_TREE_SEGMENTS = new Set([
  "node_modules", ".git", ".next", ".expo", ".turbo", "dist", "build",
  "coverage", ".venv", "venv", "__pycache__", ".pytest_cache", "artifacts", "vendor",
]);

function defaultGit(args, root) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8" }).trim();
}

export function normalizeScopeIntegrityScope(rawScope = "all") {
  const value = String(rawScope ?? "all").trim().toLowerCase();
  if (SUPPORTED_SCOPES.has(value)) return value;
  return normalizeQualityScope(rawScope);
}

export function parseScopeIntegrityOptions(argv = process.argv.slice(2)) {
  const { files, hasExplicitFiles, baseRef } = parseExplicitFileOptions(argv);
  const strict = argv.includes("--strict");
  const rawScope = argv.find((arg) => arg.startsWith("--scope="))?.slice("--scope=".length) ?? "all";
  return {
    scope: normalizeScopeIntegrityScope(rawScope),
    files,
    hasExplicitFiles,
    baseRef,
    strict,
  };
}

function globToRegExp(globPattern) {
  const normalized = normalizeRepositoryPath(globPattern);
  let regex = "^";
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];
    if (ch === "*" && normalized[i + 1] === "*") {
      if (normalized[i + 2] === "/") {
        regex += "(?:.*/)?";
        i += 3;
      } else {
        regex += ".*";
        i += 2;
      }
    } else if (ch === "*") {
      regex += "[^/]*";
      i += 1;
    } else if (ch === "?") {
      regex += "[^/]";
      i += 1;
    } else if (ch === "{") {
      const close = normalized.indexOf("}", i);
      if (close > i) {
        const options = normalized.slice(i + 1, close).split(",").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
        regex += `(?:${options.join("|")})`;
        i = close + 1;
      } else {
        regex += "\\{";
        i += 1;
      }
    } else {
      regex += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      i += 1;
    }
  }
  regex += "$";
  return new RegExp(regex);
}

function compilePatternList(patterns = []) {
  const positive = [];
  const negative = [];
  for (const raw of patterns) {
    const trimmed = String(raw ?? "").trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("!")) {
      negative.push(globToRegExp(trimmed.slice(1)));
    } else {
      positive.push(globToRegExp(trimmed));
    }
  }
  return { positive, negative };
}

function matchesCompiledPatterns(relPath, compiled) {
  if (!compiled || compiled.positive.length === 0) return false;
  if (!compiled.positive.some((re) => re.test(relPath))) return false;
  if (compiled.negative.some((re) => re.test(relPath))) return false;
  return true;
}

function readFreshJsonIfExists(filePath, fsApi) {
  try {
    if (!fsApi.existsSync(filePath)) return null;
    return JSON.parse(fsApi.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

// A report's configuration, observed rows and candidate attestation are separate facts.
export function projectScopeToolReports(reports = {}, auditedSha = null) {
  const paths = (rows, key) => new Set(rows.filter((row) => typeof row?.[key] === "string")
    .map((row) => normalizeRepositoryPath(row[key])));
  const projected = {};
  for (const audit of ["complexity", "maintainability"]) {
    const report = reports[audit];
    if (!Array.isArray(report?.metrics)) continue;
    projected[audit] = {
      files: paths(report.metrics, "path"),
      verified: report.readProvenance === "COMMITTED_SNAPSHOT" && report.auditedHead === auditedSha,
      complete: false,
    };
  }
  const cycle = reports.cycles;
  if (Array.isArray(cycle?.cycleObjects)) {
    const graph = cycle.report;
    projected.cycles = {
      files: new Set(cycle.cycleObjects.flatMap((entry) => Array.isArray(entry.files) ? entry.files : [])
        .filter((file) => typeof file === "string").map(normalizeRepositoryPath)),
      verified: cycle.readProvenance === "COMMITTED_SNAPSHOT" && graph?.provenance?.verified === true
        && graph.gitSha === auditedSha,
      complete: false, // cycle membership is not the graph's file inventory
    };
  }
  if (Array.isArray(reports.structure?.folders)) {
    projected.structureFolders = paths(reports.structure.folders, "path");
  }
  // Folder counts cannot establish per-file measurement.
  return projected;
}

function readBoundToolReports({ root, auditedSha, runId, fsApi }) {
  if (!/^[0-9a-f]{40}$/i.test(auditedSha ?? "") || !/^[A-Za-z0-9_-]+$/.test(runId ?? "")) return {};
  const reports = {};
  for (const audit of ["complexity", "maintainability", "cycles"]) {
    const paths = createAuditPaths({ root, auditedHead: auditedSha, audit, runId });
    const manifest = readFreshJsonIfExists(paths.manifest, fsApi);
    if (manifest?.schemaVersion !== 1 || manifest.audit !== audit || manifest.auditedHead !== auditedSha
      || manifest.runId !== runId || manifest.readProvenance !== "COMMITTED_SNAPSHOT") continue;
    const report = readFreshJsonIfExists(paths.report, fsApi);
    if (!report || report.error) continue;
    reports[audit] = { ...report, readProvenance: manifest.readProvenance, auditedHead: manifest.auditedHead };
  }
  return reports;
}

function readCoverageScopeEvidence({ root, auditedSha, fsApi, validateCoverage, def }) {
  const publicationRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT ?? path.join(root, "artifacts", "coverage-publication");
  if (!fsApi.existsSync(path.join(publicationRoot, auditedSha, def.scope, "coverage-publication-proof.json"))) return { status: "MISSING" };
  try {
    const { proof, root: proofRoot } = validateCoverage({ repositoryRoot: root, candidateSha: auditedSha, scope: def.scope });
    if (proof.candidateSha !== auditedSha) return { status: "STALE_CANDIDATE" };
    const source = def.format === "cobertura" ? def.coveragePath : def.lcovPath;
    const entry = proof.reports.find((report) => report.source === source && report.path === source);
    if (!entry) return { status: "INCOMPLETE_PROOF" };
    const content = fsApi.readFileSync(path.join(proofRoot, entry.path), "utf8");
    if (createHash("sha256").update(content).digest("hex") !== entry.sha256) return { status: "HASH_MISMATCH" };
    if (def.format === "cobertura") {
      const records = parseCobertura(content, def, root, { sourceRootDirectory: root, sourceFsApi: fsApi }).records;
      return { status: "ATTESTED", files: new Set(records.map((record) => record.source)) };
    }
    const records = parseLcovLineCoverage(content, { scope: def.scope, repositoryRoot: root });
    const files = new Set([...records].filter(([, lines]) => lines.size > 0)
      .map(([file]) => def.sourceRoot === "." ? file : `${def.sourceRoot}/${file}`));
    return { status: "ATTESTED", files };
  } catch (error) {
    const message = String(error?.message ?? "");
    const status = /candidate mismatch|candidate tree identity|candidate SHA/i.test(message) ? "STALE_CANDIDATE"
      : /incomplete|no reports|does not attest/i.test(message) ? "INCOMPLETE_PROOF" : "INVALID_OR_UNAVAILABLE_PROOF";
    return { status };
  }
}

export function loadFreshToolEvidence({ root, auditedSha, runId = null, fsApi = fs, toolReports = null,
  validateCoverage = validateCoveragePublicationProof }) {
  const evidence = {
    coverageMeasuredByScope: new Map(), coverageProofByScope: new Map(),
    duplicationMeasuredFiles: null, namingMeasured: false, cyclesMeasuredFiles: null,
    maintainabilityMeasuredFiles: null, complexityMeasuredFiles: null, structureMeasuredFiles: null,
    knipMeasured: false, sqlProofFiles: null, toolReports: {},
  };
  if (/^[0-9a-f]{40}$/i.test(auditedSha ?? "")) {
    for (const def of REPORT_DEFINITIONS) {
      const { status, files } = readCoverageScopeEvidence({ root, auditedSha, fsApi, validateCoverage, def });
      evidence.coverageProofByScope.set(def.scope, status);
      if (files) evidence.coverageMeasuredByScope.set(def.scope, files);
    }
  }
  const reports = toolReports ?? readBoundToolReports({ root, auditedSha, runId, fsApi });
  evidence.toolReports = projectScopeToolReports(reports, auditedSha);
  try {
    const inventory = inventorySqlProofs(root);
    evidence.sqlProofFiles = new Set([...inventory.pgtap, ...inventory.contracts, ...inventory.multisession]
      .filter((file) => !inventory.unregistered.includes(file)).map(normalizeRepositoryPath));
  } catch (error) {
    evidence.sqlInventoryError = error.message;
  }
  return evidence;
}

function loadKnipConfig(root, fsApi) {
  const knipPath = path.join(root, "scripts", "knip.json");
  const config = readFreshJsonIfExists(knipPath, fsApi);
  if (!config || !config.workspaces) return null;
  const workspaces = [];
  for (const [wsRoot, ws] of Object.entries(config.workspaces)) {
    const prefix = wsRoot === "." ? "" : `${normalizeRepositoryPath(wsRoot)}/`;
    const qualify = (pattern) => {
      const neg = pattern.startsWith("!");
      const clean = normalizeRepositoryPath(neg ? pattern.slice(1) : pattern);
      const full = prefix ? `${prefix}${clean}` : clean;
      return neg ? `!${full}` : full;
    };
    const projectPatterns = (ws.project ?? ["**/*.{js,mjs,cjs,ts,tsx,mts,cts}"]).map(qualify);
    const entryPatterns = (ws.entry ?? []).map(qualify);
    const ignorePatterns = (ws.ignore ?? []).map(qualify);
    workspaces.push({
      wsRoot,
      prefix,
      rawEntry: ws.entry ?? [],
      rawIgnoreIssues: Object.keys(ws.ignoreIssues ?? {}),
      projectCompiled: compilePatternList(projectPatterns),
      entryCompiled: compilePatternList(entryPatterns),
      ignoreCompiled: compilePatternList(ignorePatterns),
    });
  }
  return workspaces;
}

function matchesKnip(filePath, knipWorkspaces) {
  if (!knipWorkspaces) return { applicable: false, included: false, reason: "NO_KNIP_CONFIG" };
  for (const ws of knipWorkspaces) {
    if (ws.prefix && !filePath.startsWith(ws.prefix)) continue;
    if (matchesCompiledPatterns(filePath, ws.ignoreCompiled)) {
      return { applicable: true, included: false, workspace: ws.wsRoot, reason: "KNIP_IGNORE_PATTERN" };
    }
    if (matchesCompiledPatterns(filePath, ws.projectCompiled) || matchesCompiledPatterns(filePath, ws.entryCompiled)) {
      return { applicable: true, included: true, workspace: ws.wsRoot, reason: null };
    }
  }
  return { applicable: false, included: false, reason: "OUTSIDE_KNIP_WORKSPACE_PROJECT" };
}

function matchesScopeFilter(classification, scope) {
  if (scope === "all") return true;
  if (scope === "web") return classification.productScope === "web";
  if (scope === "mobile") return classification.productScope === "mobile";
  if (scope === "node") return classification.runtime === "node";
  if (scope === "python") return classification.runtime === "python";
  if (scope === "sql") return /\.sql$/i.test(classification.path);
  return true;
}

function shouldInspectContent(filePath) {
  if (!SOURCE_CONTENT_INSPECT_RE.test(filePath)) return false;
  return /(?:^|\/)(?:data|config|constants|types|fixtures?|helpers?|support|mocks?)(?:\/|\.|$)/i.test(filePath);
}

function buildDefaultPolicies({ root, fsApi }) {
  return {
    reportDefinitions: REPORT_DEFINITIONS,
    isInstrumentableCoverage: isInstrumentableCoveragePath,
    duplicationScopes: DUPLICATION_SCOPES,
    isDuplicationAdmissible: isPathAdmissibleForDuplicationScope,
    classifyNaming: classifyNamingFile,
    maintainabilityRoots: MAINTAINABILITY_SOURCE_ROOTS,
    maintainabilityExtRe: MAINTAINABILITY_EXT_RE,
    importGraphRoots: IMPORT_GRAPH_ROOTS,
    importGraphExtRe: IMPORT_GRAPH_EXT_RE,
    complexityRoots: COMPLEXITY_ROOTS,
    complexityExtRe: COMPLEXITY_EXT_RE,
    structureRoots: STRUCTURE_ROOTS,
    structureExtRe: STRUCTURE_EXT_RE,
    knipWorkspaces: loadKnipConfig(root, fsApi),
  };
}

function evaluateCoverageTool(filePath, classification, policies, freshEvidence) {
  const matchingDefs = policies.reportDefinitions.filter((def) => {
    if (def.sourceRoot === ".") return filePath.startsWith("scripts/");
    return filePath.startsWith(`${def.sourceRoot}/`);
  });
  if (matchingDefs.length > 1) {
    return {
      expectedInclusion: true,
      effectiveInclusion: null,
      exclusionReason: null,
      divergence: "INCOMPATIBLE_MULTI_CATEGORY_SELECTION",
      status: "INCONSISTENT",
      scopesMatched: matchingDefs.map((d) => d.scope),
    };
  }
  const def = matchingDefs[0] ?? null;
  const expected = def
    ? policies.isInstrumentableCoverage(filePath, { scope: def.scope })
    : false;
  const measuredSet = def ? freshEvidence.coverageMeasuredByScope.get(def.scope) ?? null : null;
  const effective = measuredSet ? measuredSet.has(filePath) : null;

  if (!expected) {
    return {
      expectedInclusion: false,
      effectiveInclusion: effective,
      exclusionReason: `NON_INSTRUMENTABLE_${classification.nature.toUpperCase()}`,
      divergence: effective === true ? "UNEXPECTED_COVERAGE_INCLUSION" : null,
      status: effective === true ? "INCONSISTENT" : "EXCLUDED_JUSTIFIED",
    };
  }
  if (!def) {
    return {
      expectedInclusion: true,
      effectiveInclusion: false,
      exclusionReason: "NO_COVERAGE_PRODUCER_FOR_ROOT",
      divergence: "EXECUTABLE_MISSING_COVERAGE_PRODUCER",
      status: "INCONSISTENT",
    };
  }
  if (measuredSet === null) {
    return {
      expectedInclusion: true,
      effectiveInclusion: null,
      exclusionReason: null,
      divergence: null,
      status: "NOT_MEASURED",
    };
  }
  return {
    expectedInclusion: true,
    effectiveInclusion: effective,
    exclusionReason: effective ? null : "MISSING_FROM_FRESH_COVERAGE_REPORT",
    divergence: effective ? null : "MISSING_FROM_FRESH_COVERAGE_REPORT",
    status: effective ? "MEASURED" : "INCONSISTENT",
  };
}

function evaluateDuplicationTool(filePath, classification, policies, freshEvidence) {
  const scopeNames = Object.keys(policies.duplicationScopes);
  const matchedScopes = scopeNames.filter((scopeName) => policies.isDuplicationAdmissible(filePath, scopeName));

  const legitimateRuntimeDataOverlap = (classification.nature === "executable"
    || (classification.nature === "static-data" && classification.runtimeDataModule))
    && matchedScopes.length === 2
    && matchedScopes.includes("runtime")
    && matchedScopes.includes("fixtures/data");
  if (matchedScopes.length > 1 && !legitimateRuntimeDataOverlap) {
    return {
      expectedInclusion: true,
      effectiveInclusion: null,
      exclusionReason: null,
      divergence: "INCOMPATIBLE_MULTI_CATEGORY_SELECTION",
      status: "INCONSISTENT",
      matchedScopes,
    };
  }

  const expectsRuntime = classification.nature === "executable"
    && ["web", "mobile", "node", "python"].includes(classification.runtime)
    && !filePath.startsWith("apps/web/scripts/");
  const expectsTest = classification.nature === "test" && !filePath.endsWith(".pgtap.sql");
  const expectsSqlTest = (/\.sql$/i.test(filePath) && classification.nature !== "migration"
    && (filePath.startsWith("apps/web/supabase/tests/") || filePath.startsWith("e2e/")));

  if (classification.nature === "test-support" && matchedScopes.includes("runtime") && !filePath.startsWith("e2e/")) {
    return {
      expectedInclusion: false,
      effectiveInclusion: true,
      exclusionReason: null,
      divergence: BLIND_SPOT_CODES.TEST_HELPER_CLASSIFIED_AS_RUNTIME,
      status: "INCONSISTENT",
      matchedScopes,
    };
  }

  if (classification.nature === "executable" && matchedScopes.includes("fixtures/data") && !legitimateRuntimeDataOverlap) {
    return {
      expectedInclusion: true,
      effectiveInclusion: true,
      exclusionReason: null,
      divergence: BLIND_SPOT_CODES.RUNTIME_CLASSIFIED_AS_FIXTURE_OR_DATA,
      status: "INCONSISTENT",
      matchedScopes,
    };
  }

  const expected = expectsRuntime || expectsTest || expectsSqlTest || matchedScopes.length > 0;
  if (!expected) {
    return {
      expectedInclusion: false,
      effectiveInclusion: false,
      exclusionReason: `EXCLUDED_${classification.nature.toUpperCase()}`,
      divergence: null,
      status: "EXCLUDED_JUSTIFIED",
      matchedScopes,
    };
  }

  if (matchedScopes.length === 0) {
    return {
      expectedInclusion: true,
      effectiveInclusion: false,
      exclusionReason: "OMITTED_FROM_DUPLICATION_SCOPES",
      divergence: expectsSqlTest ? "MISSING_SQL_TEST_SCOPE" : "OMITTED_FROM_DUPLICATION_SCOPES",
      status: "INCONSISTENT",
      matchedScopes,
    };
  }

  const effective = freshEvidence.duplicationMeasuredFiles
    ? freshEvidence.duplicationMeasuredFiles.has(filePath)
    : null;
  return {
    expectedInclusion: true,
    effectiveInclusion: effective,
    exclusionReason: null,
    divergence: null,
    status: effective === true ? "MEASURED" : "NOT_MEASURED",
    matchedScopes,
  };
}

function evaluateNamingTool(filePath, classification, policies) {
  const namingKind = policies.classifyNaming(filePath);
  const expected = classification.nature === "executable" || classification.nature === "test" || classification.nature === "test-support";
  if (!expected) {
    return {
      expectedInclusion: false,
      effectiveInclusion: false,
      exclusionReason: `NON_CODE_${classification.nature.toUpperCase()}`,
      divergence: null,
      status: "EXCLUDED_JUSTIFIED",
    };
  }
  if (classification.nature === "test-support" && namingKind === "tests") {
    return {
      expectedInclusion: true,
      effectiveInclusion: true,
      exclusionReason: null,
      divergence: "TEST_HELPER_CLASSIFIED_AS_TEST_EXECUTABLE",
      status: "INCONSISTENT",
    };
  }
  return {
    expectedInclusion: true,
    effectiveInclusion: true,
    exclusionReason: null,
    divergence: null,
    evidenceStatus: "CONFIGURATION_ONLY",
    status: "NOT_MEASURED",
  };
}

export function evaluateRootPatternTool(filePath, classification, roots, extRe, freshMeasuredSet, { allowTests = false, verified = true } = {}) {
  const inRoot = roots.some((rootPrefix) => filePath === rootPrefix || filePath.startsWith(`${rootPrefix}/`));
  const isCode = classification.nature === "executable" || (allowTests && classification.nature === "test");
  const expected = inRoot && isCode && ["web", "mobile", "node"].includes(classification.runtime);
  const effective = freshMeasuredSet ? freshMeasuredSet.has(filePath) : null;
  if (!expected) {
    return {
      expectedInclusion: false,
      effectiveInclusion: effective,
      exclusionReason: inRoot ? `EXCLUDED_${classification.nature.toUpperCase()}` : "OUTSIDE_TOOL_ROOTS",
      divergence: effective === true ? "UNEXPECTED_TOOL_INCLUSION" : null,
      status: effective === true ? "INCONSISTENT" : "EXCLUDED_JUSTIFIED",
    };
  }
  if (!extRe.test(filePath)) {
    return {
      expectedInclusion: true,
      effectiveInclusion: false,
      exclusionReason: "EXTENSION_NOT_MATCHED",
      divergence: BLIND_SPOT_CODES.FORGOTTEN_EXTENSION,
      status: "INCONSISTENT",
    };
  }
  return {
    expectedInclusion: true,
    effectiveInclusion: effective,
    exclusionReason: null,
    divergence: null,
    evidenceStatus: effective === true ? (verified ? "ATTESTED" : "UNATTESTED") : "UNAVAILABLE",
    status: effective === true && verified ? "MEASURED" : "NOT_MEASURED",
  };
}

function evaluateKnipTool(filePath, classification, policies, freshEvidence) {
  const match = matchesKnip(filePath, policies.knipWorkspaces);
  const isJsTs = /\.(?:[cm]?[jt]sx?)$/i.test(filePath) && classification.nature !== "type-declaration";
  if (isJsTs && match.reason === "NO_KNIP_CONFIG") {
    return { expectedInclusion: true, effectiveInclusion: null, exclusionReason: null, divergence: null, status: "NOT_MEASURED" };
  }
  if (!isJsTs || classification.nature === "generated" || classification.nature === "fixture") {
    return {
      expectedInclusion: false,
      effectiveInclusion: match.included,
      exclusionReason: `NON_JS_TS_${classification.nature.toUpperCase()}`,
      divergence: null,
      status: "EXCLUDED_JUSTIFIED",
    };
  }
  if (!match.included) {
    return {
      expectedInclusion: true,
      effectiveInclusion: false,
      exclusionReason: match.reason,
      divergence: match.reason === "KNIP_IGNORE_PATTERN" ? null : "NOT_COVERED_BY_KNIP_PROJECT",
      status: match.reason === "KNIP_IGNORE_PATTERN" ? "EXCLUDED_JUSTIFIED" : "INCONSISTENT",
    };
  }
  return {
    expectedInclusion: true,
    effectiveInclusion: freshEvidence.knipMeasured ? true : null,
    exclusionReason: null,
    divergence: null,
    status: freshEvidence.knipMeasured ? "MEASURED" : "NOT_MEASURED",
  };
}

function evaluateTestSelectionSqlTool(filePath, classification, freshEvidence) {
  const isSqlTest = /\.sql$/i.test(filePath)
    && classification.nature !== "migration"
    && (filePath.startsWith("apps/web/supabase/tests/") || filePath.startsWith("e2e/"));
  const isJsTest = classification.nature === "test" && !/\.sql$/i.test(filePath);
  if (!isSqlTest && !isJsTest) {
    return {
      expectedInclusion: false,
      effectiveInclusion: false,
      exclusionReason: "NOT_A_TEST_OR_SQL_PROOF",
      divergence: null,
      status: "EXCLUDED_JUSTIFIED",
    };
  }
  if (isSqlTest && freshEvidence.sqlProofFiles) {
    const effective = freshEvidence.sqlProofFiles.has(filePath);
    return {
      expectedInclusion: true,
      effectiveInclusion: effective,
      exclusionReason: effective ? null : "SQL_PROOF_NOT_INVENTORIED",
      divergence: effective ? null : "SQL_PROOF_NOT_INVENTORIED",
      evidenceStatus: "INVENTORY_ONLY",
      status: effective ? "NOT_MEASURED" : "INCONSISTENT",
    };
  }
  return {
    expectedInclusion: true,
    effectiveInclusion: null,
    exclusionReason: null,
    divergence: null,
    status: "NOT_MEASURED",
  };
}

// Configuration describes eligibility only. A configured file is never
// reported as measured without a producer's candidate-bound evidence.
function configuredWorkspaceTool(expected, reason) {
  return expected
    ? { expectedInclusion: true, effectiveInclusion: null, exclusionReason: null, divergence: null,
      evidenceStatus: "CONFIGURATION_ONLY", status: "NOT_MEASURED" }
    : { expectedInclusion: false, effectiveInclusion: false, exclusionReason: reason, divergence: null,
      status: "EXCLUDED_JUSTIFIED" };
}

function appendObsoleteKnipReferences(findings, candidateSet, workspace, list, label) {
  for (const item of list) {
    if (/[*?!{}]/.test(item)) continue;
    const full = workspace.prefix ? `${workspace.prefix}${normalizeRepositoryPath(item)}` : normalizeRepositoryPath(item);
    if (candidateSet.has(full)) continue;
    findings.push({ code: BLIND_SPOT_CODES.OBSOLETE_REFERENCE_OR_ENTRYPOINT, tool: "knip", file: full,
      detail: `${label} '${full}' absent du candidat Git`, severity: "warning" });
  }
}

function detectObsoleteReferences({ candidateSet, policies }) {
  const findings = [];
  if (policies.knipWorkspaces) {
    for (const ws of policies.knipWorkspaces) {
      appendObsoleteKnipReferences(findings, candidateSet, ws, ws.rawEntry, "knip.entry");
      appendObsoleteKnipReferences(findings, candidateSet, ws, ws.rawIgnoreIssues, "knip.ignoreIssues");
    }
  }
  return findings;
}

export async function runScopeIntegrityDiagnostic({
  root = process.cwd(),
  auditedSha = null,
  runId = null,
  toolReports = null,
  scope = "all",
  baseRef = null,
  files = [],
  hasExplicitFiles = false,
  strict = false,
  view = null,
  policies: customPolicies = null,
  freshReports = null,
  fsApi = fs,
  gitRunner = defaultGit,
} = {}) {
  const startMs = performance.now();
  const activeScope = normalizeScopeIntegrityScope(scope);
  const resolvedSha = auditedSha ?? (view ? "HEAD" : gitRunner(["rev-parse", "HEAD"], root));
  const repoView = view ?? createRepositoryView({ root, mode: "git", ref: resolvedSha });
  const rawCandidateFiles = repoView.listFiles().map(normalizeRepositoryPath);
  const rawCandidateSet = new Set(rawCandidateFiles);
  const allCandidateFiles = rawCandidateFiles
    .filter((f) => !f.split("/").some((seg) => IGNORED_TREE_SEGMENTS.has(seg)));
  const candidateSet = new Set(allCandidateFiles);

  let selectedFiles = allCandidateFiles;
  let selectionMode = "FULL_CANDIDATE";
  if (hasExplicitFiles || (Array.isArray(files) && files.length > 0)) {
    selectionMode = "EXPLICIT_FILES";
    const normalizedExplicit = [...new Set(files.map(normalizeRepositoryPath).filter(Boolean))];
    selectedFiles = normalizedExplicit;
  } else if (baseRef) {
    selectionMode = "BASE_REF_DIFF";
    const diffOut = gitRunner(["diff", "--name-only", "--no-renames", "--diff-filter=ACMRTUXB", `${baseRef}..${resolvedSha}`], root);
    const diffFiles = diffOut.split(/\r?\n/).map(normalizeRepositoryPath).filter(Boolean);
    selectedFiles = [...new Set(diffFiles)];
  }

  const policies = { ...buildDefaultPolicies({ root, fsApi }), ...(customPolicies ?? {}) };
  const freshEvidence = freshReports ?? loadFreshToolEvidence({ root, auditedSha: resolvedSha, runId, fsApi, toolReports });
  const projected = freshEvidence.toolReports ?? {};
  const complexity = projected.complexity;
  const maintainability = projected.maintainability;
  const cycles = projected.cycles;
  const combined = complexity && maintainability
    ? new Set([...complexity.files].filter((file) => maintainability.files.has(file))) : null;

  const fileRows = [];
  const findings = [];
  const toolCounts = Object.fromEntries(
    SCOPE_INTEGRITY_TOOLS.map((tool) => [tool, { MEASURED: 0, EXCLUDED_JUSTIFIED: 0, NOT_MEASURED: 0, UNCLASSIFIED: 0, INCONSISTENT: 0 }]),
  );

  for (const filePath of selectedFiles) {
    const existsInCandidate = candidateSet.has(filePath);
    let content = null;
    if (existsInCandidate && shouldInspectContent(filePath)) {
      try {
        content = repoView.readText(filePath);
      } catch {
        content = null;
      }
    }
    const classification = classifyRepositoryFile(filePath, { content });
    if (!matchesScopeFilter(classification, activeScope)) continue;

    if (classification.nature === "other" && /\.(?:[cm]?[jt]sx?|py|sql)$/i.test(filePath)) {
      findings.push({
        code: "UNCLASSIFIED_SOURCE_FILE",
        tool: "quality-scope",
        file: filePath,
        detail: `Fichier source non classifié (${classification.nature})`,
        severity: "error",
      });
    }
    if (classification.runtime === "unknown" && ["executable", "test", "test-support"].includes(classification.nature)) {
      findings.push({ code: "UNCLASSIFIED_SOURCE_RUNTIME", tool: "quality-scope", file: filePath,
        detail: "Source without a recognized runtime; assign an owner before claiming tool coverage.", severity: "error" });
    }

    const tools = {
      coverage: evaluateCoverageTool(filePath, classification, policies, freshEvidence),
      duplication: evaluateDuplicationTool(filePath, classification, policies, freshEvidence),
      naming: evaluateNamingTool(filePath, classification, policies),
      "import-graph-cycles": evaluateRootPatternTool(filePath, classification, policies.importGraphRoots, policies.importGraphExtRe, cycles?.files ?? freshEvidence.cyclesMeasuredFiles, { allowTests: true, verified: cycles?.verified ?? true }),
      "complexity-maintainability": evaluateRootPatternTool(filePath, classification, policies.maintainabilityRoots, policies.maintainabilityExtRe, combined ?? freshEvidence.maintainabilityMeasuredFiles, { verified: complexity && maintainability ? complexity.verified && maintainability.verified : true }),
      structure: evaluateRootPatternTool(filePath, classification, policies.structureRoots, policies.structureExtRe, freshEvidence.structureMeasuredFiles, { allowTests: true }),
      knip: evaluateKnipTool(filePath, classification, policies, freshEvidence),
      "test-selection-sql": evaluateTestSelectionSqlTool(filePath, classification, freshEvidence),
      "type-safety": configuredWorkspaceTool(
        (filePath.startsWith("apps/web/src/") || filePath.startsWith("apps/mobile/") || WEB_INSTRUMENTATION_FILES.includes(filePath)) && isTypeSafetySource(filePath),
        "OUTSIDE_TYPED_WORKSPACE_SOURCES",
      ),
      "workspace-lint": configuredWorkspaceTool(workspaceLintPath(filePath) !== null, "OUTSIDE_LINT_WORKSPACES"),
    };

    for (const [toolName, evaluation] of Object.entries(tools)) {
      if (toolName === "structure" && evaluation.status === "NOT_MEASURED" && projected.structureFolders?.has(path.posix.dirname(filePath))) {
        evaluation.evidenceStatus = "FOLDER_ONLY";
      }
      evaluation.configuredInclusion = evaluation.expectedInclusion;
      evaluation.evidenceStatus ??= evaluation.status === "MEASURED" ? "ATTESTED"
        : evaluation.effectiveInclusion === null ? "UNAVAILABLE" : "CONFIGURATION_ONLY";
      if (toolName === "coverage" && evaluation.expectedInclusion) {
        evaluation.evidenceStatus = freshEvidence.coverageProofByScope?.get(
          policies.reportDefinitions.find((def) => def.sourceRoot === "." ? filePath.startsWith("scripts/") : filePath.startsWith(`${def.sourceRoot}/`))?.scope,
        ) ?? (evaluation.status === "MEASURED" ? "ATTESTED" : "UNAVAILABLE");
      }
      toolCounts[toolName][evaluation.status] += 1;
      if (evaluation.status === "INCONSISTENT" && evaluation.divergence) {
        findings.push({
          code: evaluation.divergence,
          tool: toolName,
          file: filePath,
          detail: `${toolName}: ${evaluation.divergence}`,
          severity: "error",
        });
      }
    }

    const expectedAnywhere = Object.values(tools).some((t) => t.expectedInclusion);
    if (classification.nature === "executable" && !expectedAnywhere) {
      findings.push({
        code: selectionMode === "FULL_CANDIDATE" ? BLIND_SPOT_CODES.EXECUTABLE_UNCOVERED_BY_ANY_TOOL : BLIND_SPOT_CODES.UNCOVERED_NEW_FILE,
        tool: "all",
        file: filePath,
        detail: `Fichier exécutable absent de tous les périmètres (${classification.runtime})`,
        severity: "error",
      });
    }

    fileRows.push({
      path: filePath,
      existsInCandidate,
      classification,
      tools,
    });
  }

  if (selectionMode === "FULL_CANDIDATE" && activeScope === "all") {
    findings.push(...detectObsoleteReferences({ candidateSet: rawCandidateSet, policies }));
  }

  const errorFindings = findings.filter((f) => f.severity === "error");
  const status = errorFindings.length > 0 && strict ? "FAIL" : errorFindings.length > 0 ? "WARN" : "PASS";
  const durationMs = Math.round(performance.now() - startMs);

  return {
    schemaVersion: 1,
    kind: "quality-scope-integrity",
    status,
    attentionRequired: findings.length > 0,
    blocking: strict && errorFindings.length > 0,
    strict,
    scope: activeScope,
    selectionMode,
    baseRef,
    auditedSha: resolvedSha,
    runId,
    evidence: {
      coverage: Object.fromEntries(freshEvidence.coverageProofByScope ?? []),
      sqlInventory: freshEvidence.sqlProofFiles ? "INVENTORY_ONLY" : "UNAVAILABLE",
      ...(freshEvidence.sqlInventoryError ? { sqlInventoryError: freshEvidence.sqlInventoryError } : {}),
    },
    durationMs,
    summary: {
      totalFilesEvaluated: fileRows.length,
      totalFindings: findings.length,
      errorFindings: errorFindings.length,
      warningFindings: findings.length - errorFindings.length,
      toolCounts,
    },
    findings,
    files: fileRows,
  };
}

export function summarizeScopeIntegrityForIndex(report) {
  if (!report) return null;
  return {
    status: report.status,
    scope: report.scope,
    auditedSha: report.auditedSha,
    totalFilesEvaluated: report.summary?.totalFilesEvaluated ?? 0,
    totalFindings: report.summary?.totalFindings ?? 0,
    errorFindings: report.summary?.errorFindings ?? 0,
    warningFindings: report.summary?.warningFindings ?? 0,
    toolCounts: report.summary?.toolCounts ?? {},
    topFindings: (report.findings ?? []).slice(0, 25),
  };
}

export function formatScopeIntegrityReport(report) {
  const lines = [
    "# Audit d'intégrité des périmètres (`scope-integrity`)",
    "",
    `- Statut : **${report.status}** (strict: ${report.strict ? "oui" : "non"})`,
    `- Périmètre : \`${report.scope}\` (${report.selectionMode})`,
    `- SHA candidat : \`${report.auditedSha}\``,
    `- Fichiers évalués : ${report.summary.totalFilesEvaluated} | Durée : ${report.durationMs} ms`,
    `- Anomalies / angles morts : ${report.summary.totalFindings} (erreurs: ${report.summary.errorFindings}, avertissements: ${report.summary.warningFindings})`,
    "",
    "## Couverture des outils",
    "",
    "| Outil | MEASURED | EXCLUDED_JUSTIFIED | NOT_MEASURED | INCONSISTENT |",
    "| --- | ---: | ---: | ---: | ---: |",
  ];
  for (const tool of SCOPE_INTEGRITY_TOOLS) {
    const c = report.summary.toolCounts[tool];
    lines.push(`| ${tool} | ${c.MEASURED} | ${c.EXCLUDED_JUSTIFIED} | ${c.NOT_MEASURED} | ${c.INCONSISTENT} |`);
  }
  if (report.findings.length > 0) {
    lines.push("", "## Angles morts et contradictions détectés (top 30)", "");
    for (const f of report.findings.slice(0, 30)) {
      lines.push(`- [${f.severity.toUpperCase()}] \`${f.code}\` (${f.tool}) — \`${f.file}\` : ${f.detail}`);
    }
  }
  return `${lines.join("\n")}\n`;
}
