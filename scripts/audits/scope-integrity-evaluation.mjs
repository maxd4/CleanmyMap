import path from "node:path";
import { normalizeRepositoryPath } from "../checks/repository-view.mjs";
import { readFreshJsonIfExists } from "./scope-integrity-evidence.mjs";
import { isInstrumentableCoveragePath } from "../checks/coverage-policy.mjs";
import { REPORT_DEFINITIONS } from "../checks/prepare-sonarqube-coverage.mjs";
import { DUPLICATION_SCOPES, isPathAdmissibleForDuplicationScope } from "../checks/duplication-policy.mjs";
import { classifyFile as classifyNamingFile } from "../checks/check-file-naming.mjs";
import { SOURCE_ROOTS as MAINTAINABILITY_SOURCE_ROOTS } from "../checks/check-maintainability.mjs";
import { SOURCE_CONTENT_INSPECT_RE, MAINTAINABILITY_EXT_RE, IMPORT_GRAPH_ROOTS, IMPORT_GRAPH_EXT_RE, COMPLEXITY_ROOTS, COMPLEXITY_EXT_RE, STRUCTURE_ROOTS, STRUCTURE_EXT_RE, BLIND_SPOT_CODES } from "./scope-integrity-config.mjs";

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

export function matchesScopeFilter(classification, scope) {
  if (scope === "all") return true;
  if (scope === "web") return classification.productScope === "web";
  if (scope === "mobile") return classification.productScope === "mobile";
  if (scope === "node") return classification.runtime === "node";
  if (scope === "python") return classification.runtime === "python";
  if (scope === "sql") return /\.sql$/i.test(classification.path);
  return true;
}

export function shouldInspectContent(filePath) {
  if (!SOURCE_CONTENT_INSPECT_RE.test(filePath)) return false;
  return /(?:^|\/)(?:data|config|constants|types|fixtures?|helpers?|support|mocks?)(?:\/|\.|$)/i.test(filePath);
}

export function buildDefaultPolicies({ root, fsApi }) {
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

export function evaluateCoverageTool(filePath, classification, policies, freshEvidence) {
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

export function evaluateDuplicationTool(filePath, classification, policies, freshEvidence) {
  const scopeNames = Object.keys(policies.duplicationScopes);
  const matchedScopes = scopeNames.filter((scopeName) => policies.isDuplicationAdmissible(filePath, scopeName));
  const expectsSqlTest = /\.sql$/i.test(filePath) && classification.nature !== "migration"
    && (filePath.startsWith("apps/web/supabase/tests/") || filePath.startsWith("e2e/"));
  const legitimateRuntimeDataOverlap = isLegitimateRuntimeDataOverlap(classification, matchedScopes);
  const multiScopeMismatch = incompatibleDuplicationScopes(matchedScopes, legitimateRuntimeDataOverlap);
  if (multiScopeMismatch) return inconsistentDuplicationResult(matchedScopes, multiScopeMismatch);
  const categoryMismatch = duplicationCategoryMismatch(filePath, classification, matchedScopes, legitimateRuntimeDataOverlap);
  if (categoryMismatch) return inconsistentDuplicationResult(matchedScopes, categoryMismatch);

  const expected = duplicationExpectedInclusion(filePath, classification, matchedScopes);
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

function isLegitimateRuntimeDataOverlap(classification, scopes) {
  const runtimeData = classification.nature === "executable"
    || (classification.nature === "static-data" && classification.runtimeDataModule);
  return runtimeData && scopes.length === 2 && scopes.includes("runtime") && scopes.includes("fixtures/data");
}

function incompatibleDuplicationScopes(scopes, legitimateOverlap) {
  return scopes.length > 1 && !legitimateOverlap ? "INCOMPATIBLE_MULTI_CATEGORY_SELECTION" : null;
}

function duplicationCategoryMismatch(filePath, classification, scopes, legitimateOverlap) {
  if (classification.nature === "test-support" && scopes.includes("runtime") && !filePath.startsWith("e2e/")) {
    return BLIND_SPOT_CODES.TEST_HELPER_CLASSIFIED_AS_RUNTIME;
  }
  if (classification.nature === "executable" && scopes.includes("fixtures/data") && !legitimateOverlap) {
    return BLIND_SPOT_CODES.RUNTIME_CLASSIFIED_AS_FIXTURE_OR_DATA;
  }
  return null;
}

function inconsistentDuplicationResult(matchedScopes, divergence) {
  return {
    expectedInclusion: divergence !== BLIND_SPOT_CODES.TEST_HELPER_CLASSIFIED_AS_RUNTIME,
    effectiveInclusion: divergence === "INCOMPATIBLE_MULTI_CATEGORY_SELECTION" ? null : true,
    exclusionReason: null,
    divergence,
    status: "INCONSISTENT",
    matchedScopes,
  };
}

function duplicationExpectedInclusion(filePath, classification, matchedScopes) {
  const expectsRuntime = classification.nature === "executable"
    && ["web", "mobile", "node", "python"].includes(classification.runtime)
    && !filePath.startsWith("apps/web/scripts/");
  const expectsTest = classification.nature === "test" && !filePath.endsWith(".pgtap.sql");
  const expectsSqlTest = /\.sql$/i.test(filePath) && classification.nature !== "migration"
    && (filePath.startsWith("apps/web/supabase/tests/") || filePath.startsWith("e2e/"));
  return expectsRuntime || expectsTest || expectsSqlTest || matchedScopes.length > 0;
}

export function evaluateNamingTool(filePath, classification, policies) {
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

export function evaluateKnipTool(filePath, classification, policies, freshEvidence) {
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

export function evaluateTestSelectionSqlTool(filePath, classification, freshEvidence) {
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
export function configuredWorkspaceTool(expected, reason) {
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

export function detectObsoleteReferences({ candidateSet, policies }) {
  const findings = [];
  if (policies.knipWorkspaces) {
    for (const ws of policies.knipWorkspaces) {
      appendObsoleteKnipReferences(findings, candidateSet, ws, ws.rawEntry, "knip.entry");
      appendObsoleteKnipReferences(findings, candidateSet, ws, ws.rawIgnoreIssues, "knip.ignoreIssues");
    }
  }
  return findings;
}
