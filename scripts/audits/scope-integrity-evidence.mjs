import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { inventorySqlProofs } from "../ci/run-supabase-sql-proof.mjs";
import { normalizeRepositoryPath } from "../checks/repository-view.mjs";
import { parseLcovLineCoverage } from "../checks/coverage-policy.mjs";
import { REPORT_DEFINITIONS, parseCobertura } from "../checks/prepare-sonarqube-coverage.mjs";
import { validateCoveragePublicationProof } from "../ci/coverage-publication.mjs";
import { createAuditPaths } from "./quality-audit-storage.mjs";

export function readFreshJsonIfExists(filePath, fsApi) {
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
