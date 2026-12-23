import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { gitExecutable, trustedCommandEnvironment } from "../ci/git-executable.mjs";
import { resolvePathWithinRoot } from "../ci/safe-paths.mjs";
import { createRepositoryView } from "../checks/repository-view.mjs";
import { classifyRepositoryFile } from "../checks/quality-scope.mjs";
import { findNamingViolations, validateNaming, loadBaseline as namingBaseline } from "../checks/check-file-naming.mjs";
import { runPathIntegrityCheck } from "../checks/check-path-integrity.mjs";
import { evaluateBoundary, loadBoundaryBaseline } from "../checks/check-architecture-import-boundary.mjs";
import { findPublicFacadeViolations } from "../checks/check-9c-public-facades.mjs";
import { validateRootFileHygiene } from "../checks/check-root-file-hygiene.mjs";
import { auditStackDocDrift } from "../checks/check-stack-doc-drift.mjs";
import { getComplexityTarget } from "../checks/complexity-policy.mjs";
import { runWorkspaceLint, workspaceLintPath } from "../checks/check-workspace-lint.mjs";
import { buildArchitectureImportGraph } from "../reports/generate-architecture-import-graph.mjs";
import { validateDocumentationGovernance } from "../checks/check-documentation-governance.mjs";
import { validateAgentGovernance } from "../checks/check-agent-governance.mjs";
import { inspectCandidateArtifactManifests } from "../checks/candidate-artifacts.mjs";
import { hasPagesSiteRouteDrift, runPagesSiteRouteDriftAudit } from "../checks/check-pages-site-route-drift.mjs";
import { detectIdenticalNewTests } from "../checks/reception-gate.mjs";
import { createCorrelationSignalsFromAuditResults, createRadarRows } from "../reports/generate-modularity-radar.mjs";
import { buildQualityTestabilityReport } from "../reports/quality-audit-signals.mjs";
import { isUiSourcePath, buildUiDensityReport } from "./ui-density.mjs";
import { isCanonicalSourcePath } from "../checks/check-maintainability.mjs";
import { isScannable } from "../checks/check-type-safety.mjs";
import { WEB_INSTRUMENTATION_FILES } from "../checks/quality-workspace-paths.mjs";
import { isInstrumentableCoveragePath } from "../checks/coverage-policy.mjs";
import { isCompleteQualityMeasurement, qualityMeasurementStatus, QUALITY_CATALOG } from "./quality-audit-catalog.mjs";
import { qualityVerdict, summarizeQualityVerdicts } from "./quality-verdict.mjs";
import { summarizeMutationReport } from "../checks/mutation-policy.mjs";
import { cachedQualityAnalysis } from "./quality-analysis-cache.mjs";
import { readQualityGitChanges } from "./quality-git-changes.mjs";
import { expandQualityDirectories, normalizeQualityDirectory } from "./quality-directory-selection.mjs";
import { mergeQualityQualifications, qualifyQualityFinding, qualityDebtProgress, qualityExceptionReviews, reviewPathExceptions, summarizeQualityFindings } from "./quality-finding-qualification.mjs";
import { qualityDefectIdentity, qualityFindingOrigin } from "./quality-finding-identity.mjs";

function git(root, args) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, env: trustedCommandEnvironment(), stdio: ["ignore", "pipe", "pipe"] });
}

function runtimeForFile(file) {
  const runtime = classifyRepositoryFile(file).runtime;
  return runtime === "postgresql" ? "sql" : runtime;
}

function isIdenticalTestSource(file) {
  return /(?:\.[cm]?[jt]sx?|\.py)$/i.test(file) && classifyRepositoryFile(file).nature === "test";
}

export function matchesQualityTargets(file, targets) {
  const code = /\.(?:[cm]?[jt]sx?|py|sql)$/i.test(file);
  const test = classifyRepositoryFile(file).nature === "test";
  const runtime = runtimeForFile(file);
  const applicationSource = file.startsWith("apps/web/src/") || file.startsWith("apps/mobile/");
  return targets.some((target) => {
    if (target === "any") return true;
    if (target === "code") return code;
    if (target === "coverage-source") return ["web", "mobile", "node", "python"].includes(runtime)
      && isInstrumentableCoveragePath(file, { scope: runtime });
    if (target === "module-source") return code && ["web", "mobile", "node", "python"].includes(runtime);
    if (target === "test") return test && isIdenticalTestSource(file);
    if (target === "typescript") return /\.(?:ts|tsx|mts|cts)$/i.test(file);
    if (target === "application-code") return applicationSource && /\.(?:[cm]?[jt]sx?)$/i.test(file);
    if (target === "application-typescript") return applicationSource && /\.(?:ts|tsx)$/.test(file);
    if (target === "application-typed") return (applicationSource || WEB_INSTRUMENTATION_FILES.includes(file)) && isScannable(file);
    if (target === "workspace-lint") return workspaceLintPath(file) !== null;
    if (target === "maintainability") return isCanonicalSourcePath(file)
      && (applicationSource || (runtime === "node" && file.startsWith("scripts/")));
    if (target === "ui") return applicationSource && isUiSourcePath(file);
    if (target === "documentation") return /\.(?:md|mdx)$/i.test(file);
    if (target === "configuration") return /(?:\.json|\.ya?ml|\.toml)$/i.test(file);
    return false;
  });
}

export function parseQualitySelectors(args, profile) {
  const options = { scope: "all", files: [], baseRef: null, changed: profile === "changed", measure: false, strict: false, json: false, explicitFiles: false };
  for (const arg of args.filter((item) => item.startsWith("--"))) {
    if (arg.startsWith("--scope=")) options.scope = arg.slice(8);
    else if (arg.startsWith("--dir=")) {
      options.explicitDirectories = true;
      (options.directories ??= []).push(normalizeQualityDirectory(arg.slice(6)));
    } else if (arg.startsWith("--files=") || arg.startsWith("--file=")) {
      options.explicitFiles = true;
      options.files.push(...arg.slice(arg.indexOf("=") + 1).split(",").filter(Boolean));
    } else if (arg.startsWith("--base-ref=")) options.baseRef = arg.slice(11);
    else if (arg === "--changed") options.changed = true;
    else if (arg === "--measure") options.measure = true;
    else if (arg === "--strict") options.strict = true;
    else if (arg === "--json") options.json = true;
    else throw new Error(`Unknown quality selector: ${arg}`);
  }
  if (!["all", "web", "mobile", "node", "python", "sql"].includes(options.scope)) throw new Error(`Unsupported quality scope: ${options.scope}`);
  options.files = [...new Set(options.files.map((file) => {
    const normalized = file.replaceAll("\\", "/").replace(/^\.\//, "");
    if (!normalized || normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized) || normalized.split("/").includes("..")) throw new Error(`Invalid repository path: ${file}`);
    return normalized;
  }))];
  if (options.directories) options.directories = [...new Set(options.directories)];
  if (options.baseRef === "") throw new Error("Empty base reference");
  if (options.baseRef) options.changed = true;
  return options;
}

export function selectQualityFiles({ root, view, options }) {
  const inventory = view.listFiles();
  const tracked = new Set(inventory);
  const present = (file) => tracked.has(file) && (!view.exists || view.exists(file));
  const explicit = options.explicitFiles || options.explicitDirectories;
  let baseSha = null;
  const excluded = [];
  const targeted = explicit || options.changed || ["node", "python", "sql"].includes(options.scope);
  if (options.baseRef || options.changed) {
    baseSha = git(root, ["rev-parse", "--verify", "--end-of-options", `${options.baseRef ?? "HEAD"}^{commit}`]).trim();
  }
  const changes = targeted ? readQualityGitChanges(root, baseSha ?? "HEAD") : [];
  const directoryInventory = [...new Set([...inventory, ...changes.flatMap((change) =>
    change.kind === "RENAMED" ? [change.from] : change.kind === "DELETED" ? [change.file] : [])])];
  const directories = options.explicitDirectories ? expandQualityDirectories(root, options.directories, directoryInventory) : [];
  let candidates = explicit ? [...new Set([...options.files, ...directories.flatMap((entry) => entry.files)])] : inventory;
  const changesByFile = new Map(changes.map((change) => [change.file, change]));
  for (const change of changes) if (change.kind === "RENAMED") changesByFile.set(change.from, { kind: "RENAMED_FROM", to: change.file });
  if (options.changed) {
    const changed = new Set(changesByFile.keys());
    if (explicit) {
      for (const file of candidates.filter((candidate) => !changed.has(candidate))) {
        excluded.push({ file, reason: present(file) ? "UNCHANGED" : "NOT_IN_AUDITED_TREE" });
      }
    }
    candidates = explicit ? candidates.filter((file) => changed.has(file)) : [...changed];
  }
  const selected = candidates.filter((file) => {
    const change = changesByFile.get(file);
    const reason = change?.kind === "RENAMED_FROM" ? "RENAMED_TO"
      : change?.kind === "DELETED" ? "DELETED_FROM_WORKTREE"
        : ["UNMERGED", "UNKNOWN", "BROKEN"].includes(change?.kind) ? "GIT_CHANGE_UNRESOLVED"
      : !present(file) ? "NOT_IN_AUDITED_TREE"
      : options.scope !== "all" && runtimeForFile(file) !== options.scope ? "OUTSIDE_RUNTIME_SCOPE" : null;
    if (reason) excluded.push({ file, reason, ...(change?.to ? { to: change.to } : {}) });
    return !reason;
  });
  if (options.explicitDirectories) {
    for (const file of selected) resolvePathWithinRoot(root, file, { label: "quality selection" });
  }
  const liveDifferences = targeted && selected.length ? new Set([
    ...git(root, ["diff", "--name-only", "-z", "--no-renames", "HEAD", "--"]).split("\0"),
    ...git(root, ["ls-files", "--others", "--exclude-standard", "-z"]).split("\0"),
  ].filter(Boolean)) : new Set();
  const selectedSet = new Set(selected);
  const directorySelections = directories.map(({ directory, files }) => {
    const selectedFiles = files.filter((file) => selectedSet.has(file));
    const status = selectedFiles.length ? "SELECTED" : !files.some(present) ? "EMPTY_DIRECTORY"
      : options.scope !== "all" && !files.some((file) => present(file) && runtimeForFile(file) === options.scope) ? "OUTSIDE_RUNTIME_SCOPE" : "NO_CHANGED_FILES";
    return { directory, status, inventoryFiles: files.length, selectedFiles: selectedFiles.length };
  });
  return { files: [...new Set(selected)].sort(), baseSha, excluded: excluded.sort((a, b) => a.file.localeCompare(b.file)), targeted, scope: options.scope,
    ...(options.explicitDirectories ? { directorySelections } : {}),
    issues: [...excluded.filter((entry) => entry.reason === "GIT_CHANGE_UNRESOLVED"
      || options.explicitFiles && entry.reason === "NOT_IN_AUDITED_TREE"),
      ...directorySelections.filter((entry) => entry.status === "EMPTY_DIRECTORY").map(({ directory }) => ({ directory, reason: "EMPTY_DIRECTORY" }))],
    ...(targeted ? { changes: changes.filter((change) => options.changed || explicit
      && (candidates.includes(change.file) || candidates.includes(change.from)) || !explicit && runtimeForFile(change.file) === options.scope) } : {}),
    ...(targeted ? { liveDifferences: selected.filter((file) => liveDifferences.has(file)).sort() } : {}) };
}

const graphProducers = new Set(["import-graph", "architecture-boundary", "cycles", "structure"]);
const scopedGlobalProducers = new Set(["dead-code", "duplication", "coverage", "scope-integrity", "hotspots", "testability", "modularity", "coverage-duplication"]);
const repositoryFindingProducers = new Set(["root-hygiene", "stack-doc-drift", "documentation-maintainability", "documentation-governance", "reference-drift", "route-drift"]);

export function describeQualitySelectors({ options, selection, producer, analysis }) {
  const targeted = selection?.targeted === true;
  const applicableFiles = targeted ? selection.files.filter((file) => matchesQualityTargets(file, producer.targets)) : null;
  const referenceCorpus = graphProducers.has(producer.id) || producer.id === "import-graph" ? "WEB_AND_MOBILE_DEPENDENCY_GRAPH"
    : producer.id === "dead-code" ? "REPOSITORY_KNIP_GRAPH"
      : producer.id === "duplication" ? "REPOSITORY_CLONE_CORPUS"
        : ["documentation-maintainability", "reference-drift"].includes(producer.id) ? "REPOSITORY_DOCUMENTS_AND_CONTRACT_REFERENCES"
        : producer.id === "type-safety" ? "TYPESCRIPT_PROJECTS"
          : producer.id === "identical-tests" ? "HISTORICAL_TEST_PEERS"
            : ["coverage", "coverage-duplication"].includes(producer.id) ? "NATIVE_COVERAGE_REPORTS"
              : producer.selectionMode === "SELECTED_FILES" ? "SELECTED_SOURCES" : "PRODUCER_DEFINED";
  return {
    requested: { scope: options.scope, files: options.explicitFiles ? options.files : null, directories: options.explicitDirectories ? options.directories : null,
      baseRef: options.baseRef, changed: options.changed, measure: options.measure },
    applicable: { scope: options.scope, files: applicableFiles,
      ...(selection?.directorySelections ? { directories: selection.directorySelections.map(({ directory, status }) => {
        const count = applicableFiles.filter((file) => directory === "." || file.startsWith(`${directory}/`)).length;
        return { directory, applicableFiles: count, status: status === "SELECTED" && !count ? "NO_APPLICABLE_FILES" : status };
      }) } : {}) },
    analyzed: { mode: analysis?.mode ?? "NOT_REPORTED", scope: analysis?.scope ?? null,
      measuredFiles: analysis?.measuredFiles ?? null, unmeasuredFiles: analysis?.unmeasuredFiles ?? null },
    referenceCorpus,
    findings: { mode: targeted ? "SELECTED_FILES" : repositoryFindingProducers.has(producer.id) || options.scope === "all" ? "GLOBAL" : "RUNTIME_SCOPE",
      scope: !targeted && repositoryFindingProducers.has(producer.id) ? "repository" : options.scope, unlocated: "GLOBAL" },
    policy: { scope: targeted && producer.selectionMode === "SELECTED_FILES" ? "SELECTED_FILES" : analysis?.policyScope ?? "NATIVE_PRODUCER_SCOPE",
      localVerdict: targeted && producer.selectionMode !== "SELECTED_FILES" ? "NOT_EVALUATED" : null },
  };
}

export function describeQualityAnalysis(producer, result, selection, scope, graph = null) {
  if (result.measurementStatus === "EXCLUDED_JUSTIFIED") return {
    mode: "EXCLUDED", scope, reason: result.reason ?? "OUTSIDE_PRODUCER_SCOPE",
    ...(selection?.targeted ? { selectedFiles: selection.files } : {}),
  };
  if (selection?.targeted && producer.selectionMode === "SELECTED_FILES") {
    const applicable = selection.files.filter((file) => matchesQualityTargets(file, producer.targets));
    const excludedFiles = selection.files.filter((file) => !applicable.includes(file))
      .map((file) => ({ file, reason: "OUTSIDE_PRODUCER_SOURCE_SCOPE" }));
    const measured = result.measuredFiles
      ?? (Array.isArray(result.maintainabilityStatuses) ? result.maintainabilityStatuses.filter((row) => row.status === "PRESENT").map((row) => row.path) : null)
      ?? (producer.id === "type-safety" && Array.isArray(result.coverage) ? result.coverage.flatMap((row) => row.measuredFilePaths ?? []) : null)
      ?? result.sourceFiles
      ?? (Array.isArray(result.rows) ? result.rows.map((row) => row.file) : null)
      ?? (Array.isArray(result.files) ? result.files.filter((row) => row.status !== "NOT_MEASURED").map((row) => row.file) : null);
    return { mode: "SELECTED_FILES", selectedFiles: applicable, excludedFiles,
      ...(Array.isArray(measured) ? { measuredFiles: measured,
        unmeasuredFiles: applicable.filter((file) => !measured.includes(file)).map((file) => ({ file, reason: "ENGINE_DID_NOT_MEASURE" })) } : {}) };
  }
  if (producer.selectionMode === "SELECTED_FILES") return { mode: "SCOPE", scope };
  if (selection?.targeted && graphProducers.has(producer.id) && graph) {
    const nodes = new Set((graph.nodes ?? []).map((node) => node.path));
    const liveDifferences = new Set(selection.liveDifferences ?? []);
    const unmeasuredFiles = selection.files.filter((file) => matchesQualityTargets(file, producer.targets)).flatMap((file) => {
      const reason = !nodes.has(file) ? "OUTSIDE_COMMITTED_GRAPH" : liveDifferences.has(file) ? "WORKTREE_DIFFERS_FROM_GRAPH" : null;
      return reason ? [{ file, reason }] : [];
    });
    return { mode: "GLOBAL", scope: "WEB_AND_MOBILE_DEPENDENCY_GRAPH", findingProjection: "SELECTED_FILES", policyScope: "GLOBAL", unmeasuredFiles };
  }
  return {
    mode: "GLOBAL",
    scope: graphProducers.has(producer.id) ? "WEB_AND_MOBILE_DEPENDENCY_GRAPH"
      : result.scope ?? (scopedGlobalProducers.has(producer.id) ? scope : "REPOSITORY_OR_PRODUCER_INPUTS"),
    ...(selection?.targeted ? { findingProjection: "SELECTED_FILES", policyScope: "GLOBAL" } : {}),
  };
}

export function readQualitySources(root, files) {
  return files.map((file) => {
    const absolutePath = resolvePathWithinRoot(root, file, { label: "quality selection" });
    return { path: file, absolutePath, source: fs.readFileSync(absolutePath, "utf8") };
  });
}

export async function runSelectedQualityAnalysis(id, { root, files, complexityReport }) {
  if (id === "maintainability") {
    const { analyzeMaintainabilitySources } = await import("../checks/check-maintainability.mjs");
    const selected = files.filter((file) => matchesQualityTargets(file, ["maintainability"]));
    if (!selected.length) return { status: "PASS", measurementStatus: "EXCLUDED_JUSTIFIED", reason: "NO_APPLICABLE_SOURCE_FILES" };
    return analyzeMaintainabilitySources({ files: readQualitySources(root, selected), complexityReport, sourceRoots: selected });
  }
  if (id === "type-safety") {
    const { analyzeTypeSafetySources } = await import("../checks/check-type-safety.mjs");
    const selected = files.filter((file) => matchesQualityTargets(file, ["application-typed"]));
    if (!selected.length) return { status: "PASS", measurementStatus: "EXCLUDED_JUSTIFIED", reason: "NO_APPLICABLE_SOURCE_FILES" };
    const tracked = new Set(git(root, ["ls-files", "-z", "--", ...selected]).split("\0").filter(Boolean));
    const changed = new Set(git(root, ["diff", "--name-only", "-z", "HEAD", "--", ...selected]).split("\0").filter(Boolean));
    const sources = readQualitySources(root, selected).map((file) => ({ ...file, workspace: file.path.startsWith("apps/web/") ? "web" : "mobile", tracked: tracked.has(file.path), gitStatus: changed.has(file.path) ? "MODIFIED" : "" }));
    return analyzeTypeSafetySources({ root, files: sources });
  }
  if (id === "ui-density") {
    const selected = files.filter((file) => matchesQualityTargets(file, ["ui"]));
    if (!selected.length) return { status: "PASS", measurementStatus: "EXCLUDED_JUSTIFIED", reason: "NO_APPLICABLE_SOURCE_FILES" };
    const sources = new Map(readQualitySources(root, selected).map((file) => [file.path, file.source]));
    return { ...buildUiDensityReport({ root, auditedSha: "WORKTREE", selectedFiles: selected,
      repositoryViewFactory: () => ({ readText: (file) => sources.get(file) }) }), readProvenance: "WORKTREE_LIVE" };
  }
  return null;
}

export function exactQualityEvidence(root, file, sha, { mutation = false } = {}) {
  const absolute = path.join(root, file);
  if (!fs.existsSync(absolute)) return { measurementStatus: "NOT_MEASURED", reason: "EVIDENCE_MISSING" };
  const report = JSON.parse(fs.readFileSync(absolute, "utf8"));
  const sourceSha = report.sourceSha ?? report.candidateSha;
  if (sourceSha !== sha) return { measurementStatus: "STALE", sourceSha: sourceSha ?? null, reason: "EVIDENCE_SHA_MISMATCH" };
  if (mutation && (report.provenance !== "EXACT_CANDIDATE" || report.candidateSha !== sha || !["DYNAMIC_CANDIDATE", "WORKTREE"].includes(report.candidateScope))) {
    return { measurementStatus: "NOT_MEASURED", reason: "MUTATION_PROVENANCE_UNVERIFIED" };
  }
  if (mutation) {
    let summary;
    try { summary = summarizeMutationReport(report); }
    catch { return { measurementStatus: "NOT_MEASURED", reason: "MUTATION_REPORT_MALFORMED", sourceSha }; }
    if (!summary.total) return { measurementStatus: "NOT_MEASURED", reason: "MUTATION_REPORT_EMPTY", sourceSha };
    return { measurementStatus: summary.counts.error ? "PARTIAL" : "MEASURED", sourceSha, report, summary,
      ...(summary.counts.error ? { reason: "MUTATION_RESULTS_INCOMPLETE" } : {}) };
  }
  if (report.sourceSha !== sha || !Number.isInteger(report.schemaVersion) || report.schemaVersion < 1 || !report.domains
    || typeof report.domains !== "object" || Array.isArray(report.domains) || !Object.keys(report.domains).length
    || Object.values(report.domains).some((domain) => !domain || typeof domain !== "object"
      || ["runtimeFiles", "testFiles", "runtimeFilesWithDirectTest", "runtimeFilesWithoutDirectTest"].some((key) => !Number.isInteger(domain[key]) || domain[key] < 0))) {
    return { measurementStatus: "NOT_MEASURED", reason: "MODULE_METRICS_MALFORMED" };
  }
  return { measurementStatus: "MEASURED", sourceSha, report };
}

export function createQualityProducers({ root, auditedSha, runId, options, legacy, repositoryViewFactory = createRepositoryView, documentationRunner = null, coverageDuplicationRunner = null, publicFacadeRunner = findPublicFacadeViolations }) {
  let view;
  let liveView;
  let selection;
  let selectedFiles;
  const getView = () => view ??= repositoryViewFactory({ root, ref: auditedSha });
  const getLiveView = () => {
    if (liveView) return liveView;
    const files = [...new Set(git(root, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean))];
    const readText = (file) => fs.readFileSync(resolvePathWithinRoot(root, file, { label: "quality selection" }), "utf8");
    const fileSet = new Set(files);
    liveView = { listFiles: () => files, readText, exists: (file) => fileSet.has(file) && fs.existsSync(resolvePathWithinRoot(root, file, { label: "quality selection" })) };
    return liveView;
  };
  const usesLiveSelection = options.explicitFiles || options.explicitDirectories || options.changed || ["node", "python", "sql"].includes(options.scope);
  const getSelection = () => selection ??= selectQualityFiles({ root, view: usesLiveSelection ? getLiveView() : getView(), options });
  const executeProducer = async (id, { results }) => {
    const dependency = (name) => results.get(name);
    const selected = () => selectedFiles ??= new Set(getSelection().files);
    const report = (findings, extra = {}) => ({ status: "PASS", measurementStatus: "MEASURED", readProvenance: "COMMITTED_SNAPSHOT", findings, ...extra });
    if (id === "inventory") return { view: getView(), selectionView: usesLiveSelection ? getLiveView() : getView(), selection: getSelection(), measurementStatus: "MEASURED" };
    if (id === "public-facades") {
      const violations = publicFacadeRunner(getView());
      return report(violations.map((message) => ({
        rule: "PUBLIC_FACADE_BOUNDARY", message,
        file: message.match(/apps\/web\/[^\s]+/)?.[0] ?? null,
      })), { status: violations.length ? "FAIL" : "PASS", policyScope: "repository" });
    }
    if (id === "root-hygiene") {
      const result = validateRootFileHygiene(getView(), { repositoryRoot: root });
      const findings = ["forbidden", "forbiddenRootDirectories", "forbiddenTrackedPaths"]
        .flatMap((rule) => result[rule].map((file) => ({ file, rule })));
      return report(findings, { status: findings.length ? "FAIL" : "PASS", policyScope: "repository",
        readProvenance: "COMMITTED_SNAPSHOT_AND_WORKTREE_PHYSICAL_ROOT" });
    }
    if (id === "stack-doc-drift") {
      const findings = auditStackDocDrift(root, { view: getView() });
      return report(findings, { status: findings.length ? "FAIL" : "PASS", policyScope: "repository" });
    }
    if (id === "workspace-lint") {
      return runWorkspaceLint({ root, scope: options.scope,
        files: getSelection().targeted ? getSelection().files.filter((file) => workspaceLintPath(file)) : null });
    }
    if (id === "coverage-duplication" && options.measure) {
      const selection = getSelection();
      const boundedWeb = selection.targeted && selection.files.length > 0
        && selection.files.every((file) => file.startsWith("apps/web/"));
      if (!boundedWeb) {
        const coverage = dependency("coverage");
        const duplication = dependency("duplication");
        if (!duplication?.results?.length) {
          return { status: "SKIPPED_BY_POLICY", measurementStatus: "NOT_MEASURED", reason: "DUPLICATION_MEASUREMENT_UNAVAILABLE" };
        }
        if (duplication.evidenceScope === "SELECTED_FILES") {
          return { status: "SKIPPED_BY_POLICY", measurementStatus: "NOT_MEASURED", reason: "GLOBAL_DUPLICATION_METRICS_UNAVAILABLE" };
        }
        // An aggregate measurement may reuse evidence and measure duplication.
        // It must never start an unbounded coverage campaign.
        const runner = coverageDuplicationRunner ?? (await import("./coverage-duplication-diagnostic.mjs")).runCoverageDuplicationDiagnostic;
        const result = await runner({
          root, auditedSha, scope: ["web", "mobile", "node", "python"].includes(options.scope) ? options.scope : "all",
          ...(selection.targeted ? { files: selection.files, hasExplicitFiles: true } : {}),
          measure: false, coverageRunner: () => coverage, duplicationRunner: () => duplication,
        });
        const measurementStatus = result.measurementStatus === "MIXED" ? "PARTIAL"
          : result.measurementStatus === "MEASUREMENT_FAILED" ? "NOT_MEASURED"
            : result.measurementStatus === "MEASURED_NOT_RATCHETED" ? "MEASURED" : result.measurementStatus;
        return { ...result, measurementStatus, executionStatus: result.error || result.measurementStatus === "MEASUREMENT_FAILED" ? "FAIL" : "PASS", policyScope: "repository" };
      }
    }
    if (id === "import-graph") {
      const { value: graph, cache } = cachedQualityAnalysis({ root, kind: "import-graph", ref: auditedSha, calculate: () => buildArchitectureImportGraph({ root, ref: auditedSha, source: "git-ref", view: getView() }) });
      return { graph, cache, readProvenance: "COMMITTED_SNAPSHOT", sourceSha: auditedSha, measurementStatus: graph.provenance?.verified ? "MEASURED" : "PARTIAL" };
    }
    if (id === "architecture-boundary") {
      const graph = dependency("import-graph").graph;
      const boundary = evaluateBoundary(graph, loadBoundaryBaseline({ view: getView() }));
      return report(boundary.currentViolations, { status: boundary.status, boundary });
    }
    if (id === "file-naming") {
      const baselinePath = "scripts/checks/file-naming-baseline.json";
      const baseline = getView().exists(baselinePath) ? JSON.parse(getView().readText(baselinePath)) : namingBaseline(root);
      const result = validateNaming({ trackedFiles: [...selected()], baseline });
      // Exception identities belong to the repository registry. A selected-file
      // projection cannot establish that an exception has lost its violation.
      const corpus = usesLiveSelection ? getLiveView() : getView();
      const corpusFiles = corpus.listFiles();
      const sameCorpus = corpusFiles.length === result.trackedFiles.length && corpusFiles.every((file) => selected().has(file));
      const repositoryViolations = (sameCorpus ? result.violations : findNamingViolations(corpusFiles))
        .filter((entry) => !corpus.exists || corpus.exists(entry.path));
      return report([...result.newViolations, ...result.accepted.map((entry) => ({ ...entry, classification: "JUSTIFIED_EXCEPTION" }))], { status: result.newViolations.length || result.configurationErrors.length ? "FAIL" : "PASS", readProvenance: getSelection().targeted ? "WORKTREE_LIVE" : "COMMITTED_SNAPSHOT", summary: { reviewed: result.trackedFiles.length, activeDebtViolations: repositoryViolations.length, policyViolations: result.newViolations.length, baselineAccepted: result.accepted.length }, configurationErrors: result.configurationErrors, qualityAcceptedExceptions: result.accepted, exceptionReviewScope: "REPOSITORY", exceptionReviews: reviewPathExceptions(baseline.exceptions, repositoryViolations) });
    }
    if (id === "path-integrity") {
      const result = runPathIntegrityCheck({ root });
      const accepted = new Set(result.accepted.map((entry) => `${entry.path}\0${entry.rule}`));
      return report(result.violations.filter((entry) => selected().has(entry.path))
        .map((entry) => accepted.has(`${entry.path}\0${entry.rule}`)
        ? { ...entry, classification: "JUSTIFIED_EXCEPTION" } : entry), { status: result.newViolations.length || result.configurationErrors.length || result.staleExceptions.length ? "FAIL" : "PASS", readProvenance: "WORKTREE_LIVE", policyScope: "repository", qualityAcceptedExceptions: result.accepted, exceptionReviewScope: "REPOSITORY", exceptionReviews: reviewPathExceptions(namingBaseline(root).pathIntegrityExceptions, result.violations) });
    }
    if (id === "documentation-governance") {
      const findings = [...validateDocumentationGovernance(getView()), ...validateAgentGovernance(root, { view: getView(), candidateInspection: inspectCandidateArtifactManifests(root, { view: getView() }) })];
      return report(findings, { status: findings.some((entry) => typeof entry === "string" || entry.severity !== "WARNING") ? "FAIL" : "PASS" });
    }
    if (id === "reference-drift") {
      const docs = dependency("documentation-maintainability");
      if (!Array.isArray(docs.documents)) return { measurementStatus: "NOT_MEASURED", reason: "DOCUMENTATION_REPORT_UNAVAILABLE" };
      return report(docs.documents.flatMap((doc) => (doc.internalLinks?.invalid ?? []).map((link) => ({ file: doc.path, link }))));
    }
    if (id === "modularity") {
      const inputs = Object.fromEntries(results);
      const topHeavy = dependency("top-heavy");
      if (!Array.isArray(topHeavy.rows)) return { measurementStatus: "NOT_MEASURED", reason: "TOP_HEAVY_REPORT_UNAVAILABLE" };
      const completeInputs = ["top-heavy", "cycles", "dead-code", "duplication", "complexity"].every((name) => dependency(name).measurementStatus === "MEASURED");
      const correlations = createCorrelationSignalsFromAuditResults(completeInputs ? inputs : {});
      return report([], {
        measurementStatus: correlations.measured ? "MEASURED" : "PARTIAL",
        reason: correlations.measured ? null : "CORRELATION_INPUTS_INCOMPLETE",
        rows: createRadarRows(topHeavy.rows, correlations),
        foldersRequiringReview: dependency("structure").foldersRequiringReview ?? [],
        policyScope: "informational",
      });
    }
    if (id === "route-drift") {
      if (root !== process.cwd()) throw new Error("Route drift requires the repository checkout as current directory");
      const result = await runPagesSiteRouteDriftAudit();
      const findings = Object.entries(result).flatMap(([rule, values]) => Array.isArray(values) ? values.map((value) => ({ rule, value })) : []);
      return report(findings, { status: hasPagesSiteRouteDrift(result) ? "FAIL" : "PASS", readProvenance: "WORKTREE_LIVE", policyScope: "repository" });
    }
    if (id === "module-test-metrics") return exactQualityEvidence(root, "documentation/operations/audits/module-test-metrics.json", auditedSha);
    if (id === "mutation") return exactQualityEvidence(root, "artifacts/quality-hardening/mutation/stryker-report.json", auditedSha, { mutation: true });
    if (id === "testability") {
      const modules = dependency("module-test-metrics");
      const mutation = dependency("mutation");
      return buildQualityTestabilityReport({
        root, auditedSha, scope: ["web", "mobile"].includes(options.scope) ? options.scope : "all",
        moduleMetrics: modules.measurementStatus === "MEASURED" ? modules.report : null,
        mutation: mutation.measurementStatus === "MEASURED"
          ? { state: "PRESENT", sourceSha: mutation.sourceSha, summary: mutation.summary }
          : { state: "NOT_MEASURED", reason: mutation.reason ?? mutation.measurementStatus },
      });
    }
    if (id === "identical-tests") {
      const files = getSelection().files.filter(isIdenticalTestSource);
      const readView = getSelection().targeted ? getLiveView() : getView();
      const targets = new Set(files);
      const directories = new Set(files.map((file) => path.posix.dirname(file)));
      const prefixes = new Set(files.map((file) => file.split("/").slice(0, 2).join("/")));
      const historicalTestFiles = readView.listFiles().filter((file) => !targets.has(file)
        && isIdenticalTestSource(file)
        && (directories.has(path.posix.dirname(file)) || prefixes.has(file.split("/").slice(0, 2).join("/"))));
      const baseRef = getSelection().baseSha;
      const baseView = baseRef ? createRepositoryView({ root, ref: baseRef }) : null;
      const findings = detectIdenticalNewTests({ repositoryRoot: root, candidateRef: auditedSha, baseRef, includeHistorical: true,
        testFiles: files, historicalTestFiles, readFile: (file) => readView.readText(file),
        ...(baseView ? { readBaseFile: (file) => baseView.exists(file) ? baseView.readText(file) : null } : {}) });
      return report(findings, { readProvenance: getSelection().targeted ? "WORKTREE_LIVE" : "COMMITTED_SNAPSHOT", policyScope: "selected-files", summary: { testFiles: files.length } });
    }
    if (id === "quality-integrity") {
      const dependencies = ["scope-integrity", "documentation-governance"].map((name) => ({ name, status: dependency(name).status ?? "NOT_MEASURED" }));
      const measured = dependencies.every(({ name }) => isCompleteQualityMeasurement(qualityMeasurementStatus(dependency(name))));
      return report([], { measurementStatus: measured ? "MEASURED" : "PARTIAL", status: dependencies.some((entry) => entry.status === "FAIL") ? "FAIL"
        : dependencies.some((entry) => entry.status === "PASS_WITH_GRACE") ? "PASS_WITH_GRACE" : "PASS", dependencies });
    }
    if (id === "debt-prioritization") {
      const findings = ["hotspots", "testability", "maintainability"].flatMap((name) => producerFindings(name, dependency(name))
        .map((finding) => ({ ...finding, source: name })));
      return report(findings, { policyScope: "informational" });
    }
    if (id === "documentation-maintainability") {
      const runner = documentationRunner ?? (await import("./documentation-maintainability.mjs")).buildDocumentationMaintainabilityReport;
      const result = await runner({ root, auditedSha, runId, repositoryViewFactory: getView });
      return { ...result, measurementStatus: result?.status === "PASS" && Array.isArray(result.documents) && Array.isArray(result.ranking)
        ? "MEASURED" : "NOT_MEASURED" };
    }
    return legacy(id, { results, options, selection: getSelection, graph: () => dependency("import-graph")?.graph });
  };
  executeProducer.getSelection = getSelection;
  return executeProducer;
}

export function producerFindings(id, result) {
  if (Array.isArray(result.findings)) return result.findings;
  if (id === "dead-code") return result.currentFindings ?? [];
  if (id === "complexity") {
    const policy = ["failures", "reviews", "improvements", "stale"]
      .flatMap((rule) => (result.result?.[rule] ?? []).map((row) => ({ ...row, rule })));
    const reported = new Set(policy.map((row) => row.key).filter(Boolean));
    const baseline = new Set((result.baseline?.entries ?? []).map((entry) => `${entry.metric}:${entry.path}:${entry.functionIdentity}`));
    const debt = (result.metrics ?? []).filter((row) => !reported.has(row.key)
      && getComplexityTarget(row.metric, row.category) !== null
      && row.value > getComplexityTarget(row.metric, row.category))
      .map((row) => ({ ...row, rule: "ACTIVE_DEBT", threshold: getComplexityTarget(row.metric, row.category),
        classification: baseline.has(row.key) ? "HISTORICAL_DEBT" : "EXISTING_DEBT" }));
    return [...policy, ...debt];
  }
  if (id === "top-heavy") {
    const rules = ["newHardOffenders", "ratchetViolations", "newReviewOffenders", "reviewRatchetViolations", "improvedReviewRegressions", "staleBaselineEntries", "staleReviewBaselineEntries"];
    const policy = rules.flatMap((rule) => (result.evaluation?.[rule] ?? []).map((row) => ({ ...row, rule })));
    const reported = new Set(policy.map((row) => row.file ?? row.path));
    const active = [...(result.evaluation?.hardOffenders ?? []), ...(result.evaluation?.reviewWarnings ?? [])]
      .filter((row) => !reported.has(row.file) && (reported.add(row.file), true))
      .map((row) => ({ ...row, rule: "ACTIVE_DEBT", classification: "HISTORICAL_DEBT" }));
    return [...policy, ...active];
  }
  if (id === "hotspots") return (result.files ?? []).filter((row) => row.hotspotCandidate)
    .map((row) => ({ ...row, rule: "HOTSPOT_CANDIDATE", classification: "INFORMATIONAL" }));
  if (id === "testability") return (result.domains ?? []).filter((row) => row.criticalEvidence === "NOT_MEASURED")
    .map((row) => ({ ...row, rule: "CRITICAL_TEST_EVIDENCE_MISSING", classification: "INFORMATIONAL" }));
  if (id === "cycles") return result.cycleObjects ?? [];
  if (id === "structure") return result.foldersRequiringReview ?? [];
  if (id === "ui-density") return (result.files ?? []).flatMap((file) => (file.components ?? []).flatMap((component) => component.signals ?? []));
  if (id === "coverage") return result.warnings ?? [];
  if (id === "coverage-duplication") return (result.files ?? [])
    .filter((row) => ["FAIL", "PASS_WITH_TOLERANCE"].includes(row.receptionVerdict))
    .map((row) => ({ ...row, rule: "COVERAGE_DUPLICATION_RECEPTION",
      classification: row.receptionVerdict === "FAIL" ? "POLICY_VIOLATION" : "JUSTIFIED_EXCEPTION" }));
  if (id === "documentation-maintainability") return (result.documents ?? [])
    .filter((doc) => ["REVIEW_REQUIRED", "ARCHITECTURE_REVIEW"].includes(doc.level))
    .map((doc) => {
      const threshold = result.thresholds?.[doc.level === "REVIEW_REQUIRED" ? "reviewRequired" : "architectureReview"] ?? null;
      return { ...doc, file: doc.path, rule: "DOCUMENTATION_MAINTAINABILITY",
        measuredValue: doc.lines ?? null, threshold,
        message: `Document ${doc.level} : ${doc.lines ?? "UNKNOWN"} lignes, seuil ${threshold ?? "UNKNOWN"}.` };
    });
  if (id === "duplication") return (result.results ?? []).flatMap((entry) => (entry.occurrences ?? []).map((occurrence) => ({ ...occurrence, scope: entry.scopeName })));
  return [];
}

function findingLocations(finding, id, diagnostics) {
  const paths = [];
  const add = (value, field) => {
    if (value === null || value === undefined) return;
    if (typeof value === "string" && value.length) paths.push(value);
    else diagnostics.push({ producer: id, field, reason: "INVALID_FINDING_PATH" });
  };
  for (const field of ["file", "path", "fileA", "fileB", "from", "to", ...(id === "structure" ? ["folder"] : [])]) add(finding[field], field);
  for (const field of ["occurrenceA", "occurrenceB"]) {
    if (finding[field] !== null && finding[field] !== undefined) add(finding[field].path, field + ".path");
  }
  for (const field of ["files", "paths"]) {
    const value = finding[field];
    if (value === null || value === undefined) continue;
    if (id === "structure" && field === "files" && !Array.isArray(value)
      && typeof value === "object" && ["direct", "recursive", "inventoryDirect", "inventoryRecursive"]
        .every((key) => Number.isFinite(value[key]) && value[key] >= 0)) continue;
    if (!Array.isArray(value)) {
      diagnostics.push({ producer: id, field, reason: "INVALID_FINDING_PATH_LIST" });
      continue;
    }
    for (const entry of value) add(entry, field);
  }
  return [...new Set(paths)];
}

function stableFindingValue(value) {
  if (Array.isArray(value)) return value.map(stableFindingValue);
  if (value && typeof value === "object") return Object.fromEntries(
    Object.keys(value).sort().map((key) => [key, stableFindingValue(value[key])]),
  );
  return value;
}

function nativeFindingMessage(finding, producer) {
  if (producer === "coverage" && finding.metric && finding.scope) {
    return `${finding.scope} · ${finding.metric} : ${finding.value ?? "UNKNOWN"} (seuil ${finding.threshold ?? "UNKNOWN"}).`;
  }
  if (producer === "cycles" && Array.isArray(finding.files)) return `Cycle ${finding.kind ?? "UNKNOWN"} : ${finding.files.join(" → ")}.`;
  if (producer === "duplication" && finding.occurrenceA?.path && finding.occurrenceB?.path) {
    return `Duplication entre ${finding.occurrenceA.path} et ${finding.occurrenceB.path}.`;
  }
  const metric = finding.metric ?? finding.ruleId ?? finding.rule ?? finding.code;
  const value = finding.value ?? finding.measuredValue;
  if (typeof metric === "string" && value !== null && value !== undefined) {
    const threshold = finding.threshold ?? finding.limit;
    return `${metric} : ${typeof value === "object" ? JSON.stringify(value) : value}${threshold === null || threshold === undefined ? "" : ` (seuil ${threshold})`}.`;
  }
  return null;
}

function findingInformation(finding, producer, file, line) {
  const folder = producer === "structure" ? finding.folder ?? finding.path ?? null : finding.folder ?? null;
  const symbol = finding.symbol ?? finding.functionIdentity ?? finding.component ?? null;
  const message = finding.message ?? finding.reason ?? finding.detail ?? finding.review?.reason ?? finding.link?.reason ?? nativeFindingMessage(finding, producer);
  const measuredValue = finding.value ?? finding.measuredValue ?? null;
  const threshold = finding.threshold ?? finding.limit ?? null;
  const wholeEntity = ["structure", "documentation-maintainability", "cycles", "coverage"].includes(producer);
  const globalMetric = producer === "coverage" && Boolean(finding.scope) && !file;
  const status = (value, keys, applicable = true) => {
    if (value !== null && value !== undefined) return "AVAILABLE";
    if (!applicable) return "NOT_APPLICABLE";
    return keys.some((key) => Object.hasOwn(finding, key)) ? "UNKNOWN" : "ABSENT";
  };
  return { folder, symbol, message, measuredValue, threshold, informationStatus: {
    file: status(file, ["file", "path", "fileA", "fileB"], !globalMetric && !(producer === "structure" && finding.path && !finding.file)),
    line: status(line, ["line", "startLine"], !wholeEntity),
    symbol: status(symbol, ["symbol", "functionIdentity", "component"], !wholeEntity),
    message: status(message, ["message", "reason", "detail"]),
    measuredValue: status(measuredValue, ["value", "measuredValue"], producer !== "structure"),
    threshold: status(threshold, ["threshold", "limit"], producer !== "structure"),
  } };
}

export function normalizeQualityFinding(finding, producer, locations, result = {}) {
  const file = producer === "structure"
    ? finding.file ?? finding.fileB ?? finding.occurrenceA?.path ?? finding.from ?? null
    : finding.file ?? finding.path ?? finding.fileB ?? finding.occurrenceA?.path ?? finding.from ?? locations[0] ?? null;
  const identityFile = file ?? (producer === "structure" ? finding.path ?? null : null);
  const nativeRule = producer === "dead-code" ? finding.type
    : producer === "reference-drift" ? finding.link?.reason : null;
  const rule = ["failures", "reviews", "improvements", "stale"].includes(finding.rule)
    ? finding.metric ?? finding.rule : finding.rule ?? finding.ruleId ?? finding.code ?? finding.metric ?? nativeRule ?? null;
  const signalIds = producer === "structure" && Array.isArray(finding.signals)
    ? [...new Set(finding.signals.map((signal) => signal?.id).filter((id) => typeof id === "string" && id))].sort() : [];
  const cause = finding.fingerprint ?? finding.hash ?? rule ?? finding.category ?? (signalIds.join(", ") || null);
  const line = finding.line ?? finding.startLine ?? finding.occurrenceA?.line ?? null;
  const details = producer === "documentation-maintainability" ? { level: finding.level } : Object.fromEntries(Object.entries(finding).filter(([key]) =>
    !["file", "path", "fileB", "from", "to", "fingerprint", "hash", "rule", "code", "line", "startLine", "source",
      "value", "measuredValue", "threshold", "limit", "severity", "baseline", "reference", "status", "classification"].includes(key)));
  const identity = identityFile && cause ? [identityFile, cause, line, details, [...locations].sort()] : [producer, finding];
  const id = createHash("sha256").update(JSON.stringify(stableFindingValue(identity))).digest("hex");
  const classification = finding.classification
    ?? (["KEEP_JUSTIFIED", "KEEP_INTENTIONAL"].includes(finding.status) ? "JUSTIFIED_EXCEPTION"
      : finding.rule === "failures" && producer === "complexity" ? "POLICY_VIOLATION"
        : finding.rule === "reviews" && producer === "complexity" ? "WARNING"
          : finding.severity === "WARNING" ? "WARNING" : null);
  const qualification = qualifyQualityFinding(finding, producer, result);
  const displayLine = line ?? finding.occurrenceA?.startLine ?? null;
  const information = findingInformation(finding, producer, file, displayLine);
  const derivedRule = ({ cycles: "DEPENDENCY_CYCLE", duplication: "CODE_DUPLICATION" })[producer] ?? null;
  return { id, ...qualityDefectIdentity(producer, finding, id), file, cause, rule: rule ?? derivedRule, severity: finding.severity ?? null, line: displayLine,
    locations, classification,
    ...information,
    historicalReference: finding.baseline ?? finding.reference ?? null, finding, sources: [producer],
    ...qualification, provenance: [{ producer, finding, qualification }] };
}

function normalizeProducerFinding(finding, producer, locations, result, results = new Map()) {
  const origin = qualityFindingOrigin(producer, finding);
  const normalized = normalizeQualityFinding(origin.finding, origin.producer, locations, results.get(origin.producer) ?? result);
  if (origin.projection) {
    normalized.sources = [producer];
    normalized.provenance = [{ producer, originProducer: origin.producer, role: "PROJECTION", finding,
      qualification: normalized.provenance[0].qualification }];
  }
  return normalized;
}

function addConsolidatedFinding(findings, normalized) {
  const previous = findings.get(normalized.defectId);
  if (!previous) { findings.set(normalized.defectId, normalized); return; }
  for (const source of normalized.sources) if (!previous.sources.includes(source)) previous.sources.push(source);
  previous.legacyIds = [...new Set([...(previous.legacyIds ?? [previous.id]), normalized.id])].sort();
  previous.id = previous.legacyIds[0];
  previous.provenance.push(...normalized.provenance);
  Object.assign(previous, mergeQualityQualifications(previous.provenance.map((entry) => entry.qualification)));
}

function finalizeFindingIdentities(findings, diagnostics) {
  const entries = [...findings];
  const ids = new Map();
  for (const finding of entries) {
    const owners = ids.get(finding.id) ?? [];
    owners.push(finding);
    ids.set(finding.id, owners);
  }
  let collisions = 0;
  for (const [legacyId, owners] of ids) {
    if (owners.length < 2) continue;
    collisions++;
    diagnostics.push({ reason: "FINDING_ID_COLLISION", legacyId, defectIds: owners.map((entry) => entry.defectId).sort() });
    for (const finding of owners) {
      finding.legacyIds = [...new Set([...(finding.legacyIds ?? []), legacyId])].sort();
      finding.id = finding.defectId;
    }
  }
  return { consolidated: entries.length, rawOccurrences: entries.reduce((sum, entry) => sum + entry.provenance.length, 0),
    projections: entries.reduce((sum, entry) => sum + entry.provenance.filter((source) => source.role === "PROJECTION").length, 0), collisions };
}

export function consolidateQualityResults(results, requested, selection = null) {
  const selectedFiles = selection?.targeted ? new Set(selection.files) : null;
  const selectedFolders = new Set();
  for (const file of selectedFiles ?? []) {
    for (let folder = path.posix.dirname(file); folder !== "." && folder !== "/"; folder = path.posix.dirname(folder)) selectedFolders.add(folder);
  }
  const findings = new Map();
  const producers = [];
  const diagnostics = [];
  for (const [id, result] of results) {
    const measurementStatus = qualityMeasurementStatus(result);
    const verdict = qualityVerdict(result, { measurementStatus, complete: isCompleteQualityMeasurement(measurementStatus), informational: QUALITY_CATALOG[id]?.policy === "informational" || QUALITY_CATALOG[id]?.internal });
    producers.push({ id, nativeControl: QUALITY_CATALOG[id]?.nativeControl ?? null, ...verdict, measurementStatus, durationMs: result.durationMs, resources: result.resources ?? null, cache: result.cache ?? null, reason: result.reason ?? null, readProvenance: result.readProvenance ?? null, policyScope: result.policyScope ?? null, analysisScope: result.analysisScope ?? null, selectionContract: result.selectionContract ?? null,
      ...(result.summary ? { summary: result.summary } : {}),
      ...(id === "duplication" && result.justificationReport ? { justificationValidation: result.justificationReport.status ?? "VALIDATED" } : {}),
      ...(result.exceptionReviewScope ? { exceptionReviewScope: result.exceptionReviewScope } : {}),
      ...(id === "type-safety" && result.execution ? { typeSafetyExecution: result.execution } : {}),
      ...(result.incompleteDependencies?.length ? { incompleteDependencies: result.incompleteDependencies } : {}),
      ...(result.diagnostics?.length ? { diagnostics: result.diagnostics } : {}), ...(result.error ? { error: result.error } : {}) });
    for (const raw of producerFindings(id, result)) {
      if (raw === null || (typeof raw !== "object" && typeof raw !== "string") || Array.isArray(raw)) {
        diagnostics.push({ producer: id, reason: "INVALID_FINDING" });
        continue;
      }
      const finding = typeof raw === "string" ? { message: raw } : raw;
      const relatedFiles = findingLocations(finding, id, diagnostics);
      if (selectedFiles && relatedFiles.length && !relatedFiles.some((path) => selectedFiles.has(path)
        || id === "structure" && selectedFolders.has(path))) continue;
      if (!selectedFiles && !repositoryFindingProducers.has(id) && selection?.scope && selection.scope !== "all" && relatedFiles.length
        && !relatedFiles.some((file) => runtimeForFile(file) === selection.scope)) continue;
      const normalized = normalizeProducerFinding(finding, id, relatedFiles, result, results);
      addConsolidatedFinding(findings, normalized);
    }
  }
  const identitySummary = finalizeFindingIdentities(findings.values(), diagnostics);
  const verdict = summarizeQualityVerdicts(producers.map((entry) => ({
    ...entry, measurementComplete: isCompleteQualityMeasurement(entry.measurementStatus),
  })), requested, diagnostics);
  return {
    ...verdict,
    producers,
    diagnostics,
    identitySummary,
    findings: [...findings.values()],
    debt: { ...summarizeQualityFindings([...findings.values()]), completeness: verdict.completeness,
      basis: "OBSERVED_CONSOLIDATED_FINDINGS" },
    debtProgress: qualityDebtProgress(results),
    exceptionReviews: qualityExceptionReviews(results),
  };
}

export function qualifyNativeQualityResult(id, result) {
  const diagnostics = [];
  const normalized = producerFindings(id, result).filter((entry) => entry && (typeof entry === "object" || typeof entry === "string") && !Array.isArray(entry))
    .map((entry) => {
      const finding = typeof entry === "string" ? { message: entry } : entry;
      return normalizeProducerFinding(finding, id, findingLocations(finding, id, diagnostics), result);
    });
  const byId = new Map();
  for (const finding of normalized) addConsolidatedFinding(byId, finding);
  const identitySummary = finalizeFindingIdentities(byId.values(), diagnostics);
  const findings = [...byId.values()];
  const inventory = Array.isArray(result.findings) || ({
    "dead-code": Array.isArray(result.currentFindings), duplication: Array.isArray(result.results),
    complexity: Array.isArray(result.metrics), "top-heavy": Boolean(result.evaluation),
    cycles: Array.isArray(result.cycleObjects), structure: Array.isArray(result.foldersRequiringReview),
    coverage: Array.isArray(result.warnings), "coverage-duplication": Array.isArray(result.files),
    "ui-density": Array.isArray(result.files),
  })[id] === true;
  return { ...result, qualityFindings: findings, qualityIdentitySummary: identitySummary, qualityQualifications: findings.map(({ id: findingId, baselineStatus, policyImpact, disposition, ratchetViolation, justificationRef }) =>
    ({ id: findingId, baselineStatus, policyImpact, disposition, ratchetViolation, justificationRef })),
  qualityDebt: summarizeQualityFindings(findings, inventory && !result.error && result.measurementStatus !== "NOT_MEASURED"),
  qualityExceptionReviews: qualityExceptionReviews(new Map([[id, result]])) };
}
