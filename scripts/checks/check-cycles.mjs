#!/usr/bin/env node

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";
import { resolveCandidateSha, writeQualityEvidence } from "./quality-evidence.mjs";
import { qualityAuditPolicy } from "../audits/quality-audit-policy.mjs";
import { normalizeQualityScope, pathInQualityScope, scopeMetadata } from "./quality-scope.mjs";

import { runCommandWithTimeout } from "../ci/validation-process.mjs";
import {
  GITNEXUS_HEARTBEAT_MS,
  GITNEXUS_STEP_TIMEOUTS_MS,
} from "../audits/audit-gitnexus.mjs";
import { buildArchitectureImportGraph, findCycles } from "../reports/generate-architecture-import-graph.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const baselinePath = path.join(repositoryRoot, "scripts", "checks", "cycles-baseline.json");
const auditScriptPath = path.join(repositoryRoot, "scripts", "audits", "audit-gitnexus.mjs");
// The outer audit budget is the sum of the independently bounded phases plus
// a small process-start/stream-drain allowance. It is not a second 10 s gate.
export const GITNEXUS_AUDIT_TIMEOUT_MS = Object.values(GITNEXUS_STEP_TIMEOUTS_MS).reduce((sum, timeoutMs) => sum + timeoutMs, 30_000);

export class CycleGateError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "CycleGateError";
    this.code = code;
  }
}

export function skippedCycleGateResult(policy = qualityAuditPolicy("cycles"), scope = "all") {
  return {
    status: policy.status,
    gateStatus: policy.status,
    reason: policy.reason,
    baseline: null,
    report: null,
    cycles: [],
    cycleObjects: [],
    comparison: { added: [], stale: [] },
    ...scopeMetadata(scope),
  };
}

function git(args) {
  return execFileSync(gitExecutable(), args, { cwd: repositoryRoot, encoding: "utf8" }).trim();
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort((left, right) => left.localeCompare(right, "en")).map((key) => [key, stableValue(value[key])]));
  }
  return value;
}

export function cycleFingerprint(cycle) {
  return crypto.createHash("sha256").update(JSON.stringify(stableValue(cycle))).digest("hex").slice(0, 24);
}

export function normalizeCycleReport(report) {
  if (!report || !["clean", "cycles_found"].includes(report.status) || report.enumeration !== "complete" || !Array.isArray(report.cycles)) {
    throw new Error("GitNexus cycle report malformed or incomplete.");
  }
  return report.cycles.map(cycleFingerprint).sort((left, right) => left.localeCompare(right, "en"));
}

export function compareCycleBaseline(currentCycles, baselineCycles) {
  const current = new Set(currentCycles);
  const baseline = new Set(baselineCycles);
  return {
    added: [...current].filter((cycle) => !baseline.has(cycle)),
    stale: [...baseline].filter((cycle) => !current.has(cycle)),
  };
}

function buildCycleEntry(members, edges, kind) {
  const memberSet = new Set(members);
  const internalEdges = edges
    .filter((edge) => memberSet.has(edge.from) && memberSet.has(edge.to))
    .map((edge) => ({ from: edge.from, to: edge.to, kind: edge.kind, sourceKind: edge.sourceKind }))
    .sort((left, right) => `${left.from}->${left.to}:${left.kind}:${left.sourceKind}`.localeCompare(`${right.from}->${right.to}:${right.kind}:${right.sourceKind}`, "en"));
  return { kind, files: members, edges: internalEdges };
}

function assertGraphComplete(graph, expectedSha = null, { requireVerifiedProvenance = false } = {}) {
  if (!graph || typeof graph !== "object" || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
    throw cycleGateError("MALFORMED_REPORT", "Graphe architectural absent ou malformé.");
  }
  if (graph.nodes.length === 0) {
    throw cycleGateError("MALFORMED_REPORT", "Graphe architectural incomplet : aucun nœud mesuré.");
  }
  if (!/^[0-9a-f]{40}$/i.test(graph.gitSha ?? "")) {
    throw cycleGateError("MALFORMED_REPORT", `Provenance du graphe architectural invalide : gitSha=${graph.gitSha ?? "<absent>"}.`);
  }
  if (expectedSha && graph.gitSha !== expectedSha) {
    throw cycleGateError("MALFORMED_REPORT", `Provenance du graphe architectural divergente : attendu ${expectedSha}, reçu ${graph.gitSha}.`);
  }
  if (!graph.provenance || typeof graph.provenance !== "object" || !graph.provenance.measuredSource) {
    throw cycleGateError("MALFORMED_REPORT", "Métadonnées de provenance du graphe architectural absentes.");
  }
  if (requireVerifiedProvenance) {
    if (graph.provenance.verified !== true) {
      throw cycleGateError("MALFORMED_REPORT", "Provenance du graphe architectural non vérifiée pour le candidat.");
    }
    if (expectedSha && graph.provenance.gitRef && graph.provenance.gitRef !== expectedSha && graph.provenance.gitRef !== "HEAD") {
      throw cycleGateError("MALFORMED_REPORT", `Référence de provenance divergente : attendu ${expectedSha}, reçu ${graph.provenance.gitRef}.`);
    }
  }
  for (const node of graph.nodes) {
    if (typeof node?.path !== "string" || !node.path) {
      throw cycleGateError("MALFORMED_REPORT", "Nœud du graphe architectural malformé.");
    }
  }
  for (const edge of graph.edges) {
    if (typeof edge?.from !== "string" || !edge.from || typeof edge?.to !== "string" || !edge.to) {
      throw cycleGateError("MALFORMED_REPORT", "Arête du graphe architectural malformée.");
    }
  }
}

export function buildArchitectureCycleReport(graph, scope = "all", { expectedSha = null, requireVerifiedProvenance = false } = {}) {
  assertGraphComplete(graph, expectedSha, { requireVerifiedProvenance });
  const activeScope = normalizeQualityScope(scope);
  const allEdges = graph.edges;
  const runtimeEdges = allEdges.filter((edge) => edge.sourceKind !== "test" && edge.kind !== "type-only");
  const nonTestEdges = allEdges.filter((edge) => edge.sourceKind !== "test");

  const runtimeComponents = findCycles(graph.nodes, runtimeEdges);
  const runtimeKeys = new Set(runtimeComponents.map((members) => members.join("\0")));
  const nonTestComponents = findCycles(graph.nodes, nonTestEdges);
  const nonTestKeys = new Set(nonTestComponents.map((members) => members.join("\0")));
  const allComponents = findCycles(graph.nodes, allEdges);

  const scopeFilter = (cycle) => activeScope === "all"
    || (cycle.files ?? []).some((file) => pathInQualityScope(file, activeScope));

  const runtime = runtimeComponents
    .map((members) => buildCycleEntry(members, runtimeEdges, "runtime"))
    .filter(scopeFilter);
  const typeOnly = nonTestComponents
    .filter((members) => !runtimeKeys.has(members.join("\0")))
    .map((members) => buildCycleEntry(members, nonTestEdges, "type-only"))
    .filter(scopeFilter);
  const tests = allComponents
    .filter((members) => !nonTestKeys.has(members.join("\0")))
    .map((members) => buildCycleEntry(members, allEdges, "test"))
    .filter(scopeFilter);

  const unresolvedInternal = Array.isArray(graph.findings?.unresolvedInternal)
    ? graph.findings.unresolvedInternal.filter((entry) => activeScope === "all" || pathInQualityScope(entry?.from ?? "", activeScope))
    : [];
  const unresolvedInternalImports = activeScope === "all" && Number.isInteger(graph.summary?.unresolvedInternalImports)
    ? graph.summary.unresolvedInternalImports
    : unresolvedInternal.length;

  const outOfScopeList = Array.isArray(graph.findings?.outOfScopeImports)
    ? graph.findings.outOfScopeImports.filter((entry) => activeScope === "all" || pathInQualityScope(entry?.from ?? "", activeScope))
    : [];
  const outOfScopeImports = activeScope === "all" && Number.isInteger(graph.summary?.outOfScopeImports)
    ? graph.summary.outOfScopeImports
    : outOfScopeList.length;

  const complete = unresolvedInternalImports === 0;

  return {
    status: runtime.length > 0 ? "cycles_found" : complete ? "clean" : "incomplete",
    enumeration: complete ? "complete" : "partial",
    source: "architecture-import-graph",
    gitSha: graph.gitSha,
    provenance: graph.provenance,
    unresolvedInternalImports,
    outOfScopeImports,
    completeness: complete ? "COMPLETE" : "PARTIAL_UNRESOLVED_IMPORTS",
    cycles: runtime,
    classification: { runtime, typeOnly, tests },
    counts: {
      runtime: runtime.length,
      typeOnly: typeOnly.length,
      tests: tests.length,
    },
  };
}

function assertBaselineFresh(baseline) {
  if (!baseline || baseline.schemaVersion !== 1 || baseline.tool !== "architecture-import-graph" || typeof baseline.toolVersion !== "string" || !baseline.toolVersion || !Array.isArray(baseline.cycles)) {
    throw new Error("Cycle baseline malformed or tool mismatch.");
  }
  const head = git(["rev-parse", "HEAD"]);
  try {
    execFileSync(gitExecutable(), ["cat-file", "-e", `${baseline.sourceCommit}^{commit}`], { cwd: repositoryRoot, stdio: "ignore" });
    execFileSync(gitExecutable(), ["merge-base", "--is-ancestor", baseline.sourceCommit, head], { cwd: repositoryRoot, stdio: "ignore" });
  } catch {
    throw new Error(`Cycle baseline stale: ${baseline.sourceCommit} is not an ancestor of ${head}.`);
  }
}

function parseCycleReport(stdout) {
  const jsonStarts = [...stdout.matchAll(/\{\s*"status"\s*:/g)].map((match) => match.index ?? -1);
  const jsonStart = jsonStarts.at(-1) ?? -1;
  if (jsonStart < 0) throw new Error("GitNexus cycle check produced no JSON report.");
  try {
    return JSON.parse(stdout.slice(jsonStart));
  } catch {
    throw new Error("GitNexus cycle check JSON report is incomplete.");
  }
}

function cycleGateError(code, message) {
  return new CycleGateError(code, message);
}

function classifyAuditResult(result) {
  if (result.interrupted) {
    throw cycleGateError("HOST_ENVIRONMENT", "GitNexus audit process was interrupted.");
  }
  if (result.timedOut) {
    throw cycleGateError("TIMEOUT", "GitNexus audit process timed out or was interrupted.");
  }
  const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
  const failedStep = output.match(/GITNEXUS_STEP_FAILED: ([^\r\n]+)/);
  if (failedStep) {
    throw cycleGateError("HOST_ENVIRONMENT", `GitNexus phase failed before cycle report: ${failedStep[1]}.`);
  }
  const runnerMissing = output.match(/GITNEXUS_STATUS: RUNNER_MISSING|HOST_ENVIRONMENT: GitNexus runner missing/);
  if (runnerMissing) throw cycleGateError("RUNNER_MISSING", runnerMissing[0]);
  const timeout = output.match(/HOST_ENVIRONMENT: GitNexus (?:step|command) timed out[^\r\n]*/);
  if (timeout) throw cycleGateError("TIMEOUT", timeout[0]);
  const hostEnvironment = output.match(/HOST_ENVIRONMENT:[^\r\n]*/);
  if (hostEnvironment) throw cycleGateError("HOST_ENVIRONMENT", hostEnvironment[0]);
  if (result.error) throw cycleGateError("HOST_ENVIRONMENT", `GitNexus audit process could not start: ${result.error.message}`);
}

async function runAuditProcess() {
  const result = await runCommandWithTimeout({
    command: { executable: process.execPath, args: [auditScriptPath, "--cycles"] },
    cwd: repositoryRoot,
    timeoutMs: GITNEXUS_AUDIT_TIMEOUT_MS,
    heartbeatMs: GITNEXUS_HEARTBEAT_MS,
    onStdout: (text) => process.stdout.write(text),
    onStderr: (text) => process.stderr.write(text),
    onHeartbeat: (elapsedSeconds) => {
      process.stderr.write(`GITNEXUS_AUDIT_STILL_RUNNING: elapsed=${Math.floor(elapsedSeconds)}s\n`);
    },
  });
  return {
    status: result.exitCode ?? 1,
    processStatus: result.status,
    exitCode: result.exitCode,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    elapsedSeconds: result.elapsedSeconds,
    timedOut: result.timedOut,
    interrupted: result.interrupted,
    error: result.error
      ? { name: result.error.name, message: result.error.message, code: result.error.code }
      : null,
  };
}

export function formatCycleDiagnostic(cycle) {
  const files = Array.isArray(cycle?.files) ? cycle.files.join(" -> ") : "unknown files";
  return `files=${files}`;
}

export async function runCycleGate({
  runAudit = null,
  graphBuilder = buildArchitectureImportGraph,
  baseline: suppliedBaseline,
  cyclePolicy = qualityAuditPolicy("cycles"),
  scope = "all",
  expectedSha: suppliedExpectedSha = null,
  requireVerifiedProvenance = Boolean(process.env.CANDIDATE_SHA?.trim() || suppliedExpectedSha),
} = {}) {
  const activeScope = normalizeQualityScope(scope);
  if (cyclePolicy?.status === "SKIPPED_BY_POLICY") return skippedCycleGateResult(cyclePolicy, activeScope);
  let baseline;
  try {
    baseline = suppliedBaseline ?? JSON.parse(fs.readFileSync(baselinePath, "utf8"));
    assertBaselineFresh(baseline);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("cycle baseline stale")) throw cycleGateError("FAIL_STALE_BASELINE", message);
    throw cycleGateError("MALFORMED_REPORT", message);
  }
  const expectedSha = suppliedExpectedSha ?? resolveCandidateSha(repositoryRoot);
  let report;
  if (runAudit) {
    const result = await runAudit();
    classifyAuditResult(result);
    try {
      report = parseCycleReport(result.stdout ?? "");
    } catch (error) {
      if (result.status !== 0) {
        throw cycleGateError(
          "HOST_ENVIRONMENT",
          `GitNexus audit exited with code ${result.status} before producing a cycle report: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      throw cycleGateError("MALFORMED_REPORT", error instanceof Error ? error.message : String(error));
    }
    if (result.status !== 0 && report.status !== "cycles_found") {
      throw cycleGateError("HOST_ENVIRONMENT", `GitNexus cycle check failed with exit ${result.status}: ${result.stderr || result.stdout}`);
    }
  } else {
    const graph = graphBuilder({
      root: repositoryRoot,
      ...(requireVerifiedProvenance ? { ref: expectedSha } : {}),
    });
    report = buildArchitectureCycleReport(graph, activeScope, { expectedSha, requireVerifiedProvenance });
  }
  if (report.enumeration !== "complete" || (report.completeness && report.completeness !== "COMPLETE") || (report.unresolvedInternalImports ?? 0) > 0) {
    throw cycleGateError(
      "INCOMPLETE_GRAPH",
      `Graphe architectural incomplet (${report.unresolvedInternalImports ?? "unknown"} import(s) interne(s) non résolu(s)); impossible de garantir l'absence de cycles.`,
    );
  }
  let cycles;
  try {
    const scopedReport = activeScope === "all" || runAudit === null
      ? report
      : { ...report, cycles: report.cycles.filter((cycle) => (cycle.files ?? []).some((file) => pathInQualityScope(file, activeScope))) };
    report = scopedReport;
    cycles = normalizeCycleReport(report);
  } catch (error) {
    throw cycleGateError("MALFORMED_REPORT", error instanceof Error ? error.message : String(error));
  }
  const comparison = compareCycleBaseline(cycles, baseline.cycles);
  const gateStatus = comparison.added.length > 0
    ? "FAIL_NEW_CYCLE"
    : comparison.stale.length > 0
      ? "FAIL_STALE_BASELINE"
      : "PASS";
  return { baseline, report, cycles, comparison, cycleObjects: report.cycles, gateStatus, ...scopeMetadata(activeScope) };
}

async function main() {
  try {
    const scope = normalizeQualityScope(process.argv.find((argument) => argument.startsWith("--scope="))?.slice("--scope=".length) ?? "all");
    const result = await runCycleGate({ scope });
    const fileKey = scope === "all" ? "cycles" : `cycles-${scope}`;
    if (result.gateStatus === "SKIPPED_BY_POLICY") {
      writeQualityEvidence({
        fileKey,
        gate: "cycles",
        scope,
        candidateSha: resolveCandidateSha(repositoryRoot),
        status: "SKIPPED_BY_POLICY",
        metrics: {},
        details: { reason: result.reason },
      });
      console.log("CYCLES_STATUS: SKIPPED_BY_POLICY");
      console.log(`CYCLES_POLICY_REASON: ${result.reason}`);
      return;
    }
    writeQualityEvidence({
      fileKey,
      gate: "cycles",
      scope,
      candidateSha: resolveCandidateSha(repositoryRoot),
      status: result.gateStatus === "PASS" ? "PASS" : "FAIL",
      metrics: {
        currentCycles: result.cycles.length,
        newCycles: result.comparison.added.length,
        baselineStale: result.comparison.stale.length,
        typeOnlyCycles: result.report?.counts?.typeOnly ?? 0,
        testCycles: result.report?.counts?.tests ?? 0,
        unresolvedInternalImports: result.report?.unresolvedInternalImports ?? 0,
        outOfScopeImports: result.report?.outOfScopeImports ?? 0,
      },
      newFindings: result.comparison.added.length,
      resolvedFindings: result.comparison.stale.length,
      historicalFindings: result.baseline.cycles.length,
      baseline: {
        sourceCommit: result.baseline.sourceCommit,
        tool: result.baseline.tool,
        toolVersion: result.baseline.toolVersion,
      },
      details: {
        engine: result.report?.source ?? result.baseline.tool,
        completeness: result.report?.completeness ?? null,
        provenance: result.report?.provenance ?? null,
        newCycleFingerprints: result.comparison.added,
        staleCycleFingerprints: result.comparison.stale,
      },
    });
    const status = result.gateStatus === "FAIL_NEW_CYCLE"
      ? "NEW_CYCLE"
      : result.gateStatus === "FAIL_STALE_BASELINE"
        ? "STALE_BASELINE"
        : result.gateStatus;
    console.log(`CYCLES_STATUS: ${status}`);
    console.log(`CYCLES_GATE_STATUS: ${result.gateStatus}`);
    console.log(`Architecture cycles (${result.report?.source ?? result.baseline.tool}): ${result.cycles.length} current, ${result.comparison.added.length} new, ${result.comparison.stale.length} stale baseline entrie(s).`);
    if (result.comparison.added.length > 0 || result.comparison.stale.length > 0) {
      const cyclesByFingerprint = new Map(result.cycleObjects.map((cycle) => [cycleFingerprint(cycle), cycle]));
      for (const cycle of result.comparison.added) console.error(`NEW_CYCLE: ${cycle} ${formatCycleDiagnostic(cyclesByFingerprint.get(cycle))}`);
      for (const cycle of result.comparison.stale) console.error(`STALE_CYCLE_BASELINE: ${cycle}`);
      process.exitCode = 1;
      return;
    }
    console.log("PASS: no new runtime cycle and historical cycle baseline is stable.");
  } catch (error) {
    const code = error instanceof CycleGateError ? error.code : "MALFORMED_REPORT";
    const evidenceStatus = ["HOST_ENVIRONMENT", "TIMEOUT", "RUNNER_MISSING"].includes(code) ? "BLOCKED" : "FAIL";
    try {
      const scope = normalizeQualityScope(process.argv.find((argument) => argument.startsWith("--scope="))?.slice("--scope=".length) ?? "all");
      writeQualityEvidence({
        fileKey: scope === "all" ? "cycles" : `cycles-${scope}`,
        gate: "cycles",
        scope,
        candidateSha: resolveCandidateSha(repositoryRoot),
        status: evidenceStatus,
        metrics: {},
        details: {
          errorCode: code,
          completeness: code === "INCOMPLETE_GRAPH" ? "PARTIAL_UNRESOLVED_IMPORTS" : "INCOMPLETE",
          message: error instanceof Error ? error.message : String(error),
        },
      });
    } catch {
      // Preserve primary failure diagnostic if candidate SHA cannot be resolved.
    }
    console.error(`CYCLES_STATUS: ${code}`);
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

const currentFile = path.resolve(fileURLToPath(import.meta.url));
const invokedFile = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (currentFile === invokedFile) await main();
