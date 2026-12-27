#!/usr/bin/env node

/**
 * Projection des cinq rapports de gate et du rapport auxiliaire de maintenabilité d'un run.
 *
 * Ce module ne scanne jamais le dépôt. Il lit uniquement les rapports et les
 * manifestes déjà écrits par run-quality-audit.mjs. Une comparaison historique
 * optionnelle lit un second run exact et reste une vue dérivée informative.
 * La vue "derived" du top-heavy réévalue seulement les lignes présentes dans
 * le rapport, afin de rendre visible une correction de ratchet sans réécrire
 * le verdict initial.
 */

import fs from "node:fs";
import { execFileSync } from "node:child_process";

import { evaluatePolicy } from "../checks/check-top-heavy-files.mjs";
import { FILE_KIND_POLICY, isAboveHard, isAboveReview } from "../checks/top-heavy-policy.mjs";
import { createCorrelationSignalsFromAuditResults } from "./generate-modularity-radar.mjs";
import { buildArchitectureCouplingProjection, buildArchitectureCouplingFromRepository } from "./quality-index-architecture.mjs";
import { buildQualityFileIndexTriage } from "./quality-index-triage.mjs";
import { summarizeScopeIntegrityForIndex } from "../audits/scope-integrity-diagnostic.mjs";

export { buildArchitectureCouplingProjection, buildArchitectureCouplingFromRepository };

export {
  QUALITY_INDEX_SCHEMA_VERSION,
  QUALITY_INDEX_AUDITS,
  QUALITY_GATE_INDEX_AUDITS,
  QUALITY_INDEX_PREFIX,
  QUALITY_ARCHITECTURE_DOMAIN_PREFIX,
} from "./quality-index-primitives.mjs";
import {
  QUALITY_INDEX_SCHEMA_VERSION,
  QUALITY_INDEX_AUDITS,
  QUALITY_ARCHITECTURE_DOMAIN_PREFIX,
  REPOSITORY_ROOT,
  compareLexical,
  normalizePath,
  stableId,
  state,
} from "./quality-index-primitives.mjs";
import { readOfflineQualityRun } from "./quality-index-offline.mjs";
import { buildQualityFileIndexMarkdown } from "./quality-index-markdown.mjs";
import { writeQualityIndexOutputs } from "./quality-index-output.mjs";
import { runQualityFileIndexCli } from "./quality-index-cli.mjs";
import { complexityFindingCategory, finalizeFiles } from "./quality-index-file-finalization.mjs";
import { buildQualityAuditHistoryComparison } from "./quality-index-history-comparison.mjs";
import { buildCoverageZoneCatalog, buildCoverageZoneIndex, filterCoverageZoneCatalog } from "./coverage-zone-catalog.mjs";
import { buildCoverageInsightsReport } from "../checks/check-coverage-insights.mjs";
import { gitExecutable } from "../ci/git-executable.mjs";

export {
  readOfflineQualityRun,
  buildQualityFileIndexMarkdown,
  buildQualityFileIndexTriage,
  buildCoverageZoneCatalog,
  buildCoverageZoneIndex,
  filterCoverageZoneCatalog,
};

import { addTopHeavy, addComplexity, addMaintainability, addTypeSafety, addHotspots, addTestability, addCoverage } from "./quality-index-core-projections.mjs";
import { deadCodeKey, addDeadCode, addDuplication, addCycles, addDocumentation, addArchitecture } from "./quality-index-auxiliary-projections.mjs";
import { projectManifest } from "./quality-index-projection-shared.mjs";
export { deadCodeKey };

const FUNCTIONAL_QUALITY_CATEGORIES = Object.freeze([
  "topHeavy",
  "complexity",
  "maintainability",
  "typeSafety",
  "hotspots",
  "deadCode",
  "duplication",
  "cycles",
  "coverage",
  "documentation",
]);

const FUNCTIONAL_ARCHITECTURE_RELATION_CATEGORIES = Object.freeze([
  "crossDomainImports",
  "layerCrossings",
  "unresolvedInternal",
]);

function architectureRelationReference(category, relation) {
  if (typeof relation === "string") return { id: relation, category };
  const id = relation?.id ?? stableId(`architecture:${category}`, relation);
  return { id, category };
}

function attachFunctionalDomainFindings(files, domains, architectureProjection) {
  const architectureByFile = new Map((architectureProjection?.files ?? []).map((entry) => [normalizePath(entry.path), entry]));
  for (const file of files.values()) {
    const architectureFile = architectureByFile.get(file.path) ?? file.architecture;
    for (const domainId of file.functionalDomains) {
      const domain = domains.get(domainId);
      if (!domain) continue;
      domain.qualityFindingIds ??= new Set();
      domain.boundaryViolationIds ??= new Set();
      domain.blockingBoundaryViolationIds ??= new Set();
      domain.informativeRelationIds ??= new Set();
      domain.findingReferences ??= new Map();
      domain.informativeRelationReferences ??= new Map();

      for (const category of FUNCTIONAL_QUALITY_CATEGORIES) {
        for (const finding of file[category]?.findings?.values() ?? []) {
          const publicCategory = category === "complexity" ? complexityFindingCategory(finding) : category;
          domain.qualityFindingIds.add(finding.id);
          domain.findingIds.add(finding.id);
          domain.findingReferences.set(`${finding.id}:${file.path}`, { id: finding.id, file: file.path, category: publicCategory });
        }
      }

      for (const finding of file.architecture?.findings?.boundaryViolations?.items ?? []) {
        if (!finding?.id) continue;
        domain.boundaryViolationIds.add(finding.id);
        domain.findingIds.add(finding.id);
        if (finding.blocking) domain.blockingBoundaryViolationIds.add(finding.id);
        domain.findingReferences.set(`${finding.id}:${file.path}`, { id: finding.id, file: file.path, category: "boundaryViolations" });
      }

      for (const category of FUNCTIONAL_ARCHITECTURE_RELATION_CATEGORIES) {
        const items = architectureFile?.findings?.[category]?.items ?? file.architecture?.findings?.[category]?.items ?? [];
        for (const relation of items) {
          const reference = architectureRelationReference(category, relation);
          domain.informativeRelationIds.add(reference.id);
          domain.informativeRelationReferences.set(`${reference.id}:${file.path}`, {
            ...reference,
            file: file.path,
          });
        }
      }
    }
  }
}

function finalizeAuditCategories(domains) {
  return [...domains.values()].map((domain) => ({
    id: domain.id,
    responsibility: domain.responsibility,
    files: [...domain.files].sort((left, right) => left.localeCompare(right)),
    findingIds: [...domain.findingIds].sort((left, right) => left.localeCompare(right)),
    candidateGroups: [...domain.candidateGroups].sort((left, right) => left.localeCompare(right)),
    coupling: domain.coupling ?? null,
    testability: domain.testability ?? null,
  })).sort((left, right) => left.id.localeCompare(right.id));
}

function finalizeFunctionalDomains(domains, architecture) {
  return {
    state: architecture?.state === "PRESENT" ? "PRESENT" : "NOT_MEASURED",
    detail: architecture?.state === "PRESENT"
      ? "domaines issus de la classification du graphe architectural sur le SHA audité"
      : "classification fonctionnelle absente des rapports historiques",
    items: [...domains.values()].map((domain) => ({
      id: domain.id,
      responsibility: domain.responsibility,
      files: [...domain.files].sort((left, right) => left.localeCompare(right)),
      findingIds: [...domain.findingIds].sort((left, right) => left.localeCompare(right)),
      qualityFindingIds: [...(domain.qualityFindingIds ?? [])].sort((left, right) => left.localeCompare(right)),
      boundaryViolationIds: [...(domain.boundaryViolationIds ?? [])].sort((left, right) => left.localeCompare(right)),
      blockingBoundaryViolationIds: [...(domain.blockingBoundaryViolationIds ?? [])].sort((left, right) => left.localeCompare(right)),
      informativeRelationIds: [...(domain.informativeRelationIds ?? [])].sort((left, right) => left.localeCompare(right)),
      findingReferences: [...(domain.findingReferences?.values() ?? [])].sort((left, right) => `${left.id}:${left.file}`.localeCompare(`${right.id}:${right.file}`)),
      informativeRelationReferences: [...(domain.informativeRelationReferences?.values() ?? [])].sort((left, right) => `${left.id}:${left.file}`.localeCompare(`${right.id}:${right.file}`)),
      candidateGroups: [...domain.candidateGroups].sort((left, right) => left.localeCompare(right)),
      coupling: domain.coupling ?? null,
    })).sort((left, right) => left.id.localeCompare(right.id)),
  };
}

function finalizeDocumentationDomains(domains, report) {
  if (!report || report.state === "NOT_MEASURED") {
    return { state: "NOT_MEASURED", reason: report?.reason ?? "HISTORICAL_ABSENCE", detail: report?.detail ?? "run historique sans regroupement documentaire", items: [] };
  }
  return {
    state: "PRESENT",
    detail: "regroupements dérivés des chemins documentaires et des marqueurs de cycle de vie présents",
    items: [...domains.values()].map((domain) => ({
      id: domain.id,
      responsibility: domain.responsibility,
      files: [...domain.files].sort((left, right) => left.localeCompare(right)),
      findingIds: [...domain.findingIds].sort((left, right) => left.localeCompare(right)),
      lifecycleStatuses: Object.fromEntries([...domain.statuses.entries()].sort(([left], [right]) => left.localeCompare(right))),
      levels: Object.fromEntries([...domain.levels.entries()].sort(([left], [right]) => left.localeCompare(right))),
      invalidReferences: domain.invalidReferences,
    })).sort((left, right) => left.id.localeCompare(right.id)),
  };
}

function buildCategorySummaries(values) {
  return {
    topHeavy: values.topHeavy,
    complexity: values.complexity,
    maintainability: values.maintainability,
    typeSafety: values.typeSafety,
    hotspots: values.hotspots,
    testability: values.testability,
    coverage: values.coverage,
    uiDensity: values.uiDensity,
    deadCode: values.deadCode,
    duplication: values.duplication,
    cycles: values.cycles,
    documentation: values.documentation,
  };
}

function summarizeUiDensity(report) {
  if (!report || report.measurementStatus === "MEASUREMENT_FAILED") {
    return {
      ...state("NOT_MEASURED", report?.diagnostics?.[0]?.reason ?? "UI_DENSITY_NOT_MEASURED"),
      measurementStatus: report?.measurementStatus ?? "NOT_MEASURED",
    };
  }
  return {
    ...state((report.summary?.signals ?? 0) > 0 ? "PRESENT" : "NONE", "signaux heuristiques statiques non bloquants"),
    measurementStatus: report.measurementStatus,
    componentsMeasured: report.summary?.componentsMeasured ?? 0,
    staticTextCharacters: report.summary?.staticTextCharacters ?? 0,
    dynamicOrConditionalLocations: report.summary?.dynamicOrConditionalLocations ?? 0,
    reviewSignals: report.summary?.signals ?? 0,
    byPriority: report.summary?.byPriority ?? {},
    bySurface: report.summary?.bySurface ?? {},
  };
}

function buildSourceProjection(run) {
  const documentation = run.documentation
    ? { status: run.documentation.status, readProvenance: run.documentation.provenance, reason: run.documentation.reason ?? null, error: run.documentation.error ?? null, attentionRequired: run.documentation.attentionRequired }
    : { status: "NOT_MEASURED", readProvenance: "NOT_MEASURED", reason: "HISTORICAL_ABSENCE", error: null, attentionRequired: false };
  return {
    auditedHead: run.auditedSha,
    runId: run.runId,
    provenance: run.provenance,
    aggregateManifest: projectManifest(run.aggregateManifest),
    auditManifests: Object.fromEntries(Object.entries(run.manifests).map(([audit, manifest]) => [audit, projectManifest(manifest)])),
    documentation,
    initialStatus: run.aggregateManifest.status,
    attentionRequired: run.aggregateManifest.attentionRequired,
    sourceReports: [...QUALITY_INDEX_AUDITS, "scope-integrity"].filter((audit) => run.manifests[audit]).map((audit) => ({ audit, status: run.manifests[audit].status, readProvenance: run.manifests[audit].readProvenance, resultClass: run.manifests[audit].resultClass })),
  };
}

function projectCandidateGroups(candidateGroups) {
  return [...candidateGroups.values()]
    .map((group) => ({ ...group, files: [...group.files].sort((left, right) => left.localeCompare(right)) }))
    .sort((left, right) => left.id.localeCompare(right.id));
}

function buildGlobalCounts({ finalFiles, finalAuditCategories, finalFunctionalDomains, candidateGroups, findingsByCategory, duplication, cycles, architecture, documentation, typeSafety, hotspots, testability, uiDensity }) {
  return {
    files: finalFiles.length,
    auditCategories: finalAuditCategories.length,
    functionalDomains: finalFunctionalDomains.items.length,
    candidateGroups: candidateGroups.size,
    findingsByCategory,
    duplicationFingerprintCount: duplication.fingerprints?.length ?? 0,
    duplicationOccurrencePairCount: duplication.scopes?.reduce((sum, scope) => sum + scope.occurrencePairCount, 0) ?? 0,
    cycleCount: cycles.cycles?.length ?? 0,
    architectureFiles: architecture.files?.length ?? 0,
    architectureBlockingBoundaryCount: architecture.boundary?.blocking?.length ?? 0,
    architectureUnresolvedInternalCount: architecture.graphSummary?.unresolvedInternalImports ?? 0,
    structureFoldersRequiringReview: architecture.structure?.summary?.foldersRequiringReview ?? 0,
    structureDescriptiveSignals: architecture.structure?.summary?.descriptiveSignals ?? 0,
    documentationFiles: documentation.summary?.trackedDocuments ?? 0,
    documentationInvalidReferences: documentation.summary?.invalidReferences ?? 0,
    documentationUnverifiedReferences: documentation.summary?.unverifiedReferences ?? 0,
    documentationCriticalContracts: documentation.findingCounts?.criticalContracts ?? 0,
    documentationDocumentedContracts: documentation.findingCounts?.documentedContracts ?? 0,
    documentationReviewRequiredContracts: documentation.findingCounts?.reviewRequiredContracts ?? 0,
    documentationNotMeasuredContracts: documentation.findingCounts?.notMeasuredContracts ?? 0,
    typeSafetyFindings: typeSafety.findingCounts?.typeSafety ?? 0,
    asyncSafetyFindings: typeSafety.findingCounts?.asyncSafety ?? 0,
    hotspotCandidates: hotspots.findingCounts?.hotspotCandidates ?? 0,
    testabilityDomains: testability.measuredDomains ?? 0,
    uiDensityReviewSignals: uiDensity.reviewSignals ?? "NOT_MEASURED",
  };
}

function qualityRunScope(run) {
  return run?.aggregateManifest?.scope
    ?? run?.aggregateReport?.scope
    ?? run?.manifests?.all?.scope
    ?? run?.reports?.all?.scope
    ?? null;
}

function validStructureProjection(run, candidate, source) {
  if (!candidate) return null;
  if (candidate.kind !== "quality-structure") return null;
  const runScope = qualityRunScope(run);
  if (runScope && candidate.scope !== runScope) throw new Error(`Projection structure incohérente: scope ${source}.`);
  if (candidate.auditedHead !== run.auditedSha || candidate.runId !== run.runId) return null;
  if (!runScope && candidate.scope) throw new Error(`Projection structure incohérente: scope du run absent (${source}).`);
  return candidate;
}

function structureProjectionForRun(run, architecture) {
  const supplied = validStructureProjection(run, architecture?.structure, "architecture.structure");
  const current = validStructureProjection(run, run?.reports?.structure, "run");
  return supplied ?? current;
}

function architectureGraphProjection(architecture) {
  if (!architecture) return null;
  const projection = { ...architecture };
  delete projection.structure;
  return projection;
}

export function buildQualityFileIndex({ run, mode = "OFFLINE", generatedAt = new Date().toISOString(), architecture = null, previousRun = null, previousRunError = null, olderRun = null, olderRunError = null, comparisonRequested = false } = {}) {
  if (!run?.reports || !run?.auditedSha || !run?.runId) throw new Error("Run quality absent pour construire l'index.");
  const structure = structureProjectionForRun(run, architecture);
  const architectureProjection = {
    ...(architectureGraphProjection(architecture) ?? {
    state: "NOT_MEASURED",
    detail: "projection du graphe architectural absente pour ce run",
    files: [],
    domains: [],
    boundary: { state: "NOT_MEASURED", blocking: [], current: [] },
    }),
    ...(structure ? { structure } : {}),
  };
  const files = new Map();
  const auditCategories = new Map();
  const functionalDomains = new Map();
  const documentationDomains = new Map();
  const candidateGroups = new Map();
  const correlationSignals = createCorrelationSignalsFromAuditResults(run.reports);
  const topHeavy = addTopHeavy(run.reports["top-heavy"], files, auditCategories);
  const complexity = addComplexity(run.reports.complexity, files, auditCategories);
  const maintainability = addMaintainability(run.reports.maintainability, files, auditCategories, run.reports.complexity);
  const typeSafety = addTypeSafety(run.reports["type-safety"], files, auditCategories);
  const hotspots = addHotspots(run.reports.hotspots, files, auditCategories, architectureProjection);
  const testability = addTestability(run.reports.testability, auditCategories);
  const coverage = addCoverage(run.reports.coverage, files, auditCategories);
  const deadCode = addDeadCode(run.reports["dead-code"], files, auditCategories);
  const duplication = addDuplication(run.reports.duplication, files, auditCategories, candidateGroups);
  const cycles = addCycles(run.reports.cycles, files, auditCategories, candidateGroups);
  const documentation = addDocumentation(run.documentation, files, documentationDomains);
  addArchitecture(architectureProjection, files, functionalDomains);
  attachFunctionalDomainFindings(files, functionalDomains, architectureProjection);
  const reports = { ...run.reports, documentation: run.documentation };
  const finalFiles = finalizeFiles(files, reports, architectureProjection);
  const finalAuditCategories = finalizeAuditCategories(auditCategories);
  const finalFunctionalDomains = finalizeFunctionalDomains(functionalDomains, architectureProjection);
  const finalDocumentationDomains = finalizeDocumentationDomains(documentationDomains, documentation);
  const uiDensity = summarizeUiDensity(run.reports["ui-density"]);
  const categorySummaries = buildCategorySummaries({ topHeavy, complexity, maintainability, typeSafety, hotspots, testability, coverage, uiDensity, deadCode, duplication, cycles, documentation });
  const findingsByCategory = Object.fromEntries(Object.entries(categorySummaries).map(([key, value]) => [key, value.findingCounts ?? value.counts ?? {}]));
  const source = buildSourceProjection(run);
  const projectedCandidateGroups = projectCandidateGroups(candidateGroups);
  const comparison = buildQualityAuditHistoryComparison({ currentRun: run, previousRun, previousRunError, olderRun, olderRunError, requested: comparisonRequested });
  const triage = buildQualityFileIndexTriage({ files: finalFiles, audits: categorySummaries, source, candidateGroups: projectedCandidateGroups, comparison });
  const scopeIntegrity = summarizeScopeIntegrityForIndex(run.reports?.["scope-integrity"] ?? null);
  return {
    schemaVersion: QUALITY_INDEX_SCHEMA_VERSION,
    ...(run.aggregateReport?.qualityOrchestration ? { qualityOrchestration: run.aggregateReport.qualityOrchestration } : {}),
    kind: "quality-file-index",
    mode,
    generatedAt,
    auditedHead: run.auditedSha,
    runId: run.runId,
    source,
    comparison,
    ...(scopeIntegrity ? { scopeIntegrity } : {}),
    correlation: {
      state: correlationSignals.measured ? "PRESENT" : "NOT_MEASURED",
      detail: correlationSignals.detail,
      source: "scripts/reports/generate-modularity-radar.mjs#createCorrelationSignalsFromAuditResults",
    },
    audits: categorySummaries,
    architecture: architectureProjection,
    globalCounts: buildGlobalCounts({ finalFiles, finalAuditCategories, finalFunctionalDomains, candidateGroups, findingsByCategory, duplication, cycles, architecture: architectureProjection, documentation, typeSafety, hotspots, testability, uiDensity }),
    files: finalFiles,
    triage,
    auditCategories: finalAuditCategories,
    functionalDomains: finalFunctionalDomains,
    documentationDomains: finalDocumentationDomains,
    candidateGroups: projectedCandidateGroups,
    limitations: [
      "Les rapports originaux et leur verdict initial ne sont pas modifiés.",
      "La réévaluation top-heavy est dérivée uniquement des lignes et de la baseline contenues dans le rapport historique.",
      "Une catégorie en échec sans mesures exploitables reste NOT_MEASURED.",
      "Les groupes candidats sont fondés uniquement sur les fingerprints de duplication et les participants de cycles ; aucun regroupement par dossier ou score n'est inféré.",
      "Le couplage architectural est mesuré sur le SHA Git exact en mode all ; en projection offline sans source architecturale, il reste NOT_MEASURED.",
      "La maintenabilité documentaire est une dimension expérimentale non bloquante ; un run historique sans rapport documentaire reste NOT_MEASURED.",
      "La sûreté de typage et d'asynchronisme reste une dimension auxiliaire non bloquante ; une configuration TypeScript hors de la peer range est explicitement NOT_MEASURED, jamais traitée comme une couverture typée.",
      "Les hotspots utilisent une fenêtre Git de 180 jours, des seuils descriptifs de 5 commits et 20 lignes modifiées par changement substantiel ; aucune activité seule ne devient un finding bloquant et la récurrence multi-run reste NOT_MEASURED sans série attribuable.",
      "La testabilité réutilise uniquement les métriques de modules portant le SHA exact ; les couvertures absentes, périmées ou non attestées, la mutation non attribuable et les correspondances fichier-test non démontrées restent NOT_MEASURED.",
      "La structure des dossiers réutilise folderMeasures et le graphe d'import de l'audit d'architecture ; ses seuils sont descriptifs, ses dossiers sont retenus seulement lorsque plusieurs familles de signaux concordent et son résultat ne modifie aucun gate historique.",
    ],
  };
}

export async function generateQualityFileIndex({ root = REPOSITORY_ROOT, auditedSha, runId, mode = "OFFLINE", generatedAt = new Date().toISOString(), includeBundle = false, architecture = null, previousSha = null, previousRunId = null, historySha = null, historyRunId = null, fsApi = fs } = {}) {
  const run = readOfflineQualityRun({ root, auditedSha, runId, fsApi });
  const comparisonRequested = previousSha !== null || previousRunId !== null;
  let previousRun = null;
  let previousRunError = null;
  let olderRun = null;
  let olderRunError = null;
  if (comparisonRequested && previousSha && previousRunId) {
    try {
      previousRun = readOfflineQualityRun({ root, auditedSha: previousSha, runId: previousRunId, fsApi });
    } catch (error) {
      previousRunError = error;
    }
  }
  if ((historySha && !historyRunId) || (!historySha && historyRunId)) throw new Error("La troisième campagne exige --history-sha et --history-run-id ensemble.");
  if (historySha && historyRunId) {
    try { olderRun = readOfflineQualityRun({ root, auditedSha: historySha, runId: historyRunId, fsApi }); }
    catch (error) { olderRunError = error; }
  }
  const index = buildQualityFileIndex({ run, mode, generatedAt, architecture: architecture ?? run.aggregateReport.architecture ?? null, previousRun, previousRunError, olderRun, olderRunError, comparisonRequested });
  const markdown = buildQualityFileIndexMarkdown(index);
  const output = writeQualityIndexOutputs({ run, index, markdown, root, auditedSha, runId, includeBundle, fsApi });
  return { run, index, markdown, ...output };
}

export function generateCoverageZoneCatalog({ root = REPOSITORY_ROOT, candidateSha, scope = "all", filters = {}, architectureBuilder = buildArchitectureCouplingFromRepository, coverageBuilder = buildCoverageInsightsReport, inventoryBuilder = listCandidateSourceFiles } = {}) {
  const inventory = inventoryBuilder({ root, candidateSha });
  const architecture = architectureBuilder({ root, auditedSha: candidateSha });
  const coverage = coverageBuilder({ root, auditedSha: candidateSha, scope, includeUncoveredElements: true });
  const index = buildCoverageZoneIndex({
    candidateSha,
    architecture,
    coverage,
    inventory,
    sources: {
      inventory: { state: "PRESENT", source: "git ls-tree", candidateSha, files: inventory.length },
      architecture: { state: architecture.state, source: "buildArchitectureCouplingFromRepository", gitSha: architecture.gitSha ?? null, verified: architecture.provenance?.verified === true },
      coverage: { state: coverage.measurementStatus, detail: coverage.measurementStatus === "NOT_MEASURED" ? "NO_FRESH_COVERAGE_REPORT" : null, source: "buildCoverageInsightsReport", auditedSha: coverage.auditedSha ?? null, scopes: coverage.scopes?.map((entry) => ({ scope: entry.scope, state: entry.state, evidenceState: entry.provenance?.evidenceState ?? null })) ?? [] },
    },
  });
  return buildCoverageZoneCatalog(index, filters);
}

function listCandidateSourceFiles({ root, candidateSha }) {
  const output = execFileSync(gitExecutable(), ["ls-tree", "-r", "--name-only", "-z", candidateSha], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return output.split("\0").filter((file) => /^(?:apps\/web\/src|apps\/mobile\/src)\//.test(file));
}

export async function main(args = process.argv.slice(2)) {
  return runQualityFileIndexCli({ args, generate: generateQualityFileIndex, generateCatalog: generateCoverageZoneCatalog, buildZones: buildCoverageZoneCatalog, filterCatalog: filterCoverageZoneCatalog });
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("/scripts/reports/quality-file-index.mjs")) await main();
