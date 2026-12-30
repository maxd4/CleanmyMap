#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";

import { gitExecutable } from "../ci/git-executable.mjs";
import { createRepositoryView, normalizeRepositoryPath } from "../checks/repository-view.mjs";
import {
  classifyRepositoryFile,
  normalizeQualityScope,
} from "../checks/quality-scope.mjs";
import { parseExplicitFileOptions } from "./quality-audit-options.mjs";
import { isScannable as isTypeSafetySource } from "../checks/check-type-safety.mjs";
import { workspaceLintPath } from "../checks/check-workspace-lint.mjs";
import { WEB_INSTRUMENTATION_FILES } from "../checks/quality-workspace-paths.mjs";
import { SCOPE_INTEGRITY_TOOLS, BLIND_SPOT_CODES, IGNORED_TREE_SEGMENTS, SUPPORTED_SCOPES } from "./scope-integrity-config.mjs";
import { loadFreshToolEvidence, projectScopeToolReports } from "./scope-integrity-evidence.mjs";
import {
  buildDefaultPolicies,
  configuredWorkspaceTool,
  detectObsoleteReferences,
  evaluateCoverageTool,
  evaluateDuplicationTool,
  evaluateKnipTool,
  evaluateNamingTool,
  evaluateRootPatternTool,
  evaluateTestSelectionSqlTool,
  matchesScopeFilter,
  shouldInspectContent,
} from "./scope-integrity-evaluation.mjs";
export { SCOPE_INTEGRITY_TOOLS, BLIND_SPOT_CODES, loadFreshToolEvidence, projectScopeToolReports, evaluateRootPatternTool };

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
