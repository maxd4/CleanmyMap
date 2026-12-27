#!/usr/bin/env node

import path from "node:path";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { prepareHeavyArtifactBudget } from "../dev/artifacts-lifecycle.mjs";
import { normalizeCoverageInsightsScope } from "../checks/check-coverage-insights.mjs";
import { normalizeScopeIntegrityScope, parseScopeIntegrityOptions } from "./scope-integrity-diagnostic.mjs";
import { normalizeQualityScope } from "../checks/quality-scope.mjs";
import { QUALITY_CATALOG, QUALITY_PROFILES, planQualityAudit } from "./quality-audit-catalog.mjs";
import { parseQualitySelectors } from "./quality-audit-producers.mjs";
import { parseExplicitFileOptions } from "./quality-audit-options.mjs";
import { auditCandidate, auditContractHelp } from "./audit-contract.mjs";
import { qualityResultExitCode } from "./quality-verdict.mjs";
import { describeAuditCatalog } from "./audit-family.mjs";
import { registerQualityAuditExport } from "./audit-export-inputs.mjs";
import { AUDIT_MODES, QualityAuditError, REPOSITORY_ROOT } from "./quality-audit-contract.mjs";
import { serialize } from "./quality-audit-serialization.mjs";
import { captureRepositorySnapshot, runQualityAudit, runQualityProfile, persistQualityCheckpoint, consolidateQualityCheckpoint } from "./quality-audit-runtime.mjs";
export { AUDIT_MODES } from "./quality-audit-contract.mjs";
export { createAuditPaths } from "./quality-audit-storage.mjs";
export { attentionRequired, buildHumanDecisionsByFile, enrichTopHeavyEvaluation } from "./quality-audit-result-policy.mjs";
export { serialize } from "./quality-audit-serialization.mjs";
export { executeAudit } from "./quality-audit-execution.mjs";
export { captureRepositorySnapshot, runQualityAudit, runQualityProfile, persistQualityCheckpoint, consolidateQualityCheckpoint } from "./quality-audit-runtime.mjs";





function usage() {
  return `Usage: npm run audit:quality -- <${supportedAuditModes().join("|")}> [--scope=web|mobile|node|python|sql|all]`;
}

export function parseAuditMode(argv = process.argv.slice(2)) {
  const mode = argv.find((argument) => !argument.startsWith("--"));
  if (!mode || !supportedAuditModes().includes(mode)) {
    throw new QualityAuditError(`Mode d'audit inconnu ou manquant. ${usage()}`, "INVALID_MODE");
  }
  return mode;
}

export function parseAuditScope(argv = process.argv.slice(2), mode = null) {
  const rawScope = argv.find((argument) => argument.startsWith("--scope="))?.slice("--scope=".length) ?? "all";
  const resolvedMode = mode ?? argv.find((argument) => !argument.startsWith("--")) ?? null;
  if (resolvedMode === "coverage-duplication") {
    return normalizeCoverageInsightsScope(rawScope);
  }
  if (resolvedMode === "scope-integrity") {
    return normalizeScopeIntegrityScope(rawScope);
  }
  return normalizeQualityScope(rawScope);
}


export function parseCoverageDuplicationOptions(argv = process.argv.slice(2)) {
  const { files, hasExplicitFiles, baseRef } = parseExplicitFileOptions(argv);
  const changed = argv.includes("--changed");
  const measure = argv.includes("--measure");
  return { files, hasExplicitFiles, baseRef, changed, measure };
}


export function formatQualityAuditCliResult(result) {
  const lines = [
    `QUALITY_AUDIT_STATUS: ${result.status}`,
    `QUALITY_AUDIT_HEAD: ${result.auditedHead}`,
  ];
  for (const entry of result.results) {
    lines.push(`${entry.audit}: ${entry.status}; attention=${entry.attentionRequired}`);
    if (entry.applicationStatus) {
      lines.push(`${entry.audit}.application: ${entry.applicationStatus}; attention=${entry.applicationAttentionRequired}; measurement=${entry.applicationMeasurementStatus}`);
      for (const diagnostic of entry.applicationDiagnostics ?? []) lines.push(`${entry.audit}.application-diagnostic: ${diagnostic}`);
      lines.push(`${entry.audit}.transverse: ${entry.transverseStatus}; attention=${entry.transverseAttentionRequired}`);
      for (const diagnostic of entry.transverseDiagnostics ?? []) lines.push(`${entry.audit}.transverse-diagnostic: ${diagnostic}`);
    }
  }
  if (result.projectionStatus) lines.push(`QUALITY_AUDIT_PROJECTION_STATUS: ${result.projectionStatus}`);
  if (result.documentation) lines.push(`QUALITY_AUDIT_DOCUMENTATION: ${result.documentation.status}; attention=${result.documentation.attentionRequired}`);
  if (result.projectionPaths?.error) lines.push(`QUALITY_AUDIT_PROJECTION_ERROR: ${result.projectionPaths.error}`);
  if (result.retention?.diagnostics?.length) lines.push(`QUALITY_AUDIT_RETENTION: ${result.retention.status}; ${result.retention.diagnostics.join(", ")}`);
  if (result.orchestration) {
    lines.push(`QUALITY_AUDIT_COMPLETENESS: ${result.orchestration.completeness}`);
    lines.push(`QUALITY_AUDIT_EXECUTION: ${result.orchestration.executionStatus}`);
    lines.push(`QUALITY_AUDIT_POLICY: ${result.orchestration.policyStatus}`);
    for (const producer of result.orchestration.producers) lines.push(`${producer.id}: ${producer.measurementStatus}; policy=${producer.policyStatus}; execution=${producer.executionStatus}; ms=${producer.durationMs}`);
  }
  return lines;
}

export function qualityAuditExitCode(result, { strict = false } = {}) {
  return qualityResultExitCode(result, { strict });
}

function writeQualityAuditLines(lines) {
  for (const line of lines) {
    if (line.startsWith("QUALITY_AUDIT_PROJECTION_ERROR:") || line.startsWith("QUALITY_AUDIT_RETENTION:")) console.error(line);
    else console.log(line);
  }
}

async function runQualityProfileCli(args, mode) {
  try {
    if (args.filter((arg) => !arg.startsWith("--")).length !== 1) throw new Error("Un seul profil ou producteur est attendu.");
    const selectors = parseQualitySelectors(args, mode);
    if (selectors.measure && !planQualityAudit(mode, { scope: selectors.scope }).ordered.some((entry) => entry.id === "duplication")) {
      throw new QualityAuditError("--measure requires a profile or audit that includes duplication.", "INVALID_SELECTOR");
    }
    if (selectors.json) console.log = (...values) => console.error(...values);
    if (selectors.measure) prepareHeavyArtifactBudget({ root: REPOSITORY_ROOT });
    const result = await runQualityProfile(mode, { options: selectors,
      command: { executable: process.execPath, args: process.argv.slice(1), cwd: process.cwd() }, candidate: auditCandidate(REPOSITORY_ROOT) });
    registerQualityAuditExport(result);
    if (selectors.json) process.stdout.write(`${JSON.stringify(serialize(result))}\n`);
    else for (const line of formatQualityAuditCliResult(result)) console.log(line);
    process.exitCode = qualityAuditExitCode(result, { strict: selectors.strict });
  } catch (error) {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exitCode = 1;
  }
}

let profileCliHandled = false;
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  const mode = args.find((arg) => !arg.startsWith("--"));
  if (args.includes("--help") || args.includes("--list")) {
    profileCliHandled = true;
    if (args.includes("--list")) {
      const catalog = describeAuditCatalog();
      console.log(JSON.stringify(catalog, null, args.includes("--json") ? 0 : 2));
    } else console.log(`${usage()}\n${auditContractHelp()}`);
  }
  const targeted = args.some((arg) => arg.startsWith("--") && !/^--scope=(?:all|web|mobile)$/.test(arg));
  const useProfile = QUALITY_PROFILES.includes(mode)
    || (supportedAuditModes().includes(mode) && !AUDIT_MODES.includes(mode))
    || (targeted && AUDIT_MODES.includes(mode));
  if (useProfile && !profileCliHandled) {
    profileCliHandled = true;
    await runQualityProfileCli(args, mode);
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url && !profileCliHandled) {
  try {
    parseQualitySelectors(process.argv.slice(2), process.argv.slice(2).find((arg) => !arg.startsWith("--")));
    if (process.argv.slice(2).filter((arg) => !arg.startsWith("--")).length !== 1) throw new Error("Un seul audit est attendu.");
    const mode = parseAuditMode();
    const runId = randomUUID();
    if (mode !== "coverage-duplication" && mode !== "scope-integrity") {
      prepareHeavyArtifactBudget({ root: REPOSITORY_ROOT });
    }
    const result = await runQualityAudit(mode, {
      runId,
      command: { executable: process.execPath, args: process.argv.slice(1), cwd: process.cwd() }, candidate: auditCandidate(REPOSITORY_ROOT),
      scope: parseAuditScope(process.argv.slice(2), mode),
      retainResults: false,
      ...(mode === "coverage-duplication" ? { coverageDuplicationOptions: parseCoverageDuplicationOptions() } : {}),
      ...(mode === "scope-integrity" ? { scopeIntegrityOptions: parseScopeIntegrityOptions() } : {}),
    });
    registerQualityAuditExport(result);
    writeQualityAuditLines(formatQualityAuditCliResult(result));
    if (result.status === "FAIL" || result.projectionStatus === "FAIL") process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}


function supportedAuditModes() {
  return [...new Set([...AUDIT_MODES, ...Object.values(QUALITY_CATALOG).filter((entry) => !entry.internal).map((entry) => entry.id), ...QUALITY_PROFILES])];
}
