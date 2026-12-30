#!/usr/bin/env node

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";

import { computeConfigurationFingerprint, writeCoverageEvidence } from "../checks/coverage-evidence.mjs";
import { runCoveragePublicationGate, writeCoveragePublicationProof, findReusableWebCoverageProof, getCandidateDiffFiles, getCoveragePublicationRequirements } from "./coverage-publication.mjs";
import { COVERAGE_ENFORCEMENT_POLICY } from "../checks/coverage-policy.mjs";
import { evaluateSmallDiffExemption, getCumulativeGitDiffStats, hasPriorCoverageDeficit } from "./incremental-web-coverage.mjs";
import { verifyBehavioralValidationProof, writeBehavioralValidationProof } from "./behavioral-validation-proof.mjs";
import { prepareHeavyArtifactBudget } from "../dev/artifacts-lifecycle.mjs";
import { createCoverageGateHandlers } from "./targeted-web-coverage-gates.mjs";
import { completeCoverageExecution } from "./targeted-web-coverage-iterations.mjs";

export { createTestManifest, normalizeVitestTestReportPaths, readCoverageInsights, resolveVoluntaryZoneFiles } from "./targeted-web-coverage-evidence.mjs";

import {
  blobHash,
  captureVitestExecution,
  createExecutionTestManifest,
  gitText,
  createTestManifest,
  persistDiagnostic,
  readCoverageInsights,
  resolveRuntimeFiles,
  resolveVoluntaryZoneFiles,
  repositoryRoot,
  runVitest,
} from "./targeted-web-coverage-evidence.mjs";

function resolveRuntimeServices(dependencies) {
  const resolveRuntimeFilesFn = dependencies.resolveRuntimeFiles ?? resolveRuntimeFiles;
  return {
    runVitest: dependencies.runVitest ?? runVitest,
    createTestManifest: dependencies.createTestManifest ?? createTestManifest,
    blobHash: dependencies.blobHash ?? blobHash,
    persistDiagnostic: dependencies.persistDiagnostic ?? persistDiagnostic,
    readCoverageInsights: dependencies.readCoverageInsights ?? readCoverageInsights,
    resolveRuntimeFiles: resolveRuntimeFilesFn,
    getCandidateDiffFiles: dependencies.getCandidateDiffFiles
      ?? (dependencies.resolveRuntimeFiles ? () => [] : getCandidateDiffFiles),
    gitText: dependencies.gitText ?? gitText,
  };
}

function resolveProofServices(dependencies) {
  return {
    verifyBehavioralProof: dependencies.verifyBehavioralValidationProof ?? verifyBehavioralValidationProof,
    writeBehavioralProof: dependencies.writeBehavioralValidationProof ?? writeBehavioralValidationProof,
    writeCoverageEvidence: dependencies.writeCoverageEvidence ?? writeCoverageEvidence,
    writeCoveragePublicationProof: dependencies.writeCoveragePublicationProof ?? writeCoveragePublicationProof,
    runCoveragePublicationGate: dependencies.runCoveragePublicationGate ?? runCoveragePublicationGate,
    findReusableWebCoverageProof: dependencies.findReusableWebCoverageProof ?? findReusableWebCoverageProof,
    computeConfigurationFingerprint: dependencies.computeConfigurationFingerprint ?? computeConfigurationFingerprint,
    coveragePolicy: dependencies.coveragePolicy ?? COVERAGE_ENFORCEMENT_POLICY,
    getDiffStats: dependencies.getCumulativeGitDiffStats
      ?? (dependencies.resolveRuntimeFiles
        ? () => ({ added: 0, deleted: 0, total: 0, binaryFiles: 0, generatedOrLockfiles: 0 })
        : getCumulativeGitDiffStats),
    hasPriorCoverageDeficit: dependencies.hasPriorCoverageDeficit
      ?? (dependencies.resolveRuntimeFiles ? () => false : hasPriorCoverageDeficit),
  };
}

function resolveCoverageServices(dependencies) {
  return { ...resolveRuntimeServices(dependencies), ...resolveProofServices(dependencies) };
}

function resolveCandidateIdentity({ root, argv, env, services }) {
  const baseRef = argv.find((argument) => argument.startsWith("--base-ref="))?.slice("--base-ref=".length)
    ?? env.CMM_COVERAGE_BASE_SHA;
  if (!baseRef || !/^[0-9a-f]{40}$/i.test(baseRef)) throw new Error("Targeted Web coverage requires --base-ref=<full SHA>.");
  const baseSha = services.gitText(["rev-parse", "--verify", `${baseRef}^{commit}`]);
  const candidateSha = services.gitText(["rev-parse", "HEAD"]);
  if (!/^[0-9a-f]{40}$/i.test(candidateSha)) throw new Error("Targeted Web coverage requires an exact committed candidate.");
  return { root, argv, env, baseSha, candidateSha };
}

function resolveZoneMeasurement({ argv, identity, services }) {
  const zoneArgument = argv.find((argument) => argument.startsWith("--zone-files="))?.slice("--zone-files=".length) ?? null;
  const measureOnly = argv.includes("--measure-only") && Boolean(zoneArgument);
  const zoneFiles = measureOnly
    ? resolveVoluntaryZoneFiles({ requestedFiles: zoneArgument, candidateSha: identity.candidateSha, blobHash: services.blobHash })
    : null;
  if (measureOnly && services.gitText(["status", "--porcelain", "--untracked-files=all"]).length > 0) {
    throw new Error("Voluntary zone measurement requires a clean worktree so the built runtime matches the candidate SHA.");
  }
  return { measureOnly, zoneFiles };
}

function resolveSuiteMode(argv, measureOnly) {
  const fullSuite = !measureOnly && argv.includes("--full-suite");
  return {
    fullSuite,
    measureFullSuite: fullSuite && argv.includes("--measure"),
    method: measureOnly ? "vitest-zone-observation" : fullSuite ? "vitest-full" : "vitest-related",
  };
}

function createCoverageContext({ root, env, identity, method, measureOnly }) {
  const { baseSha, candidateSha } = identity;
  const canonicalRoot = env.CMM_CANONICAL_REPO_ROOT ? path.resolve(env.CMM_CANONICAL_REPO_ROOT) : root;
  const publicationRoot = env.CMM_COVERAGE_PUBLICATION_ROOT
    ? path.resolve(env.CMM_COVERAGE_PUBLICATION_ROOT)
    : path.join(canonicalRoot, "artifacts/coverage-publication");
  const observationId = measureOnly ? randomUUID() : null;
  return {
    repositoryRoot: root, candidateSha, baseSha, files: [], method,
    reportRoot: path.join(publicationRoot, candidateSha, "web", ...(observationId ? ["zone-observations", observationId] : [])),
    testExecution: { status: "NOT_RUN" }, testReport: null, testManifest: null, coverageResult: null,
    insightScope: null, proofStatus: "NOT_CREATED", gateStatus: "NOT_RUN", failureCode: null,
    diffStats: null, coverageExemption: null, coverageMode: measureOnly ? "VOLUNTARY_OBSERVATION" : "SUSPENDED",
  };
}

function resolveSmallDiffDecision({ context, root, baseSha, candidateSha, fullSuite, services, env }) {
  const exactChangedFiles = services.getCandidateDiffFiles({ repositoryRoot: root, baseRef: baseSha, candidateSha });
  context.diffStats = services.getDiffStats({ repositoryRoot: root, baseRef: baseSha, candidateSha });
  const existingDeficit = !services.coveragePolicy.suspension?.active && services.hasPriorCoverageDeficit({
    repositoryRoot: root,
    baseSha,
    candidateSha,
    publicationRoot: env.CMM_COVERAGE_PUBLICATION_ROOT ? path.resolve(env.CMM_COVERAGE_PUBLICATION_ROOT) : undefined,
  });
  const decision = !fullSuite && !services.coveragePolicy.suspension?.active
    ? evaluateSmallDiffExemption({ diffStats: context.diffStats, changedFiles: exactChangedFiles, existingDeficit })
    : { eligible: false, reason: "ENFORCEMENT_SUSPENDED" };
  return { exactChangedFiles, existingDeficit, decision };
}

function applyCoverageDecision(context, { decision, measureOnly, measureFullSuite, fullSuite, services }) {
  context.coverageExemption = decision.eligible ? {
    status: "EXEMPT_SMALL_DIFF",
    diffAddedLines: context.diffStats.added,
    diffDeletedLines: context.diffStats.deleted,
    diffTotalLines: context.diffStats.total,
    reason: decision.reason,
  } : null;
  context.coverageMode = measureOnly ? "VOLUNTARY_OBSERVATION"
    : services.coveragePolicy.suspension?.active ? "SUSPENDED"
      : fullSuite ? "FULL_GLOBAL"
        : decision.eligible ? "EXEMPT_SMALL_DIFF" : "INCREMENTAL";
  return measureOnly || measureFullSuite
    || (!services.coveragePolicy.suspension?.active && (fullSuite || !decision.eligible));
}

function resolveCoverageMode(identity, services) {
  const { root, argv, env, baseSha, candidateSha } = identity;
  const observation = resolveZoneMeasurement({ argv, identity, services });
  const suite = resolveSuiteMode(argv, observation.measureOnly);
  const context = createCoverageContext({ root, env, identity, method: suite.method, measureOnly: observation.measureOnly });
  const coverage = resolveSmallDiffDecision({ context, root, baseSha, candidateSha, fullSuite: suite.fullSuite, services, env });
  const coverageEnabled = applyCoverageDecision(context, {
    decision: coverage.decision,
    measureOnly: observation.measureOnly,
    measureFullSuite: suite.measureFullSuite,
    fullSuite: suite.fullSuite,
    services,
  });
  return {
    ...identity,
    ...observation,
    ...suite,
    context,
    exactChangedFiles: coverage.exactChangedFiles,
    existingDeficit: coverage.existingDeficit,
    smallDiffDecision: coverage.decision,
    coverageEnabled,
    proofRepositoryRoot: env.CMM_CANONICAL_REPO_ROOT || root,
  };
}

function resolveCoverageState(input) {
  return resolveCoverageMode(resolveCandidateIdentity(input), input.services);
}

async function reuseBehavioralProof({ state, services, runGate, persistResult }) {
  const { measureOnly, fullSuite, context, proofRepositoryRoot, candidateSha, baseSha } = state;
  const reusableBehavior = services.verifyBehavioralProof({ repositoryRoot: proofRepositoryRoot, candidateSha, baseSha });
  if (measureOnly || fullSuite || !reusableBehavior.verified) return false;
  const gateResult = runGate();
  if (!gateResult) return false;
  context.testExecution = { status: "PASS", reused: true };
  context.testManifest = {
    candidateSha,
    baseSha,
    testCount: reusableBehavior.proof.testCount,
    testFiles: reusableBehavior.proof.testFiles,
  };
  persistResult();
  console.log(`TARGETED_WEB_TESTS: PASS candidate=${candidateSha} files=${context.files.length} evidence=REUSED`);
  return true;
}

async function reuseCoverageProof({ state, services, runGate, persistResult }) {
  const { root, env, context, fullSuite, measureOnly, smallDiffDecision, baseSha, candidateSha, argv } = state;
  const proofPath = path.join(context.reportRoot, "coverage-publication-proof.json");
  const reusableProof = !fullSuite && !services.coveragePolicy.suspension?.active && !smallDiffDecision.eligible && !fs.existsSync(proofPath)
    ? services.findReusableWebCoverageProof(root, candidateSha, env.CMM_COVERAGE_PUBLICATION_ROOT)
    : null;
  if (measureOnly || fullSuite || (!fs.existsSync(proofPath) && !reusableProof)
    || services.coveragePolicy.suspension?.active || smallDiffDecision.eligible) return false;
  const reuseStartedAt = performance.now();
  context.files = services.resolveRuntimeFiles({ baseSha, candidateSha });
  const behavior = await services.runVitest({ fullSuite, files: context.files, candidateSha, coverageEnabled: false, argv });
  if (!captureVitestExecution(context, behavior, { root, persist: services.persistDiagnostic })) return true;
  if (runGate()) {
    persistResult();
    console.log(`COVERAGE_PROOF_REUSE_SECONDS: ${((performance.now() - reuseStartedAt) / 1000).toFixed(3)} status=VALID identity=${reusableProof ? "SAME_TREE" : "EXACT_CANDIDATE"}`);
    console.log(`TARGETED_WEB_TESTS: PASS candidate=${candidateSha} files=${context.files.length} coverage=REUSED`);
    return true;
  }
  context.coverageResult = null;
  context.failureCode = null;
  context.proofStatus = "NOT_CREATED";
  context.gateStatus = "NOT_RUN";
  console.log(`COVERAGE_PROOF_REUSE_SECONDS: ${((performance.now() - reuseStartedAt) / 1000).toFixed(3)} status=INVALID`);
  return false;
}

function recordInitialBehavioralProof({ context, vitest, state, services }) {
  const { candidateSha, baseSha, method, proofRepositoryRoot, root } = state;
  try {
    createExecutionTestManifest(context, vitest, {
      createTestManifestFn: services.createTestManifest,
      reportPath: context.testReportPath,
      candidateSha,
      baseSha,
      method,
      repositoryRoot: proofRepositoryRoot,
      outputRoot: root,
      blobHashFn: services.blobHash,
      keepReport: true,
    });
  } catch (error) {
    console.warn(`BEHAVIORAL_PROOF_NOT_RECORDED: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!context.testManifest) return;
  try {
    services.writeBehavioralProof({
      repositoryRoot: proofRepositoryRoot,
      candidateSha,
      baseSha,
      method,
      testManifest: context.testManifest,
      reportPath: context.testReportPath,
    });
  } catch (error) {
    console.warn(`BEHAVIORAL_PROOF_NOT_RECORDED: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function persistCoverageFailure({ context, error, state, services }) {
  const requirements = getCoveragePublicationRequirements({
    changedFiles: state.exactChangedFiles,
    policy: services.coveragePolicy,
    diffStats: context.diffStats,
  }).requirements;
  if (requirements.length === 0 && context.testExecution.status === "PASS") {
    context.failureCode = null;
    context.proofStatus = services.coveragePolicy.suspension?.active ? "SUSPENDED" : "EXEMPT_SMALL_DIFF";
    context.gateStatus = "PASS";
    context.error = error;
    console.warn(`TARGETED_WEB_COVERAGE: OBSERVE_ONLY ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  context.failureCode ??= context.testManifest === null ? "COVERAGE_PROOF_INVALID" : "COVERAGE_PROOF_WRITE_FAILED";
  context.proofStatus = "INVALID";
  context.gateStatus = context.coverageResult ? "FAIL" : "NOT_RUN";
  context.error = error;
  console.error(`TARGETED_WEB_COVERAGE: FAIL ${error instanceof Error ? error.message : String(error)}`);
}

export async function runTargetedWebCoverage({ root = repositoryRoot, argv = process.argv, env = process.env, dependencies = {} } = {}) {
  const services = resolveCoverageServices(dependencies);
  const state = resolveCoverageState({ root, argv, env, services });
  const { context, candidateSha, baseSha, fullSuite, measureOnly, measureFullSuite, method, existingDeficit, smallDiffDecision } = state;
  const { runGate, persistResult } = createCoverageGateHandlers({
    context, root, candidateSha, baseSha, coveragePolicy: services.coveragePolicy, fullSuite, existingDeficit,
    runCoveragePublicationGateFn: services.runCoveragePublicationGate,
    readCoverageInsightsFn: services.readCoverageInsights,
    persistDiagnosticFn: services.persistDiagnostic,
  });
  if (await reuseBehavioralProof({ state, services, runGate, persistResult })) return context;
  if (await reuseCoverageProof({ state, services, runGate, persistResult })) return context;
  const scopeStartedAt = performance.now();
  context.files = state.zoneFiles ?? services.resolveRuntimeFiles({ baseSha, candidateSha });
  console.log(`TARGETED_RUNTIME_SCOPE_SELECTION_SECONDS: ${((performance.now() - scopeStartedAt) / 1000).toFixed(3)} files=${context.files.length} source=runner`);
  if (context.files.length === 0 && !fullSuite) {
    context.testExecution = { status: "NOT_RUN" };
    runGate();
    persistResult();
    return context;
  }
  try {
    const vitest = await services.runVitest({ fullSuite, files: context.files, candidateSha, coverageEnabled: state.coverageEnabled, argv });
    if (!captureVitestExecution(context, vitest, { root, persist: services.persistDiagnostic })) return context;
    recordInitialBehavioralProof({ context, vitest, state, services });
    const shouldPersistResult = await completeCoverageExecution({
      context, root, env, candidateSha, baseSha, method, measureOnly, measureFullSuite, fullSuite,
      argv, coveragePolicy: services.coveragePolicy, smallDiffDecision, vitest, runGate, persistResult,
      persistDiagnostic: services.persistDiagnostic, writeCoverageEvidence: services.writeCoverageEvidence,
      writeCoveragePublicationProof: services.writeCoveragePublicationProof,
      readCoverageInsights: services.readCoverageInsights, createTestManifest: services.createTestManifest,
      blobHash: services.blobHash, runVitest: services.runVitest, captureExecution: captureVitestExecution,
      computeConfigurationFingerprint: services.computeConfigurationFingerprint,
    });
    if (!shouldPersistResult) return context;
  } catch (error) {
    persistCoverageFailure({ context, error, state, services });
  }
  if (context.gateStatus !== "NOT_RUN" || context.proofStatus === "INVALID") {
    try { persistResult(); }
    catch (error) {
      console.error(`COVERAGE_DIAGNOSTICS_PERSIST_FAILED: ${error instanceof Error ? error.message : String(error)}`);
      throw error;
    }
  }
  return context;
}

async function main() {
  prepareHeavyArtifactBudget({ root: repositoryRoot });
  const context = await runTargetedWebCoverage();
  if (context.measurementStatus === "OBSERVED") return;
  if (context.testExecution.status === "INTERRUPTED") process.exitCode = 130;
  else if (context.testExecution.status === "TIMEOUT") process.exitCode = 124;
  else
  if (!["PASS", "EXEMPT_SMALL_DIFF"].includes(context.gateStatus)) process.exitCode = 1;
  else console.log(`TARGETED_WEB_COVERAGE: PASS candidate=${context.candidateSha} files=${context.files.length} method=${context.method}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`TARGETED_WEB_COVERAGE: FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
