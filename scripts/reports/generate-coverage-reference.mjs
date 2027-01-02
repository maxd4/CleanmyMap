#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { assertSafeDirectoryRoot, assertSafeExternalPath, resolvePathWithinRoot } from "../ci/safe-paths.mjs";

import { computeCoverageSummaryHash, validateCoverageEvidence } from "../checks/coverage-evidence.mjs";
import { validateCoveragePublicationProof } from "../ci/coverage-publication.mjs";
import { aggregateGroups, buildCoverageFamilyAggregates, markdown, topAbsoluteDeficit, topDelta } from "./coverage-reference-projection.mjs";
import { blockedScope, buildScope } from "./coverage-reference-scope.mjs";
export { addDeficits, markdown, metricDeficit, topAbsoluteDeficit, topDelta } from "./coverage-reference-projection.mjs";
import {
  COVERAGE_ENFORCEMENT_POLICY,
  COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
  COVERAGE_RISK_POLICY_FINGERPRINT,
} from "../checks/coverage-policy.mjs";

const MAX_NODE_METADATA_LENGTH = 240;
const UNSAFE_NODE_METADATA_FALLBACK = "Motif fourni non exporté : valeur refusée par le filtre de sécurité.";
const NODE_UNAVAILABLE_REASON_MESSAGES = Object.freeze({
  NO_CANDIDATE_REPORT: "Aucun rapport Node récent et rattaché à la mesure demandée n'est disponible.",
  RUN_INTERRUPTED: "Exécution interrompue sans rapport récent pour le candidat.",
});
const UNSAFE_NODE_METADATA_PATTERNS = [
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff|`<>]/u,
  /(?:^|[\s("'])[A-Z]:[\\/]/i,
  /(?:^|[\s("'])\\\\[^\\/]+[\\/][^\\/]+/u,
  /(?:^|[\s("'])\/(?:Users|home|root|private|tmp|var|mnt|workspace)(?:\/|\s|$)/i,
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /\b(?:bearer\s+\S+|(?:password|token|secret|api[-_ ]?key)\s*[:=]\s*\S+)/i,
  /(?:\+?\d{1,3}[ .-]?)?(?:\(?0?\d{2,3}\)?[ .-]?)\d{2}[ .-]?\d{2}[ .-]?\d{2}[ .-]?\d{2}\b/,
  /\b(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,}|sb_(?:secret|publishable)_[A-Za-z0-9_-]{20,}|sk_(?:live|test)_[A-Za-z0-9]{16,})\b/i,
];

function parseArgs(argv) {
  const result = {};
  for (let index = 2; index < argv.length; index += 1) {
    const value = argv[index];
    if (typeof value !== "string" || !value.startsWith("--") || value === "--") {
      throw new Error(`Invalid command-line argument: ${value ?? "<missing>"}.`);
    }
    const separator = value.indexOf("=");
    const key = value.slice(2, separator < 0 ? undefined : separator);
    const inline = separator < 0 ? undefined : value.slice(separator + 1);
    if (!key || Object.hasOwn(result, key)) throw new Error(`Duplicate or empty command-line option: ${value}.`);
    if (inline !== undefined) {
      result[key] = inline;
      continue;
    }
    const next = argv[index + 1];
    if (typeof next !== "string" || next.startsWith("--")) throw new Error(`Missing value for --${key}.`);
    result[key] = next;
    index += 1;
  }
  return result;
}

function required(args, key) {
  if (!args[key]) throw new Error(`Missing required argument --${key}.`);
  return resolveCliRoot(args[key], key);
}

function resolveCliPath(value, label) {
  const raw = String(value ?? "");
  const normalized = raw.replaceAll("\\", "/");
  if (!normalized || normalized.includes("\0") || normalized.split("/").includes("..")) {
    throw new Error(`Unsafe path supplied for --${label}.`);
  }
  return assertSafeExternalPath(normalized, { label: `--${label}` });
}

function resolveCliRoot(value, label) {
  return assertSafeDirectoryRoot(resolveCliPath(value, label), { label: `--${label}` });
}

function hashFile(file) {
  return file && fs.existsSync(file) ? createHash("sha256").update(fs.readFileSync(file)).digest("hex") : null;
}

function readJson(file) {
  return file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
}

function reportPaths(definition) {
  return definition.format === "cobertura"
    ? [definition.coveragePath]
    : [definition.summaryPath, definition.lcovPath];
}

function safeRelativeReportPath(value) {
  const normalized = String(value ?? "").replaceAll("\\", "/").replace(/^\.\//, "");
  if (!normalized || normalized.startsWith("/") || normalized.split("/").includes("..")) {
    throw new Error(`Coverage proof contains an unsafe report path: ${value}`);
  }
  return normalized;
}

function assertConsumedReportsMatchProof(reportRoot, proof, definition) {
  const proofReports = new Map((proof?.reports ?? []).map((report) => [report.source, report]));
  const consumed = {};
  for (const source of reportPaths(definition)) {
    const report = proofReports.get(source);
    if (!report || report.path !== source || typeof report.sha256 !== "string") {
      throw new Error(`Coverage proof does not attest the consumed ${definition.scope} report: ${source}.`);
    }
    const normalized = safeRelativeReportPath(source);
    const file = resolvePathWithinRoot(reportRoot, normalized, { label: `${definition.scope} consumed report` });
    const hash = hashFile(file);
    if (!hash || hash !== report.sha256) {
      throw new Error(`Consumed ${definition.scope} report differs from the publication proof: ${source}.`);
    }
    consumed[source] = hash;
  }
  return consumed;
}

function sanitizeMessage(message, roots = []) {
  let result = String(message ?? "");
  for (const root of roots) {
    if (!root) continue;
    const resolved = path.resolve(root);
    for (const variant of [resolved, resolved.replaceAll("\\", "/"), resolved.replaceAll("/", "\\")]) {
      if (variant) result = result.replaceAll(variant, "<repo>");
    }
  }
  return result.replaceAll("<repo>\\", "<repo>/");
}

function classifyProvenanceFailure(error, roots = []) {
  const message = sanitizeMessage(error instanceof Error ? error.message : String(error), roots);
  const stale = /candidate mismatch|audited SHA|attached to the analyzed|expected .*SHA|candidate SHA/i.test(message);
  return {
    state: stale ? "STALE_EVIDENCE" : "EVIDENCE_UNVERIFIED",
    diagnostics: [{ code: stale ? "STALE_COVERAGE_EVIDENCE" : "COVERAGE_EVIDENCE_UNVERIFIED", message }],
    error: message,
  };
}

function validateAttestedProvenance({ repositoryRoot, reportRoot, publicationRoot, auditedSha, scope, definition }) {
  try {
    const publication = validateCoveragePublicationProof({
      repositoryRoot,
      candidateSha: auditedSha,
      scope,
      publicationRoot,
    });
    if (publication.proof.candidateScope !== "CI_CANDIDATE") {
      throw new Error(`Coverage ${publication.proof.candidateScope} proof cannot be promoted to CI_EXACT_SHA.`);
    }
    const consumedReportHashes = assertConsumedReportsMatchProof(reportRoot, publication.proof, definition);
    let evidence = null;
    if (scope === "web") {
      evidence = validateCoverageEvidence({
        repositoryRoot,
        scope,
        expectedCandidateSha: auditedSha,
        reportRoot,
        candidateRef: auditedSha,
        validateCandidateFingerprint: false,
      });
    }
    return {
      state: "CI_EXACT_SHA",
      proof: publication.proof,
      proofRoot: publication.root,
      evidence,
      consumedReportHashes,
      diagnostics: [],
      error: null,
    };
  } catch (error) {
    return {
      ...classifyProvenanceFailure(error, [repositoryRoot, reportRoot, publicationRoot]),
      proof: null,
      proofRoot: null,
      evidence: null,
      consumedReportHashes: {},
    };
  }
}

function hasUnsafeNodeMetadataText(value) {
  if (value.length > MAX_NODE_METADATA_LENGTH) return true;
  for (const pattern of UNSAFE_NODE_METADATA_PATTERNS) {
    if (pattern.test(value)) return true;
  }
  return false;
}

function safeNodeUnavailableReason(value) {
  if (typeof value !== "string" || !Object.hasOwn(NODE_UNAVAILABLE_REASON_MESSAGES, value)) {
    return UNSAFE_NODE_METADATA_FALLBACK;
  }
  return NODE_UNAVAILABLE_REASON_MESSAGES[value];
}

function safeNodeExcludedReportPath(value) {
  if (typeof value !== "string" || !value || value.length > MAX_NODE_METADATA_LENGTH) return null;
  const normalized = value.replaceAll("\\", "/");
  if (normalized.startsWith("/") || normalized.startsWith("~") || /^[A-Z]:/i.test(normalized)
    || normalized.split("/").includes("..") || hasUnsafeNodeMetadataText(normalized)
    || !/^[A-Za-z0-9._ ()/-]+$/.test(normalized)) return null;
  return normalized;
}

function addHashDivergence(divergences, artifact, expected, actual) {
  if (expected && actual && expected !== actual) divergences.push({ artifact, expected, actual, status: "MISMATCH" });
}

function currentSummaryHash(data, reportFiles, reportHashes, scope, repositoryRoot) {
  const canCompute = ["web", "mobile"].includes(scope) && data?.scope === scope
    && data?.kind === `cleanmymap-${scope === "web" ? "web" : "mobile"}-coverage`;
  if (!canCompute) return reportHashes.summary;
  try {
    const summary = JSON.parse(fs.readFileSync(reportFiles.summary, "utf8"));
    return computeCoverageSummaryHash(summary, repositoryRoot, scope, data.schemaVersion);
  } catch { return null; }
}

function collectReportHashDivergences(data, reportFiles, reportHashes, scope, repositoryRoot) {
  const divergences = [];
  if (data?.summarySha256 && reportHashes.summary) {
    const actualSummaryHash = currentSummaryHash(data, reportFiles, reportHashes, scope, repositoryRoot);
    if (actualSummaryHash !== data.summarySha256) {
      divergences.push({ artifact: "summary", expected: data.summarySha256, actual: actualSummaryHash, status: "MISMATCH" });
    }
  }
  if (data?.schemaVersion >= 3) addHashDivergence(divergences, "summaryRaw", data.summaryRawSha256, reportHashes.summary);
  addHashDivergence(divergences, "lcov", data?.lcovSha256, reportHashes.lcov);
  if (data?.schemaVersion >= 4) addHashDivergence(divergences, "coverageFinal", data.coverageFinalSha256, reportHashes.coverageFinal);
  if (Array.isArray(data?.reports)) {
    for (const r of data.reports) {
      const key = r.source?.endsWith("coverage-summary.json") ? "summary" : r.source?.endsWith("lcov.info") ? "lcov" : "report";
      addHashDivergence(divergences, key, r.sha256, reportHashes[key]);
    }
  }
  return divergences;
}

function readProvenance(file, scope, reportFiles, validation = null, auditedSha = null, repositoryRoot = process.cwd()) {
  const data = readJson(file);
  const reportHashes = Object.fromEntries(Object.entries(reportFiles).map(([name, value]) => [name, hashFile(value)]));
  const evidenceSha = data?.gitHead ?? data?.candidateSha ?? null;
  const campaignOrigin = validation?.state === "CI_EXACT_SHA" ? "CI_EXACT_SHA"
    : evidenceSha && auditedSha && evidenceSha === auditedSha ? "CURRENT_SHA_RUN"
      : evidenceSha && auditedSha ? "REUSED_PRIOR_SHA" : "UNATTESTED_WORKTREE";
  const divergences = collectReportHashDivergences(data, reportFiles, reportHashes, scope, repositoryRoot);

  return {
    scope,
    file: file ? path.relative(repositoryRoot, file).replaceAll("\\", "/") : null,
    data,
    reportHashes,
    campaignOrigin,
    evidenceSha,
    hashDivergences: divergences,
    validation: validation ? {
      state: validation.state,
      diagnostics: validation.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        message: sanitizeMessage(diagnostic.message, [repositoryRoot]),
      })),
      consumedReportHashes: validation.consumedReportHashes,
    } : { state: "NOT_MEASURED", diagnostics: [], consumedReportHashes: {} },
  };
}

function publicationRootFor(scopeRoot, proofFile = null) {
  if (proofFile) {
    const absolute = assertSafeExternalPath(proofFile, { label: "coverage proof" });
    return path.dirname(path.dirname(path.dirname(absolute)));
  }
  return resolvePathWithinRoot(scopeRoot, "artifacts/coverage-publication", { label: "coverage publication" });
}

function optionalProofFile(args, key, scopeRoot, auditedSha, scope) {
  if (!scopeRoot) return null;
  if (args[key]) return resolveCliPath(args[key], key);
  const candidate = resolvePathWithinRoot(scopeRoot, `artifacts/coverage-publication/${auditedSha}/${scope}/coverage-publication-proof.json`, { label: `${scope} proof` });
  return fs.existsSync(candidate) ? candidate : null;
}

function buildBaseCoverageScopes({ args, auditedSha, repositoryRoot, webRoot, nodeRoot, nodeUnavailable, webSummary, webLcov, webCoverageFinal, nodeExcludedReport, nodeProofFile }) {
  const nodeScope = nodeUnavailable
    ? blockedScope({ scope: "node", reason: safeNodeUnavailableReason(args["node-unavailable-reason"] ?? "NO_CANDIDATE_REPORT"),
      excludedReports: nodeExcludedReport ? [{ path: nodeExcludedReport, reason: "Rapport antérieur exclu : identité du candidat non démontrée." }] : [] })
    : buildScope({ scope: "node", root: nodeRoot, repositoryRoot,
      summaryFile: resolvePathWithinRoot(nodeRoot, "scripts/coverage/coverage-summary.json", { label: "Node coverage summary" }),
      lcovFile: resolvePathWithinRoot(nodeRoot, "scripts/coverage/lcov.info", { label: "Node LCOV" }),
      auditedSha, validateAttestedProvenance, sanitizeMessage, proofState: "CI_EXACT_SHA",
      publicationRoot: publicationRootFor(nodeRoot, args["node-proof"] ? nodeProofFile : null), attest: true,
      definition: { scope: "node", lcovPath: "scripts/coverage/lcov.info", summaryPath: "scripts/coverage/coverage-summary.json", sourceRoot: "." } });
  const webScope = buildScope({ scope: "web", root: webRoot, repositoryRoot, summaryFile: webSummary, lcovFile: webLcov,
    coverageFinalFile: fs.existsSync(webCoverageFinal) ? webCoverageFinal : null, auditedSha, validateAttestedProvenance, sanitizeMessage,
    proofState: "CI_EXACT_SHA", publicationRoot: publicationRootFor(webRoot), attest: true,
    measurementMethod: args["web-measurement-method"] ?? null,
    definition: { scope: "web", lcovPath: "apps/web/coverage/lcov.info", summaryPath: "apps/web/coverage/coverage-summary.json", coverageFinalPath: "apps/web/coverage/coverage-final.json", sourceRoot: "apps/web" } });
  return [webScope, nodeScope];
}

function appendOptionalCoverageScopes(scopes, { auditedSha, repositoryRoot, mobileRoot, pythonRoot, mobileProofFile, pythonProofFile }) {
  if (mobileRoot) scopes.push(buildScope({ scope: "mobile", root: mobileRoot, repositoryRoot,
    summaryFile: resolvePathWithinRoot(mobileRoot, "apps/mobile/coverage/coverage-summary.json", { label: "mobile coverage summary" }),
    lcovFile: resolvePathWithinRoot(mobileRoot, "apps/mobile/coverage/lcov.info", { label: "mobile LCOV" }),
    coverageFinalFile: fs.existsSync(path.join(mobileRoot, "apps/mobile/coverage/coverage-final.json")) ? path.join(mobileRoot, "apps/mobile/coverage/coverage-final.json") : null,
    auditedSha, validateAttestedProvenance, sanitizeMessage, proofState: "EVIDENCE_UNVERIFIED",
    publicationRoot: publicationRootFor(mobileRoot, mobileProofFile), attest: Boolean(mobileProofFile),
    definition: { scope: "mobile", lcovPath: "apps/mobile/coverage/lcov.info", summaryPath: "apps/mobile/coverage/coverage-summary.json", coverageFinalPath: "apps/mobile/coverage/coverage-final.json", sourceRoot: "apps/mobile" } }));
  if (pythonRoot) scopes.push(buildScope({ scope: "python", root: pythonRoot, repositoryRoot, summaryFile: null,
    lcovFile: resolvePathWithinRoot(pythonRoot, "maintenance/python/coverage.xml", { label: "Python coverage" }), auditedSha,
    validateAttestedProvenance, sanitizeMessage, proofState: "EVIDENCE_UNVERIFIED",
    publicationRoot: publicationRootFor(pythonRoot, pythonProofFile), attest: Boolean(pythonProofFile),
    definition: { scope: "python", format: "cobertura", coveragePath: "maintenance/python/coverage.xml", sourceRoot: "maintenance/python" } }));
  return scopes;
}

function referenceAggregates(scopes) {
  const webFiles = scopes.find((scope) => scope.scope === "web")?.files ?? [];
  const webObservedFiles = scopes.find((scope) => scope.scope === "web")?.observed?.files ?? [];
  const allObservedFiles = scopes.flatMap((scope) => scope.observed?.files ?? []);
  return {
    aggregates: {
      webFamilies: buildCoverageFamilyAggregates(webFiles),
      byModule: Object.fromEntries(scopes.map((scope) => [scope.scope, aggregateGroups(scope.files, "module")])),
    },
    observedAggregates: {
      webFamilies: buildCoverageFamilyAggregates(webObservedFiles),
      byModule: Object.fromEntries(scopes.map((scope) => [scope.scope, aggregateGroups(scope.observed?.files ?? [], "module")])),
    },
    rankings: { topDelta: topDelta(scopes.flatMap((scope) => scope.files)), topAbsoluteDeficit: topAbsoluteDeficit(webFiles) },
    observedRankings: { topDelta: topDelta(allObservedFiles), topAbsoluteDeficit: topAbsoluteDeficit(webObservedFiles) },
  };
}

function referenceProvenance({ args, auditedSha, repositoryRoot, webEvidenceFile, nodeUnavailable, nodeScope, nodeProofFile,
  webSummary, webLcov, webCoverageFinal, nodeSummary, nodeLcov, mobileRoot, pythonRoot, pythonProofFile, scopeByName }) {
  const webObservedCoverageFinal = fs.existsSync(webCoverageFinal) ? webCoverageFinal : null;
  const mobileCoverageFinal = mobileRoot && fs.existsSync(path.join(mobileRoot, "apps/mobile/coverage/coverage-final.json"))
    ? path.join(mobileRoot, "apps/mobile/coverage/coverage-final.json") : null;
  return {
    web: readProvenance(webEvidenceFile, "web", { summary: webSummary, lcov: webLcov, coverageFinal: webObservedCoverageFinal }, scopeByName.get("web")?.provenance, auditedSha, repositoryRoot),
    node: nodeUnavailable ? nodeScope.provenance : readProvenance(nodeProofFile, "node", { summary: nodeSummary, lcov: nodeLcov }, nodeScope?.provenance, auditedSha, repositoryRoot),
    mobile: readProvenance(args["mobile-evidence"] ? resolveCliPath(args["mobile-evidence"], "mobile-evidence") : null, "mobile",
      { summary: mobileRoot ? resolvePathWithinRoot(mobileRoot, "apps/mobile/coverage/coverage-summary.json", { label: "mobile coverage summary" }) : null,
        lcov: mobileRoot ? resolvePathWithinRoot(mobileRoot, "apps/mobile/coverage/lcov.info", { label: "mobile LCOV" }) : null, coverageFinal: mobileCoverageFinal },
      scopeByName.get("mobile")?.provenance, auditedSha, repositoryRoot),
    python: readProvenance(pythonProofFile,
      "python", { report: pythonRoot ? resolvePathWithinRoot(pythonRoot, "maintenance/python/coverage.xml", { label: "Python coverage" }) : null },
      scopeByName.get("python")?.provenance, auditedSha, repositoryRoot),
  };
}

export function buildReference({ args = parseArgs(process.argv), now = new Date() } = {}) {
  const auditedSha = args.sha;
  if (!/^[0-9a-f]{40}$/i.test(String(auditedSha ?? ""))) throw new Error("Missing or invalid required argument --sha.");
  const repositoryRoot = args["repository-root"] ? resolveCliRoot(args["repository-root"], "repository-root") : assertSafeDirectoryRoot(process.cwd(), { label: "current repository root" });
  const webRoot = required(args, "web-root");
  const nodeUnavailable = args["node-unavailable"] === "BLOCKED";
  const nodeRoot = nodeUnavailable ? null : required(args, "node-root");
  const mobileRoot = args["mobile-root"] ? resolveCliRoot(args["mobile-root"], "mobile-root") : null;
  const pythonRoot = args["python-root"] ? resolveCliRoot(args["python-root"], "python-root") : null;
  const webEvidenceFile = args["web-evidence"] ? resolveCliPath(args["web-evidence"], "web-evidence") : resolvePathWithinRoot(webRoot, "apps/web/coverage/coverage-evidence.json", { label: "web evidence" });
  const nodeProofFile = nodeUnavailable ? null : args["node-proof"] ? resolveCliPath(args["node-proof"], "node-proof") : resolvePathWithinRoot(nodeRoot, `artifacts/coverage-publication/${auditedSha}/node/coverage-publication-proof.json`, { label: "node proof" });
  const mobileProofFile = optionalProofFile(args, "mobile-proof", mobileRoot, auditedSha, "mobile");
  const pythonProofFile = optionalProofFile(args, "python-proof", pythonRoot, auditedSha, "python");
  const nodeExcludedReport = safeNodeExcludedReportPath(args["node-excluded-report"]);
  const webSummary = resolvePathWithinRoot(webRoot, "apps/web/coverage/coverage-summary.json", { label: "web coverage summary" });
  const webLcov = resolvePathWithinRoot(webRoot, "apps/web/coverage/lcov.info", { label: "web LCOV" });
  const webCoverageFinal = resolvePathWithinRoot(webRoot, "apps/web/coverage/coverage-final.json", { label: "web Istanbul coverage" });
  const nodeSummary = nodeUnavailable ? null : resolvePathWithinRoot(nodeRoot, "scripts/coverage/coverage-summary.json", { label: "Node coverage summary" });
  const nodeLcov = nodeUnavailable ? null : resolvePathWithinRoot(nodeRoot, "scripts/coverage/lcov.info", { label: "Node LCOV" });
  const scopes = appendOptionalCoverageScopes(buildBaseCoverageScopes({ args, auditedSha, repositoryRoot, webRoot, nodeRoot, nodeUnavailable, webSummary, webLcov, webCoverageFinal, nodeExcludedReport, nodeProofFile }),
    { auditedSha, repositoryRoot, mobileRoot, pythonRoot, mobileProofFile, pythonProofFile });
  const scopeByName = new Map(scopes.map((scope) => [scope.scope, scope]));
  const nodeScope = scopeByName.get("node");
  const reference = {
    schemaVersion: 1,
    kind: "cleanmymap-coverage-reference",
    date: now.toISOString().slice(0, 10),
    auditedSha,
    policy: { enforcement: COVERAGE_ENFORCEMENT_POLICY, enforcementFingerprint: COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT, riskFingerprint: COVERAGE_RISK_POLICY_FINGERPRINT },
    scopes,
    ...referenceAggregates(scopes),
    provenance: referenceProvenance({ args, auditedSha, repositoryRoot, webEvidenceFile, nodeUnavailable, nodeScope, nodeProofFile,
      webSummary, webLcov, webCoverageFinal, nodeSummary, nodeLcov, mobileRoot, pythonRoot, pythonProofFile, scopeByName }),
    limits: ["DB_SEMANTICS_NOT_EXECUTED", "NO_TARGET_DEFINED for mobile/node/python", "RISK_CLASSIFICATION_REQUIRED for Web unclassified", "no Web new-code-non-critical prefix is currently qualified"],
  };
  return reference;
}

function main() {
  const args = parseArgs(process.argv);
  const reference = buildReference({ args });
  const outputJson = resolveCliPath(args["output-json"] ?? `documentation/operations/audits/coverage-reference-${reference.date}.json`, "output-json");
  const outputMd = resolveCliPath(args["output-md"] ?? `documentation/operations/audits/coverage-reference-${reference.date}.md`, "output-md");
  fs.writeFileSync(outputJson, `${JSON.stringify(reference, null, 2)}\n`, "utf8");
  fs.writeFileSync(outputMd, markdown(reference), "utf8");
  console.log(`COVERAGE_REFERENCE_WRITTEN: ${outputMd}`);
  console.log(`COVERAGE_REFERENCE_JSON: ${outputJson}`);
}

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMainModule) {
  try { main(); } catch (error) { console.error(error instanceof Error ? error.stack ?? error.message : String(error)); process.exitCode = 1; }
}
