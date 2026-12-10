import { randomUUID, createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createInvestigationSignatureId,
  recordInvestigationAttempts,
  resolveInvestigationCandidateIdentity,
} from "./validation-investigation-state.mjs";
import { redactDiagnosticSecrets } from "./diagnostic-redaction.mjs";
import { pruneArtifactRetention } from "../dev/artifact-retention.mjs";
import { verifyDynamicCandidateMaterialization } from "./validation-evidence.mjs";
import { generateRegistry } from "./browser-anomaly-registry.mjs";

const DEFAULT_LIMIT_BYTES = 4096;
const PRIVATE_OUTPUT_DIRECTORY = "artifacts/ci/playwright-diagnostics";
const UUID = /\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi;

function clean(value, max = 500) {
  if (value === undefined || value === null) return null;
  return redactDiagnosticSecrets(value)
    .replace(UUID, "[REDACTED_ID]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
    .replace(/https?:\/\/[^\s)]+/g, (url) => {
      try { const parsed = new URL(url); parsed.username = ""; parsed.password = ""; parsed.search = ""; parsed.hash = ""; return parsed.toString(); } catch { return "[REDACTED_URL]"; }
    })
    .replace(/(?:[A-Z]:)?[\\/](?:[^\\/\s:]+[\\/])+([^\\/\s:]+\.(?:spec|test)\.[cm]?[jt]sx?)/gi, "$1")
    .slice(0, max);
}

function numeric(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function classify(text) {
  if (/timeout|timed out|ECONN|ENOTFOUND|socket hang up|browser.*(?:closed|crashed)|webServer|process.*exit|no tests found|test discovery|cannot find module|module_not_found|committed application and pilot-harness|candidate identity cannot be inferred/i.test(text)) return "infrastructure";
  if (/unauthorized|forbidden|401|403|sign.?in|auth(?:entication|orization)?|clerk|session/i.test(text)) return "authentication";
  if (/expected:|received:|toBe|toEqual|toHave|assertion|expect\(/i.test(text)) return "assertion";
  if (/business|not found|invalid state|conflict|denied|not allowed/i.test(text)) return "business";
  return "unknown";
}

function errorRecords(report) {
  const records = [];
  if (report?.suite && typeof report.suite.allTests === "function") {
    for (const test of report.suite.allTests()) {
      const outcome = typeof test.outcome === "function" ? test.outcome() : test.status;
      if (outcome !== "unexpected") continue;
      const finalResult = Array.isArray(test.results) ? test.results.at(-1) : null;
      if (!finalResult) continue;
      const errors = Array.isArray(finalResult.errors) && finalResult.errors.length
        ? finalResult.errors : finalResult.error ? [finalResult.error] : [];
      const projectName = test.parent?.project?.()?.name;
      const titlePath = typeof test.titlePath === "function" ? test.titlePath() : [test.title].filter(Boolean);
      for (const error of errors) {
        const message = String(error.message ?? error.value ?? error.name ?? "Playwright test failed");
        const locationMatch = String(error.stack ?? "").match(/(?:^|\n)\s*at .*?\((?:.*?[\\/])?([^\\/:\s]+\.[cm]?[jt]sx?):(\d+):(\d+)\)/);
        records.push({
          phase: "test",
          scenario: clean([...titlePath, projectName].filter(Boolean).join(" › ")),
          file: clean(test.location?.file ?? locationMatch?.[1] ?? "unknown"),
          line: Number.isInteger(test.location?.line) ? test.location.line : locationMatch ? Number(locationMatch[2]) : null,
          assertion: clean(message.split("\n")[0]),
          expected: clean(error.expected ?? message.match(/Expected:\s*(.+)/)?.[1]),
          actual: clean(error.actual ?? message.match(/Received:\s*(.+)/)?.[1]),
          code: clean(error.code ?? error.name ?? "TEST_FAILURE"),
          category: classify(`${message} ${error.stack ?? ""}`),
          detail: clean(message.split("\n")[0], 240),
          _sourceFile: test.location?.file,
          _text: `${message} ${error.stack ?? ""}`,
        });
      }
    }
    return records;
  }
  for (const suite of Array.isArray(report?.suites) ? report.suites : []) {
    const visit = (node, parents = []) => {
      const suites = Array.isArray(node?.suites) ? node.suites : [];
      for (const spec of Array.isArray(node?.specs) ? node.specs : []) {
        for (const test of Array.isArray(spec.tests) ? spec.tests : []) {
          const outcome = typeof test.outcome === "function" ? test.outcome() : test.status;
          const results = Array.isArray(test.results) ? test.results : [];
          const finalResult = results.at(-1);
          if (["expected", "flaky", "skipped"].includes(outcome) || (finalResult?.status === "passed" && outcome !== "unexpected")) continue;
          for (const result of finalResult ? [finalResult] : []) {
            const errors = Array.isArray(result.errors) && result.errors.length
              ? result.errors : result.error ? [result.error] : [];
            for (const error of errors) {
              const expectedMatch = String(error.message ?? "").match(/Expected:\s*(.+)/);
              const actualMatch = String(error.message ?? "").match(/Received:\s*(.+)/);
              const locationMatch = String(error.stack ?? "").match(/(?:^|\n)\s*at .*?\((?:.*?[\\/])?([^\\/:\s]+\.[cm]?[jt]sx?):(\d+):(\d+)\)/);
              records.push({
              phase: clean(result.phase ?? result.status ?? "test"),
              scenario: clean([...parents, spec.title, test.projectName].filter(Boolean).join(" › ")),
              file: clean(locationMatch?.[1] ?? spec.file ?? node.file ?? "unknown"),
              line: Number.isInteger(spec.line) ? spec.line : locationMatch ? Number(locationMatch[2]) : null,
              assertion: clean(error.message?.split("\n")[0] ?? error.name ?? "failure"),
              expected: clean(error.expected ?? expectedMatch?.[1]),
              actual: clean(error.actual ?? actualMatch?.[1]),
              code: clean(error.code ?? error.name),
              category: classify(`${error.message ?? ""} ${error.stack ?? ""}`),
              detail: clean(error.message?.split("\n")[0] ?? error.stack?.split("\n")[0], 240),
              _sourceFile: spec.file ?? node.file,
              _text: `${error.message ?? ""} ${error.stack ?? ""}`,
              });
            }
          }
        }
      }
      for (const child of suites) visit(child, [...parents, node.title].filter(Boolean));
    };
    visit(suite);
  }
  for (const fileResult of Array.isArray(report?.testResults) ? report.testResults : []) {
    for (const assertion of Array.isArray(fileResult?.assertionResults) ? fileResult.assertionResults : []) {
      if (assertion.status !== "failed") continue;
      const messages = Array.isArray(assertion.failureMessages) && assertion.failureMessages.length
        ? assertion.failureMessages : [assertion.title ?? assertion.fullName ?? "failed assertion"];
      for (const message of messages) {
        const text = String(message ?? "");
        const location = assertion.location ?? {};
        const expected = text.match(/Expected:\s*(.+)/)?.[1] ?? null;
        const actual = text.match(/Received:\s*(.+)/)?.[1] ?? null;
        records.push({
          phase: "test",
          scenario: clean(assertion.fullName ?? assertion.title ?? "unknown"),
          file: clean(fileResult.name ?? "unknown"),
          line: Number.isInteger(location.line) ? location.line : null,
          assertion: clean(text.split("\n")[0] || assertion.title || "failed assertion"),
          expected: clean(expected),
          actual: clean(actual),
          code: "ASSERTION_FAILURE",
          category: classify(text),
          detail: clean(text.split("\n")[0], 240),
          _sourceFile: fileResult.name,
          _text: text,
        });
      }
    }
  }
  return records;
}

function compactGroups(records) {
  const groups = new Map();
  for (const record of records) {
    const key = JSON.stringify([record.phase, record.scenario, record.file, record.line, record.assertion, record.expected, record.actual, record.code, record.category]);
    const group = groups.get(key);
    if (group) group.occurrences += 1;
    else groups.set(key, { ...record, occurrences: 1 });
  }
  const all = [...groups.values()];
  const first = all.find(({ category }) => category !== "assertion") ?? all[0] ?? null;
  return {
    groups: all.map(({ _text, _sourceFile, ...record }) => ({ ...record, signatureId: createInvestigationSignatureId({
      phase: record.phase,
      scenario: record.scenario,
      file: record.file,
      line: record.line,
      assertion: record.assertion,
      expected: record.expected,
      actual: record.actual,
      code: record.code,
      category: record.category,
    }) })),
    sourceFiles: [...new Set(all.map(({ _sourceFile }) => _sourceFile).filter(Boolean))],
    firstSignal: first ? { category: first.category, phase: first.phase, scenario: first.scenario, file: first.file, line: first.line, code: first.code } : null,
  };
}

function readI3Evidence(directory, failures = [], { candidateSha, executionId } = {}) {
  if (failures.length === 0 || !/^[0-9a-f]{40}$/i.test(String(candidateSha ?? "")) || !executionId) return [];
  try {
    const prefix = `${candidateSha}-${executionId}-`;
    return readdirSync(directory).filter((name) => name.startsWith(prefix) && name.endsWith(".json")).flatMap((name) => {
      try {
        const item = JSON.parse(readFileSync(path.join(directory, name), "utf8"));
        if (item.candidateSha !== candidateSha || item.executionId !== executionId) return [];
        const scenario = clean(item.scenario?.id ?? name);
        if (!failures.some((failure) => failure.scenario?.includes(scenario))) return [];
        const viewport = item.viewport ?? {};
        const contrast = item.contrast ?? {};
        const overflow = Array.isArray(viewport.offenders) ? viewport.offenders : [];
        return [{
          scenario,
          stage: clean(item.stage),
          viewport: { viewport: numeric(viewport.viewport), content: numeric(viewport.content), main: numeric(viewport.main) },
          overflow: overflow.slice(0, 8).map(({ tag, right, width }) => ({ tag: clean(tag, 40), right: numeric(right), width: numeric(width) })),
          overflowCount: overflow.length,
          contrast: {
            inspectedTextNodes: numeric(contrast.inspectedTextNodes),
            measured: numeric(contrast.measured),
            numericTextCandidates: numeric(contrast.numericTextCandidates),
            numericTextMeasured: numeric(contrast.numericTextMeasured),
            numericTextUnmeasurable: numeric(contrast.numericTextUnmeasurable),
            numericTextFilteredAsPictogram: numeric(contrast.numericTextFilteredAsPictogram),
            failures: Array.isArray(contrast.failures) ? contrast.failures.slice(0, 8).map(({ ratio, target, tag, foreground, background }) => ({ ratio: numeric(ratio), target: clean(target, 60), tag: clean(tag, 40), foreground: clean(foreground, 30), background: clean(background, 30) })) : [],
            failureCount: Array.isArray(contrast.failures) ? contrast.failures.length : null,
            unmeasurable: Array.isArray(contrast.unmeasurable) ? contrast.unmeasurable.slice(0, 8).map(({ reason, count }) => ({ reason: clean(reason, 60), count: numeric(count) })) : [],
          },
        }];
      } catch { return []; }
    });
  } catch { return []; }
}

function observedErrorRecord(entry) {
  const error = entry.error ?? entry;
  const message = error.message ?? String(error);
  const location = String(error.stack ?? "").match(/(?:^|\n)\s*at .*?\((?:.*?[\\/])?([^\\/:\s]+\.[cm]?[jt]sx?):(\d+):(\d+)\)/);
  return {
    phase: clean(entry.phase ?? "test"),
    scenario: clean(entry.scenario ?? "Playwright runner"),
    file: clean(entry.file ?? location?.[1] ?? "unknown"),
    line: Number.isInteger(entry.line) ? entry.line : location ? Number(location[2]) : null,
    assertion: clean(message.split("\n")[0]),
    expected: clean(error.expected ?? message.match(/Expected:\s*(.+)/)?.[1]),
    actual: clean(error.actual ?? message.match(/Received:\s*(.+)/)?.[1]),
    code: clean(error.code ?? error.name ?? "RUNNER_ERROR"),
    category: classify(message + " " + (error.stack ?? "")),
    detail: clean(message.split("\n")[0], 240),
    _sourceFile: entry.file,
    _text: message,
  };
}

function summaryStats(report, suite) {
  if (suite && typeof suite.allTests === "function") {
    const counts = { expected: 0, unexpected: 0, skipped: 0, flaky: 0 };
    for (const test of suite.allTests()) {
      const outcome = typeof test.outcome === "function" ? test.outcome() : test.status;
      if (outcome === "flaky") counts.flaky += 1;
      else if (outcome === "skipped" || test.expectedStatus === "skipped") counts.skipped += 1;
      else if (outcome === "unexpected") counts.unexpected += 1;
      else if (outcome === "expected") counts.expected += 1;
    }
    return counts;
  }
  if (report?.stats && typeof report.stats === "object") return {
    expected: report.stats.expected ?? null,
    unexpected: report.stats.unexpected ?? null,
    skipped: report.stats.skipped ?? null,
    flaky: report.stats.flaky ?? null,
  };
  if (Array.isArray(report?.testResults) && Number.isInteger(report?.numTotalTests)) return {
    expected: report.numPassedTests ?? null,
    unexpected: report.numFailedTests ?? null,
    skipped: Number.isInteger(report.numPendingTests) ? report.numPendingTests + (report.numTodoTests ?? 0) : null,
    flaky: report.numFlakyTests ?? null,
  };
  return null;
}

export function buildBehavioralProof(suite, execution) {
  if (!execution?.attestable || !/^[a-f0-9]{40}$/i.test(execution.sha ?? "") || !/^[a-f0-9]{40}$/i.test(execution.treeSha ?? "")
    || !suite || typeof suite.allTests !== "function") return null;
  const passedScenarios = [];
  for (const test of suite.allTests()) {
    const outcome = typeof test.outcome === "function" ? test.outcome() : test.status;
    const finalResult = Array.isArray(test.results) ? test.results.at(-1) : null;
    if (outcome !== "expected" || test.expectedStatus !== "passed" || finalResult?.status !== "passed") continue;
    const projectName = test.parent?.project?.()?.name;
    const titlePath = typeof test.titlePath === "function" ? test.titlePath() : [test.title].filter(Boolean);
    const scenario = clean([...titlePath, projectName].filter(Boolean).join(" › "));
    if (scenario) passedScenarios.push(scenario);
  }
  return {
    schemaVersion: 1,
    kind: "playwright-behavioral-proof",
    execution: { candidateSha: execution.sha, candidateTreeSha: execution.treeSha, id: execution.id ?? null, completedAt: execution.completedAt ?? new Date().toISOString(), attestable: true },
    passedScenarios: [...new Set(passedScenarios)].sort(),
  };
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

export function buildCompactPlaywrightDiagnostic(report, { maxBytes = DEFAULT_LIMIT_BYTES, i3EvidenceDirectory, observedErrors = [], suite, candidateIdentity, executionId } = {}) {
  const finalStatus = report?.status;
  const records = [...errorRecords({ ...report, suite }), ...observedErrors.map(observedErrorRecord)];
  const { groups, sourceFiles, firstSignal } = compactGroups(records);
  const investigationFailures = groups.map(({ signatureId, ...signature }) => ({ signatureId, signature }));
  const stats = summaryStats(report, suite);
  const i3 = i3EvidenceDirectory && candidateIdentity?.attestable === true
    ? readI3Evidence(i3EvidenceDirectory, groups, { candidateSha: candidateIdentity.sha, executionId })
    : [];
  const failed = records.length > 0 || stats?.unexpected > 0 || report?.stats?.ok === false
    || report?.numFailedTests > 0 || report?.success === false
    || ["failed", "timedout", "interrupted"].includes(finalStatus);
  const knownCount = (value) => Number.isInteger(value) && value >= 0;
  const hasCompletedScenarios = (stats?.expected ?? 0) + (stats?.flaky ?? 0) > 0
    && knownCount(stats?.expected) && knownCount(stats?.unexpected)
    && knownCount(stats?.skipped) && (knownCount(stats?.flaky) || stats?.flaky === null && report?.success === true);
  // A reporter status or the existence of counters alone cannot prove execution.
  const outcome = failed ? "FAIL"
    : hasCompletedScenarios && (finalStatus === undefined || finalStatus === "passed") ? "PASS" : "INCOMPLETE";
  const output = {
    schemaVersion: 1,
    kind: "playwright-compact-diagnostic",
    outcome,
    execution: {
      id: executionId ?? null,
      candidateSha: candidateIdentity?.attestable ? candidateIdentity.sha : null,
      candidateTreeSha: candidateIdentity?.attestable ? candidateIdentity.treeSha : null,
      scope: candidateIdentity?.scope ?? "UNVERIFIED",
      attestable: candidateIdentity?.attestable === true,
      completedAt: new Date().toISOString(),
    },
    stats,
    failures: groups,
    totalSignatures: groups.length,
    omittedSignatures: 0,
    firstSignal: firstSignal ? { ...firstSignal, detail: clean(records.find((record) => record.category === firstSignal.category && record.phase === firstSignal.phase && record.file === firstSignal.file)?.detail, 180) } : null,
    i3,
    i3TotalScenarios: i3.length,
    i3OmittedScenarios: 0,
    truncated: false,
  };
  let current = fitsWithin(output, maxBytes);
  if (!current.fits) {
    output.truncated = true;
    while (output.failures.length && !current.fits) {
      output.failures.pop();
      output.omittedSignatures = output.totalSignatures - output.failures.length;
      current = fitsWithin(output, maxBytes);
    }
    if (!current.fits && output.i3.length) {
      output.i3 = output.i3.map((entry) => ({
        scenario: clean(entry.scenario, 48), stage: clean(entry.stage, 24),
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
      }));
      current = fitsWithin(output, maxBytes);
      while (!current.fits && output.i3.length) {
        output.i3.pop();
        output.i3OmittedScenarios = output.i3TotalScenarios - output.i3.length;
        current = fitsWithin(output, maxBytes);
      }
    }
    if (!current.fits && output.firstSignal) {
      output.firstSignal = {
        category: output.firstSignal.category,
        phase: clean(output.firstSignal.phase, 24),
        file: clean(output.firstSignal.file, 48),
        line: output.firstSignal.line,
        code: clean(output.firstSignal.code, 32),
        detail: clean(output.firstSignal.detail, 64),
      };
      current = fitsWithin(output, maxBytes);
    }
    if (!current.fits) {
      output.firstSignal = output.firstSignal ? {
        category: output.firstSignal.category,
        phase: clean(output.firstSignal.phase, 16),
        file: clean(output.firstSignal.file, 24),
        line: output.firstSignal.line,
        code: clean(output.firstSignal.code, 20),
        detail: clean(output.firstSignal.detail, 32),
      } : null;
      current = fitsWithin(output, maxBytes);
    }
  }
  if (!current.fits) throw new Error(`Compact Playwright diagnostic cannot fit within ${maxBytes} bytes without dropping its required outcome and counters.`);
  return { diagnostic: output, serialized: current.serialized, bytes: current.bytes, investigationFailures, sourceFiles };
}

export class CompactPlaywrightDiagnosticsReporter {
  constructor(options = {}) {
    this.repositoryRoot = path.resolve(options.repositoryRoot ?? process.env.CMM_CANONICAL_REPO_ROOT ?? process.cwd());
    this.candidateIdentity = resolveInvestigationCandidateIdentity({ repositoryRoot: this.repositoryRoot });
    this.candidateSourceRoot = this.candidateIdentity.sourceRoot ?? this.repositoryRoot;
    const executionBase = options.executionId ?? process.env.CMM_PLAYWRIGHT_EXECUTION_ID ?? (process.env.GITHUB_RUN_ID
      ? `gh-${process.env.GITHUB_RUN_ID}-a${process.env.GITHUB_RUN_ATTEMPT ?? "1"}`
      : `local-${process.pid}`);
    this.executionId = options.executionId ?? `${executionBase}-${randomUUID()}`;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(this.executionId)) this.executionId = `run-${createHash("sha256").update(this.executionId).digest("hex").slice(0, 24)}`;
    const candidateDirectory = /^[0-9a-f]{40}$/i.test(this.candidateIdentity.sha) ? this.candidateIdentity.sha : "unverified";
    this.outputFile = options.outputFile ?? process.env.CMM_PLAYWRIGHT_DIAGNOSTIC_PATH ?? path.join(PRIVATE_OUTPUT_DIRECTORY, candidateDirectory, `${this.executionId}.json`);
    this.writeInvestigationState = options.investigationStateFile !== false && (options.investigationStateFile !== undefined || !options.outputFile && !process.env.CMM_PLAYWRIGHT_DIAGNOSTIC_PATH);
    this.investigationStateFile = typeof options.investigationStateFile === "string" ? options.investigationStateFile : undefined;
    this.recordInvestigationStateInCi = options.recordInvestigationState === true;
    this.maxBytes = Number(options.maxBytes ?? process.env.CMM_PLAYWRIGHT_DIAGNOSTIC_MAX_BYTES) || DEFAULT_LIMIT_BYTES;
    this.i3EvidenceDirectory = options.i3EvidenceDirectory ?? process.env.CMM_I3_EVIDENCE_DIR;
    this.observedErrors = [];
    this.suite = null;
  }

  onBegin(_config, suite) { this.suite = suite; }

  onError(error) {
    this.observedErrors.push({ error, phase: "runner", scenario: "Playwright runner" });
  }

  onEnd(result) {
    let candidateIdentity = this.candidateIdentity;
    if (candidateIdentity.attestable) {
      const currentProof = verifyDynamicCandidateMaterialization({
        repositoryRoot: this.repositoryRoot,
        candidateRoot: this.candidateSourceRoot,
        candidateSha: candidateIdentity.sha,
      });
      if (!currentProof.verified || currentProof.candidateTreeSha !== candidateIdentity.treeSha) {
        candidateIdentity = { sha: "UNVERIFIED", treeSha: "UNVERIFIED", scope: "WORKTREE_LIVE", attestable: false, attestationReason: currentProof.reason ?? "CANDIDATE_TREE_CHANGED" };
      }
    }
    const { diagnostic, serialized, bytes, investigationFailures, sourceFiles } = buildCompactPlaywrightDiagnostic(result, {
      maxBytes: this.maxBytes,
      i3EvidenceDirectory: this.i3EvidenceDirectory,
      observedErrors: this.observedErrors,
      suite: this.suite,
      candidateIdentity,
      executionId: this.executionId,
    });
    const output = path.resolve(this.repositoryRoot, this.outputFile);
    mkdirSync(path.dirname(output), { recursive: true });
    writeFileSync(output, serialized, "utf8");
    const relativeOutput = path.relative(this.repositoryRoot, output).replaceAll("\\", "/");
    const behavioralProof = buildBehavioralProof(this.suite, {
      sha: candidateIdentity.sha,
      treeSha: candidateIdentity.treeSha,
      id: this.executionId,
      completedAt: diagnostic.execution.completedAt,
      attestable: candidateIdentity.attestable,
    });
    if (behavioralProof && !relativeOutput.startsWith("../") && !path.isAbsolute(relativeOutput)) {
      writeFileSync(`${output}.behavior.json`, `${JSON.stringify(behavioralProof, null, 2)}\n`, "utf8");
    }
    try {
      const fullDiagnostic = attachCompleteFailureSignatures(diagnostic, investigationFailures);
      generateRegistry({
        repositoryRoot: this.repositoryRoot,
        incomingDiagnostics: [{ diagnostic: fullDiagnostic, reference: relativeOutput }],
      });
    } catch (error) {
      console.error(`[browser-anomaly-registry] deferred: ${error instanceof Error ? error.message : "generation failed"}`);
    }
    const failureCount = diagnostic.stats?.unexpected ?? diagnostic.failures.reduce((sum, failure) => sum + failure.occurrences, 0);
    console.log(`[playwright-diagnostic] ${failureCount} final failures; ${bytes} bytes; execution=${this.executionId}; detail=${path.relative(this.repositoryRoot, output)}`);
    const localStateAllowed = this.recordInvestigationStateInCi || (process.env.GITHUB_ACTIONS !== "true" && process.env.CI !== "true");
    if (this.writeInvestigationState && localStateAllowed && (diagnostic.outcome === "FAIL" || diagnostic.outcome === "INCOMPLETE")) {
      try {
        const observedFiles = [...sourceFiles, ...this.observedErrors.map(({ file }) => file)].map((file) => {
          if (!file) return null;
          const relative = path.isAbsolute(file) ? path.relative(this.candidateSourceRoot, file) : file;
          return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) ? null : relative;
        }).filter(Boolean);
        const configuredFiles = String(process.env.CMM_VALIDATION_RELEVANT_FILES ?? "").split(path.delimiter).filter(Boolean);
        recordInvestigationAttempts({
          repositoryRoot: this.repositoryRoot,
          stateFile: this.investigationStateFile,
          candidateIdentity,
          sourceRoot: this.candidateSourceRoot,
          failures: investigationFailures,
          relevantFiles: [...observedFiles, ...configuredFiles],
          result: diagnostic.outcome,
          nextAction: `Diagnose ${diagnostic.firstSignal?.category ?? "unknown"} cause before rerunning the minimal affected scenario.`,
        });
      } catch (error) {
        console.error(`[playwright-diagnostic] local investigation state unavailable: ${error instanceof Error ? error.message : "unknown error"}`);
      }
    }
    try { pruneArtifactRetention({ root: this.repositoryRoot, apply: true, scope: "compact-diagnostics", logger: () => {} }); }
    catch (error) { console.error(`[artifact-retention] deferred: ${error.message}`); }
  }
}

export default CompactPlaywrightDiagnosticsReporter;

function main() {
  const reportPath = process.argv[2] ?? "artifacts/playwright/results.json";
  const outputFile = process.argv[3];
  const maxBytes = Number(process.argv[4]) || DEFAULT_LIMIT_BYTES;
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  new CompactPlaywrightDiagnosticsReporter({ outputFile, maxBytes, i3EvidenceDirectory: process.env.CMM_I3_EVIDENCE_DIR }).onEnd(report);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
