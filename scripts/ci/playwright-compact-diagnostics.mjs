import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createInvestigationSignatureId,
  recordInvestigationAttempts,
  resolveInvestigationCandidateIdentity,
} from "./validation-investigation-state.mjs";

const DEFAULT_LIMIT_BYTES = 4096;
const PRIVATE_OUTPUT = "artifacts/ci/playwright-diagnostic.json";
const SECRET = /(\b(?:authorization|cookie|set-cookie|bearer|access_token|refresh_token|session(?:_?id|_?token)?|clerk(?:_?session)?|supabase(?:_?service)?_?role)\b)\s*[:=]?\s*[^\s,;]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;
const UUID = /\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi;

function clean(value, max = 500) {
  if (value === undefined || value === null) return null;
  return String(value)
    .replace(SECRET, "$1=[REDACTED]")
    .replace(JWT, "[REDACTED_JWT]")
    .replace(UUID, "[REDACTED_ID]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
    .replace(/https?:\/\/[^\s)]+/g, (url) => {
      try { const parsed = new URL(url); parsed.username = ""; parsed.password = ""; parsed.search = ""; parsed.hash = ""; return parsed.toString(); } catch { return "[REDACTED_URL]"; }
    })
    .replace(/(?:[A-Z]:)?[\\/](?:[^\\/\s:]+[\\/])+([^\\/\s:]+\.(?:spec|test)\.[cm]?[jt]sx?)/gi, "$1")
    .slice(0, max);
}

function classify(text) {
  if (/timeout|timed out|ECONN|ENOTFOUND|socket hang up|browser.*(?:closed|crashed)|webServer|process.*exit|no tests found|test discovery|cannot find module|module_not_found|committed application and pilot-harness|candidate identity cannot be inferred/i.test(text)) return "infrastructure";
  if (/unauthorized|forbidden|401|403|sign.?in|auth(?:entication|orization)?|clerk|session/i.test(text)) return "authentication";
  if (/expected:|received:|toBe|toEqual|toHave|assertion|expect\(/i.test(text)) return "assertion";
  if (/business|not found|invalid state|conflict|denied|not allowed/i.test(text)) return "business";
  return "unknown";
}

function safeValue(value, key = "") {
  if (/authorization|cookie|token|session|password|secret|email|user/i.test(key)) return "[REDACTED]";
  if (typeof value === "string") return clean(value, 300);
  if (Array.isArray(value)) return value.slice(0, 100).map((item) => safeValue(item));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).slice(0, 100).map(([childKey, child]) => [clean(childKey, 80), safeValue(child, childKey)]));
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean" || value === null) return value;
  return null;
}

function errorRecords(report) {
  const records = [];
  for (const suite of Array.isArray(report?.suites) ? report.suites : []) {
    const visit = (node, parents = []) => {
      const suites = Array.isArray(node?.suites) ? node.suites : [];
      for (const spec of Array.isArray(node?.specs) ? node.specs : []) {
        for (const test of Array.isArray(spec.tests) ? spec.tests : []) {
          for (const result of Array.isArray(test.results) ? test.results : []) {
            const errors = [...(Array.isArray(result.errors) ? result.errors : []), ...(result.error ? [result.error] : [])];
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

function readI3Evidence(directory, failures = []) {
  if (failures.length === 0) return [];
  try {
    return readdirSync(directory).filter((name) => /^[0-9a-f]{40}-[a-z0-9-]+\.json$/i.test(name)).flatMap((name) => {
      try {
        const item = JSON.parse(readFileSync(path.join(directory, name), "utf8"));
        const scenario = clean(item.scenario?.id ?? name);
        if (!failures.some((failure) => failure.scenario?.includes(scenario))) return [];
        const viewport = item.viewport ?? {};
        const contrast = item.contrast ?? {};
        return [{
          scenario,
          stage: clean(item.stage),
          viewport: { viewport: viewport.viewport ?? null, content: viewport.content ?? null, main: viewport.main ?? null },
          overflow: Array.isArray(viewport.offenders) ? viewport.offenders.slice(0, 8).map(({ tag, right, width }) => ({ tag: clean(tag, 40), right, width })) : [],
          contrast: {
            inspectedTextNodes: contrast.inspectedTextNodes ?? null,
            measured: contrast.measured ?? null,
            numericTextCandidates: contrast.numericTextCandidates ?? null,
            numericTextMeasured: contrast.numericTextMeasured ?? null,
            numericTextUnmeasurable: contrast.numericTextUnmeasurable ?? null,
            numericTextFilteredAsPictogram: contrast.numericTextFilteredAsPictogram ?? null,
            failures: Array.isArray(contrast.failures) ? contrast.failures.slice(0, 8).map(({ ratio, target, tag, foreground, background }) => ({ ratio, target, tag: clean(tag, 40), foreground: clean(foreground, 30), background: clean(background, 30) })) : [],
            failureCount: Array.isArray(contrast.failures) ? contrast.failures.length : null,
            unmeasurable: Array.isArray(contrast.unmeasurable) ? contrast.unmeasurable.slice(0, 8).map(({ reason, count }) => ({ reason: clean(reason, 60), count })) : [],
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

export function buildCompactPlaywrightDiagnostic(report, { maxBytes = DEFAULT_LIMIT_BYTES, i3EvidenceDirectory, observedErrors = [] } = {}) {
  const records = [...errorRecords(report), ...observedErrors.map(observedErrorRecord)];
  const { groups, sourceFiles, firstSignal } = compactGroups(records);
  const investigationFailures = groups.map(({ signatureId, ...signature }) => ({ signatureId, signature }));
  const hasPlaywrightEnvelope = Array.isArray(report?.suites) && report?.stats && typeof report.stats === "object";
  const hasTestResultsEnvelope = Array.isArray(report?.testResults) && Number.isInteger(report?.numTotalTests);
  const output = {
    schemaVersion: 1,
    kind: "playwright-compact-diagnostic",
    outcome: records.length > 0 || report?.status && report.status !== "passed" || report?.stats?.unexpected || report?.stats?.ok === false || report?.numFailedTests > 0 || report?.success === false ? "FAIL" : hasPlaywrightEnvelope || hasTestResultsEnvelope ? "PASS" : "INCOMPLETE",
    stats: report?.stats ? { expected: report.stats.expected ?? null, unexpected: report.stats.unexpected ?? null, skipped: report.stats.skipped ?? null, flaky: report.stats.flaky ?? null } : hasTestResultsEnvelope ? { expected: report.numTotalTests, unexpected: report.numFailedTests, skipped: report.numPendingTests, flaky: null } : null,
    failures: groups,
    totalSignatures: groups.length,
    omittedSignatures: 0,
    firstSignal,
    i3: i3EvidenceDirectory ? readI3Evidence(i3EvidenceDirectory, groups) : [],
    truncated: false,
  };
  let serialized = JSON.stringify(output);
  if (Buffer.byteLength(serialized) > maxBytes) {
    output.truncated = true;
    while (output.failures.length && Buffer.byteLength(JSON.stringify(output)) > maxBytes) {
      output.failures.pop();
      output.omittedSignatures = output.totalSignatures - output.failures.length;
    }
    serialized = JSON.stringify(output);
    if (Buffer.byteLength(serialized) > maxBytes) {
      output.i3 = [];
      serialized = JSON.stringify(output);
    }
  }
  return { diagnostic: output, serialized, bytes: Buffer.byteLength(serialized), investigationFailures, sourceFiles };
}

export class CompactPlaywrightDiagnosticsReporter {
  constructor(options = {}) {
    this.outputFile = options.outputFile ?? process.env.CMM_PLAYWRIGHT_DIAGNOSTIC_PATH ?? PRIVATE_OUTPUT;
    this.writeInvestigationState = options.investigationStateFile !== false && (options.investigationStateFile !== undefined || this.outputFile === PRIVATE_OUTPUT);
    this.investigationStateFile = typeof options.investigationStateFile === "string" ? options.investigationStateFile : undefined;
    this.repositoryRoot = options.repositoryRoot ?? process.cwd();
    this.recordInvestigationStateInCi = options.recordInvestigationState === true;
    this.maxBytes = Number(options.maxBytes ?? process.env.CMM_PLAYWRIGHT_DIAGNOSTIC_MAX_BYTES) || DEFAULT_LIMIT_BYTES;
    this.i3EvidenceDirectory = options.i3EvidenceDirectory ?? process.env.CMM_I3_EVIDENCE_DIR;
    this.observedErrors = [];
  }

  onTestEnd(test, result) {
    for (const error of result.errors ?? (result.error ? [result.error] : [])) {
      this.observedErrors.push({ error, phase: result.status, scenario: test.titlePath().join(" › "), file: test.location.file, line: test.location.line });
    }
  }

  onError(error) {
    this.observedErrors.push({ error, phase: "runner", scenario: "Playwright runner" });
  }

  onEnd(result) {
    const { diagnostic, serialized, bytes, investigationFailures, sourceFiles } = buildCompactPlaywrightDiagnostic(result, { maxBytes: this.maxBytes, i3EvidenceDirectory: this.i3EvidenceDirectory, observedErrors: this.observedErrors });
    const output = path.resolve(this.outputFile);
    mkdirSync(path.dirname(output), { recursive: true });
    writeFileSync(output, `${serialized}\n`, "utf8");
    const failureCount = diagnostic.stats?.unexpected ?? diagnostic.failures.reduce((sum, failure) => sum + failure.occurrences, 0);
    console.log(`[playwright-diagnostic] ${failureCount} failures; ${bytes} bytes; detail=${path.relative(process.cwd(), output)}`);
    const localStateAllowed = this.recordInvestigationStateInCi || (process.env.GITHUB_ACTIONS !== "true" && process.env.CI !== "true");
    if (this.writeInvestigationState && localStateAllowed && (diagnostic.outcome === "FAIL" || diagnostic.outcome === "INCOMPLETE")) {
      try {
        const observedFiles = [...sourceFiles, ...this.observedErrors.map(({ file }) => file)].map((file) => {
          if (!file) return null;
          const relative = path.isAbsolute(file) ? path.relative(this.repositoryRoot, file) : file;
          return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) ? null : relative;
        }).filter(Boolean);
        const configuredFiles = String(process.env.CMM_VALIDATION_RELEVANT_FILES ?? "").split(path.delimiter).filter(Boolean);
        recordInvestigationAttempts({
          repositoryRoot: this.repositoryRoot,
          stateFile: this.investigationStateFile,
          candidateIdentity: resolveInvestigationCandidateIdentity({ repositoryRoot: this.repositoryRoot }),
          failures: investigationFailures,
          relevantFiles: [...observedFiles, ...configuredFiles],
          result: diagnostic.outcome,
          nextAction: `Diagnose ${diagnostic.firstSignal?.category ?? "unknown"} cause before rerunning the minimal affected scenario.`,
        });
      } catch (error) {
        console.error(`[playwright-diagnostic] local investigation state unavailable: ${error instanceof Error ? error.message : "unknown error"}`);
      }
    }
  }
}

export default CompactPlaywrightDiagnosticsReporter;

function main() {
  const reportPath = process.argv[2] ?? "artifacts/playwright/results.json";
  const outputFile = process.argv[3] ?? PRIVATE_OUTPUT;
  const maxBytes = Number(process.argv[4]) || DEFAULT_LIMIT_BYTES;
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  new CompactPlaywrightDiagnosticsReporter({ outputFile, maxBytes, i3EvidenceDirectory: process.env.CMM_I3_EVIDENCE_DIR }).onEnd(report);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
