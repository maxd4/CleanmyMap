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
import { buildArchitectureImportGraph } from "../reports/generate-architecture-import-graph.mjs";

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

function findStronglyConnectedComponents(nodePaths, edges) {
  const adjacency = new Map(nodePaths.map((nodePath) => [nodePath, []]));
  for (const edge of edges) {
    if (adjacency.has(edge.from) && adjacency.has(edge.to)) {
      adjacency.get(edge.from).push(edge.to);
    }
  }
  let nextIndex = 0;
  const indices = new Map();
  const lowlink = new Map();
  const stack = [];
  const onStack = new Set();
  const components = [];

  function strongConnect(nodePath) {
    indices.set(nodePath, nextIndex);
    lowlink.set(nodePath, nextIndex);
    nextIndex += 1;
    stack.push(nodePath);
    onStack.add(nodePath);

    for (const target of adjacency.get(nodePath) ?? []) {
      if (!indices.has(target)) {
        strongConnect(target);
        lowlink.set(nodePath, Math.min(lowlink.get(nodePath), lowlink.get(target)));
      } else if (onStack.has(target)) {
        lowlink.set(nodePath, Math.min(lowlink.get(nodePath), indices.get(target)));
      }
    }

    if (lowlink.get(nodePath) === indices.get(nodePath)) {
      const members = [];
      while (true) {
        const popped = stack.pop();
        onStack.delete(popped);
        members.push(popped);
        if (popped === nodePath) break;
      }
      if (members.length > 1) {
        components.push(members.sort((left, right) => left.localeCompare(right, "en")));
      }
    }
  }

  for (const nodePath of nodePaths) {
    if (!indices.has(nodePath)) strongConnect(nodePath);
  }
  return components.sort((left, right) => left.join("\0").localeCompare(right.join("\0"), "en"));
}

function buildCycleEntry(members, edges, kind) {
  const memberSet = new Set(members);
  const internalEdges = edges
    .filter((edge) => memberSet.has(edge.from) && memberSet.has(edge.to))
    .map((edge) => ({ from: edge.from, to: edge.to, kind: edge.kind, sourceKind: edge.sourceKind }))
    .sort((left, right) => `${left.from}->${left.to}:${left.kind}:${left.sourceKind}`.localeCompare(`${right.from}->${right.to}:${right.kind}:${right.sourceKind}`, "en"));
  return { kind, files: members, edges: internalEdges };
}

export function buildArchitectureCycleReport(graph, scope = "all") {
  const activeScope = normalizeQualityScope(scope);
  const nodePaths = (graph?.nodes ?? []).map((node) => node.path);
  const allEdges = graph?.edges ?? [];
  const runtimeEdges = allEdges.filter((edge) => edge.sourceKind !== "test" && edge.kind !== "type-only");
  const nonTestEdges = allEdges.filter((edge) => edge.sourceKind !== "test");

  const runtimeComponents = findStronglyConnectedComponents(nodePaths, runtimeEdges);
  const runtimeKeys = new Set(runtimeComponents.map((members) => members.join("\0")));
  const nonTestComponents = findStronglyConnectedComponents(nodePaths, nonTestEdges);
  const nonTestKeys = new Set(nonTestComponents.map((members) => members.join("\0")));
  const allComponents = findStronglyConnectedComponents(nodePaths, allEdges);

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

  return {
    status: runtime.length > 0 ? "cycles_found" : "clean",
    enumeration: "complete",
    source: "architecture-import-graph",
    gitSha: graph?.gitSha ?? null,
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
  const validTool = baseline?.tool === "gitnexus"
    ? baseline.toolVersion === "1.6.12"
    : baseline?.tool === "architecture-import-graph";
  if (!baseline || baseline.schemaVersion !== 1 || !validTool || !Array.isArray(baseline.cycles)) {
    throw new Error("Cycle baseline malformed or tool version mismatch.");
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

export async function runCycleGate({ runAudit = null, graphBuilder = buildArchitectureImportGraph, baseline: suppliedBaseline, cyclePolicy = qualityAuditPolicy("cycles"), scope = "all" } = {}) {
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
    const graph = graphBuilder({ root: repositoryRoot });
    report = buildArchitectureCycleReport(graph, activeScope);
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
    if (result.gateStatus === "SKIPPED_BY_POLICY") {
      writeQualityEvidence({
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
    console.log(`GitNexus cycles: ${result.cycles.length} current, ${result.comparison.added.length} new, ${result.comparison.stale.length} stale baseline entrie(s).`);
    if (result.comparison.added.length > 0 || result.comparison.stale.length > 0) {
      const cyclesByFingerprint = new Map(result.cycleObjects.map((cycle) => [cycleFingerprint(cycle), cycle]));
      for (const cycle of result.comparison.added) console.error(`NEW_CYCLE: ${cycle} ${formatCycleDiagnostic(cyclesByFingerprint.get(cycle))}`);
      for (const cycle of result.comparison.stale) console.error(`STALE_CYCLE_BASELINE: ${cycle}`);
      process.exitCode = 1;
      return;
    }
    console.log("PASS: no new runtime cycle and historical cycle baseline is stable.");
  } catch (error) {
    console.error(`CYCLES_STATUS: ${error instanceof CycleGateError ? error.code : "MALFORMED_REPORT"}`);
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

const currentFile = path.resolve(fileURLToPath(import.meta.url));
const invokedFile = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (currentFile === invokedFile) await main();
