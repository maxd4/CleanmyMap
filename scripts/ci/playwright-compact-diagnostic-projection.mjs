import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import path from "node:path";
import * as safePathTools from "./safe-paths.mjs";
import {
  passedSuiteScenarioNames,
  suiteTestOutcome,
  visitReportSuiteTests,
  visitSuiteTests,
} from "./playwright-compact-diagnostic-suite.mjs";
import {
  clean, safeSpecFile, errorRecords, compactGroups, readI3Evidence,
  observedErrorRecord, summaryStats,
} from "./playwright-compact-diagnostic-records.mjs";
const readFileNoFollowSync = safePathTools.readFileNoFollowSync ?? safePathTools.default?.readFileNoFollowSync;
const resolvePathWithinRoot = safePathTools.resolvePathWithinRoot ?? safePathTools.default?.resolvePathWithinRoot;
const DEFAULT_LIMIT_BYTES = 4096;
const PRIVATE_OUTPUT_DIRECTORY = "artifacts/ci/playwright-diagnostics";
const MAX_HISTORICAL_PROOF_BYTES = 8 * 1024 * 1024;

export function buildBehavioralProof(suite, execution) {
  const validIdentity = execution?.attestable
    && /^[a-f0-9]{40}$/i.test(execution.sha ?? "")
    && /^[a-f0-9]{40}$/i.test(execution.treeSha ?? "");
  const hasSuiteEvidence = suite && typeof suite.allTests === "function"
    || Array.isArray(execution?.report?.suites);
  if (!validIdentity || !hasSuiteEvidence) return null;
  const scenarios = collectSuiteScenarios(suite, execution.config, execution.failures ?? [], execution.report);
  const passedScenarios = suite && typeof suite.allTests === "function"
    ? passedSuiteScenarioNames(suite, clean) : [];
  if (!passedScenarios.length && scenarios) {
    passedScenarios.push(...scenarios.entries.filter((entry) => entry.status === "passed")
      .map((entry) => entry.scenario));
  }
  if (!passedScenarios.length && scenarios) passedScenarios.push(...scenarios.entries.filter((entry) => entry.status === "passed").map((entry) => entry.scenario));
  return {
    schemaVersion: 1,
    kind: "playwright-behavioral-proof",
    execution: { candidateSha: execution.sha, candidateTreeSha: execution.treeSha, id: execution.id ?? null, completedAt: execution.completedAt ?? new Date().toISOString(), attestable: true },
    passedScenarios: [...new Set(passedScenarios)].sort(),
    campaign: scenarios,
  };
}

function safeConditions(config) {
  const allowed = ["browserName", "locale", "timezoneId", "colorScheme", "isMobile", "hasTouch", "reducedMotion", "deviceScaleFactor", "viewport"];
  const projects = (config?.projects ?? []).map((project) => ({
    name: clean(project.name, 80),
    use: Object.fromEntries(allowed.filter((key) => project.use?.[key] !== undefined).map((key) => [key, project.use[key]])),
  })).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return {
    configurationAvailable: Boolean(config),
    projects,
    grep: clean(config?.grep?.source ?? config?.grep?.toString?.() ?? "", 160),
    grepInvert: clean(config?.grepInvert?.source ?? config?.grepInvert?.toString?.() ?? "", 160),
    retries: Number.isInteger(config?.retries) ? config.retries : null,
    fullyParallel: typeof config?.fullyParallel === "boolean" ? config.fullyParallel : null,
    workers: Number.isInteger(config?.workers) ? config.workers : null,
    ci: process.env.CI === "true",
    runnerOs: clean(process.env.RUNNER_OS ?? process.platform, 40),
  };
}

function scenarioStatus(test) {
  const outcome = suiteTestOutcome(test);
  const result = Array.isArray(test.results) ? test.results.at(-1) : null;
  if (outcome === "flaky") return "flaky";
  if (outcome === "skipped" || test.expectedStatus === "skipped") return "skipped";
  if (outcome === "unexpected") return "failed";
  if (outcome === "expected" && result?.status === "passed") return "passed";
  return "unknown";
}

function reportSuiteTests(report) {
  const tests = [];
  visitReportSuiteTests(report, ({ node, spec, test, suiteParents }) => {
    tests.push({ reportTest: test, parents: [...suiteParents, spec.title].filter(Boolean), file: spec.file ?? node.file });
  });
  return tests;
}

function scenarioEntry(source) {
  const { test, reportTest, parents, file: reportFile, failures } = source;
  const sourceTest = test ?? reportTest;
  const project = test ? test.parent?.project?.()?.name : reportTest?.projectName;
  const titlePath = test ? (typeof test.titlePath === "function" ? test.titlePath() : [test.title].filter(Boolean)) : parents;
  const scenario = clean([...titlePath, project].filter(Boolean).join(" › "));
  const file = safeSpecFile(test?.location?.file ?? reportFile);
  if (!scenario || !project || !file) return null;
  return {
    id: createHash("sha256").update(JSON.stringify([file, scenario, project])).digest("hex"),
    file,
    project: clean(project, 80),
    scenario,
    status: test ? scenarioStatus(test) : reportScenarioStatus(sourceTest),
    failureSignatures: failures.filter((failure) => failure.signature?.scenario === scenario)
      .map((failure) => failure.signatureId).sort(),
  };
}

export function collectSuiteScenarios(suite, config, failures = [], report = null) {
  const tests = [];
  if (suite && typeof suite.allTests === "function") {
    visitSuiteTests(suite, (test) => tests.push({ test, parents: [], failures }));
  } else {
    tests.push(...reportSuiteTests(report).map((source) => ({ ...source, failures })));
  }
  const entries = tests.map(scenarioEntry).filter(Boolean);
  const conditions = safeConditions(config);
  const projects = [...new Set(entries.map((entry) => entry.project))].sort();
  const selection = entries.map(({ id }) => id).sort();
  return {
    complete: Boolean(config)
      && entries.length > 0
      && entries.every((entry) => entry.status !== "unknown"
        && (entry.status !== "failed" || entry.failureSignatures.length > 0))
      && entries.length === new Set(selection).size,
    selectionHash: createHash("sha256").update(JSON.stringify(selection)).digest("hex"),
    projects,
    conditionsHash: createHash("sha256").update(JSON.stringify(conditions)).digest("hex"),
    conditions,
    entries: entries.sort((a, b) => a.id.localeCompare(b.id)),
  };
}

function reportScenarioStatus(test) {
  const result = Array.isArray(test?.results) ? test.results.at(-1) : null;
  if (test?.status === "flaky") return "flaky";
  if (test?.status === "skipped" || result?.status === "skipped") return "skipped";
  if (test?.status === "unexpected" || result?.status === "failed") return "failed";
  if (test?.status === "expected" && result?.status === "passed") return "passed";
  return "unknown";
}

export function attachCompleteFailureSignatures(diagnostic, investigationFailures) {
  return {
    ...diagnostic,
    failures: investigationFailures.map(({ signatureId, signature }) => ({ ...signature, signatureId })),
    totalSignatures: investigationFailures.length,
    omittedSignatures: 0,
    truncated: false,
  };
}

function fitsWithin(output, maxBytes) {
  const serialized = `${JSON.stringify(output)}\n`;
  return { serialized, bytes: Buffer.byteLength(serialized), fits: Buffer.byteLength(serialized) <= maxBytes };
}

function campaignMismatchReason(current, baseline, currentCampaign, baselineCampaign) {
  if (current?.execution?.scope !== baseline?.execution?.scope) return "SCOPE_MISMATCH";
  if (current?.outcome === "INCOMPLETE" || baseline?.outcome === "INCOMPLETE") return "INCOMPLETE_CAMPAIGN";
  if (current?.truncated || current?.omittedSignatures > 0 || baseline?.truncated || baseline?.omittedSignatures > 0) {
    return "TRUNCATED_FAILURE_EVIDENCE";
  }
  if (!currentCampaign?.complete || !baselineCampaign?.complete) return "MISSING_COMPLETE_SCENARIO_EVIDENCE";
  if (currentCampaign.selectionHash !== baselineCampaign.selectionHash) return "SCENARIO_SELECTION_MISMATCH";
  if (JSON.stringify(currentCampaign.projects) !== JSON.stringify(baselineCampaign.projects)) return "PROJECT_MISMATCH";
  return currentCampaign.conditionsHash !== baselineCampaign.conditionsHash ? "EXECUTION_CONDITIONS_MISMATCH" : null;
}

function incomparableDiagnostic(current, baselineCampaign, reason) {
  const currentCampaign = current?.campaignEvidence;
  const currentIds = new Set(currentCampaign?.entries?.map((entry) => entry.id) ?? []);
  const nonExecuted = reason === "NO_COMPATIBLE_BASELINE" ? [] : (baselineCampaign?.entries ?? [])
    .filter((entry) => !currentIds.has(entry.id)
      || currentCampaign?.entries?.find((item) => item.id === entry.id)?.status === "skipped")
    .map((entry) => entry.scenario);
  return {
    comparable: false,
    reason,
    nouveaux: [],
    persistants: [],
    resolus: [],
    intermittents: (currentCampaign?.entries ?? [])
      .filter((entry) => entry.status === "flaky").map((entry) => entry.scenario),
    nonExecutes: nonExecuted,
    nonComparables: (current?.failures ?? []).map((failure) => failure.signatureId),
  };
}

function compareCompatibleDiagnostics(current, baseline, currentCampaign, baselineCampaign) {
  const currentBySig = new Map((current?.failures ?? []).map((failure) => [failure.signatureId, failure]));
  const baselineBySig = new Map((baseline?.failures ?? []).map((failure) => [failure.signatureId, failure]));
  const currentByScenario = new Map(currentCampaign.entries.map((entry) => [entry.id, entry]));
  const baselineScenarioIdByName = new Map(baselineCampaign.entries.map((entry) => [entry.scenario, entry.id]));
  const nouveaux = [...currentBySig.keys()].filter((id) => !baselineBySig.has(id));
  const persistants = [...currentBySig.keys()].filter((id) => baselineBySig.has(id));
  const resolus = [...baselineBySig].filter(([id, failure]) => {
    if (currentBySig.has(id)) return false;
    const scenarioId = baselineScenarioIdByName.get(failure.scenario);
    return scenarioId && currentByScenario.get(scenarioId)?.status === "passed";
  }).map(([id]) => id);
  const intermittents = currentCampaign.entries.filter((entry) => entry.status === "flaky")
    .map((entry) => entry.scenario);
  const nonExecutes = baselineCampaign.entries.filter((entry) => {
    const now = currentByScenario.get(entry.id);
    return !now || now.status === "skipped";
  }).map((entry) => entry.scenario);
  const nonComparables = nonExecutes.length
    ? [...baselineBySig.keys()].filter((id) => !currentBySig.has(id)) : [];
  return { comparable: true, baselineExecutionId: baseline?.execution?.id ?? null,
    nouveaux, persistants, resolus, intermittents, nonExecutes, nonComparables };
}

export function compareCompactDiagnostics(current, baseline) {
  const currentCampaign = current?.campaignEvidence;
  const baselineCampaign = baseline?.campaignEvidence;
  if (!baseline || typeof baseline !== "object" || baseline.kind !== "playwright-compact-diagnostic") {
    return incomparableDiagnostic(current, baselineCampaign, "NO_COMPATIBLE_BASELINE");
  }
  const reason = campaignMismatchReason(current, baseline, currentCampaign, baselineCampaign);
  if (reason) return incomparableDiagnostic(current, baselineCampaign, reason);
  return compareCompatibleDiagnostics(current, baseline, currentCampaign, baselineCampaign);
}

function readHistoricalJson(repositoryRoot, filePath, label) {
  const safePath = resolvePathWithinRoot(repositoryRoot, path.relative(repositoryRoot, filePath), { label });
  return JSON.parse(readFileNoFollowSync(safePath, { maxBytes: MAX_HISTORICAL_PROOF_BYTES, label }).bytes.toString("utf8"));
}

function historicalTreeMatches(repositoryRoot, sha, expectedTreeSha) {
  const treeSha = execFileSync("git", ["rev-parse", `${sha}^{tree}`], {
    cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
  }).trim();
  return treeSha === expectedTreeSha;
}

function buildHistoricalCandidate(diagnostic, campaignEvidence, completedAt) {
  return {
    ...diagnostic,
    failures: campaignEvidence.entries.flatMap((entry) => (entry.failureSignatures ?? []).map((signatureId) => ({
      signatureId,
      scenario: entry.scenario,
    }))),
    campaignEvidence,
    truncated: false,
    omittedSignatures: 0,
    _completedAt: Date.parse(completedAt ?? "") || 0,
  };
}

function readExplicitHistoricalCandidate(repositoryRoot, root, explicitPath) {
  const requested = path.resolve(repositoryRoot, explicitPath);
  const relative = path.relative(root, requested);
  if (!relative || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) || !requested.endsWith(".json")) return null;
  const diagnostic = readHistoricalJson(repositoryRoot, requested, "historical Playwright diagnostic");
  const proof = readHistoricalJson(repositoryRoot, `${requested}.behavior.json`, "historical Playwright behavioral proof");
  const sameExecution = proof.execution?.id === diagnostic.execution?.id
    && proof.execution?.candidateSha === diagnostic.execution?.candidateSha
    && proof.execution?.candidateTreeSha === diagnostic.execution?.candidateTreeSha;
  if (proof.kind !== "playwright-behavioral-proof" || !proof.campaign?.complete
    || proof.execution?.attestable !== true || !sameExecution) return null;
  if (!historicalTreeMatches(repositoryRoot, proof.execution.candidateSha, proof.execution.candidateTreeSha)) return null;
  return buildHistoricalCandidate(diagnostic, proof.campaign, diagnostic.execution?.completedAt);
}

function readHistoricalFile(repositoryRoot, filename, sha, currentExecutionId) {
  try {
    const diagnostic = readHistoricalJson(repositoryRoot, filename, "historical Playwright diagnostic");
    if (diagnostic.execution?.id === currentExecutionId || diagnostic.kind !== "playwright-compact-diagnostic") return null;
    const proof = readHistoricalJson(repositoryRoot, `${filename}.behavior.json`, "historical Playwright behavioral proof");
    const campaign = proof?.campaign;
    const execution = diagnostic.execution;
    const matchesExecution = proof.execution?.id === execution.id
      && proof.execution?.candidateSha === execution.candidateSha
      && proof.execution?.candidateTreeSha === execution.candidateTreeSha;
    if (proof.kind !== "playwright-behavioral-proof" || proof.execution?.attestable !== true
      || proof.execution.candidateSha !== sha || !matchesExecution || !campaign?.complete) return null;
    if (!historicalTreeMatches(repositoryRoot, sha, proof.execution.candidateTreeSha)) return null;
    return buildHistoricalCandidate(diagnostic, campaign, execution.completedAt);
  } catch {
    return null;
  }
}

function scanHistoricalCandidates(repositoryRoot, root, currentExecutionId) {
  const candidates = [];
  for (const sha of readdirSync(root)) {
    if (!/^[a-f0-9]{40}$/i.test(sha)) continue;
    const directory = path.join(root, sha);
    for (const name of readdirSync(directory)) {
      if (!name.endsWith(".json") || name.endsWith(".behavior.json")) continue;
      const candidate = readHistoricalFile(repositoryRoot, path.join(directory, name), sha, currentExecutionId);
      if (candidate) candidates.push(candidate);
    }
  }
  return candidates;
}

export function loadHistoricalBaseline(repositoryRoot, currentCampaign, currentScope, currentExecutionId, explicitPath = null) {
  if (!currentCampaign?.complete && !explicitPath) return null;
  const root = path.join(repositoryRoot, PRIVATE_OUTPUT_DIRECTORY);
  let candidates;
  try {
    candidates = explicitPath
      ? [readExplicitHistoricalCandidate(repositoryRoot, root, explicitPath)].filter(Boolean)
      : scanHistoricalCandidates(repositoryRoot, root, currentExecutionId);
  } catch {
    return null;
  }
  if (explicitPath) return candidates[0] ?? null;
  return candidates.filter((candidate) => candidate.execution.scope === currentScope
    && candidate.campaignEvidence.selectionHash === currentCampaign.selectionHash
    && JSON.stringify(candidate.campaignEvidence.projects) === JSON.stringify(currentCampaign.projects)
    && candidate.campaignEvidence.conditionsHash === currentCampaign.conditionsHash)
    .sort((a, b) => b._completedAt - a._completedAt)[0] ?? null;
}

function completedScenarioCount(stats, report) {
  const expected = Number.isInteger(stats?.expected) && stats.expected >= 0;
  const unexpected = Number.isInteger(stats?.unexpected) && stats.unexpected >= 0;
  const skipped = Number.isInteger(stats?.skipped) && stats.skipped >= 0;
  const flaky = Number.isInteger(stats?.flaky) && stats.flaky >= 0
    || stats?.flaky === null && report?.success === true;
  return (stats?.expected ?? 0) + (stats?.flaky ?? 0) > 0 && expected && unexpected && skipped && flaky;
}

function diagnosticOutcome(report, records, stats) {
  const failed = records.length > 0 || stats?.unexpected > 0 || report?.stats?.ok === false
    || report?.numFailedTests > 0 || report?.success === false
    || ["failed", "timedout", "interrupted"].includes(report?.status);
  if (failed) return "FAIL";
  return completedScenarioCount(stats, report)
    && (report?.status === undefined || report.status === "passed") ? "PASS" : "INCOMPLETE";
}

function compactFirstSignal(firstSignal, records) {
  if (!firstSignal) return null;
  const firstRecord = records.find((record) => record.category === firstSignal.category
    && record.phase === firstSignal.phase && record.file === firstSignal.file);
  return { ...firstSignal, detail: clean(firstRecord?.detail, 180) };
}

function createCompactDiagnosticOutput(context) {
  const { groups, normalizedGroups, firstSignal, stats, campaign, i3, outcome,
    candidateIdentity, executionId, diagnosticPath, baselineDiagnostic, investigationFailures, records } = context;
  const comparable = {
    outcome,
    execution: { scope: candidateIdentity?.scope ?? "UNVERIFIED" },
    stats,
    failures: investigationFailures.map(({ signatureId, signature }) => ({ ...signature, signatureId })),
    campaignEvidence: campaign,
  };
  return {
    schemaVersion: 1,
    kind: "playwright-compact-diagnostic",
    outcome,
    execution: {
      id: executionId ?? null,
      candidateSha: candidateIdentity?.attestable ? candidateIdentity.sha : null,
      candidateTreeSha: candidateIdentity?.attestable ? candidateIdentity.treeSha : null,
      scope: candidateIdentity?.scope ?? "UNVERIFIED",
      attestable: candidateIdentity?.attestable === true,
      attestationMethod: candidateIdentity?.attestationMethod ?? null,
      completedAt: new Date().toISOString(),
    },
    stats,
    failures: groups,
    normalizedGroups,
    totalSignatures: groups.length,
    omittedSignatures: 0,
    firstSignal: compactFirstSignal(firstSignal, records),
    comparison: baselineDiagnostic ? compareCompactDiagnostics(comparable, baselineDiagnostic) : null,
    evidenceRefs: {
      diagnostic: diagnosticPath ? clean(diagnosticPath, 160) : null,
      behaviorProof: diagnosticPath && candidateIdentity?.attestable ? clean(`${diagnosticPath}.behavior.json`, 175) : null,
      i3EvidenceCount: i3.length,
    },
    i3,
    i3TotalScenarios: i3.length,
    i3OmittedScenarios: 0,
    truncated: false,
  };
}

function shrinkPrimaryEvidence(output, maxBytes, current) {
  while (output.normalizedGroups.length && !current.fits) {
    output.normalizedGroups.pop();
    current = fitsWithin(output, maxBytes);
  }
  while (output.failures.length && !current.fits) {
    output.failures.pop();
    output.omittedSignatures = output.totalSignatures - output.failures.length;
    current = fitsWithin(output, maxBytes);
  }
  if (!current.fits && output.comparison) {
    output.comparison = { comparable: output.comparison.comparable, reason: output.comparison.reason ?? null };
    current = fitsWithin(output, maxBytes);
  }
  return current;
}

function compactI3Entry(entry) {
  return {
    scenario: clean(entry.scenario, 48),
    stage: clean(entry.stage, 24),
    viewport: entry.viewport,
    overflowCount: entry.overflowCount,
    overflow: entry.overflow.slice(0, 2),
    contrast: {
      measured: entry.contrast.measured,
      numericTextCandidates: entry.contrast.numericTextCandidates,
      numericTextMeasured: entry.contrast.numericTextMeasured,
      failures: entry.contrast.failures.slice(0, 2),
      failureCount: entry.contrast.failureCount,
    },
  };
}

function shrinkI3Evidence(output, maxBytes, current) {
  if (current.fits || output.i3.length === 0) return current;
  output.i3 = output.i3.map(compactI3Entry);
  current = fitsWithin(output, maxBytes);
  while (!current.fits && output.i3.length) {
    output.i3.pop();
    output.i3OmittedScenarios = output.i3TotalScenarios - output.i3.length;
    current = fitsWithin(output, maxBytes);
  }
  return current;
}

function compactSignal(signal, phaseLimit, fileLimit, codeLimit, detailLimit) {
  return {
    category: signal.category,
    phase: clean(signal.phase, phaseLimit),
    file: clean(signal.file, fileLimit),
    line: signal.line,
    code: clean(signal.code, codeLimit),
    detail: clean(signal.detail, detailLimit),
  };
}

function shrinkSignal(output, maxBytes, current) {
  if (!current.fits && output.firstSignal) {
    output.firstSignal = compactSignal(output.firstSignal, 24, 48, 32, 64);
    current = fitsWithin(output, maxBytes);
  }
  if (!current.fits) {
    output.firstSignal = output.firstSignal ? compactSignal(output.firstSignal, 16, 24, 20, 32) : null;
    current = fitsWithin(output, maxBytes);
  }
  return current;
}

function fitCompactDiagnostic(output, maxBytes) {
  let current = fitsWithin(output, maxBytes);
  if (current.fits) return current;
  output.truncated = true;
  current = shrinkPrimaryEvidence(output, maxBytes, current);
  current = shrinkI3Evidence(output, maxBytes, current);
  return shrinkSignal(output, maxBytes, current);
}

export function buildCompactPlaywrightDiagnostic(report, {
  maxBytes = DEFAULT_LIMIT_BYTES,
  i3EvidenceDirectory,
  observedErrors = [],
  suite,
  campaignConfig,
  campaignEvidence = null,
  candidateIdentity,
  executionId,
  baselineDiagnostic = null,
  diagnosticPath = null,
} = {}) {
  const records = [...errorRecords({ ...report, suite }), ...observedErrors.map(observedErrorRecord)];
  const groups = compactGroups(records);
  const investigationFailures = groups.groups.map(({ signatureId, ...signature }) => ({ signatureId, signature }));
  const campaign = campaignEvidence ?? collectSuiteScenarios(suite, campaignConfig, investigationFailures, report);
  if (campaign && candidateIdentity?.scope) campaign.scope = candidateIdentity.scope;
  const stats = summaryStats(report, suite);
  const i3 = i3EvidenceDirectory && candidateIdentity?.attestable === true
    ? readI3Evidence(i3EvidenceDirectory, groups.groups, { candidateSha: candidateIdentity.sha, executionId }) : [];
  const output = createCompactDiagnosticOutput({ report, groups: groups.groups, normalizedGroups: groups.normalizedGroups,
    firstSignal: groups.firstSignal, stats, campaign, i3,
    outcome: diagnosticOutcome(report, records, stats), candidateIdentity, executionId, diagnosticPath,
    baselineDiagnostic, investigationFailures, records });
  const fitted = fitCompactDiagnostic(output, maxBytes);
  if (!fitted.fits) throw new Error(`Compact Playwright diagnostic cannot fit within ${maxBytes} bytes without dropping its required outcome and counters.`);
  return { diagnostic: output, serialized: fitted.serialized, bytes: fitted.bytes, investigationFailures, sourceFiles: groups.sourceFiles };
}
